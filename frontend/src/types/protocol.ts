import { parse } from 'lossless-json'
import { z } from 'zod'

const integer = z.number().int()
const id = integer.positive()
const count = integer.nonnegative()
const user = z.object({ user_id: id, username: z.string() })
const options = z.record(z.enum(['A', 'B', 'C', 'D']), z.string())
const question = z.object({ question_id: id, content: z.string(), options })
const selection = z.object({ type: z.literal('SELECTION_QUESTION'), match_id: id,
  payload: question.extend({ selection_attempt: id, timeout_seconds: count }) })
const round = z.object({ type: z.literal('ROUND_STARTED'), match_id: id,
  payload: question.extend({ round_id: id, phase_id: id, main_generation: id, main_user_id: id,
    sub_timeout_seconds: count, main_timeout_seconds: count, total_rounds: count, cycle_round: count,
    skip_remaining: count }) })
const result = z.object({ type: z.literal('ROUND_RESULT'), round_id: id,
  payload: z.object({ match_id: id, main_generation: id, question_id: id,
    outcome: z.enum(['MAIN_CORRECT', 'MAIN_WRONG', 'MAIN_SKIPPED']),
    correct_choice: z.string(), main_timeout: z.boolean(), sub_correct: count, sub_wrong: count,
    pool: count, discarded: count, announcement_seconds: count, active_count: count, total_rounds: count, cycle_round: count,
    pending_end: z.boolean(), successor_skip_remaining: count, new_main_id: integer,
    winner_user_id: integer, deltas: z.array(z.object({ user_id: id, old_score: integer,
      score_delta: integer, new_score: integer, timeout: z.boolean(), status: integer,
      role: integer, skip_remaining: count, bring_home: integer.nullable() })) }) })
const scored = z.object({ user_id: id, score: integer })
const match = z.object({ match_id: id })
const scopedRound = match.extend({ round_id: id })
const lobbyPlayer = user.extend({ ready: z.boolean(), is_host: z.boolean(), player_number: id.max(100) })
const finalScore = user.extend({ player_number: id, score: integer, bring_home: integer, rank: id,
  role: integer, status: integer })
const decisionError = z.object({ code: z.string(), message: z.string().optional() })
const fieldsOk = { status: z.literal('ok') }
const ok = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ type: z.literal(type), ...fieldsOk, payload })
const replyTypes = ['REGISTER_RESULT', 'LOGIN_RESULT', 'LOGOUT_RESULT', 'JOIN_LOBBY_RESULT',
  'LEAVE_LOBBY_RESULT', 'GET_LOBBY_RESULT', 'SET_READY_RESULT', 'START_GAME_RESULT',
  'SELECTION_ANSWER_RESULT', 'ANSWER_ACK', 'SKIP_RESULT', 'CHAT_RESULT', 'RECONNECT_RESULT',
  'GET_MATCH_STATE_RESULT', 'MATCH_HISTORY_RESULT', 'MATCH_DETAIL_RESULT', 'LEADERBOARD_RESULT'] as const
const errorReply = z.object({ type: z.enum(replyTypes), status: z.literal('error'),
  error: decisionError.optional(), error_code: z.string().optional() })
  .refine(data => data.error !== undefined || data.error_code !== undefined)
const ack = z.object({ type: z.enum(['LOGOUT_RESULT', 'LEAVE_LOBBY_RESULT',
  'GET_LOBBY_RESULT', 'SET_READY_RESULT', 'CHAT_RESULT', 'RECONNECT_RESULT', 'GET_MATCH_STATE_RESULT']),
  ...fieldsOk })
const page = <R extends z.ZodType>(row: R) => z.object({ rows: z.array(row), count,
  limit: id, offset: count, has_more: z.boolean() }).refine(value => value.count === value.rows.length)
const summary = match.extend({ started_at: z.string().nullable(), ended_at: z.string().nullable(),
  winner_user_id: id.nullable(), reason: z.string(), total_rounds: count, player_count: count })
