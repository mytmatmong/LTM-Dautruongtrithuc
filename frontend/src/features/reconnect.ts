export function reconnectError(code: string) {
  switch (code) {
    case 'MATCH_NOT_ACTIVE': return 'Trận này đã kết thúc hoặc không còn khả dụng.'
    case 'NOT_IN_MATCH': return 'Tài khoản này không thuộc trận đấu.'
    case 'ELIMINATED': return 'Bạn đã bị loại và không còn quyền thi đấu.'
    case 'DEADLINE_PASSED': return 'Đã qua hạn của pha hiện tại. Có thể thử lại khi máy chủ chuyển pha.'
    case 'LOBBY_POLICY_PENDING': return 'Máy chủ chưa hỗ trợ phục hồi khi đang ở phòng chờ hoặc đếm ngược.'
    case 'UNAUTHORIZED': return 'Phiên đã hết hiệu lực. Hãy đăng nhập lại.'
    case 'INVALID_INPUT': return 'Mã trận đấu không hợp lệ.'
    default: return 'Máy chủ chưa xác nhận được trạng thái trận. Hãy thử lại.'
  }
}
