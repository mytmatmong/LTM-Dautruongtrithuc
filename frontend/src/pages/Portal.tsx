import { useEffect, useRef, type MouseEventHandler } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, BookOpen, History, Swords, Trophy, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar, Button, Card, EmptyState, ErrorState, Skeleton, Toast } from '../components/ui'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'
import { lobbyErrorText } from '../features/lobby'
import { gameplayFaultText } from '../features/gameplay'

const points = new Intl.NumberFormat('vi-VN')

export function HomeView({ preview = false, guest = false, connected = true, personal, inLobby, join, joining, joinError }:
  { preview?: boolean; guest?: boolean; connected?: boolean; personal?: Standing; inLobby?: boolean;
    join?: MouseEventHandler<HTMLAnchorElement>; joining?: boolean; joinError?: string }) {
  const base = import.meta.env.DEV && preview ? '/dev/ui-preview' : ''
  return <div className="home">
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow hero-eyebrow"><span /> ĐẤU TRƯỜNG 100 TRỰC TUYẾN</div>
        <h1 aria-label="Đấu trường 100">ĐẤU TRƯỜNG<br /><em>TRÍ THỨC</em></h1>
        <p>Thử sức với các câu hỏi trắc nghiệm và tranh vị trí MAIN cùng tối đa 100 người chơi.</p>
        <div className="actions">
          {guest || connected
            ? <Link className="btn primary" to={guest ? '/login' : base + '/lobby'} state={guest ? { next: '/lobby' } : undefined}
                onClick={join} aria-busy={joining || undefined} aria-disabled={joining || undefined}>
                <Swords size={19} /> Tham gia đấu trường <ArrowRight size={18} />
              </Link>
            : <Button tone="primary" disabled><Swords size={19} /> Tham gia đấu trường</Button>}
          <Link className="btn neutral" to={base + '/rules'}><BookOpen size={18} /> Xem luật chơi</Link>
        </div>
        {joining && <p role="status">Đang chờ máy chủ xác nhận tham gia phòng…</p>}
        {joinError && <ErrorState text={joinError} />}
        <div className="hero-detail"><Users size={17} /> 2–100 người chơi <span /> Đấu trực tuyến</div>
        {(personal || inLobby) && <div className="hero-detail">
          {personal && <><Trophy size={17} /> Hạng {personal.rank} · {points.format(personal.total_points)} điểm mang về</>}
          {inLobby && <><Users size={17} /> Bạn đang ở phòng chờ</>}
        </div>}
      </div>
    </section>
    <section className="home-paths" aria-label="Khám phá Arena100">
      <Link className="path-card" to={base + '/leaderboard'}><span className="tile-icon gold"><Trophy /></span>
        <div><h2>Bảng xếp hạng tổng</h2><p>So sánh điểm mang về qua các trận.</p></div><ArrowRight size={19} /></Link>
      <Link className="path-card" to={base + '/history'}><span className="tile-icon"><History /></span>
        <div><h2>Lịch sử thi đấu</h2><p>Xem lại kết quả các trận đã chơi.</p></div><ArrowRight size={19} /></Link>
      <Link className="path-card" to={base + '/rules'}><span className="tile-icon violet"><BookOpen /></span>
        <div><h2>Luật chơi</h2><p>Tìm hiểu vai trò MAIN, SUB và cách thi đấu.</p></div><ArrowRight size={19} /></Link>
    </section>
  </div>
}

export type Standing = { user_id: number; username: string; total_points: number; rank: number }
export function HomePage() {
  const id = useArena(state => state.auth?.userId)
  const connected = useArena(state => state.connection === 'CONNECTED')
  const personal = useArena(state => id ? state.leaderboard.page?.rows.find(
    (row): row is Standing => 'total_points' in row && row.user_id === id) : undefined)
  const inLobby = useArena(state => !!id && state.lobby?.players.some(row => row.user_id === id))
  const joining = useArena(state => state.lobbyPending?.action === 'JOIN_LOBBY')
  const error = useArena(state => state.lobbyError)
  const departure = useArena(state => state.departure)
  const finished = useArena(state => state.final?.match_id)
  const resume = useArena(state => state.resumeMatchId)
  const requested = useRef(false)
  const navigate = useNavigate()
  useEffect(() => {
    if (!requested.current || joining) return
    requested.current = false
    if (inLobby) navigate('/lobby')
  }, [connected, error, inLobby, joining, navigate])
  useEffect(() => {
    const board = useArena.getState().leaderboard
    if (finished && id && connected && !board.page && !board.error && !board.loading)
      arenaSocket.send({ type: 'GET_LEADERBOARD', offset: 0, limit: 20 })
  }, [finished, id, connected])
  function join(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!id || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (inLobby && !joining)) return
    event.preventDefault()
    if (connected && !requested.current && !joining) requested.current = arenaSocket.send({ type: 'JOIN_LOBBY' })
  }
  return <>
    {departure && (departure.fault ? <ErrorState text={gameplayFaultText(departure.fault)} />
      : <Toast>{departure.noWinner ? 'Trận đấu kết thúc. Không có người thắng.' : 'Bạn đã bị loại.'}
        {departure.bringHome !== undefined && ' Điểm mang về ' + departure.bringHome + '.'}</Toast>)}
    {resume && id && <p><Link className="btn neutral" to="/reconnect">Khôi phục trận {resume}</Link></p>}
    <HomeView guest={!id} connected={connected} personal={personal} inLobby={inLobby}
      join={join} joining={joining} joinError={error && !inLobby ? lobbyErrorText(error) : undefined} />
  </>
}

