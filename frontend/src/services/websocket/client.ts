import { decodeMessage, type ClientRequest } from '../../types/protocol'
import { applyEvent, canSendGameplay, clearRoute, outgoing, useArena } from '../../stores/arena'
import { lobbyReplies, rosterConfirmations, type LobbyAction } from '../../features/lobby'
import { gameplayReplies, isGameplayReply, isGameplayRequest, matchesGameplayReply, type GameplayRequest } from '../../features/gameplay'
import { matchesRead, readScope, type ReadScope } from '../../features/matchArchive'

const OPEN = 1
const CLOSING = 2
const MAX_BYTES = 65535
const guardedReplies = {
  REGISTER: 'REGISTER_RESULT', LOGIN: 'LOGIN_RESULT', LOGOUT: 'LOGOUT_RESULT',
  GET_LEADERBOARD: 'LEADERBOARD_RESULT', GET_MATCH_HISTORY: 'MATCH_HISTORY_RESULT', GET_MATCH_DETAIL: 'MATCH_DETAIL_RESULT',
  RECONNECT: 'RECONNECT_RESULT', ...lobbyReplies, CHAT_SEND: 'CHAT_RESULT', ...gameplayReplies,
} as const
type Guarded = keyof typeof guardedReplies
const TIMEOUT = 'Yêu cầu hết thời gian chờ. Kết nối lại để tiếp tục.'

function closeMessage(code: number, reason: string, opened: boolean) {
  if (code === 1011 && ['UPSTREAM_CONNECT_FAILED', 'UPSTREAM_CONNECT_TIMEOUT'].includes(reason))
    return 'Gateway không kết nối được C Server.'
  if (code === 1011 && ['UPSTREAM_CLOSED', 'UPSTREAM_SOCKET_ERROR'].includes(reason))
    return 'Kết nối từ Gateway tới C Server bị gián đoạn.'
  if (code === 1011 && reason === 'UPSTREAM_CLOSED_OR_FULL')
    return 'C Server đã đóng kết nối ban đầu. Có thể đã đủ kết nối TCP.'
  if (code === 1011) return 'Gateway báo lỗi giao vận (1011).'
  if (!opened) return 'Không mở được kết nối tới Gateway.'
  return 'Kết nối đã bị gián đoạn.'
}

export function socketUrl(value = 'ws://127.0.0.1:3001/ws', pageProtocol = location.protocol): string {
  const url = new URL(value)
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password ||
    url.search || url.hash || url.pathname !== '/ws') throw new Error('VITE_WS_URL không hợp lệ')
  if (pageProtocol === 'https:' && url.protocol !== 'wss:') throw new Error('Trang HTTPS cần Gateway WSS')
  return url.href
}

export class ArenaSocket {
  private socket?: WebSocket
  private leases = 0
  private wasConnected = false
  private pendingConnect = false
  private intentional = false
  private readonly flights = new Map<Guarded, { timer: ReturnType<typeof setTimeout>; read?: ReadScope; action?: GameplayRequest }>()

  constructor(readonly url: string, private readonly dial = (url: string) => new WebSocket(url)) {}

  acquire() {
    this.leases++
    this.connect()
    let released = false
    return () => {
      if (released) return
      released = true
      this.leases--
      // Strict Mode cleanup and re-setup occur before this microtask.
      queueMicrotask(() => { if (!this.leases) this.disconnect() })
    }
  }

