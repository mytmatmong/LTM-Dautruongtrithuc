import { beforeEach, describe, expect, it } from 'vitest'
import { ArenaSocket, socketUrl } from './client'
import { applyEvent, clearRoute, useArena } from '../../stores/arena'
import { decodeMessage } from '../../types/protocol'

const token = 'sess_' + 'a'.repeat(32)
const login = { type: 'LOGIN_RESULT', status: 'ok', session_id: token, payload: { user_id: 5, username: 'Tester' } }
const roster = { type: 'LOBBY_UPDATED', match_id: 9, player_count: 1, phase: 'WAITING', host_user_id: 5,
  players: [{ user_id: 5, username: 'Tester', ready: false, is_host: true, player_number: 21 }] }
const question = { type: 'ROUND_STARTED', match_id: 9, payload: {
  round_id: 2, phase_id: 2, question_id: 10, content: 'Câu hỏi', options: { A: 'Đáp án' }, main_generation: 2,
  main_user_id: 5, sub_timeout_seconds: 15, main_timeout_seconds: 30, total_rounds: 1, cycle_round: 1, skip_remaining: 1,
} }
const snapshot = { type: 'MATCH_STATE', match_id: 9, round_id: 2, phase_id: 2,
  phase: 'ROUND_ACTIVE', main_generation: 2, main_user_id: 5, selection_attempt: 1,
  total_rounds: 1, cycle_round: 1, remaining_ms: 4500, server_now_ms: 1000, deadline_ms: 5500,
  you: { user_id: 5, player_number: 21, role: 1, score: 20, skip_remaining: 1, confirmed: true, skipped: false },
  players: [{ user_id: 5, username: 'Tester', player_number: 21, role: 1, score: 20, online: true }],
  question, result: null }

function event(message: unknown) {
  const decoded = decodeMessage(JSON.stringify(message))
  if (!decoded) throw new Error('Unexpected invalid test fixture')
  applyEvent(decoded)
}

class FakeSocket extends EventTarget {
  readyState = 0
  bufferedAmount = 0
  sent: string[] = []
  send(message: string) { this.sent.push(message) }
  close() { this.readyState = 2 }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')) }
  ended(code = 1000) {
    this.readyState = 3
    this.dispatchEvent(Object.assign(new Event('close'), { code }))
  }
  receive(text: string) { this.dispatchEvent(new MessageEvent('message', { data: text })) }
}

function setup() {
  const sockets: FakeSocket[] = []
  const service = new ArenaSocket('ws://127.0.0.1:3001/ws', () => {
    const socket = new FakeSocket()
    sockets.push(socket)
    return socket as unknown as WebSocket
  })
  return { service, sockets }
}

beforeEach(() => {
  clearRoute(false)
  useArena.setState({ connection: 'DISCONNECTED', sent: 0, received: 0, invalid: 0, lastEvent: undefined })
})

