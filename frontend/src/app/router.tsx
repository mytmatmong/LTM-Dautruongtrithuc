import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link, Navigate, Outlet, createBrowserRouter, useLocation, useNavigate } from 'react-router-dom'
import { AppHeader } from '../components/layout'
import { Button, Card, ErrorState, Toast } from '../components/ui'
import { AuthPage } from '../pages/Account'
import { GamePage, LobbyPage, ResultsPage } from '../pages/Arena'
import { HomePage, LeaderboardPage, RulesView } from '../pages/Portal'
import { HistoryPage, MatchDetailPage } from '../pages/MatchArchive'
import { RecoveryPage } from '../pages/Recovery'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'
import { guardRedirect } from './access'

const devRoute = import.meta.env.DEV
  ? [{ path: '/dev/connection', Component: lazy(() => import('../pages/ConnectionDebug')) }]
  : []
const previewRoute = import.meta.env.DEV ? [{
  path: '/dev/ui-preview/:screen?', Component: lazy(() => import('../pages/Preview')),
}] : []

function Layout() {
  useEffect(() => arenaSocket.acquire(), [])
  const status = useArena(state => state.connection)
  const username = useArena(state => state.auth?.username)
  const transportError = useArena(state => state.transportError)
  const notice = useArena(state => state.sessionNotice)
  const [logoutPending, setLogoutPending] = useState(false)
  const logoutListener = useRef<() => void>(undefined)
  useEffect(() => () => logoutListener.current?.(), [])
  const navigate = useNavigate()
  const location = useLocation()
  const inGame = location.pathname === '/game'
  const eligibleGame = useArena(state => state.game?.eligible ? state.game.id : undefined)
  const departed = useArena(state => state.departure?.id)
  const finished = useArena(state => state.final?.match_id)
  const openedGame = useRef<number>(undefined)
  useEffect(() => {
    if (eligibleGame === openedGame.current) return
    openedGame.current = eligibleGame
    if (eligibleGame !== undefined && !inGame) navigate('/game', { replace: true })
  }, [eligibleGame, inGame, navigate])
  const lastExit = useRef<number>(undefined)
  useEffect(() => {
    const exit = finished ?? departed
    if (exit === undefined || exit === lastExit.current) return
    lastExit.current = exit
    navigate(finished === undefined ? '/' : '/results', { replace: true })
  }, [departed, finished, navigate])
  const debug = import.meta.env.DEV && location.pathname === '/dev/connection'
  const account = location.pathname === '/login' || location.pathname === '/register'
  function logout() {
    if (logoutListener.current) return
    if (!arenaSocket.send({ type: 'LOGOUT' })) {
      arenaSocket.disconnect()
      useArena.setState({ sessionNotice: 'Đã thoát trên trình duyệt. Chưa nhận xác nhận đăng xuất từ máy chủ.' })
      arenaSocket.connect()
      return
    }
    setLogoutPending(true)
    logoutListener.current = useArena.subscribe((state, previous) => {
      const reply = state.received !== previous.received && state.lastEvent === 'LOGOUT_RESULT'
      if (!reply && state.connection === 'CONNECTED') return
      logoutListener.current?.()
      logoutListener.current = undefined
      setLogoutPending(false)
      if (!reply || (state.requestError && state.auth)) {
        if (state.auth && state.connection === 'CONNECTED') arenaSocket.disconnect()
        useArena.setState({ sessionNotice: 'Đã thoát trên trình duyệt. Chưa nhận xác nhận đăng xuất từ máy chủ.' })
      }
    })
  }
  return <>
    <a className="skip-link" href="#main">Bỏ qua điều hướng</a>
    <AppHeader status={status} username={username} logoutPending={logoutPending}
      logout={username && !debug ? logout : undefined} />
    <main className="shell view-main" id="main" tabIndex={-1}>
      {!debug && !account && (transportError || notice) && <div className="session-feedback">
        {transportError && <ErrorState text={transportError} retry={() => arenaSocket.connect()} />}
        {notice && <Toast>{notice}</Toast>}
      </div>}
      {!debug && !account && !transportError && status === 'DISCONNECTED' &&
        <div className="session-feedback"><Button onClick={() => arenaSocket.connect()}>Kết nối lại</Button></div>}
      <Suspense fallback={<p role="status">Đang tải…</p>}><Outlet /></Suspense>
      {import.meta.env.DEV && <footer className="dev-links"><Link to="/dev/connection">Kiểm thử kết nối</Link></footer>}
    </main>
  </>
}

function RequireSession({ game = false }: { game?: boolean }) {
  const location = useLocation()
  const authorized = useArena(state => state.auth !== undefined)
  const eligible = useArena(state => state.game?.eligible === true)
  const finished = useArena(state => !!state.final)
  const departed = useArena(state => !!state.departure)
  const awaitingHome = useArena(state => state.game !== undefined && !state.game.eligible)
  if (authorized && game && finished) return <Navigate to="/results" replace />
  if (authorized && game && departed) return <Navigate to="/" replace />
  if (authorized && game && awaitingHome) return <Outlet />
  const redirect = guardRedirect(authorized, eligible, game)
  const archiveTarget = redirect === '/login' && /^\/history(?:\/\d+)?$/.test(location.pathname)
    ? location.pathname + location.search : undefined
  return redirect ? <Navigate to={redirect} replace state={archiveTarget ? { next: archiveTarget } : undefined} /> : <Outlet />
}

export const router = createBrowserRouter([
  ...previewRoute,
  {
    Component: Layout,
    children: [
      { index: true, Component: HomePage },
      { path: '/login', element: <AuthPage /> },
      { path: '/register', element: <AuthPage register /> },
      { path: '/leaderboard', Component: LeaderboardPage },
      { path: '/rules', Component: RulesView },
      { Component: RequireSession, children: [
        { path: '/history', Component: HistoryPage },
        { path: '/history/:matchId', Component: MatchDetailPage },
        { path: '/reconnect', Component: RecoveryPage },
        { path: '/lobby', Component: LobbyPage },
        { path: '/results', Component: ResultsPage },
      ] },
      { element: <RequireSession game />, children: [
        { path: '/game', Component: GamePage },
      ] },
      ...devRoute,
      { path: '*', element: <Card className="rules"><h1>Không tìm thấy trang</h1><Link to="/">Về trang chủ</Link></Card> },
    ],
  },
])
