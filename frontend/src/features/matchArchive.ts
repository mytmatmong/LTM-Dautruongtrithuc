import type { ClientRequest, EventOf } from '../types/protocol'

export type DetailSection = 'SUMMARY' | 'MY_RESULT' | 'PLAYERS' | 'ROUNDS'
export type ReadScope = { offset: number; limit: number; matchId?: number; section?: DetailSection }
export type ReadReply = EventOf<'MATCH_HISTORY_RESULT' | 'MATCH_DETAIL_RESULT' | 'LEADERBOARD_RESULT'>

export function readScope(request: ClientRequest): ReadScope | undefined {
  if (request.type === 'GET_MATCH_DETAIL') return {
    offset: request.offset ?? 0, limit: request.limit ?? 20, matchId: request.match_id, section: request.section ?? 'SUMMARY',
  }
  if (request.type === 'GET_MATCH_HISTORY' || request.type === 'GET_LEADERBOARD')
    return { offset: request.offset ?? 0, limit: request.limit ?? 20 }
}

export function matchesRead(scope: ReadScope, reply: ReadReply) {
  const { limit, offset, rows } = reply.payload
  if (limit !== scope.limit || offset !== scope.offset) return false
  if (reply.type !== 'MATCH_DETAIL_RESULT') return true
  switch (scope.section) {
    case 'SUMMARY':
      return rows.length === 1 && rows.every(row => 'match_id' in row && row.match_id === scope.matchId)
    case 'MY_RESULT':
      return rows.length === 1 && rows.every(row => 'display_name' in row)
    case 'PLAYERS':
      return rows.every(row => 'display_name' in row)
    case 'ROUNDS':
      return rows.every(row => 'round_id' in row)
    default:
      return false
  }
}

export function archiveError(code?: string) {
  if (code === 'MATCH_NOT_AVAILABLE') return 'Trận chưa hoàn thành hoặc tài khoản không có quyền xem.'
  if (code === 'INVALID_PAGE') return 'Trang được yêu cầu không hợp lệ.'
  if (code === 'PAGE_TOO_LARGE') return 'Trang vượt giới hạn dữ liệu của máy chủ.'
  return 'Máy chủ chưa đọc được dữ liệu trận đấu.'
}
