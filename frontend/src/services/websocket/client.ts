import { decodeMessage, type ClientRequest } from '../../types/protocol'
import { applyEvent, clearRoute, outgoing, useArena } from '../../stores/arena'

const OPEN = 1
const CLOSING = 2
const MAX_BYTES = 65535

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
      useArena.setState({ connection: 'ERROR', transportError: 'Không mở được WebSocket.' })
      return
    }
    this.socket = socket
    socket.addEventListener('open', () => {
      if (this.socket !== socket || this.intentional) return
      this.wasConnected = true
      useArena.setState({ connection: 'CONNECTED', transportError: undefined })
    })
    socket.addEventListener('message', (frame) => {
      if (this.socket !== socket || this.intentional || socket.readyState !== OPEN) return
      const event = typeof frame.data === 'string' ? decodeMessage(frame.data) : undefined
      if (event) applyEvent(event)
      else useArena.setState(state => ({ invalid: state.invalid + 1 }))
    })
    socket.addEventListener('error', () => {
      if (this.socket !== socket || this.intentional) return
      useArena.setState({ connection: 'ERROR', transportError: 'Lỗi kết nối WebSocket.' })
    })
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket) return
      this.socket = undefined
      const reconnect = this.pendingConnect
      this.pendingConnect = false
      clearRoute(!this.intentional)
      useArena.setState({ connection: this.intentional ? 'DISCONNECTED' : 'ERROR',
        transportError: this.intentional ? undefined : `Mất kết nối WebSocket (${event.code}).` })
      if (reconnect) this.connect()
    })
  }

  disconnect() {
    this.pendingConnect = false
    this.intentional = true
    clearRoute(false)
    useArena.setState({ connection: 'DISCONNECTED', transportError: undefined })
    if (this.socket && this.socket.readyState < CLOSING) this.socket.close(1000)
  }

  send(request: ClientRequest): boolean {
    if (!this.socket || this.socket.readyState !== OPEN || this.intentional ||
      useArena.getState().connection !== 'CONNECTED') return false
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
    outgoing(request)
    return true
  }
}
