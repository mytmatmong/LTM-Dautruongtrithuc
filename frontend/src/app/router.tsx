import { Suspense, lazy, useEffect } from 'react'
import { Link, Navigate, NavLink, Outlet, createBrowserRouter } from 'react-router-dom'
import { Radio, Swords } from 'lucide-react'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'
import { guardRedirect } from './access'

const devRoute = import.meta.env.DEV
  ? [{ path: '/dev/connection', Component: lazy(() => import('../pages/ConnectionDebug')) }]
  : []

const statusText = {
  DISCONNECTED: 'Đã ngắt', CONNECTING: 'Đang kết nối', CONNECTED: 'Đã kết nối',
  RECONNECTING: 'Đang kết nối lại', ERROR: 'Mất kết nối',
}

function Layout() {
  useEffect(() => arenaSocket.acquire(), [])
  const status = useArena(state => state.connection)
  const username = useArena(state => state.auth?.username)
  return (
    <>
      <a className="skip-link" href="#main">Bỏ qua điều hướng</a>
      <header className="app-header">
        <div className="shell header-row">
          <Link className="brand" to="/"><Swords size={20} aria-hidden="true" />Đấu trường 100</Link>
          <nav aria-label="Điều hướng chính">
            <NavLink to="/" end>Trang chủ</NavLink>
            <NavLink to="/leaderboard">Bảng xếp hạng</NavLink>
            <NavLink to="/history">Lịch sử</NavLink>
            <NavLink to="/lobby">Phòng chờ</NavLink>
          </nav>
          <span role="status" className="status"><Radio size={16} aria-hidden="true" />{statusText[status]}</span>
        </div>
      </header>
      <main className="shell py-12" id="main">
        <div className="account">
          {username ? <span>{username}</span> : <><Link to="/login">Đăng nhập</Link><Link to="/register">Đăng ký</Link></>}
          {import.meta.env.DEV && <Link to="/dev/connection">Kiểm thử kết nối</Link>}
        </div>
        <Suspense fallback={<p role="status">Đang tải…</p>}><Outlet /></Suspense>
      </main>
    </>
  )
}

function RequireSession({ game = false }: { game?: boolean }) {
  const authorized = useArena(state => state.auth !== undefined)
  const eligible = useArena(state => state.game?.eligible === true)
  const redirect = guardRedirect(authorized, eligible, game)
  return redirect ? <Navigate to={redirect} replace /> : <Outlet />
}

function Panel({ title, children }: { title: string; children?: React.ReactNode }) {
  return <section className="panel"><h1>{title}</h1>{children}</section>
}

function Home() {
  return <Panel title="Đấu trường 100"><p>Phòng thi trắc nghiệm trực tuyến cho 2–100 người.</p>
    <div className="actions"><Link className="button primary" to="/lobby">Mở phòng chờ</Link>
      <Link className="button" to="/leaderboard">Xem bảng xếp hạng</Link></div>
  </Panel>
}

function AuthPage({ register = false }: { register?: boolean }) {
  return <Panel title={register ? 'Đăng ký' : 'Đăng nhập'}>
    <p>Trang tài khoản đang được chuẩn bị.</p>
    {import.meta.env.DEV && <Link to="/dev/connection">Mở kiểm thử kết nối</Link>}
  </Panel>
}

function Leaderboard() {
  return <Panel title="Bảng xếp hạng"><p>Dữ liệu xếp hạng được cung cấp bởi máy chủ.</p></Panel>
}

export const router = createBrowserRouter([{
  Component: Layout,
  children: [
    { index: true, Component: Home },
    { path: '/login', element: <AuthPage /> },
    { path: '/register', element: <AuthPage register /> },
    { path: '/leaderboard', Component: Leaderboard },
    { Component: RequireSession, children: [
      { path: '/history', element: <Panel title="Lịch sử thi đấu" /> },
      { path: '/history/:matchId', element: <Panel title="Chi tiết trận đấu" /> },
      { path: '/lobby', element: <Panel title="Phòng chờ" /> },
      { path: '/results', element: <Panel title="Kết quả trận đấu" /> },
    ] },
    { element: <RequireSession game />, children: [
      { path: '/game', element: <Panel title="Trận đấu" /> },
    ] },
    ...devRoute,
    { path: '*', element: <Panel title="Không tìm thấy trang"><Link to="/">Về trang chủ</Link></Panel> },
  ],
}])
