import { useState, type FormEvent } from 'react'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'
import type { ClientRequest } from '../types/protocol'

export default function ConnectionDebug() {
  const state = useArena()
  const [feedback, setFeedback] = useState<string>()
  function send(request: ClientRequest) {
    setFeedback(arenaSocket.send(request) ? undefined : 'Không gửi được yêu cầu. Kiểm tra kết nối.')
  }
  function auth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    send({ type: submitter?.getAttribute('value') === 'REGISTER' ? 'REGISTER' : 'LOGIN',
      username: String(data.get('username')), password: String(data.get('password')) })
    const password = event.currentTarget.elements.namedItem('password')
    if (password instanceof HTMLInputElement) password.value = ''
  }
  return <section className="panel">
    <h1>Kiểm thử kết nối</h1>
    <dl className="readout">
      <dt>WebSocket</dt><dd className="break-all">{arenaSocket.url}</dd>
      <dt>Kết nối</dt><dd data-testid="status">{state.connection}</dd>
      <dt>Phiên</dt><dd data-testid="session">{state.auth?.username ?? 'Chưa đăng nhập'}</dd>
      <dt>Đã gửi / nhận</dt><dd data-testid="counts">{state.sent} / {state.received}</dd>
      <dt>Event gần nhất</dt><dd data-testid="event">{state.lastEvent ?? '—'}</dd>
      <dt>Lỗi vận chuyển</dt><dd>{state.transportError ?? '—'}</dd>
      <dt>Lỗi nghiệp vụ</dt><dd>{state.requestError ?? '—'}</dd>
      <dt>Frame bỏ qua</dt><dd>{state.invalid}</dd>
      <dt>Người trong phòng</dt><dd data-testid="lobby-players">{state.lobby?.players.length ?? '—'}</dd>
      <dt>Hàng BXH</dt><dd data-testid="board-rows">{state.leaderboard.page?.count ?? '—'}</dd>
    </dl>
    <div className="actions">
      <button type="button" onClick={() => arenaSocket.connect()}>Kết nối</button>
      <button type="button" onClick={() => arenaSocket.disconnect()}>Ngắt kết nối</button>
    </div>
    <form onSubmit={auth} className="debug-form" autoComplete="off">
      <label>Tài khoản<input name="username" required autoComplete="off" /></label>
      <label>Mật khẩu<input name="password" type="password" required autoComplete="off" /></label>
      <div className="actions">
        <button value="REGISTER" disabled={state.connection !== 'CONNECTED'}>Gửi đăng ký</button>
        <button value="LOGIN" disabled={state.connection !== 'CONNECTED'}>Gửi đăng nhập</button>
      </div>
    </form>
    <div className="actions">
      <button disabled={!state.auth} onClick={() => send({ type: 'JOIN_LOBBY' })}>Vào phòng</button>
      <button disabled={!state.auth} onClick={() => send({ type: 'GET_LOBBY' })}>Đọc phòng</button>
      <button disabled={!state.auth} onClick={() => send({ type: 'GET_LEADERBOARD', limit: 20 })}>Đọc BXH</button>
      <button disabled={!state.auth} onClick={() => send({ type: 'LOGOUT' })}>Đăng xuất</button>
    </div>
    {feedback && <p role="alert">{feedback}</p>}
  </section>
}