  connect() {
    if (this.socket?.readyState === CLOSING) { this.pendingConnect = true; return }
    if (this.socket && this.socket.readyState <= OPEN) return
    this.intentional = false
    useArena.setState({ connection: this.wasConnected ? 'RECONNECTING' : 'CONNECTING', transportError: undefined })
    let socket: WebSocket
    try {
      socket = this.dial(this.url)
    } catch {
      useArena.setState({ connection: 'ERROR', transportError: 'Không mở được kết nối tới Gateway.' })
      return
    }
    this.socket = socket
    let opened = false
    socket.addEventListener('open', () => {
      if (this.socket !== socket || this.intentional) return
      opened = true
      this.wasConnected = true
      useArena.setState({ connection: 'CONNECTED', transportError: undefined })
    })
    socket.addEventListener('message', (frame) => {
      if (this.socket !== socket || this.intentional || socket.readyState !== OPEN) return
      const event = typeof frame.data === 'string' ? decodeMessage(frame.data) : undefined
      if (event) {
        if (isGameplayReply(event)) {
          for (const [type, flight] of this.flights) {
            if (!flight.action || !matchesGameplayReply(flight.action, event)) continue
            this.finish(type)
            applyEvent(event, flight.action)
            return
          }
          return
        }
        if (event.type === 'LEADERBOARD_RESULT' || event.type === 'MATCH_HISTORY_RESULT' || event.type === 'MATCH_DETAIL_RESULT') {
          const query = event.type === 'LEADERBOARD_RESULT' ? 'GET_LEADERBOARD' :
            event.type === 'MATCH_HISTORY_RESULT' ? 'GET_MATCH_HISTORY' : 'GET_MATCH_DETAIL'
          const scope = this.flights.get(query)?.read
          if (!scope || (event.status === 'ok' && !matchesRead(scope, event))) return
        }
        if (event.type === 'RECONNECT_RESULT' && !this.flights.has('RECONNECT')) return
        for (const request of this.flights.keys()) {
          if (guardedReplies[request] === event.type && !rosterConfirmations.has(request as LobbyAction))
            this.finish(request)
        }
        applyEvent(event)
        const pending = useArena.getState().lobbyPending
        for (const request of rosterConfirmations) {
          if (pending?.action !== request && this.flights.has(request)) this.finish(request)
        }
        if (event.type === 'LOGOUT_RESULT') this.clearFlights()
      }
      else useArena.setState(state => ({ invalid: state.invalid + 1 }))
    })
    socket.addEventListener('error', () => {
      if (this.socket !== socket || this.intentional) return
      useArena.setState({ connection: 'ERROR', transportError: closeMessage(0, '', opened) })
    })
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket) return
      this.socket = undefined
      const reconnect = this.pendingConnect
      this.pendingConnect = false
      if (!this.intentional) {
        this.clearFlights()
        clearRoute(true)
        useArena.setState({ connection: 'ERROR', transportError: closeMessage(event.code, event.reason, opened) })
      }
      if (reconnect) this.connect()
    })
  }

  disconnect() {
    this.reset()
  }

  cancelAuthentication(type: 'LOGIN' | 'REGISTER') {
    if (this.flights.has(type)) {
      this.reset(undefined, true)
      if (this.leases) this.connect()
    }
  }

  private finish(type: Guarded) {
    clearTimeout(this.flights.get(type)?.timer)
    this.flights.delete(type)
  }

  private clearFlights() {
    for (const type of this.flights.keys()) this.finish(type)
  }

  private reset(message?: string, preserveResume = false) {
    this.pendingConnect = false
    this.intentional = true
    this.clearFlights()
    useArena.setState({ connection: message ? 'ERROR' : 'DISCONNECTED', transportError: message })
    clearRoute(preserveResume)
    if (this.socket && this.socket.readyState < CLOSING) this.socket.close(1000)
  }

  send(request: ClientRequest): boolean {
    if (!this.socket || this.socket.readyState !== OPEN || this.intentional ||
      useArena.getState().connection !== 'CONNECTED' || this.flights.has('LOGOUT')) return false
    const type = request.type as Guarded
    const guarded = Object.hasOwn(guardedReplies, type)
    const scope = readScope(request)
    const state = useArena.getState()
    if (scope && !state.auth) return false
    if (request.type === 'RECONNECT' && (!state.auth || state.resumeUserId !== state.auth.userId ||
      state.resumeMatchId !== request.match_id || state.game || state.recovery.pending)) return false
    const action = isGameplayRequest(request) ? request : undefined
    if (action && !canSendGameplay(useArena.getState(), action)) return false
    if (Object.hasOwn(lobbyReplies, type) &&
      (!useArena.getState().auth || useArena.getState().lobbyPending)) return false
    if (guarded && (this.flights.has(type) || ((type === 'REGISTER' || type === 'LOGIN') &&
      (this.flights.has('REGISTER') || this.flights.has('LOGIN'))))) return false
    if (type === 'LOGIN' && this.flights.has('GET_LEADERBOARD')) return false
    try {
      const text = JSON.stringify(request, (_key, value: unknown) => {
        if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new RangeError()
        return value
      })
      const bytes = new TextEncoder().encode(text).length
      if (bytes > MAX_BYTES || this.socket.bufferedAmount + bytes > 262144) return false
      this.socket.send(text)
    } catch {
      return false
    }
    if (guarded) {
      const timer = setTimeout(() => {
        // Without a correlation ID, a new request must never share a route with a late reply.
        this.reset(TIMEOUT, type === 'LOGIN' || type === 'REGISTER' || scope !== undefined || type === 'RECONNECT')
      }, 8000)
      this.flights.set(type, { timer, action, read: scope })
    }
    outgoing(request)
    return true
  }
}
