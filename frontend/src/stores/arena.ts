import { create } from 'zustand'
import type { ClientRequest, EventOf, ServerMessage } from '../types/protocol'

export type ConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'
type Snapshot = EventOf<'MATCH_STATE'>
type Question = EventOf<'ROUND_STARTED'> | EventOf<'SELECTION_QUESTION'>
type Clock = { receivedAt: number; remainingMs: number; serverDeadlineMs?: number }
type Game = {
  id: number; round: number; generation: number; attempt: number; phase: string
  eligible: boolean; main?: number; question?: Question; snapshot?: Snapshot
  role?: 'MAIN' | 'SUB'; skipRemaining?: number
  clock?: Clock
  result?: EventOf<'ROUND_RESULT'>; scores?: EventOf<'SCORE_UPDATED'>['payload']['scores']
}
type QueryEvent = EventOf<'MATCH_HISTORY_RESULT'> | EventOf<'MATCH_DETAIL_RESULT'> | EventOf<'LEADERBOARD_RESULT'>
type Query = 'history' | 'detail' | 'leaderboard'
type QueryState = { loading: boolean; error?: string; page?: QueryEvent['payload'] }
const queries = { MATCH_HISTORY_RESULT: 'history', MATCH_DETAIL_RESULT: 'detail', LEADERBOARD_RESULT: 'leaderboard' } as const
const requests = { GET_MATCH_HISTORY: 'history', GET_MATCH_DETAIL: 'detail', GET_LEADERBOARD: 'leaderboard' } as const

function privateState() {
  return {
    auth: undefined as { userId: number; username: string; token: string } | undefined,
    lobby: undefined as EventOf<'LOBBY_UPDATED'> | undefined,
    countdown: undefined as { id: number; remaining: number } | undefined,
    game: undefined as Game | undefined,
    final: undefined as EventOf<'GAME_FINISHED'> | undefined,
    chat: [] as EventOf<'CHAT_EVENT'>[],
    requestError: undefined as string | undefined,
    resumeMatchId: undefined as number | undefined,
    pendingSnapshot: undefined as { event: Snapshot; receivedAt: number } | undefined,
    retiredMatch: 0,
    history: { loading: false } as QueryState,
    detail: { loading: false } as QueryState,
    leaderboard: { loading: false } as QueryState,
  }
}

function gameFromSnapshot(snapshot: Snapshot, receivedAt: number): Game {
  return { id: snapshot.match_id, phase: snapshot.phase, round: snapshot.round_id,
    generation: snapshot.main_generation, attempt: snapshot.selection_attempt,
    eligible: true, main: snapshot.main_user_id, snapshot,
    role: snapshot.main_user_id > 0 ? (snapshot.you.user_id === snapshot.main_user_id ? 'MAIN' : 'SUB') : undefined,
    clock: snapshot.deadline_ms ? { receivedAt, remainingMs: snapshot.remaining_ms,
      serverDeadlineMs: snapshot.deadline_ms } : undefined,
    skipRemaining: snapshot.you.skip_remaining, question: snapshot.question ?? undefined, result: snapshot.result ?? undefined }
}

type State = ReturnType<typeof privateState> & {
  connection: ConnectionStatus; transportError?: string; received: number; sent: number
  invalid: number; lastEvent?: string
}
export const useArena = create<State>(() => ({
  ...privateState(), connection: 'DISCONNECTED', received: 0, sent: 0, invalid: 0,
}))

export function clearRoute(preserveResume: boolean) {
  const current = useArena.getState()
  const resumeMatchId = preserveResume
    ? (current.game?.eligible ? current.game.id : current.resumeMatchId) : undefined
  useArena.setState({ ...privateState(), resumeMatchId })
}

export function outgoing(request: ClientRequest) {
  const key = request.type as keyof typeof requests
  const query: Query | undefined = requests[key]
  const patch: Partial<State> = { sent: useArena.getState().sent + 1, requestError: undefined }
  if (query) patch[query] = { ...useArena.getState()[query], loading: true, error: undefined }
  useArena.setState(patch)
}

export function applyEvent(event: ServerMessage) {
  useArena.setState(state => {
    const meta = { received: state.received + 1, lastEvent: event.type }
    const patch = reduce(state, event)
    return { ...patch, ...meta }
  })
}