const placement = z.object({ role: integer, status: integer, score: integer, bring_home: integer,
  rank: id.nullable() })
const historyRow = summary.extend(placement.shape)
const detailSummary = summary.extend({ cycle_rounds: count, main_generation: count })
const detailPlayer = placement.extend({ user_id: id, display_name: z.string(), player_number: id })
const detailRound = z.object({ round_id: id, main_user_id: id, outcome: z.string().nullable(),
    main_generation: count.nullable(), next_main_id: integer.nullable(), old_score: integer.nullable(),
    new_score: integer.nullable(), score_delta: integer.nullable(), timed_out: integer.nullable(),
    skip_remaining: integer.nullable(), player_status: integer.nullable(), my_answer_correct: integer.nullable() })
const detailRow = z.union([detailSummary, detailPlayer, detailRound])
export type HistoryRow = z.infer<typeof historyRow>
export type DetailSummary = z.infer<typeof detailSummary>
export type DetailPlayer = z.infer<typeof detailPlayer>
export type DetailRound = z.infer<typeof detailRound>

export const messageSchema = z.union([
  errorReply, ack, ok('REGISTER_RESULT', user),
  ok('LOGIN_RESULT', user).extend({ session_id: z.string().regex(/^sess_[0-9a-f]{32}$/) }),
  ok('JOIN_LOBBY_RESULT', match.extend({ player_count: id.max(100) })),
  ok('START_GAME_RESULT', z.object({ phase: z.literal('COUNTDOWN') })),
  ok('SELECTION_ANSWER_RESULT', match.extend({ question_id: id, selection_attempt: id, reception_sequence: id })),
  ok('ANSWER_ACK', z.object({ round_id: id, accepted: z.literal(true), reception_sequence: id })),
  ok('SKIP_RESULT', z.object({ round_id: id, accepted: z.literal(true), skip_remaining: count })),
  match.extend({ type: z.literal('LOBBY_UPDATED'), player_count: count,
    phase: z.enum(['WAITING', 'COUNTDOWN', 'IN_GAME']), host_user_id: count, players: z.array(lobbyPlayer).max(100) })
    .refine(value => value.players.length === value.player_count &&
      new Set(value.players.map(player => player.user_id)).size === value.player_count &&
      new Set(value.players.map(player => player.player_number)).size === value.player_count),
  match.extend({ type: z.enum(['COUNTDOWN_STARTED', 'COUNTDOWN_TICK']), countdown_id: id, remaining_seconds: count.max(10) }),
  match.extend({ type: z.literal('GAME_STARTED'), player_count: count, initial_score: integer }),
  selection, round, result,
  match.extend({ type: z.enum(['SELECTION_RETRY', 'SELECTION_STOPPED']),
    selection_attempt: count, question_id: integer, reason: z.string() }),
  match.extend({ type: z.literal('ROLE_ASSIGNED'), payload: z.object({
    main_user_id: id, main_username: z.string(), player_number: id, selection_attempt: id, question_id: id,
    announcement_seconds: count, player_count: count, skip_remaining: count,
    players: z.array(z.object({ user_id: id, player_number: id, role: z.enum(['MAIN', 'SUB']), score_units: integer })),
  }) }),
  match.extend({ type: z.literal('SCORE_UPDATED'), payload: z.object({ round_id: id,
    scores: z.array(scored.extend({ username: z.string(), status: integer, role: integer })) }) }),
  z.object({ type: z.literal('PLAYER_ELIMINATED'), round_id: id, bring_home: integer }),
  scopedRound.extend({ type: z.enum(['ROUND_ANNOUNCEMENT_ENDED', 'MAIN_ANNOUNCEMENT_ENDED']) }),
  scopedRound.extend({ type: z.literal('MAIN_CHANGED'), main_user_id: id, username: z.string(),
    player_number: id, score: integer, skip_remaining: count, main_generation: id, announcement_seconds: count }),
  z.object({ type: z.enum(['RETURN_HOME', 'MATCH_ENDED_NO_WINNER']), reason: z.string() }),
  match.extend({ type: z.literal('GAME_FINISHED'), payload: z.object({ reason: z.string(),
    winner_user_id: integer, winner_username: z.string(), total_rounds: count, cycle_rounds: count,
    main_generation: count, final_scores: z.array(finalScore) }) }),
  user.extend({ type: z.literal('CHAT_EVENT'), match_id: id,
    scope: z.enum(['LOBBY', 'ROUND_RESULT', 'POSTGAME']), message: z.string() }),
  match.extend({ type: z.literal('MATCH_STATE'), phase: z.enum(['WAITING', 'COUNTDOWN',
    'SELECTING_MAIN', 'ANNOUNCING_MAIN', 'ROUND_ACTIVE', 'ROUND_EVALUATING',
    'ROUND_ANNOUNCING', 'ANNOUNCING_SUCCESSOR', 'TRANSITION']),
    round_id: count, phase_id: count, selection_attempt: count, main_generation: count, main_user_id: integer,
    total_rounds: count, cycle_round: count, remaining_ms: count, server_now_ms: count, deadline_ms: count,
    you: scored.extend({ role: integer, player_number: id, skip_remaining: count,
      confirmed: z.boolean(), skipped: z.boolean() }),
    players: z.array(scored.extend({ username: z.string(), player_number: id, role: integer, online: z.boolean() })),
    question: z.union([selection, round]).nullable(), result: result.nullable() }),
  ok('MATCH_HISTORY_RESULT', page(historyRow)),
  ok('MATCH_DETAIL_RESULT', page(detailRow)),
  ok('LEADERBOARD_RESULT', page(user.extend({ total_points: id, rank: id }))),
  z.object({ type: z.literal('ERROR'), error: decisionError.optional(), payload: decisionError.optional() })
    .refine(data => data.error !== undefined || data.payload !== undefined),
])

