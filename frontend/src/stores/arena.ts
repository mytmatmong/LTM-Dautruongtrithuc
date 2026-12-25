import { create } from 'zustand'
import { lobbyReplies, type LobbyAction } from '../features/lobby'
import { isGameplayReply, isGameplayRequest, type GameplayAction, type GameplayRequest } from '../features/gameplay'
import { readScope, type ReadScope } from '../features/matchArchive'
import type { ClientRequest, EventOf, ServerMessage } from '../types/protocol'

export type ConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'
type Snapshot = EventOf<'MATCH_STATE'>
type Question = EventOf<'ROUND_STARTED'> | EventOf<'SELECTION_QUESTION'>
type Clock = { receivedAt: number; remainingMs: number; serverDeadlineMs?: number }
type Game = {
  id: number; round: number; generation: number; attempt: number; phase: string
  eligible: boolean; main?: number; question?: Question; roundQuestion?: EventOf<'ROUND_STARTED'>; snapshot?: Snapshot
  role?: 'MAIN' | 'SUB'; skipRemaining?: number
  clock?: Clock; action?: GameplayAction; initialCount?: number; initialScore?: number
  recovered?: boolean; recoveredPlayers?: Snapshot['players']
  activeCount?: number; completed?: number; cycle?: number; elimination?: number; noWinner?: boolean; fault?: string
  eliminatedThisRound?: number[]
  result?: EventOf<'ROUND_RESULT'>;
  scores?: Pick<EventOf<'SCORE_UPDATED'>['payload']['scores'][number], 'user_id' | 'score' | 'status' | 'role'>[]
}
type Departure = { id: number; bringHome?: number; noWinner?: boolean; fault?: string }
type QueryEvent = EventOf<'MATCH_HISTORY_RESULT'> | EventOf<'MATCH_DETAIL_RESULT'> | EventOf<'LEADERBOARD_RESULT'>
type Query = 'history' | 'detail' | 'leaderboard'
type QueryState = { loading: boolean; error?: string; page?: QueryEvent['payload']; scope?: ReadScope }
const queries = { MATCH_HISTORY_RESULT: 'history', MATCH_DETAIL_RESULT: 'detail', LEADERBOARD_RESULT: 'leaderboard' } as const
const requests = { GET_MATCH_HISTORY: 'history', GET_MATCH_DETAIL: 'detail', GET_LEADERBOARD: 'leaderboard' } as const

function privateState() {
  return {
    auth: undefined as { userId: number; username: string; token: string } | undefined,
    lobby: undefined as EventOf<'LOBBY_UPDATED'> | undefined,
    countdown: undefined as { id: number; remaining: number } | undefined,
    lastCountdown: undefined as { id: number; matchId: number } | undefined,
    leftLobby: undefined as number | undefined,
    joinedMatch: undefined as number | undefined,
    lobbyNotice: undefined as string | undefined,
    lobbyError: undefined as string | undefined,
    lobbyPending: undefined as { action: LobbyAction; ack: boolean; ready?: boolean; matchId?: number } | undefined,
    chatPending: false,
    chatError: undefined as string | undefined,
    game: undefined as Game | undefined,
    departure: undefined as Departure | undefined,
    final: undefined as EventOf<'GAME_FINISHED'> | undefined,
    chat: [] as EventOf<'CHAT_EVENT'>[],
    requestError: undefined as string | undefined,
    resumeMatchId: undefined as number | undefined,
    resumeUserId: undefined as number | undefined,
    recovery: { pending: false } as { pending: boolean; error?: string },
    pendingSnapshot: undefined as { event: Snapshot; receivedAt: number } | undefined,
    retiredMatch: 0,
    history: { loading: false } as QueryState,
    detail: { loading: false } as QueryState,
    leaderboard: { loading: false } as QueryState,
    leaderboardOffset: 0,
  }
}

