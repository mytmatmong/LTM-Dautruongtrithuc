import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ArenaSocket, socketUrl } from './client'
import { applyEvent, clearRoute, useArena } from '../../stores/arena'
import { decodeMessage } from '../../types/protocol'

const token = 'sess_' + 'a'.repeat(32)
const login = { type: 'LOGIN_RESULT', status: 'ok', session_id: token, payload: { user_id: 5, username: 'Tester' } }
const roster = { type: 'LOBBY_UPDATED', match_id: 9, player_count: 1, phase: 'WAITING', host_user_id: 5,
  players: [{ user_id: 5, username: 'Tester', ready: false, is_host: true, player_number: 21 }] }
const question = { type: 'ROUND_STARTED', match_id: 9, payload: {
  round_id: 2, phase_id: 2, question_id: 10, content: 'Câu hỏi', options: { A: 'Một', B: 'Hai', C: 'Ba', D: 'Bốn' }, main_generation: 2,
  main_user_id: 5, sub_timeout_seconds: 15, main_timeout_seconds: 30, total_rounds: 1, cycle_round: 1, skip_remaining: 1,
} }
const snapshot = { type: 'MATCH_STATE', match_id: 9, round_id: 2, phase_id: 2,
  phase: 'ROUND_ACTIVE', main_generation: 2, main_user_id: 5, selection_attempt: 1,
  total_rounds: 1, cycle_round: 1, remaining_ms: 4500, server_now_ms: 1000, deadline_ms: 5500,
  you: { user_id: 5, player_number: 21, role: 1, score: 20, skip_remaining: 1, confirmed: true, skipped: false },
  players: [{ user_id: 5, username: 'Tester', player_number: 21, role: 1, score: 20, online: true }],
  question, result: null }
