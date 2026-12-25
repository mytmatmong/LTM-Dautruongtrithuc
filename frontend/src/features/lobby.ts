export const lobbyReplies = {
  JOIN_LOBBY: 'JOIN_LOBBY_RESULT', START_GAME: 'START_GAME_RESULT',
  LEAVE_LOBBY: 'LEAVE_LOBBY_RESULT',
} as const

export type LobbyAction = keyof typeof lobbyReplies
export const rosterConfirmations = new Set<LobbyAction>(['JOIN_LOBBY', 'START_GAME'])

const lobbyErrors: Record<string, string> = {
  LOBBY_FULL: 'Phòng đã đủ 100 người.',
  NOT_ENOUGH_PLAYERS: 'Cần ít nhất 2 người chơi.',
  INVALID_STATE: 'Pha hiện tại của phòng không cho phép thao tác này.',
  NOT_IN_LOBBY: 'Bạn hiện không có mặt trong phòng.',
  UNAUTHORIZED: 'Máy chủ không cấp quyền thực hiện thao tác này.',
  ALREADY_JOINED: 'Tài khoản này đã có mặt trong phòng.',
  HOST_POLICY_PENDING: 'Chủ phòng chưa thể rời khi phòng vẫn còn người.',
}

export const lobbyErrorText = (code: string) => lobbyErrors[code] ?? 'Máy chủ từ chối thao tác trong phòng.'
