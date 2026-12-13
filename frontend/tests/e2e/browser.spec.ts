import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

type Metrics = { event: string; activeWS: number; activeTCP: number; activeRoutes: number; bufferedBytes: number; overloads: number }
let gateway: ChildProcess
const devOrigin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_DEV_PORT ?? '5173')
const previewOrigin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')

async function gatewayMessage(command?: string) {
  return new Promise<Metrics>((resolve, reject) => {
    function received(message: Metrics) {
      gateway.off('exit', exited)
      resolve(message)
    }
    function exited(code: number | null) {
      gateway.off('message', received)
      reject(new Error(`Gateway exited (${code})`))
    }
    gateway.once('message', received)
    gateway.once('exit', exited)
    if (command) gateway.send(command)
  })
}

test.beforeAll(async () => {
  if (!process.env.TCP_HOST || !process.env.TCP_PORT) throw new Error('Thiếu TCP_HOST/TCP_PORT cho C Server QA')
  gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: process.env.ARENA_E2E_GATEWAY_PORT ?? '3001',
      ALLOWED_ORIGINS: [devOrigin, previewOrigin].join(',') },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  expect((await gatewayMessage()).event).toBe('ready')
})

test.afterAll(async () => {
  if (!gateway?.connected) return
  const exited = once(gateway, 'exit')
  const result = await gatewayMessage('shutdown')
  expect(result).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0, bufferedBytes: 0, overloads: 0 })
  expect((await exited)[0]).toBe(0)
})

test('trình duyệt thật đăng nhập, nhận roster, đọc BXH và dọn WebSocket', async ({ page }) => {
  const pageErrors: string[] = []
  const routes: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('websocket', ws => { if (ws.url().endsWith('/ws')) routes.push(ws.url()) })
  await page.goto('/lobby')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('link', { name: 'Mở kiểm thử kết nối' }).click()
  await expect(page.getByTestId('status')).toHaveText('CONNECTED')
  expect(routes).toHaveLength(1)
  await expect.poll(async () => (await gatewayMessage('metrics')).activeTCP).toBe(1)

  const name = 'p18_' + randomBytes(5).toString('hex')
  const password = 'Fixture-' + randomBytes(8).toString('hex')
  await page.getByLabel('Tài khoản').fill(name)
  await page.getByLabel('Mật khẩu').fill(password)
  await page.getByRole('button', { name: 'Gửi đăng ký' }).click()
  await expect(page.getByTestId('event')).toHaveText('REGISTER_RESULT')
  await page.getByLabel('Mật khẩu').fill(password)
  await page.getByRole('button', { name: 'Gửi đăng nhập' }).click()
  await expect(page.getByTestId('session')).toHaveText(name)
  await expect(page.getByLabel('Mật khẩu')).toHaveValue('')
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])

  await page.getByRole('button', { name: 'Vào phòng' }).click()
  await expect(page.getByTestId('lobby-players')).toHaveText('1')
  await page.getByRole('button', { name: 'Đọc phòng', exact: true }).click()
  await expect(page.getByTestId('counts')).toHaveText('4 / 6')
  await page.getByRole('button', { name: 'Đọc BXH' }).click()
  await expect(page.getByTestId('board-rows')).toHaveText('0')
  await page.getByRole('link', { name: 'Phòng chờ', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Phòng chờ' })).toBeVisible()
  await page.getByRole('link', { name: 'Kiểm thử kết nối', exact: true }).click()
  expect(routes).toHaveLength(1)
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page.getByTestId('session')).toHaveText('Chưa đăng nhập')
  await expect(page.getByTestId('board-rows')).toHaveText('—')
  await page.getByRole('button', { name: 'Ngắt kết nối' }).click()
  await expect(page.getByTestId('status')).toHaveText('DISCONNECTED')
  await expect.poll(async () => {
    const metrics = await gatewayMessage('metrics')
    return [metrics.activeWS, metrics.activeTCP]
  }).toEqual([0, 0])
  expect(pageErrors).toEqual([])
})

