import { describe, expect, it } from 'vitest'
import { validateChat } from './lobby'
import { applyEvent, useArena } from '../stores/arena'

describe('Lobby chat wire validation', () => {
  it('accepts a 512-byte message with a multibyte character and an escaped quote', () => {
    expect(validateChat('ệ'.repeat(170) + '"')).toBeUndefined()
    expect(validateChat('ệ'.repeat(170) + '"x')).toContain('512 byte')
    expect(validateChat('\\'.repeat(256))).toBeUndefined()
    expect(validateChat('\\'.repeat(257))).toContain('512 byte')
  })

  it('preserves visible Unicode and rejects blank, control and unpaired surrogate input', () => {
    expect(validateChat('   ')).toContain('Nhập nội dung')
    expect(validateChat('Xin chào 👋')).toBeUndefined()
    expect(validateChat('dòng\nmới')).toContain('ký tự không hợp lệ')
    expect(validateChat(String.fromCharCode(0xd800))).toContain('ký tự không hợp lệ')
  })
})

describe('Lobby queue shift and host promotion', () => {
  it('notifies player [1] when promoted to host [0] and notifies queue shift', () => {
    useArena.setState({
      auth: { userId: 2, username: 'player2', token: 'tok2' },
      lobby: undefined,
      lobbyNotice: undefined,
      joinedMatch: 1,
      leftLobby: undefined,
      retiredMatch: 0,
      game: undefined,
    })

    applyEvent({
      type: 'LOBBY_UPDATED',
      match_id: 1,
      player_count: 3,
      phase: 'WAITING',
      host_user_id: 1,
      players: [
        { user_id: 1, username: 'host1', ready: false, is_host: true, player_number: 1 },
        { user_id: 2, username: 'player2', ready: false, is_host: false, player_number: 2 },
        { user_id: 3, username: 'player3', ready: false, is_host: false, player_number: 3 },
      ],
    })
    expect(useArena.getState().lobbyNotice).toBeUndefined()

    applyEvent({
      type: 'LOBBY_UPDATED',
      match_id: 1,
      player_count: 2,
      phase: 'WAITING',
      host_user_id: 2,
      players: [
        { user_id: 2, username: 'player2', ready: false, is_host: true, player_number: 1 },
        { user_id: 3, username: 'player3', ready: false, is_host: false, player_number: 2 },
      ],
    })
    expect(useArena.getState().lobbyNotice).toContain('chủ phòng')
    expect(useArena.getState().lobbyNotice).toContain('bắt đầu')
  })

  it('notifies player when their queue position shifts forward without becoming host', () => {
    useArena.setState({
      auth: { userId: 3, username: 'player3', token: 'tok3' },
      lobby: undefined,
      lobbyNotice: undefined,
      joinedMatch: 1,
      leftLobby: undefined,
      retiredMatch: 0,
      game: undefined,
    })

    applyEvent({
      type: 'LOBBY_UPDATED',
      match_id: 1,
      player_count: 3,
      phase: 'WAITING',
      host_user_id: 1,
      players: [
        { user_id: 1, username: 'host1', ready: false, is_host: true, player_number: 1 },
        { user_id: 2, username: 'player2', ready: false, is_host: false, player_number: 2 },
        { user_id: 3, username: 'player3', ready: false, is_host: false, player_number: 3 },
      ],
    })

    applyEvent({
      type: 'LOBBY_UPDATED',
      match_id: 1,
      player_count: 2,
      phase: 'WAITING',
      host_user_id: 1,
      players: [
        { user_id: 1, username: 'host1', ready: false, is_host: true, player_number: 1 },
        { user_id: 3, username: 'player3', ready: false, is_host: false, player_number: 2 },
      ],
    })
    expect(useArena.getState().lobbyNotice).toContain('02')
  })
})