export function LeaderboardView({ rows = [], offset = 0, loading, error, userId, more, fetchPage, signIn }:
  { rows?: Standing[]; offset?: number; loading?: boolean; error?: string; userId?: number;
    more?: boolean; fetchPage?: (offset: number) => void; signIn?: boolean }) {
  const top = offset === 0 ? rows.filter(row => row.rank <= 3).slice(0, 3) : []
  return <div className="screen-stack">
    <div className="screen-heading"><div className="eyebrow"><Trophy size={17} /> THÀNH TÍCH</div>
      <h1>Bảng xếp hạng tổng</h1><p>Xếp hạng theo tổng điểm mang về do máy chủ ghi nhận.</p></div>
    {signIn ? <Card><EmptyState title="Đăng nhập để xem bảng xếp hạng"><Link to="/login" className="btn primary">Đăng nhập</Link></EmptyState></Card>
      : loading ? <Card><Skeleton /></Card>
        : error ? <Card><ErrorState text={error} retry={fetchPage && (() => fetchPage(offset))} /></Card>
          : rows.length ? <>
            {top.length > 0 && <section className="podium" aria-label="Top 3">
              {top.map(row => <div className="podium-card card" data-rank={row.rank} key={row.user_id}>
                <span className="podium-place"><Trophy size={19} /> Hạng {row.rank}</span>
                <Avatar name={row.username} />
                <strong>{row.username}</strong><span className="table-score">{points.format(row.total_points)} điểm</span>
              </div>)}
            </section>}
            <Card className="ranking"><div className="table-heading"><ArrowDown size={18} /><h2>Thứ hạng</h2></div>
              <table><thead><tr><th scope="col">Hạng</th><th scope="col">Người chơi</th><th scope="col">Điểm mang về</th></tr></thead>
                <tbody>{rows.map(row => <tr key={row.user_id} data-current={row.user_id === userId || undefined}>
                  <td>{row.rank}</td><td><div className="table-player"><Avatar name={row.username} />
                    <span>{row.username}{row.user_id === userId && <small> Bạn</small>}</span></div></td>
                  <td className="table-score">{points.format(row.total_points)}</td>
                </tr>)}</tbody></table>
            </Card>
          </> : <Card><EmptyState title="Chưa có thành tích để xếp hạng" /></Card>}
    {fetchPage && !loading && (offset > 0 || more) && <div className="between pagination">
      <Button disabled={!offset} onClick={() => fetchPage(Math.max(0, offset - 20))}><ArrowLeft size={16} /> Trước</Button>
      <Button disabled={!more} onClick={() => fetchPage(offset + 20)}>Tiếp <ArrowRight size={16} /></Button>
    </div>}
  </div>
}

export function LeaderboardPage() {
  const id = useArena(state => state.auth?.userId)
  const status = useArena(state => state.connection)
  const query = useArena(state => state.leaderboard)
  const requestedOffset = useArena(state => state.leaderboardOffset)
  const page = query.page
  const rows = page?.rows.filter((row): row is Standing => 'total_points' in row)
  function fetchPage(offset: number) {
    if (id && status === 'CONNECTED' && Number.isInteger(offset) && offset >= 0 && offset <= 1_000_000)
      arenaSocket.send({ type: 'GET_LEADERBOARD', offset, limit: 20 })
  }
  useEffect(() => {
    if (id && status === 'CONNECTED') {
      const state = useArena.getState()
      if (!state.leaderboard.loading && !state.leaderboard.page && !state.leaderboard.error)
        arenaSocket.send({ type: 'GET_LEADERBOARD', offset: 0, limit: 20 })
    }
  }, [id, status])
  return <>
    {id && <div className="board-actions"><Button disabled={status !== 'CONNECTED' || query.loading}
      onClick={() => fetchPage(page?.offset ?? requestedOffset)}>Làm mới BXH</Button></div>}
    <LeaderboardView rows={rows} offset={query.error ? requestedOffset : page?.offset} more={page?.has_more} userId={id}
      signIn={!id} loading={query.loading || (!!id && status === 'CONNECTED' && !page && !query.error)}
      fetchPage={fetchPage} error={query.error === 'INVALID_PAGE' ? 'Trang bảng xếp hạng không hợp lệ.'
        : query.error ? 'Máy chủ chưa đọc được bảng xếp hạng.' : undefined} />
  </>
}

export function RulesView() {
  return <Card className="rules"><div className="eyebrow"><BookOpen size={17} /> LUẬT V1.3</div><h1>Luật chơi</h1>
    <ul><li>Một trận có từ 2 đến 100 người chơi. Chủ phòng bắt đầu khi tất cả đã sẵn sàng.</li>
      <li>Phòng chờ đếm ngược 10 giây. Câu chọn MAIN có thời hạn 15 giây.</li>
      <li>Ở lượt thi đấu, MAIN có 30 giây và SUB có 15 giây. Câu đã gửi được xác nhận bởi máy chủ.</li>
      <li>Kết quả, quyền bỏ qua và thứ hạng được công bố theo dữ liệu của trận đấu.</li></ul></Card>
}