const roundResult = { type: 'ROUND_RESULT', round_id: 2, payload: { match_id: 9, question_id: 10, main_generation: 2,
  correct_choice: 'A', outcome: 'MAIN_CORRECT', main_timeout: false, sub_correct: 1, sub_wrong: 0,
  pool: 0, discarded: 0, announcement_seconds: 5, active_count: 2, total_rounds: 2, cycle_round: 1,
  pending_end: false, successor_skip_remaining: 0, new_main_id: 5, winner_user_id: -1,
  deltas: [{ user_id: 5, old_score: 20, score_delta: 10, new_score: 30, timeout: false, status: 1,
    role: 1, skip_remaining: 1, bring_home: null }] } }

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
    event(login)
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
    expect(service.send({ type: 'RECONNECT', match_id: 9 })).toBe(true)
    sockets[1]!.receive(JSON.stringify(snapshot))
    expect(useArena.getState().game).toBeUndefined()
    const receivedAt = useArena.getState().pendingSnapshot?.receivedAt
    sockets[1]!.receive(JSON.stringify({ type: 'RECONNECT_RESULT', status: 'ok' }))
    expect(useArena.getState().game).toMatchObject({ eligible: true, round: 2, snapshot: { deadline_ms: 5500 },
      clock: { receivedAt, remainingMs: 4500, serverDeadlineMs: 5500 } })
    expect(useArena.getState().game?.recoveredPlayers).toEqual(snapshot.players)
    const active = useArena.getState().game
    first.receive(JSON.stringify({ ...snapshot, you: { ...snapshot.you, score: 999 } }))
    expect(useArena.getState().game).toBe(active)
    event({ ...question, payload: { ...question.payload, round_id: 1, main_generation: 1 } })
    expect(useArena.getState().game?.round).toBe(2)
    event({ ...roundResult, payload: { ...roundResult.payload, outcome: 'MAIN_WRONG',
      deltas: [{ ...roundResult.payload.deltas[0], status: 2, skip_remaining: 0, bring_home: 0 }] } })
    event({ type: 'PLAYER_ELIMINATED', round_id: 2, bring_home: 0 })
    event(snapshot)
    expect(useArena.getState().game?.eligible).toBe(false)
  })

  it('does not offer another account the reconnect hint and ignores unmatched snapshots', () => {
    const { service, sockets } = setup()
    service.connect()
    const first = sockets[0]!
    first.open()
    event(login)
    event(roster)
    event({ type: 'GAME_STARTED', match_id: 9, player_count: 2, initial_score: 0 })
    first.ended(1006)
    expect(useArena.getState()).toMatchObject({ resumeMatchId: 9, resumeUserId: 5 })
    service.connect()
    const replacement = sockets[1]!
    replacement.open()
    event({ ...login, payload: { user_id: 6, username: 'Khác' } })
    expect(service.send({ type: 'RECONNECT', match_id: 9 })).toBe(false)
    replacement.receive(JSON.stringify(snapshot))
    replacement.receive(JSON.stringify({ type: 'RECONNECT_RESULT', status: 'ok' }))
    expect(useArena.getState()).toMatchObject({ resumeMatchId: undefined, game: undefined, pendingSnapshot: undefined })
  })

  it('accepts one official final per game and keeps the same login', () => {
    event(login)
    event(roster)
    event({ type: 'GAME_STARTED', match_id: 9, player_count: 2, initial_score: 0 })
    const finish = { type: 'GAME_FINISHED', match_id: 9, payload: { reason: 'MAIN_CORRECT_LAST_SUB',
      winner_user_id: 5, winner_username: 'Tester', total_rounds: 1, cycle_rounds: 1, main_generation: 1,
      final_scores: [{ user_id: 5, username: 'Tester', player_number: 21, score: 20, bring_home: 20, rank: 1, role: 1, status: 1 }] } }
    event(finish)
    const final = useArena.getState().final
    event({ ...finish, payload: { ...finish.payload, total_rounds: 99 } })
    expect(final?.payload.total_rounds).toBe(1)
    expect(useArena.getState()).toMatchObject({ game: undefined, auth: { userId: 5 } })
    expect(useArena.getState().final).toBe(final)
  })

  it('limits history and match detail to their active pages and section shapes', () => {
    const { service, sockets } = setup()
    service.connect()
    const socket = sockets[0]!
    socket.open()
    event(login)
    const history = (offset: number) => JSON.stringify({ type: 'MATCH_HISTORY_RESULT', status: 'ok',
      payload: { rows: [], count: 0, limit: 20, offset, has_more: false } })
    expect(service.send({ type: 'GET_MATCH_HISTORY', offset: 20 })).toBe(true)
    expect(service.send({ type: 'GET_MATCH_HISTORY', offset: 40 })).toBe(false)
    socket.receive(history(0))
    expect(useArena.getState().history.loading).toBe(true)
    socket.receive(history(20))
    socket.receive(history(0))
    expect(useArena.getState().history.page?.offset).toBe(20)
    expect(service.send({ type: 'GET_MATCH_DETAIL', match_id: 9, section: 'SUMMARY' })).toBe(true)
    const summary = (match_id: number) => JSON.stringify({ type: 'MATCH_DETAIL_RESULT', status: 'ok', payload: {
      offset: 0, limit: 20, rows: [{ match_id, started_at: null, ended_at: null, winner_user_id: null, reason: 'ALL_WRONG',
        total_rounds: 1, player_count: 2, cycle_rounds: 1, main_generation: 1 }], count: 1, has_more: false,
    } })
    socket.receive(summary(8))
    expect(useArena.getState().detail.loading).toBe(true)
    socket.receive(summary(9))
    expect(useArena.getState().detail.page?.rows[0]).toMatchObject({ match_id: 9 })
  })

  it('locks answer and skip together and ignores a late scoped ACK after publication', () => {
    const { service, sockets } = setup()
    service.connect()
    const socket = sockets[0]!
    socket.open()
    event(login)
    event(roster)
    event({ type: 'GAME_STARTED', match_id: 9, player_count: 2, initial_score: 0 })
    event(question)
    const scope = { match_id: 9, round_id: 2, phase_id: 2, question_id: 10 }
    expect(service.send({ type: 'ANSWER_SUBMIT', ...scope, choice: 'A' })).toBe(true)
    expect(service.send({ type: 'SKIP_REQUEST', ...scope })).toBe(false)
    event(roundResult)
    const newer = { ...question, payload: { ...question.payload, round_id: 3, phase_id: 3, question_id: 11, cycle_round: 2 } }
    event(newer)
    expect(service.send({ type: 'ANSWER_SUBMIT', ...scope, choice: 'B' })).toBe(false)
    socket.receive(JSON.stringify({ type: 'ANSWER_ACK', status: 'ok', payload: { round_id: 2, accepted: true, reception_sequence: 2 } }))
    expect(useArena.getState().game).toMatchObject({ round: 3, action: undefined, scores: [{ score: 30 }] })
    expect(service.send({ type: 'SKIP_REQUEST', match_id: 9, round_id: 3, phase_id: 3, question_id: 11 })).toBe(true)
    socket.receive(JSON.stringify({ type: 'SKIP_RESULT', status: 'ok', payload: { round_id: 2, accepted: true, skip_remaining: 0 } }))
    expect(useArena.getState().game?.action?.status).toBe('pending')
    socket.receive(JSON.stringify({ type: 'SKIP_RESULT', status: 'ok', payload: { round_id: 3, accepted: true, skip_remaining: 0 } }))
    expect(useArena.getState().game).toMatchObject({ skipRemaining: 1, action: { status: 'accepted' } })
    expect(service.send({ type: 'ANSWER_SUBMIT', match_id: 9, round_id: 3, phase_id: 3, question_id: 11, choice: 'A' })).toBe(false)
    service.disconnect()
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

  it('serializes leaderboard requests and only applies the requested offset on the wire', () => {
    const { service, sockets } = setup()
    service.connect()
    const current = sockets[0]!
    current.open()
    current.receive(JSON.stringify(login))
    const page = (offset: number) => JSON.stringify({ type: 'LEADERBOARD_RESULT', status: 'ok',
      payload: { rows: [], count: 0, limit: 20, offset, has_more: false } })
    expect(service.send({ type: 'GET_LEADERBOARD', offset: 20 })).toBe(true)
    expect(service.send({ type: 'GET_LEADERBOARD', offset: 40 })).toBe(false)
    current.receive(page(0))
    expect(useArena.getState().leaderboard).toEqual({ loading: true, error: undefined })
    current.receive(page(20))
    current.receive(page(0))
    expect(useArena.getState().leaderboard).toMatchObject({ loading: false, page: { offset: 20 } })
    expect(current.sent).toHaveLength(1)
  })

  it('times out a guarded request and discards a response from the retired socket', () => {
    vi.useFakeTimers()
    try {
      const { service, sockets } = setup()
      service.connect()
      const current = sockets[0]!
      current.open()
      expect(service.send({ type: 'LOGIN', username: 'Tester', password: 'fixture' })).toBe(true)
      expect(service.send({ type: 'REGISTER', username: 'Tester', password: 'fixture' })).toBe(false)
      vi.advanceTimersByTime(8_000)
      expect(useArena.getState().connection).toBe('ERROR')
      expect(useArena.getState().transportError).toContain('hết thời gian chờ')
      current.receive(JSON.stringify(login))
      expect(useArena.getState().auth).toBeUndefined()
      expect(sockets).toHaveLength(1)
      expect(current.sent).toHaveLength(1)
    } finally { vi.useRealTimers() }
  })

  it('accepts same-scheme Gateway URLs and rejects credentials or mixed content', () => {
    expect(socketUrl('wss://arena.example/ws', 'https:')).toBe('wss://arena.example/ws')
    expect(() => socketUrl('ws://user:pass@127.0.0.1/ws', 'http:')).toThrow()
    expect(() => socketUrl('ws://127.0.0.1/ws', 'https:')).toThrow()
  })
})
