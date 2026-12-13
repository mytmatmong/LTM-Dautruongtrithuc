export const lobbyReplies = {
  JOIN_LOBBY: 'JOIN_LOBBY_RESULT', SET_READY: 'SET_READY_RESULT', START_GAME: 'START_GAME_RESULT',
  LEAVE_LOBBY: 'LEAVE_LOBBY_RESULT', GET_LOBBY: 'GET_LOBBY_RESULT',
} as const

export type LobbyAction = keyof typeof lobbyReplies
export const rosterConfirmations = new Set<LobbyAction>(['JOIN_LOBBY', 'SET_READY', 'START_GAME'])

const lobbyErrors: Record<string, string> = {
  LOBBY_FULL: 'Phòng đã đủ 100 người.',
  NOT_READY: 'Tất cả người chơi cần sẵn sàng.',
  NOT_ENOUGH_PLAYERS: 'Cần ít nhất 2 người chơi.',
  INVALID_STATE: 'Pha hiện tại của phòng không cho phép thao tác này.',
  NOT_IN_LOBBY: 'Bạn hiện không có mặt trong phòng.',
  UNAUTHORIZED: 'Máy chủ không cấp quyền thực hiện thao tác này.',
  ALREADY_JOINED: 'Tài khoản này đã có mặt trong phòng.',
  HOST_POLICY_PENDING: 'Chủ phòng chưa thể rời khi phòng vẫn còn người.',
}
const chatErrors: Record<string, string> = {
  INVALID_MESSAGE: 'Máy chủ từ chối nội dung tin nhắn.',
  CHAT_LOCKED: 'Trò chuyện đang khóa ở pha hiện tại.',
  RATE_LIMITED: 'Chỉ gửi một tin mỗi 750 ms. Hãy đợi rồi thử lại.',
  NOT_IN_ROOM: 'Bạn hiện không có quyền gửi tin trong phòng.',
}

export const lobbyErrorText = (code: string) => lobbyErrors[code] ?? 'Máy chủ từ chối thao tác trong phòng.'
export const chatErrorText = (code: string) => chatErrors[code] ?? 'Máy chủ từ chối tin nhắn.'

export function validateChat(message: string) {
  if (!message || /^ *$/.test(message)) return 'Nhập nội dung tin nhắn.'
  for (const char of message) {
    const point = char.codePointAt(0) ?? 0
    if (point < 32 || (point >= 0xd800 && point <= 0xdfff)) return 'Tin nhắn có ký tự không hợp lệ.'
  }
  const escaped = JSON.stringify(message).slice(1, -1)
  if (new TextEncoder().encode(escaped).length > 512) return 'Tin nhắn vượt 512 byte UTF-8 sau escape JSON.'
}