function reduce(state: State, event: ServerMessage): Partial<State> {
  const game = state.game
  if ('status' in event && event.status === 'error') {
    const code = event.error?.code ?? event.error_code ?? 'UNKNOWN'
    if (event.type in queries) {
      const key = queries[event.type as keyof typeof queries]
      return { [key]: { ...state[key], loading: false, error: code } }
    }
    return { requestError: code, ...(event.type === 'RECONNECT_RESULT' ? { pendingSnapshot: undefined } : {}) }
  }
  if (event.type === 'ERROR') return { requestError: event.error?.code ?? event.payload?.code }
  if (event.type === 'LOGIN_RESULT') {
    const resumeMatchId = state.resumeMatchId
    return { ...privateState(), resumeMatchId,
      auth: { userId: event.payload.user_id, username: event.payload.username, token: event.session_id } }
  }
  if (event.type === 'LOGOUT_RESULT') return privateState()
  if (!state.auth) return {}
  switch (event.type) {
    case 'LEADERBOARD_RESULT':
    case 'MATCH_DETAIL_RESULT':
    case 'MATCH_HISTORY_RESULT':
      return { [queries[event.type]]: { loading: false, page: event.payload } }
    case 'LEAVE_LOBBY_RESULT':
      return { lobby: undefined, countdown: undefined, chat: [] }
    case 'JOIN_LOBBY_RESULT':
      return { final: undefined, chat: [] }
    case 'LOBBY_UPDATED':
      if (event.match_id <= state.retiredMatch || (state.lobby && event.match_id < state.lobby.match_id)) return {}
      if (game?.eligible && (event.match_id !== game.id || event.phase !== 'IN_GAME')) return {}
      return { lobby: event, countdown: event.phase === 'COUNTDOWN' && event.match_id === state.lobby?.match_id
        ? state.countdown : undefined }
    case 'COUNTDOWN_STARTED':
    case 'COUNTDOWN_TICK':
      if (state.lobby?.match_id !== event.match_id || state.lobby.phase !== 'COUNTDOWN' ||
        (state.countdown && (event.countdown_id < state.countdown.id ||
          (event.countdown_id === state.countdown.id && event.remaining_seconds > state.countdown.remaining)))) return {}
      return { countdown: { id: event.countdown_id, remaining: event.remaining_seconds } }
    case 'GAME_STARTED':
      if (event.match_id <= state.retiredMatch || (game && event.match_id <= game.id) ||
        state.lobby?.match_id !== event.match_id) return {}
      return { game: { id: event.match_id, phase: 'SELECTING_MAIN', round: 0, attempt: 0,
        generation: 0, eligible: true }, final: undefined, countdown: undefined, resumeMatchId: undefined }
    case 'MATCH_STATE':
      if (event.you.user_id !== state.auth.userId || event.match_id <= state.retiredMatch) return {}
      if (state.resumeMatchId === event.match_id && !game?.eligible)
        return { pendingSnapshot: { event, receivedAt: performance.now() } }
      if (!game?.eligible || game.id !== event.match_id || event.round_id < game.round ||
        event.main_generation < game.generation || event.selection_attempt < game.attempt ||
        (game.snapshot && event.server_now_ms < game.snapshot.server_now_ms)) return {}
      return { game: gameFromSnapshot(event, performance.now()) }
    case 'RECONNECT_RESULT':
      return state.pendingSnapshot && state.pendingSnapshot.event.match_id === state.resumeMatchId
        ? { game: gameFromSnapshot(state.pendingSnapshot.event, state.pendingSnapshot.receivedAt),
          pendingSnapshot: undefined, resumeMatchId: undefined } : {}
    case 'SELECTION_QUESTION':
      if (!game?.eligible || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.payload.selection_attempt <= game.attempt) return {}
      return { game: { ...game, attempt: event.payload.selection_attempt, question: event,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.timeout_seconds * 1000 } } }
    case 'ROLE_ASSIGNED':
      if (!game?.eligible || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.payload.selection_attempt !== game.attempt) return {}
      return { game: { ...game, phase: 'ANNOUNCING_MAIN', question: undefined, main: event.payload.main_user_id,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.announcement_seconds * 1000 },
        role: event.payload.players.find(player => player.user_id === state.auth?.userId)?.role,
        skipRemaining: event.payload.main_user_id === state.auth.userId ? event.payload.skip_remaining : 0 } }
    case 'SELECTION_RETRY':
      if (!game?.eligible || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.selection_attempt !== game.attempt) return {}
      return { game: { ...game, question: undefined, clock: undefined } }
    case 'SELECTION_STOPPED':
      if (!game || game.id !== event.match_id || event.selection_attempt < game.attempt) return {}
      return { game: { ...game, phase: 'TRANSITION', eligible: false, question: undefined, clock: undefined } }
    case 'ROUND_STARTED':
      if (!game?.eligible || game.id !== event.match_id || event.payload.round_id <= game.round ||
        event.payload.main_generation < game.generation) return {}
      return { game: { ...game, round: event.payload.round_id, generation: event.payload.main_generation,
        phase: 'ROUND_ACTIVE', question: event, snapshot: undefined, result: undefined, main: event.payload.main_user_id,
        role: event.payload.main_user_id === state.auth.userId ? 'MAIN' : 'SUB',
        clock: { receivedAt: performance.now(), remainingMs: 1000 * (event.payload.main_user_id === state.auth.userId
          ? event.payload.main_timeout_seconds : event.payload.sub_timeout_seconds) },
        skipRemaining: event.payload.main_user_id === state.auth.userId ? event.payload.skip_remaining : 0 } }
    case 'ROUND_RESULT': {
      if (!game?.eligible || game.id !== event.payload.match_id || event.round_id !== game.round ||
        event.payload.main_generation !== game.generation ||
        !['ROUND_ACTIVE', 'ROUND_EVALUATING'].includes(game.phase)) return {}
      const mine = event.payload.deltas.find(delta => delta.user_id === state.auth?.userId)
      return { game: { ...game, phase: 'ROUND_ANNOUNCING', result: event, question: undefined,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.announcement_seconds * 1000 },
        skipRemaining: mine?.skip_remaining ?? game.skipRemaining, snapshot: undefined } }
    }
    case 'SCORE_UPDATED':
      if (!game || game.id !== event.match_id || game.round !== event.payload.round_id) return {}
      return { game: { ...game, scores: event.payload.scores } }
    case 'MAIN_CHANGED':
      if (!game?.eligible || game.id !== event.match_id || game.round !== event.round_id ||
        event.main_generation <= game.generation) return {}
      return { game: { ...game, phase: 'ANNOUNCING_SUCCESSOR', main: event.main_user_id,
        generation: event.main_generation, role: event.main_user_id === state.auth.userId ? 'MAIN' : 'SUB',
        clock: { receivedAt: performance.now(), remainingMs: event.announcement_seconds * 1000 },
        skipRemaining: event.main_user_id === state.auth.userId ? event.skip_remaining : 0 } }
    case 'ROUND_ANNOUNCEMENT_ENDED':
    case 'MAIN_ANNOUNCEMENT_ENDED':
      if (!game || game.id !== event.match_id || game.round !== event.round_id ||
        (event.type === 'ROUND_ANNOUNCEMENT_ENDED' ? game.phase !== 'ROUND_ANNOUNCING' :
          game.phase !== 'ANNOUNCING_SUCCESSOR')) return {}
      return { game: { ...game, phase: 'TRANSITION', clock: undefined } }
    case 'PLAYER_ELIMINATED':
      if (!game || game.round !== event.round_id) return {}
      return { game: { ...game, eligible: false, question: undefined, clock: undefined }, resumeMatchId: undefined }
    case 'RETURN_HOME':
      return { lobby: undefined, countdown: undefined, game: undefined, resumeMatchId: undefined, chat: [],
        retiredMatch: Math.max(state.retiredMatch, game?.id ?? 0) }
    case 'GAME_FINISHED':
      if (!game || event.match_id !== game.id) return {}
      return { final: event, lobby: undefined, game: undefined, resumeMatchId: undefined,
        retiredMatch: Math.max(state.retiredMatch, event.match_id) }
    case 'CHAT_EVENT':
      if (event.match_id !== (event.scope === 'POSTGAME' ? state.final?.match_id :
        event.scope === 'LOBBY' ? state.lobby?.match_id : game?.id)) return {}
      return { chat: [...state.chat, event].slice(-100) }
    default:
      return {}
  }
}

export function canChat(state: State) {
  if (!state.auth || state.connection !== 'CONNECTED') return false
  if (state.game) return state.game.eligible && state.game.phase === 'ROUND_ANNOUNCING'
  return state.lobby?.phase === 'WAITING' || !!state.final
}
