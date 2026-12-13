import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

const match = 42
function roster(ready = false, phase = 'WAITING', matchId = match) {
  return { type: 'LOBBY_UPDATED', match_id: matchId, phase, player_count: 2, host_user_id: 1, players: [
    { user_id: 1, username: 'Nhã', player_number: 11, is_host: true, ready },
    { user_id: 2, username: 'Minh', player_number: 27, is_host: false, ready },
  ] }
}

async function fixture(page: Page) {
  const requests: string[] = []
  let peer: WebSocketRoute | undefined
  await page.routeWebSocket(url => url.pathname === '/ws', socket => {
    peer = socket
    peer.onMessage(wire => {
      const { type } = JSON.parse(wire.toString())
      requests.push(type)
      if (type === 'LOGIN') socket.send(JSON.stringify({ type: 'LOGIN_RESULT', status: 'ok',
        session_id: 'sess_' + '2'.repeat(32), payload: { user_id: 1, username: 'Nhã' } }))
    })
  })
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill('Nhã')
  await page.locator('#password').fill('fixture21')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  return { requests, send: (frame: object) => peer?.send(JSON.stringify(frame)),
    close: () => peer?.close({ code: 1011, reason: 'UPSTREAM_CLOSED' }) }
}

test('JOIN09, LOB12, FLOW02: pending theo ACK và roster khi đổi trang', async ({ page }) => {
  const { requests, send, close } = await fixture(page)
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect.poll(() => requests.filter(type => type === 'JOIN_LOBBY').length).toBe(1)
  send({ type: 'JOIN_LOBBY_RESULT', status: 'ok', payload: { match_id: match, player_count: 2 } })
  send(roster(false, 'WAITING', 41))
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  send(roster())
  await expect(page).toHaveURL(/\/lobby$/)
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' })
  await page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Rời phòng' })).toBeDisabled()
  await nav.getByRole('link', { name: 'Trang chủ', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  send(roster(true))
  await nav.getByRole('link', { name: 'Phòng chờ', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Hủy sẵn sàng' })).toBeDisabled()
  send({ type: 'SET_READY_RESULT', status: 'ok' })
  await expect(page.getByRole('button', { name: 'Hủy sẵn sàng' })).toBeEnabled()
  expect(requests.filter(type => type === 'SET_READY')).toHaveLength(1)
  await page.getByRole('button', { name: 'Hủy sẵn sàng' }).click()
  await expect.poll(() => requests.filter(type => type === 'SET_READY').length).toBe(2)
  await close()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('alert')).toContainText('Kết nối từ Gateway tới C Server bị gián đoạn')
  await page.getByRole('button', { name: 'Kết nối lại' }).click()
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  expect(requests.filter(type => type === 'SET_READY')).toHaveLength(2)
})

test('START10, FLOW09–FLOW10: tick zero, countdown cũ và roster sau LEAVE', async ({ page }) => {
  const { send, requests } = await fixture(page)
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect.poll(() => requests).toContain('JOIN_LOBBY')
  send({ type: 'JOIN_LOBBY_RESULT', status: 'ok', payload: { match_id: match, player_count: 2 } })
  send(roster(true))
  await expect(page).toHaveURL(/\/lobby$/)
  await page.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
  await expect.poll(() => requests).toContain('START_GAME')
  send({ type: 'START_GAME_RESULT', status: 'ok', payload: { phase: 'COUNTDOWN' } })
  send(roster(true, 'COUNTDOWN'))
  send({ type: 'COUNTDOWN_STARTED', match_id: match, countdown_id: 1, remaining_seconds: 10 })
  send({ type: 'COUNTDOWN_TICK', match_id: match, countdown_id: 1, remaining_seconds: 0 })
  await expect(page.getByRole('timer')).toHaveText('00s')
  await expect(page).toHaveURL(/\/lobby$/)
  send(roster(true))
  await expect(page.getByText(/Máy chủ đã hủy đếm ngược/)).toBeVisible()
  send(roster(true, 'COUNTDOWN'))
  send({ type: 'COUNTDOWN_STARTED', match_id: match, countdown_id: 2, remaining_seconds: 10 })
  await expect(page.getByRole('timer')).toHaveText('10s')
  send({ type: 'COUNTDOWN_TICK', match_id: match, countdown_id: 1, remaining_seconds: 0 })
  send({ type: 'COUNTDOWN_TICK', match_id: match, countdown_id: 2, remaining_seconds: 9 })
  await expect(page.getByRole('timer')).toHaveText('09s')
  send(roster(true))
  await page.getByRole('button', { name: 'Rời phòng' }).click()
  await expect.poll(() => requests).toContain('LEAVE_LOBBY')
  send({ type: 'LEAVE_LOBBY_RESULT', status: 'ok' })
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  send(roster())
  send({ type: 'CHAT_EVENT', match_id: match, scope: 'LOBBY', user_id: 2, username: 'Minh', message: 'Tin cũ' })
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Phòng chờ' }).click()
  await expect(page.locator('.seat[data-slot=occupied]')).toHaveCount(0)
  await expect(page.getByText('Tin cũ')).toHaveCount(0)
  await expect(page.getByRole('timer')).toHaveCount(0)
})
