import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

const creds = { username: 'transport_qa', password: 'synthetic-pass' }
const loginResult = { type: 'LOGIN_RESULT', status: 'ok', session_id: 'sess_' + '1'.repeat(32),
  payload: { user_id: 1, username: creds.username } }
type Msg = { type: string; offset?: number }
const row = (name: string, rank: number) => ({ user_id: rank, username: name, rank, total_points: 100 })
const board = (offset: number, rows: ReturnType<typeof row>[], more = false) =>
  ({ type: 'LEADERBOARD_RESULT', status: 'ok', payload: { rows, count: rows.length, limit: 20, offset, has_more: more } })
const reply = (socket: WebSocketRoute | undefined, value: object) => socket?.send(JSON.stringify(value))

async function transport(page: Page) {
  const sockets: WebSocketRoute[] = []
  const requests: Msg[] = []
  await page.routeWebSocket(url => url.pathname === '/ws', socket => {
    sockets.push(socket)
    socket.onMessage(frame => {
      const message = JSON.parse(frame.toString()) as Msg
      requests.push({ type: message.type, offset: message.offset })
    })
  })
  return { sockets, requests }
}

async function sendLogin(page: Page) {
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill(creds.username)
  await page.locator('#password').fill(creds.password)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
}

test('CON03, CON05, CON08, SEC05: lỗi auth, timeout, không gửi lại thông tin', async ({ page }) => {
  await page.clock.install()
  const { sockets, requests } = await transport(page)
  const logs: string[] = []
  page.on('console', message => logs.push(message.text()))
  await page.goto('/login')
  await sendLogin(page)
  await expect.poll(() => requests.length).toBe(1)
  reply(sockets[0], { type: 'LOGIN_RESULT', status: 'error', error_code: 'INTERNAL_ERROR',
    payload: { message: 'qa_injected_sensitive_text' } })
  await expect(page.getByRole('alert')).toHaveText('Máy chủ chưa xử lý được yêu cầu tài khoản. Hãy thử lại.')
  await expect(page.locator('body')).not.toContainText('qa_injected_sensitive_text')
  await sendLogin(page)
  await expect.poll(() => requests.length).toBe(2)
  await sockets[0]?.close({ code: 1011, reason: 'UPSTREAM_SOCKET_ERROR' })
  await expect(page.getByRole('alert')).toHaveText('Kết nối từ Gateway tới C Server bị gián đoạn.')
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Kết nối lại' }).click()
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  expect(requests).toHaveLength(2)
  await sendLogin(page)
  await expect.poll(() => requests.length).toBe(3)
  await page.clock.runFor(8100)
  await expect(page.getByRole('alert')).toHaveText('Yêu cầu hết thời gian chờ. Kết nối lại để tiếp tục.')
  await expect(page.locator('#password')).toHaveValue('')
  await expect(page.locator('.header-user')).toHaveCount(0)
  expect(logs.some(line => line.includes(creds.password) || line.includes(loginResult.session_id))).toBe(false)
})

test('CON06–CON07: rời form khi chờ, bỏ phản hồi cũ và mở đúng một route thay thế', async ({ page }) => {
  const { sockets, requests } = await transport(page)
  await page.goto('/login')
  await sendLogin(page)
  await expect.poll(() => requests.map(request => request.type)).toEqual(['LOGIN'])
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  await expect.poll(() => sockets.length).toBe(2)
  await expect(page.locator('.header-user')).toHaveCount(0)
  expect(requests.map(request => request.type)).toEqual(['LOGIN'])
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await sendLogin(page)
  await expect.poll(() => requests.length).toBe(2)
  reply(sockets[1], loginResult)
  await expect(page).toHaveURL(/\/lobby$/)
  expect(sockets).toHaveLength(2)
})

test('LB10–LB11, CON04 and logout fallback: chỉ nhận đúng trang đang chờ', async ({ page }) => {
  const { sockets, requests } = await transport(page)
  await page.goto('/login')
  await sendLogin(page)
  await expect.poll(() => requests.length).toBe(1)
  reply(sockets[0], loginResult)
  await page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
  await expect.poll(() => requests.map(message => [message.type, message.offset])).toEqual([['LOGIN', undefined], ['GET_LEADERBOARD', 0]])
  reply(sockets[0], board(0, [row('Trang đầu', 1)], true))
  await expect(page.getByRole('table')).toContainText('Trang đầu')
  await page.getByRole('button', { name: 'Tiếp' }).evaluate(node => {
    if (node instanceof HTMLButtonElement) { node.click(); node.click() }
  })
  await expect.poll(() => requests.filter(msg => msg.offset === 20).length).toBe(1)
  reply(sockets[0], board(0, [row('Phản hồi trang cũ', 1)], true))
  await expect(page.getByRole('status', { name: 'Đang tải' })).toBeVisible()
  reply(sockets[0], board(20, [row('Trang cuối', 21)]))
  await expect(page.getByRole('table')).toContainText('Trang cuối')
  reply(sockets[0], board(0, [row('Phản hồi trang cũ', 1)], true))
  await expect(page.getByRole('table')).toContainText('Trang cuối')
  await page.getByRole('button', { name: 'Làm mới BXH' }).click()
  await expect.poll(() => requests.filter(msg => msg.offset === 20).length).toBe(2)
  reply(sockets[0], { type: 'LEADERBOARD_RESULT', status: 'error', error: { code: 'QUERY_FAILED', message: 'internal-fixture' } })
  await expect(page.getByRole('alert')).toHaveText('Máy chủ chưa đọc được bảng xếp hạng.')
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect.poll(() => requests.filter(msg => msg.offset === 20).length).toBe(3)
  await sockets[0]?.close({ code: 1011, reason: 'UPSTREAM_CLOSED' })
  await expect(page.getByRole('heading', { name: 'Đăng nhập để xem bảng xếp hạng' })).toBeVisible()
  await expect(page.locator('.header-user')).toHaveCount(0)
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).last().click()
  const reconnect = page.getByRole('button', { name: 'Kết nối lại' })
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await reconnect.click()
  await sendLogin(page)
  await expect.poll(() => requests.filter(msg => msg.type === 'LOGIN').length).toBe(2)
  reply(sockets[1], loginResult)
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect.poll(() => requests.at(-1)?.type).toBe('LOGOUT')
  await sockets[1]?.close({ code: 1011, reason: 'UPSTREAM_CLOSED' })
  await expect(page.getByText(/Chưa nhận xác nhận đăng xuất/)).toBeVisible()
  await expect(page.locator('.header-user')).toHaveCount(0)
})