function gameFromSnapshot(snapshot: Snapshot, receivedAt: number, previous?: Game): Game {
  const sameRound = previous?.round === snapshot.round_id && previous?.generation === snapshot.main_generation
  return { ...previous, id: snapshot.match_id, phase: snapshot.phase, round: snapshot.round_id,
    generation: snapshot.main_generation, attempt: snapshot.selection_attempt,
    eligible: true, main: snapshot.main_user_id, snapshot,
    role: snapshot.you.role === 1 ? 'MAIN' : snapshot.you.role === 2 ? 'SUB' : undefined,
    clock: snapshot.deadline_ms ? { receivedAt, remainingMs: snapshot.remaining_ms,
      serverDeadlineMs: snapshot.deadline_ms } : undefined,
    skipRemaining: snapshot.you.role === 1 ? snapshot.you.skip_remaining : snapshot.question?.type === 'ROUND_STARTED'
      ? snapshot.question.payload.skip_remaining : previous?.skipRemaining,
    question: snapshot.question ?? undefined, result: snapshot.result ?? undefined, recoveredPlayers: snapshot.players,
    scores: snapshot.players.map(player => ({ user_id: player.user_id, score: player.score, role: player.role, status: 1 })),
    action: sameRound && previous?.attempt === snapshot.selection_attempt ? previous.action : undefined,
    roundQuestion: snapshot.question?.type === 'ROUND_STARTED' ? snapshot.question : sameRound ? previous?.roundQuestion : undefined,
    activeCount: snapshot.players.length, completed: snapshot.total_rounds, cycle: snapshot.cycle_round }
}

type State = ReturnType<typeof privateState> & {
  connection: ConnectionStatus; transportError?: string; received: number; sent: number
  invalid: number; lastEvent?: string; sessionNotice?: string
}
export const useArena = create<State>(() => ({
  ...privateState(), connection: 'DISCONNECTED', received: 0, sent: 0, invalid: 0,
}))

export function canSendGameplay(state: State, request: GameplayRequest) {
  const game = state.game
  const question = game?.question
  if (!state.auth || state.connection !== 'CONNECTED' || !game?.eligible || !question || !game.clock ||
    game.fault || game.snapshot?.you.confirmed || game.snapshot?.you.skipped ||
    (game.action && (game.action.status !== 'rejected' || game.action.code !== 'INVALID_CHOICE')) ||
    game.id !== request.match_id || question.payload.question_id !== request.question_id ||
    performance.now() - game.clock.receivedAt >= game.clock.remainingMs) return false
  if (request.type === 'SELECTION_ANSWER') return game.phase === 'SELECTING_MAIN' &&
    question.type === 'SELECTION_QUESTION' && game.attempt === request.selection_attempt
  return game.phase === 'ROUND_ACTIVE' && question.type === 'ROUND_STARTED' &&
    game.round === request.round_id && question.payload.phase_id === request.phase_id &&
    (request.type !== 'SKIP_REQUEST' || (game.role === 'MAIN' && !!game.skipRemaining))
}

export function clearRoute(preserveResume: boolean) {
  const current = useArena.getState()
  const canResume = current.game?.eligible && current.game.elimination === undefined && !current.game.fault
  const resumeMatchId = preserveResume
    ? (canResume ? current.game?.id : current.resumeMatchId) : undefined
  const resumeUserId = resumeMatchId ? (canResume ? current.auth?.userId : current.resumeUserId) : undefined
  useArena.setState({ ...privateState(), resumeMatchId, resumeUserId })
}

export function outgoing(request: ClientRequest) {
  const key = request.type as keyof typeof requests
  const query: Query | undefined = requests[key]
  const patch: Partial<State> = { sent: useArena.getState().sent + 1, requestError: undefined }
  if (query) patch[query] = { ...useArena.getState()[query],
    ...(query === 'leaderboard' ? {} : { scope: readScope(request) }), loading: true, error: undefined }
  if (request.type === 'RECONNECT') Object.assign(patch, { recovery: { pending: true }, pendingSnapshot: undefined })
  if (request.type === 'GET_LEADERBOARD') patch.leaderboardOffset = request.offset ?? 0
  if (Object.hasOwn(lobbyReplies, request.type)) {
    patch.lobbyPending = { action: request.type as LobbyAction, ack: false,
      matchId: request.type === 'JOIN_LOBBY' ? undefined : useArena.getState().lobby?.match_id,
      ready: request.type === 'SET_READY' ? request.ready : undefined }
    patch.lobbyError = undefined
  }
  if (request.type === 'CHAT_SEND') Object.assign(patch, { chatPending: true, chatError: undefined })
  const game = useArena.getState().game
  if (game && isGameplayRequest(request)) patch.game = { ...game, action: { request, status: 'pending' } }
  useArena.setState(patch)
}