export type ServerMessage = z.infer<typeof messageSchema>
export type EventOf<T extends string> = Extract<ServerMessage, { type: T }>
type PageRequest = { offset?: number; limit?: number }
type RoundRequest = { match_id: number; round_id: number; phase_id: number; question_id: number }
export type ClientRequest = (
  | { type: 'REGISTER' | 'LOGIN'; username: string; password: string }
  | { type: 'JOIN_LOBBY' | 'LEAVE_LOBBY' | 'GET_LOBBY' | 'START_GAME' | 'LOGOUT' }
  | { type: 'SET_READY'; ready: boolean }
  | { type: 'SELECTION_ANSWER'; match_id: number; selection_attempt: number; question_id: number; choice: string }
  | ({ type: 'ANSWER_SUBMIT'; choice: string } & RoundRequest)
  | ({ type: 'SKIP_REQUEST' } & RoundRequest)
  | { type: 'RECONNECT' | 'GET_MATCH_STATE'; match_id: number }
  | { type: 'CHAT_SEND'; message: string }
  | ({ type: 'GET_MATCH_HISTORY' | 'GET_LEADERBOARD' } & PageRequest)
  | ({ type: 'GET_MATCH_DETAIL'; match_id: number; section?: 'SUMMARY' | 'MY_RESULT' | 'PLAYERS' | 'ROUNDS' } & PageRequest)
) & { session_id?: string }

export function decodeMessage(text: string): ServerMessage | undefined {
  if (text.includes('\n') || new TextEncoder().encode(text).length > 65535) return
  try {
    const parsed = parse(text, null, (token) => {
      if (!/^-?\d+$/.test(token) || !Number.isSafeInteger(Number(token)))
        throw new RangeError('Wire integer must be exactly representable')
      return Number(token)
    })
    const checked = messageSchema.safeParse(parsed)
    return checked.success ? checked.data : undefined
  } catch {
    return undefined
  }
}
