import { expect, test, type WebSocketRoute } from '@playwright/test'

test('HIS10: giữ loading khi đọc lịch sử, hiện lỗi C và tải lại theo yêu cầu', async ({ page }) => {
  const requests: string[] = []
  let route: WebSocketRoute | undefined
  await page.routeWebSocket(url => url.pathname === '/ws', socket => {
    route = socket
    socket.onMessage(wire => {
      const message = JSON.parse(wire.toString()) as { type: string }
      requests.push(message.type)
      if (message.type === 'LOGIN') socket.send(JSON.stringify({
        type: 'LOGIN_RESULT', status: 'ok', session_id: 'sess_' + '9'.repeat(32),
        payload: { user_id: 23, username: 'Tài khoản fixture' },
      }))
    })
  })
  await page.goto('/history')
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill('Tài khoản fixture')
  await page.locator('#password').fill('fixture-transport')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Lịch sử thi đấu' })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Đang tải' })).toBeVisible()
  await expect.poll(() => requests.filter(type => type === 'GET_MATCH_HISTORY')).toHaveLength(1)
  route!.send(JSON.stringify({ type: 'MATCH_HISTORY_RESULT', status: 'error', error: { code: 'QUERY_FAILED' } }))
  await expect(page.getByRole('alert')).toContainText('Máy chủ chưa đọc được dữ liệu trận đấu.')
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect.poll(() => requests.filter(type => type === 'GET_MATCH_HISTORY')).toHaveLength(2)
  route!.send(JSON.stringify({ type: 'MATCH_HISTORY_RESULT', status: 'ok',
    payload: { rows: [], count: 0, limit: 20, offset: 0, has_more: false } }))
  await expect(page.getByText('Chưa có trận đã hoàn thành')).toBeVisible()
})
