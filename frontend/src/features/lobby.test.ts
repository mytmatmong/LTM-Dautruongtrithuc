import { describe, expect, it } from 'vitest'
import { applyEvent, useArena } from '../stores/arena'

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
        { user_id: 1, username: 'host1', is_host: true, player_number: 1 },
        { user_id: 2, username: 'player2', is_host: false, player_number: 2 },
        { user_id: 3, username: 'player3', is_host: false, player_number: 3 },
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
        { user_id: 2, username: 'player2', is_host: true, player_number: 1 },
        { user_id: 3, username: 'player3', is_host: false, player_number: 2 },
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
        { user_id: 1, username: 'host1', is_host: true, player_number: 1 },
        { user_id: 2, username: 'player2', is_host: false, player_number: 2 },
        { user_id: 3, username: 'player3', is_host: false, player_number: 3 },
      ],
    })

    applyEvent({
      type: 'LOBBY_UPDATED',
      match_id: 1,
      player_count: 2,
      phase: 'WAITING',
      host_user_id: 1,
      players: [
        { user_id: 1, username: 'host1', is_host: true, player_number: 1 },
        { user_id: 3, username: 'player3', is_host: false, player_number: 2 },
      ],
    })
    expect(useArena.getState().lobbyNotice).toContain('02')
  })
})
