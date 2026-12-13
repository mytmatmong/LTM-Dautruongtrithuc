import type { ClientRequest, EventOf, ServerMessage } from '../types/protocol'

export const gameplayReplies = {
  SELECTION_ANSWER: 'SELECTION_ANSWER_RESULT', ANSWER_SUBMIT: 'ANSWER_ACK', SKIP_REQUEST: 'SKIP_RESULT',
} as const

export type GameplayRequest = Extract<ClientRequest, { type: keyof typeof gameplayReplies }>
type GameplayReplyType = (typeof gameplayReplies)[keyof typeof gameplayReplies]
export type GameplayReply = EventOf<GameplayReplyType> |
  (Extract<ServerMessage, { status: 'error' }> & { type: GameplayReplyType })
export type GameplayAction = { request: GameplayRequest; status: 'pending' | 'accepted' | 'rejected'; code?: string }

export const isGameplayRequest = (request: ClientRequest): request is GameplayRequest => Object.hasOwn(gameplayReplies, request.type)
export const isGameplayReply = (event: { type: string }): event is GameplayReply =>
  event.type === 'SELECTION_ANSWER_RESULT' || event.type === 'ANSWER_ACK' || event.type === 'SKIP_RESULT'

export function matchesGameplayReply(request: GameplayRequest, event: GameplayReply) {
  if (event.type !== gameplayReplies[request.type]) return false
  if (event.status === 'error') return true // C errors are unscoped. Only one live flight of each type shares a route.
  if (request.type === 'SELECTION_ANSWER' && event.type === 'SELECTION_ANSWER_RESULT') {
    return event.payload.match_id === request.match_id && event.payload.question_id === request.question_id &&
      event.payload.selection_attempt === request.selection_attempt
  }
  return 'round_id' in request && 'round_id' in event.payload && event.payload.round_id === request.round_id
}

export function gameplayErrorText(code?: string) {
  switch (code) {
    case 'TIMEOUT': return 'Máy chủ báo thao tác đã quá hạn.'
    case 'ALREADY_SUBMITTED': return 'Máy chủ đã ghi nhận một thao tác trong câu hỏi này.'
    case 'UNAUTHORIZED':
    case 'NOT_IN_MATCH':
    case 'INVALID_ROLE': return 'Bạn hiện không có quyền thực hiện thao tác này.'
    case 'SKIP_USED': return 'Máy chủ báo quyền bỏ qua đã được sử dụng.'
    case 'INVALID_CHOICE': return 'Máy chủ từ chối phương án. Hãy chọn lại nếu còn thời gian.'
    default: return 'Máy chủ từ chối thao tác cho pha hoặc câu hỏi hiện tại.'
  }
}

export function gameplayFaultText(code: string) {
  if (code === 'ROUND_FINALIZATION_FAILED') return 'Máy chủ gặp lỗi khi lưu kết quả lượt.'
  if (code === 'MATCH_FINALIZATION_FAILED') return 'Máy chủ gặp lỗi khi lưu kết quả trận.'
  return 'Máy chủ đã dừng trận vì lỗi kỹ thuật.'
}

export function finishReasonText(reason: string) {
  switch (reason) {
    case 'MAIN_CORRECT_LAST_SUB': return 'MAIN trả lời đúng và không còn SUB thi đấu.'
    case 'MAIN_SKIPPED_LAST_SUB': return 'MAIN bỏ qua và không còn SUB thi đấu.'
    case 'SOLE_CORRECT_SUB': return 'Chỉ còn một SUB trả lời đúng.'
    case 'ALL_WRONG': return 'Không có người thắng.'
    case 'MAIN_CYCLE_COMPLETED': return 'MAIN đã hoàn thành chu kỳ 20 lượt.'
    case 'QUESTION_BANK_EXHAUSTED': return 'Đã hết ngân hàng câu hỏi.'
    default: return 'Máy chủ đã chốt trận đấu.'
  }
}