describe('ArenaSocket', () => {
  it('coalesces Strict Mode release/reacquire and closes on final release', async () => {
    const { service, sockets } = setup()
    const release = service.acquire()
    release()
    const remounted = service.acquire()
    await Promise.resolve()
    expect(sockets).toHaveLength(1)
    expect(sockets[0]?.readyState).toBe(0)
    sockets[0]!.open()
    expect(useArena.getState().connection).toBe('CONNECTED')
    expect(useArena.getState().auth).toBeUndefined()
    remounted()
    await Promise.resolve()
    expect(sockets[0]?.readyState).toBe(2)
    sockets[0]!.ended()
    expect(useArena.getState().connection).toBe('DISCONNECTED')
  })

  it('waits for close when reconnecting, ignores obsolete callbacks and never replays', () => {
    const { service, sockets } = setup()
    service.connect()
    service.connect()
    const old = sockets[0]!
    old.open()
    expect(service.send({ type: 'START_GAME' })).toBe(true)
    service.disconnect()
    service.connect()
    expect(sockets).toHaveLength(1)
    old.ended()
    expect(useArena.getState().connection).toBe('RECONNECTING')
    const current = sockets[1]!
    current.open()
    old.receive(JSON.stringify(login))
    old.ended()
    expect(useArena.getState().auth).toBeUndefined()
    expect(useArena.getState().connection).toBe('CONNECTED')
    expect(current.sent).toEqual([])
  })

  it('counts invalid frames separately, applies async roster and clears on logout', () => {
    const { service, sockets } = setup()
    service.connect()
    const current = sockets[0]!
    current.open()
    current.receive('not json')
    current.receive(JSON.stringify({ type: 'FUTURE_EVENT' }))
    current.receive(JSON.stringify(login))
    current.receive(JSON.stringify(roster))
    expect(useArena.getState()).toMatchObject({ received: 2, invalid: 2, auth: { username: 'Tester' },
      lobby: { players: [{ player_number: 21 }] } })
    expect(service.send({ type: 'GET_MATCH_DETAIL', match_id: Number.MAX_SAFE_INTEGER + 1 })).toBe(false)
    expect(service.send({ type: 'LOGOUT' })).toBe(true)
    current.receive(JSON.stringify({ type: 'LOGOUT_RESULT', status: 'ok' }))
    expect(useArena.getState()).toMatchObject({ auth: undefined, lobby: undefined, game: undefined })
  })

  it('preserves only a resume hint and waits for login plus server reconnect ACK', () => {
    const { service, sockets } = setup()
    service.connect()
    const first = sockets[0]!
    first.open()
    event(login)
    event(roster)
    event({ type: 'GAME_STARTED', match_id: 9, player_count: 2, initial_score: 0 })
    event(question)
    first.ended(1006)
    expect(useArena.getState()).toMatchObject({ resumeMatchId: 9, auth: undefined, game: undefined, connection: 'ERROR' })
    service.connect()
    sockets[1]!.open()
    event(login)
    event(snapshot)
    expect(useArena.getState().game).toBeUndefined()
    const receivedAt = useArena.getState().pendingSnapshot?.receivedAt
    event({ type: 'RECONNECT_RESULT', status: 'ok' })
    expect(useArena.getState().game).toMatchObject({ eligible: true, round: 2, snapshot: { deadline_ms: 5500 },
      clock: { receivedAt, remainingMs: 4500, serverDeadlineMs: 5500 } })
    event({ ...question, payload: { ...question.payload, round_id: 1, main_generation: 1 } })
    expect(useArena.getState().game?.round).toBe(2)
    event({ type: 'PLAYER_ELIMINATED', round_id: 2, bring_home: 0 })
    event(snapshot)
    expect(useArena.getState().game?.eligible).toBe(false)
  })
})

describe('wire validation', () => {
  it('rejects malformed, unknown, unsafe and fractional wire numbers without rounding', () => {
    for (const input of ['{}', '{"type":"FUTURE_EVENT"}', '{"type":"JOIN_LOBBY_RESULT","status":"x"}',
      '{"type":"GAME_STARTED","match_id":9007199254740993,"player_count":2,"initial_score":0}',
      '{"type":"GAME_STARTED","match_id":9007199254740991.1,"player_count":2,"initial_score":0}',
      '{"type":"GAME_STARTED","match_id":1,"type":"ERROR","error":{"code":"X"}}',
      '{"type":"LEADERBOARD_RESULT","status":"ok","payload":{"rows":[{"user_id":1,"username":"X","total_points":9007199254740992,"rank":1}],"count":1,"limit":20,"offset":0,"has_more":false}}'])
      expect(decodeMessage(input)).toBeUndefined()
    expect(decodeMessage(JSON.stringify({ ...roster, match_id: Number.MAX_SAFE_INTEGER }))).toMatchObject({ match_id: Number.MAX_SAFE_INTEGER })
  })

  it('checks page shape and tracks loading through authoritative OK or error', () => {
    const { service, sockets } = setup()
    service.connect()
    sockets[0]!.open()
    event(login)
    expect(service.send({ type: 'GET_LEADERBOARD', offset: 20 })).toBe(true)
    expect(useArena.getState().leaderboard.loading).toBe(true)
    event({ type: 'LEADERBOARD_RESULT', status: 'error', error: { code: 'INVALID_PAGE' } })
    expect(useArena.getState().leaderboard).toEqual({ loading: false, error: 'INVALID_PAGE' })
    event({ type: 'LEADERBOARD_RESULT', status: 'ok', payload: { rows: [], count: 0, limit: 20, offset: 0, has_more: false } })
    expect(useArena.getState().leaderboard).toMatchObject({ loading: false, page: { count: 0 } })
  })

  it('accepts same-scheme Gateway URLs and rejects credentials or mixed content', () => {
    expect(socketUrl('wss://arena.example/ws', 'https:')).toBe('wss://arena.example/ws')
    expect(() => socketUrl('ws://user:pass@127.0.0.1/ws', 'http:')).toThrow()
    expect(() => socketUrl('ws://127.0.0.1/ws', 'https:')).toThrow()
  })
})