export function applyEvent(event: ServerMessage, acknowledged?: GameplayRequest) {
  useArena.setState(state => {
    const meta = { received: state.received + 1, lastEvent: event.type }
    const patch = reduce(state, event, acknowledged)
    const next = { ...state, ...patch }
    const pending = next.lobbyPending
    if (pending?.ack && next.lobby && next.lobby.match_id === pending.matchId) {
      const mine = next.lobby.players.find(row => row.user_id === next.auth?.userId)
      if (mine && (pending.action === 'JOIN_LOBBY' ||
        (pending.action === 'SET_READY' && mine.ready === pending.ready) ||
        (pending.action === 'START_GAME' && next.lobby.phase !== 'WAITING'))) patch.lobbyPending = undefined
    }
    return { ...patch, ...meta }
  })
}

function reduce(state: State, event: ServerMessage, acknowledged?: GameplayRequest): Partial<State> {
  const game = state.game
  if (isGameplayReply(event)) {
    if (!acknowledged || !game?.action || game.action.request !== acknowledged || game.action.status !== 'pending' ||
      !game.eligible || !['SELECTING_MAIN', 'ROUND_ACTIVE'].includes(game.phase)) return {}
    return { game: { ...game, action: { request: acknowledged, status: event.status === 'ok' ? 'accepted' : 'rejected',
      code: event.status === 'error' ? event.error?.code ?? event.error_code : undefined } } }
  }
  if ('status' in event && event.status === 'error') {
    const code = event.error?.code ?? event.error_code ?? 'UNKNOWN'
    if (state.auth && code === 'UNAUTHORIZED' && ['LOGOUT_RESULT', 'LEADERBOARD_RESULT', 'MATCH_HISTORY_RESULT',
      'MATCH_DETAIL_RESULT', 'JOIN_LOBBY_RESULT', 'GET_LOBBY_RESULT', 'LEAVE_LOBBY_RESULT',
      'SET_READY_RESULT', 'CHAT_RESULT', 'RECONNECT_RESULT'].includes(event.type))
      return { ...privateState(), ...(event.type === 'RECONNECT_RESULT' ?
        { resumeMatchId: state.resumeMatchId, resumeUserId: state.resumeUserId } : {}),
      sessionNotice: 'Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.' }
    if (event.type in queries) {
      const key = queries[event.type as keyof typeof queries]
      return { [key]: { ...state[key], loading: false, error: code } }
    }
    if (event.type === 'CHAT_RESULT') return { requestError: code, chatPending: false, chatError: code }
    if (state.lobbyPending && event.type === lobbyReplies[state.lobbyPending.action])
      return { requestError: code, lobbyPending: undefined, lobbyError: code }
    if (event.type === 'RECONNECT_RESULT')
      return { requestError: code, recovery: { pending: false, error: code }, pendingSnapshot: undefined }
    return { requestError: code }
  }
  if (event.type === 'ERROR') {
    const code = event.error?.code ?? event.payload?.code
    if (game && (code === 'ROUND_FINALIZATION_FAILED' || code === 'MATCH_FINALIZATION_FAILED'))
      return { game: { ...game, fault: code, clock: undefined, question: undefined, action: undefined } }
    return { requestError: code }
  }
  if (event.type === 'LOGIN_RESULT') {
    const sameAccount = state.resumeUserId === event.payload.user_id
    return { ...privateState(), resumeMatchId: sameAccount ? state.resumeMatchId : undefined,
      resumeUserId: sameAccount ? state.resumeUserId : undefined,
      sessionNotice: undefined,
      auth: { userId: event.payload.user_id, username: event.payload.username, token: event.session_id } }
  }
  if (event.type === 'LOGOUT_RESULT') return { ...privateState(), sessionNotice: undefined }
  if (!state.auth) return {}
  switch (event.type) {
    case 'LEADERBOARD_RESULT':
    case 'MATCH_DETAIL_RESULT':
    case 'MATCH_HISTORY_RESULT':
      return { [queries[event.type]]: { ...state[queries[event.type]], loading: false, error: undefined, page: event.payload } }
    case 'LEAVE_LOBBY_RESULT':
      return { requestError: undefined, lobby: undefined, countdown: undefined, chat: [], lobbyPending: undefined,
        lobbyNotice: undefined, lobbyError: undefined, chatPending: false, chatError: undefined,
        leftLobby: state.lobby?.match_id, joinedMatch: undefined }
    case 'JOIN_LOBBY_RESULT':
      return { final: undefined, departure: undefined, chat: [], joinedMatch: event.payload.match_id, leftLobby: undefined, lobbyNotice: undefined,
        resumeMatchId: undefined, resumeUserId: undefined, recovery: { pending: false },
        lobbyPending: state.lobbyPending?.action === 'JOIN_LOBBY'
          ? { ...state.lobbyPending, ack: true, matchId: event.payload.match_id } : state.lobbyPending }
    case 'SET_READY_RESULT':
    case 'START_GAME_RESULT':
      return state.lobbyPending && event.type === lobbyReplies[state.lobbyPending.action]
        ? { lobbyPending: { ...state.lobbyPending, ack: true } } : {}
    case 'GET_LOBBY_RESULT':
      return state.lobbyPending?.action === 'GET_LOBBY' ? { lobbyPending: undefined } : {}
    case 'CHAT_RESULT':
      return { chatPending: false, chatError: undefined }
    case 'LOBBY_UPDATED': {
      if (event.match_id <= state.retiredMatch || (state.lobby && event.match_id < state.lobby.match_id)) return {}
      if (event.match_id === state.leftLobby || (state.joinedMatch !== undefined && event.match_id !== state.joinedMatch) ||
        !event.players.some(player => player.user_id === state.auth?.userId)) return {}
      if (game?.eligible && (event.match_id !== game.id || event.phase !== 'IN_GAME')) return {}
      const sameLobby = state.lobby?.match_id === event.match_id
      const prevMine = sameLobby ? state.lobby?.players.find(p => p.user_id === state.auth?.userId) : undefined
      const mineNow = event.players.find(p => p.user_id === state.auth?.userId)
      const wasHost = !!prevMine?.is_host || (sameLobby && state.lobby?.host_user_id === state.auth.userId)
      const isHostNow = !!mineNow?.is_host || event.host_user_id === state.auth.userId
      let nextNotice = event.phase !== 'WAITING' ? undefined : state.lobbyNotice
      if (event.phase === 'WAITING' && state.lobby?.phase === 'COUNTDOWN') {
        nextNotice = 'Máy chủ đã hủy đếm ngược. Hãy kiểm tra danh sách và trạng thái sẵn sàng.'
      } else if (sameLobby && !wasHost && isHostNow) {
        nextNotice = 'Bạn đã được dồn lên vị trí số 01 và trở thành chủ phòng! Bạn có quyền bắt đầu trận đấu.'
      } else if (prevMine && mineNow && mineNow.player_number < prevMine.player_number) {
        nextNotice = `Vị trí hàng chờ của bạn đã dồn lên số ${String(mineNow.player_number).padStart(2, '0')}.`
      }
      return { lobby: event, countdown: event.phase === 'COUNTDOWN' && sameLobby
        ? state.countdown : undefined,
      lobbyNotice: nextNotice }
    }
    case 'COUNTDOWN_STARTED':
    case 'COUNTDOWN_TICK':
      if (state.lobby?.match_id !== event.match_id || state.lobby.phase !== 'COUNTDOWN') return {}
      if (event.type === 'COUNTDOWN_STARTED' && state.lastCountdown?.matchId === event.match_id &&
        event.countdown_id <= state.lastCountdown.id) return {}
      if (event.type === 'COUNTDOWN_TICK' && (!state.countdown || event.countdown_id !== state.countdown.id ||
        event.remaining_seconds > state.countdown.remaining)) return {}
      return { countdown: { id: event.countdown_id, remaining: event.remaining_seconds },
        lastCountdown: { id: event.countdown_id, matchId: event.match_id } }
    case 'GAME_STARTED':
      if (event.match_id <= state.retiredMatch || (game && event.match_id <= game.id) ||
        state.lobby?.match_id !== event.match_id) return {}
      return { game: { id: event.match_id, phase: 'SELECTING_MAIN', round: 0, attempt: 0,
        generation: 0, eligible: true, initialCount: event.player_count, activeCount: event.player_count,
        initialScore: event.initial_score }, final: undefined, departure: undefined,
      countdown: undefined, lobbyNotice: undefined, resumeMatchId: undefined, resumeUserId: undefined }
    case 'MATCH_STATE':
      if (event.you.user_id !== state.auth.userId || event.match_id <= state.retiredMatch) return {}
      if (event.question && (event.question.match_id !== event.match_id ||
        (event.question.type === 'ROUND_STARTED' ? event.question.payload.round_id !== event.round_id ||
          event.question.payload.phase_id !== event.phase_id || event.question.payload.main_generation !== event.main_generation :
          event.question.payload.selection_attempt !== event.selection_attempt))) return {}
      if (event.result && (event.result.payload.match_id !== event.match_id || event.result.round_id !== event.round_id ||
        event.result.payload.main_generation !== event.main_generation)) return {}
      if (state.recovery.pending && state.resumeMatchId === event.match_id && state.resumeUserId === event.you.user_id &&
        event.phase !== 'WAITING' && event.phase !== 'COUNTDOWN' && !game)
        return { pendingSnapshot: { event, receivedAt: performance.now() } }
      if (!game?.eligible || game.id !== event.match_id || event.round_id < game.round ||
        event.main_generation < game.generation || event.selection_attempt < game.attempt ||
        (game.snapshot && event.server_now_ms < game.snapshot.server_now_ms)) return {}
      return { game: gameFromSnapshot(event, performance.now(), game) }
    case 'RECONNECT_RESULT':
      if (!state.recovery.pending) return {}
      return state.pendingSnapshot && state.pendingSnapshot.event.match_id === state.resumeMatchId
        ? { game: { ...gameFromSnapshot(state.pendingSnapshot.event, state.pendingSnapshot.receivedAt), recovered: true },
          pendingSnapshot: undefined, resumeMatchId: undefined, resumeUserId: undefined, recovery: { pending: false } }
        : { recovery: { pending: false, error: 'SNAPSHOT_UNAVAILABLE' } }
    case 'SELECTION_QUESTION':
      if (!game?.eligible || game.fault || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.payload.selection_attempt <= game.attempt) return {}
      return { game: { ...game, attempt: event.payload.selection_attempt, question: event, action: undefined, snapshot: undefined,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.timeout_seconds * 1000 } } }
    case 'ROLE_ASSIGNED':
      if (!game?.eligible || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.payload.selection_attempt !== game.attempt || event.payload.question_id !== game.question?.payload.question_id) return {}
      return { game: { ...game, phase: 'ANNOUNCING_MAIN', question: undefined, action: undefined, snapshot: undefined, main: event.payload.main_user_id,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.announcement_seconds * 1000 },
        role: event.payload.players.find(player => player.user_id === state.auth?.userId)?.role,
        scores: event.payload.players.map(player => ({ user_id: player.user_id, score: player.score_units,
          role: player.role === 'MAIN' ? 1 : 2, status: 1 })),
        activeCount: event.payload.player_count, skipRemaining: event.payload.skip_remaining } }
    case 'SELECTION_RETRY':
      if (!game?.eligible || game.id !== event.match_id || game.phase !== 'SELECTING_MAIN' ||
        event.selection_attempt !== game.attempt) return {}
      return { game: { ...game, question: undefined, action: undefined, clock: undefined } }
    case 'SELECTION_STOPPED':
      if (!game || game.id !== event.match_id || event.selection_attempt < game.attempt) return {}
      return { game: { ...game, phase: 'TRANSITION', question: undefined, action: undefined, clock: undefined,
        fault: event.reason === 'QUESTION_BANK_EXHAUSTED' ? undefined : event.reason } }
    case 'ROUND_STARTED':
      if (!game?.eligible || game.fault || game.id !== event.match_id || event.payload.round_id <= game.round ||
        event.payload.main_generation < game.generation) return {}
      return { game: { ...game, round: event.payload.round_id, generation: event.payload.main_generation,
        phase: 'ROUND_ACTIVE', question: event, roundQuestion: event, action: undefined,
        snapshot: undefined, result: undefined, eliminatedThisRound: undefined, main: event.payload.main_user_id,
        completed: event.payload.total_rounds, cycle: event.payload.cycle_round,
        role: event.payload.main_user_id === state.auth.userId ? 'MAIN' : 'SUB',
        clock: { receivedAt: performance.now(), remainingMs: 1000 * (event.payload.main_user_id === state.auth.userId
          ? event.payload.main_timeout_seconds : event.payload.sub_timeout_seconds) },
        skipRemaining: event.payload.skip_remaining } }
    case 'ROUND_RESULT': {
      if (!game?.eligible || game.id !== event.payload.match_id || event.round_id !== game.round ||
        event.payload.main_generation !== game.generation ||
        (game.roundQuestion && event.payload.question_id !== game.roundQuestion.payload.question_id) ||
        !['ROUND_ACTIVE', 'ROUND_EVALUATING'].includes(game.phase)) return {}
      const mine = event.payload.deltas.find(delta => delta.user_id === state.auth?.userId)
      const alreadyEliminated = new Set(game.scores?.filter(row => row.status === 2).map(row => row.user_id))
      return { game: { ...game, phase: 'ROUND_ANNOUNCING', result: event, question: undefined,
        clock: { receivedAt: performance.now(), remainingMs: event.payload.announcement_seconds * 1000 },
        completed: event.payload.total_rounds, cycle: event.payload.cycle_round, activeCount: event.payload.active_count,
        eliminatedThisRound: event.payload.deltas.filter(row => row.status === 2 && !alreadyEliminated.has(row.user_id))
          .map(row => row.user_id),
        scores: event.payload.deltas.map(delta => ({ user_id: delta.user_id, score: delta.new_score,
          status: delta.status, role: delta.role })),
        skipRemaining: event.payload.deltas.find(delta => delta.user_id === game.main)?.skip_remaining ?? game.skipRemaining,
        elimination: mine?.bring_home ?? undefined, snapshot: undefined } }
    }
    case 'SCORE_UPDATED':
      if (!game?.result || game.phase !== 'ROUND_ANNOUNCING' || game.id !== event.match_id || game.round !== event.payload.round_id) return {}
      return { game: { ...game, scores: event.payload.scores } }
    case 'MAIN_CHANGED':
      if (!game?.eligible || game.id !== event.match_id || game.round !== event.round_id ||
        event.main_generation <= game.generation) return {}
      return { game: { ...game, phase: 'ANNOUNCING_SUCCESSOR', main: event.main_user_id,
        generation: event.main_generation, role: event.main_user_id === state.auth.userId ? 'MAIN' : 'SUB',
        cycle: 0, result: undefined, roundQuestion: undefined, action: undefined, snapshot: undefined,
        scores: game.scores?.map(row => row.user_id === event.main_user_id ? { ...row, score: event.score, role: 1 } : row),
        clock: { receivedAt: performance.now(), remainingMs: event.announcement_seconds * 1000 },
        skipRemaining: event.skip_remaining } }
    case 'ROUND_ANNOUNCEMENT_ENDED':
    case 'MAIN_ANNOUNCEMENT_ENDED':
      if (!game || game.id !== event.match_id || game.round !== event.round_id ||
        (event.type === 'ROUND_ANNOUNCEMENT_ENDED' ? game.phase !== 'ROUND_ANNOUNCING' :
          game.phase !== 'ANNOUNCING_SUCCESSOR')) return {}
      return { game: { ...game, phase: 'TRANSITION', clock: undefined, result: undefined,
        roundQuestion: undefined, action: undefined, snapshot: undefined } }
    case 'PLAYER_ELIMINATED':
      if (!game?.result || game.round !== event.round_id || game.elimination === undefined) return {}
      return { game: { ...game, eligible: false, question: undefined, elimination: event.bring_home }, resumeMatchId: undefined }
    case 'MATCH_ENDED_NO_WINNER':
      return game?.elimination !== undefined ? { game: { ...game, noWinner: true } } : {}
    case 'RETURN_HOME':
      if (!game || game.elimination === undefined || event.reason !== 'ELIMINATED') return {}
      return { lobby: undefined, countdown: undefined, game: undefined, resumeMatchId: undefined, chat: [], joinedMatch: undefined,
        resumeUserId: undefined, history: { loading: false }, detail: { loading: false },
        departure: { id: game.id, bringHome: game.elimination, noWinner: game.noWinner, fault: game.fault },
        retiredMatch: Math.max(state.retiredMatch, game.id) }
    case 'GAME_FINISHED':
      if (!game?.eligible || game.fault || game.elimination !== undefined || event.match_id !== game.id) return {}
      return { final: event, lobby: undefined, game: undefined, resumeMatchId: undefined, joinedMatch: undefined,
        resumeUserId: undefined, history: { loading: false }, detail: { loading: false }, leaderboard: { loading: false },
        chat: [], retiredMatch: Math.max(state.retiredMatch, event.match_id) }
    case 'CHAT_EVENT':
      if (event.match_id !== (event.scope === 'POSTGAME' ? state.final?.match_id :
        event.scope === 'LOBBY' ? state.lobby?.match_id : game?.id)) return {}
      if (event.scope === 'LOBBY' && state.lobby?.phase !== 'WAITING') return {}
      if (event.scope === 'ROUND_RESULT' && (!game?.eligible || game.elimination !== undefined ||
        game.phase !== 'ROUND_ANNOUNCING')) return {}
      return { chat: [...state.chat, event].slice(-100) }
    default:
      return {}
  }
}

export function canChat(state: State) {
  if (!state.auth || state.connection !== 'CONNECTED') return false
  if (state.game) return state.game.eligible && state.game.elimination === undefined &&
    !state.game.fault && state.game.phase === 'ROUND_ANNOUNCING'
  return state.lobby?.phase === 'WAITING' || !!state.final
}