test('production preview preserves routing and excludes the debug route', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(previewOrigin + '/dev/connection')
  await expect(page.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Kiểm thử kết nối' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Về trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.goto(previewOrigin + '/dev/ui-preview/game')
  await expect(page.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeVisible()
  await expect(page.getByText('Dữ liệu minh họa', { exact: false })).toHaveCount(0)
  await page.close()
  await expect.poll(async () => {
    const metrics = await gatewayMessage('metrics')
    return [metrics.activeWS, metrics.activeTCP]
  }).toEqual([0, 0])
})

test('UI27 giao diện mới đăng ký, đăng nhập, Ready và đọc BXH trên C Server thật', async ({ page }) => {
  const username = 'p19_' + randomBytes(5).toString('hex')
  const password = 'Fixture-' + randomBytes(8).toString('hex')
  await page.goto('/register')
  await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill(username)
  await page.locator('#password').fill(password)
  await page.getByLabel('Xác nhận mật khẩu').fill(password)
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
  await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await page.getByLabel('Tên đăng nhập').fill(username)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  await expect(page.locator('.header-user')).toContainText(username)
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(page.getByRole('region', { name: '100 vị trí phòng chờ' }).locator('[data-me]')).toContainText('Chủ phòng')
  await page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Hủy sẵn sàng' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bắt đầu trận đấu' })).toBeDisabled()
  await page.getByRole('button', { name: 'Rời phòng' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' })
  await expect(navigation.getByRole('link', { name: 'Trang chủ', exact: true })).toHaveAttribute('aria-current', 'page')
  await navigation.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
  await expect(page).toHaveURL(/\/leaderboard$/)
  await expect(page.getByRole('heading', { name: 'Chưa có thành tích để xếp hạng' })).toBeVisible()
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page.getByRole('heading', { name: 'Đăng nhập để xem bảng xếp hạng' })).toBeVisible()
})

test('QA thật, hai browser cập nhật roster và nhận tick countdown', async ({ page: host, context }) => {
  const guest = await context.newPage()
  const socketUrls: string[] = []
  const failures: string[] = []
  for (const page of [host, guest]) {
    page.on('pageerror', error => failures.push(error.message))
    page.on('console', message => { if (message.type() === 'error') failures.push(message.text()) })
    page.on('websocket', socket => { if (socket.url().endsWith('/ws')) socketUrls.push(socket.url()) })
  }
  async function enter(page: Page, label: string) {
    const username = label + '_' + randomBytes(4).toString('hex')
    const password = 'Fixture-' + randomBytes(8).toString('hex')
    await page.goto('/register')
    await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toBeEnabled()
    await page.getByLabel('Tên đăng nhập').fill(username)
    await page.locator('#password').fill(password)
    await page.getByLabel('Xác nhận mật khẩu').fill(password)
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
    await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
    await page.getByLabel('Tên đăng nhập').fill(username)
    await page.locator('#password').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await expect(page.locator('.header-user')).toContainText(username)
    await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Phòng chờ' }).click()
    await page.getByRole('button', { name: 'Tham gia phòng' }).click()
    await expect(page.locator('.seat[data-me]')).toContainText(username)
  }
  await host.setViewportSize({ width: 1440, height: 900 })
  await enter(host, 'qa_host')
  await enter(guest, 'qa_guest')
  await expect(host.locator('.seat[data-slot=occupied]')).toHaveCount(2)
  await expect(guest.locator('.seat[data-slot=occupied]')).toHaveCount(2)
  await expect(guest.getByRole('button', { name: 'Bắt đầu trận đấu' })).toHaveCount(0)
  await host.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  const start = host.getByRole('button', { name: 'Bắt đầu trận đấu' })
  await expect(start).toBeDisabled()
  await guest.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(host.locator('.seat[data-ready]')).toHaveCount(2)
  await start.click()
  await expect(host.getByRole('timer')).toHaveText('10s')
  await expect(guest.getByRole('timer')).toHaveText('10s')
  await expect(host.getByRole('timer')).toHaveText('09s')
  await expect(guest.getByRole('timer')).toHaveText('09s')
  const folder = process.env.ARENA_E2E_SCREENSHOTS
  if (folder) {
    await mkdir(folder, { recursive: true })
    await host.screenshot({ path: join(folder, 'live-lobby-countdown.jpg'), quality: 88, animations: 'disabled' })
  }
  expect(socketUrls).toHaveLength(2)
  expect(failures).toEqual([])
  await Promise.all([host.close(), guest.close()])
  await expect.poll(async () => {
    const metrics = await gatewayMessage('metrics')
    return [metrics.activeWS, metrics.activeTCP, metrics.activeRoutes, metrics.bufferedBytes]
  }).toEqual([0, 0, 0, 0])
})
