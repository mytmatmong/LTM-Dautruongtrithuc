import { execFile, fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'

const production = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const gatewayUrl = 'ws://127.0.0.1:' + (process.env.ARENA_E2E_GATEWAY_PORT ?? '3001') + '/ws'
const fixtureEnabled = !!process.env.P20_QA_DIR
const account = () => ({ username: 'p20_' + randomBytes(6).toString('hex'), password: randomBytes(12).toString('hex') })
type Account = ReturnType<typeof account>
type BoardRow = { username: string; total_points: number; rank: number }
let gateway: ChildProcess | undefined

function shutdownMetrics(command: string) {
  const child = gateway!
  return new Promise<{ activeWS: number; activeTCP: number; activeRoutes: number; bufferedBytes: number }>((resolve, reject) => {
    function exited() { child.off('message', received); reject(new Error('Gateway QA exited early')) }
    function received(value: unknown) {
      child.off('exit', exited)
      resolve(value as Awaited<ReturnType<typeof shutdownMetrics>>)
    }
    child.once('exit', exited)
    child.once('message', received)
    child.send(command)
  })
}

async function startGateway(port: string | undefined) {
  if (!port) throw new Error('Thiếu cổng C Server QA')
  gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: process.env.ARENA_E2E_GATEWAY_PORT ?? '3001',
      TCP_PORT: port, ALLOWED_ORIGINS: production },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  await Promise.race([once(gateway, 'message'), once(gateway, 'exit').then(() => { throw new Error('Gateway QA failed to listen') })])
}

async function stopGateway() {
  if (!gateway?.connected) return
  const exited = once(gateway, 'exit')
  expect(await shutdownMetrics('shutdown')).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0, bufferedBytes: 0 })
  expect((await exited)[0]).toBe(0)
  gateway = undefined
}

async function open(page: Page, route: string) { await page.goto(production + route) }
async function capture(page: Page, name: string, width = 1440, height = 900) {
  const folder = process.env.P20_SCREENSHOTS
  if (!folder) return
  await mkdir(folder, { recursive: true })
  await page.setViewportSize({ width, height })
  await page.screenshot({ path: join(folder, name + '.jpg'), quality: 88, animations: 'disabled' })
}

async function checkLayout(page: Page, name: string) {
  for (const [width, height] of [[1440, 900], [1366, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await capture(page, width === 1440 ? name : name + '-' + width, width, height)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function fill(page: Page, user: Account, register = false) {
  await page.getByLabel('Tên đăng nhập').fill(user.username)
  await page.locator('#password').fill(user.password)
  if (register) await page.getByLabel('Xác nhận mật khẩu').fill(user.password)
}
async function register(page: Page, user: Account) {
  await open(page, '/register')
  await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toBeEnabled()
  await fill(page, user, true)
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
}
async function login(page: Page, user: Account) {
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  await fill(page, user)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
}
function observe(page: Page) {
  const sent: string[] = []
  const sockets: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.name))
  page.on('console', message => { if (message.type() === 'error') errors.push('console error') })
  page.on('websocket', socket => {
    if (!socket.url().endsWith('/ws')) return
    sockets.push(socket.url())
    socket.on('framesent', frame => { sent.push(JSON.parse(frame.payload.toString()).type) })
  })
  return { sent, sockets, errors }
}

test.describe('Prompt 20 với C Server và Gateway thật', () => {
  test.skip(!fixtureEnabled, 'Cần QA Ubuntu riêng theo báo cáo P20')
  test.beforeEach(() => startGateway(process.env.TCP_PORT))
  test.afterEach(stopGateway)

  test('AUTH01–AUTH11, AUTH13, HOME01–HOME09, LB01, SEC01–SEC03', async ({ page }) => {
    const person = account()
    const other = account()
    const trace = observe(page)
    await open(page, '/history')
    await expect(page).toHaveURL(/\/login$/)
    await open(page, '/game')
    await expect(page).toHaveURL(/\/login$/)
    await checkLayout(page, 'login')
    await open(page, '/register')
    await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toBeEnabled()
    await checkLayout(page, 'register')
    await fill(page, { ...person, username: 'ệ'.repeat(12) }, true)
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByText(/Tên đăng nhập tối đa 32 byte/)).toBeVisible()
    await expect(page.getByLabel('Tên đăng nhập')).toBeFocused()
    await fill(page, { ...person, password: '12345' }, true)
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByText(/Mật khẩu cần từ 6 đến 127 byte/)).toBeVisible()
    await fill(page, person, true)
    await page.getByLabel('Xác nhận mật khẩu').fill('khac1234')
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByText('Mật khẩu xác nhận chưa khớp.')).toBeVisible()
    expect(trace.sent).toHaveLength(0)
    await fill(page, person, true)
    const doubleSubmit = (name: string) => page.getByRole('button', { name, exact: true }).evaluate(node => {
      if (!(node instanceof HTMLButtonElement)) throw new Error('Expected the submit button')
      node.click()
      node.click()
    })
    await doubleSubmit('Đăng ký')
    await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
    expect(trace.sent.filter(type => type === 'REGISTER')).toHaveLength(1)
    await fill(page, person, true)
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveText('Tên đăng nhập đã tồn tại.')
    await register(page, other)

    await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
    await login(page, { ...person, password: randomBytes(12).toString('hex') })
    await expect(page.getByRole('alert')).toHaveText('Tên đăng nhập hoặc mật khẩu không đúng.')
    await expect(page.locator('#password')).toHaveValue('')
    await capture(page, 'login-error')
    await login(page, { ...person, username: 'absent_' + randomBytes(4).toString('hex') })
    await expect(page.getByRole('alert')).toHaveText('Tên đăng nhập hoặc mật khẩu không đúng.')
    const startingSockets = trace.sockets.length
    await fill(page, person)
    await doubleSubmit('Đăng nhập')
    await expect(page).toHaveURL(production + '/')
    expect(trace.sent.filter(type => type === 'LOGIN')).toHaveLength(3)
    await expect(page.locator('.header-user')).toContainText(person.username)
    await expect(page.locator('main')).not.toContainText(/điểm mang về \d|tỉ lệ thắng|đang online/i)
    await expect(page.locator('main').getByText('Preview UI')).toHaveCount(0)
    await checkLayout(page, 'home')
    await page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Chưa có thành tích để xếp hạng' })).toBeVisible()
    await capture(page, 'leaderboard-empty')
    await page.getByRole('link', { name: 'Trang chủ', exact: true }).click()
    await page.getByRole('link', { name: 'Tham gia đấu trường' }).evaluate(node => {
      if (node instanceof HTMLAnchorElement) { node.click(); node.click() }
    })
    await expect(page.locator('.seat[data-me]')).toContainText(person.username)
    expect(trace.sent.filter(type => type === 'JOIN_LOBBY')).toHaveLength(1)
    expect(trace.sockets).toHaveLength(startingSockets)
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
    expect(page.url()).not.toMatch(/password=|session_id=|sess_/i)
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await page.goBack()
    await expect(page.locator('.header-user')).toHaveCount(0)
    await page.goForward()
    await expect(page.locator('.header-user')).toHaveCount(0)
    await open(page, '/login')
    await login(page, other)
    await expect(page.locator('.header-user')).toContainText(other.username)
    await expect(page.locator('body')).not.toContainText(person.username)
    await page.getByRole('link', { name: 'Phòng chờ' }).click()
    await expect(page.locator('.seat[data-slot=occupied]')).toHaveCount(0)
    await page.reload()
    await expect(page).toHaveURL(/\/login$/)
    expect(trace.errors).toEqual([])
  })

  test('AUTH09, AUTH12, AUTH14, AUTH15 và SEC03: phiên của Server', async ({ page, context }) => {
    const user = account()
    await register(page, user)
    await open(page, '/login')
    await login(page, user)
    await expect(page.locator('.header-user')).toContainText(user.username)
    const second = await context.newPage()
    await open(second, '/login')
    await login(second, user)
    await expect(second.locator('.header-user')).toContainText(user.username)
    await page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
    await expect(page.getByText(/Phiên đăng nhập không còn hiệu lực/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Đăng nhập để xem bảng xếp hạng' })).toBeVisible()
    await second.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
    await expect(second.getByRole('heading', { name: 'Chưa có thành tích để xếp hạng' })).toBeVisible()
    const codes = await second.evaluate(async ({ url, creds }) => {
      const socket = new WebSocket(url)
      const next = (type: string) => new Promise<Record<string, string | { code: string }>>(resolve => {
        socket.addEventListener('message', event => {
          const result = JSON.parse(event.data)
          if (result.type === type) resolve(result)
        })
      })
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve()
        socket.onerror = () => reject(new Error('QA WebSocket unavailable'))
      })
      const req = async (message: object, reply: string) => { const pending = next(reply); socket.send(JSON.stringify(message)); return pending }
      const auth = await req({ type: 'LOGIN', ...creds }, 'LOGIN_RESULT')
      const invalidPage = await req({ type: 'GET_LEADERBOARD', offset: -1 }, 'LEADERBOARD_RESULT')
      const distant = await req({ type: 'GET_LEADERBOARD', offset: 60 }, 'LEADERBOARD_RESULT')
      const logout = await req({ type: 'LOGOUT' }, 'LOGOUT_RESULT')
      const old = await req({ type: 'GET_LEADERBOARD', session_id: auth.session_id }, 'LEADERBOARD_RESULT')
      socket.close()
      const code = (value: typeof old) => typeof value.error === 'object' ? value.error.code : value.error_code
      return { login: auth.status, logout: logout.status, old: code(old), invalidPage: code(invalidPage),
        distant: (distant.payload as unknown as { count: number; offset: number }).count }
    }, { url: gatewayUrl, creds: user })
    expect(codes).toEqual({ login: 'ok', logout: 'ok', old: 'UNAUTHORIZED', invalidPage: 'INVALID_PAGE', distant: 0 })
    await second.reload()
    await expect(second.getByRole('heading', { name: 'Đăng nhập để xem bảng xếp hạng' })).toBeVisible()
  })
})

async function rankedCommand(step: 'many' | 'advance' | 'inspect' | 'restart'): Promise<BoardRow[]> {
  const dir = process.env.P20_QA_DIR ?? ''
  if (!/^\/home\/van\/LTM-Arena100-(?:p20\/run\.[A-Za-z0-9]+|(?:p2[234]|p24g)\/run\.[A-Za-z0-9]+\/regression\/run\.[A-Za-z0-9]+)$/.test(dir))
    throw new Error('QA directory missing')
  const ipv4 = process.env.P20_QA_IPV4 === '1'
  const target = ipv4 ? 'van@192.168.56.102' : 'van@fe80::a00:27ff:fe86:3e66%23'
  const command = step === 'restart' ? 'bash ' + dir + '/restart-ranked.sh'
    : 'python3 ' + dir + '/p20_leaderboard.py ' + step
  const container = process.env.P20_QA_CONTAINER
  if (container && !/^arena100-p21-qa-[a-z\d-]+$/.test(container)) throw new Error('Invalid QA container name')
  const { stdout } = container
    ? await promisify(execFile)('docker.exe', ['exec', container, ...command.split(' ')])
    : await promisify(execFile)('ssh.exe',
      [ipv4 ? '-4' : '-6', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'HostKeyAlias=192.168.56.102', target, command])
  return step === 'restart' ? [] : JSON.parse(stdout) as BoardRow[]
}

test.describe('Prompt 20 BXH qua SQLite riêng', () => {
  test.skip(!fixtureEnabled, 'Cần dữ liệu kiểm thử SQLite Ubuntu')
  test.beforeEach(() => startGateway(process.env.P20_RANK_TCP_PORT))
  test.afterEach(stopGateway)
  test('LB02–LB09, LB12–LB15: một người, đồng hạng, cập nhật và restart', async ({ page }) => {
    test.setTimeout(90_000)
    const user = { username: 'p20_rank01', password: process.env.P20_RANK_PASSWORD ?? '' }
    async function openBoard() {
      await page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
      await expect(page.getByRole('table')).toBeVisible()
    }
    async function assertRows(expected: BoardRow[]) {
      const rows = page.locator('tbody tr')
      await expect(rows).toHaveCount(expected.length)
      const numbers = new Intl.NumberFormat('vi-VN')
      await expect.poll(() => rows.evaluateAll(elements => elements.map(row => {
        const cells = row.querySelectorAll('td')
        return [cells[0]?.textContent, cells[1]?.querySelector('.table-player > span:last-child')?.firstChild?.textContent,
          cells[2]?.textContent]
      }))).toEqual(expected.map(row => [String(row.rank), row.username, numbers.format(row.total_points)]))
    }
    await open(page, '/login')
    await login(page, user)
    await expect(page.locator('.header-user')).toContainText(user.username)
    await openBoard()
    const one = await rankedCommand('inspect')
    expect(one).toEqual([{ username: user.username, total_points: 300, rank: 1 }])
    await assertRows(one)
    await expect(page.getByRole('region', { name: 'Top 3' }).locator('.podium-card')).toHaveCount(1)
    await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ' }).click()
    await expect(page.getByText('Hạng 1 · 300 điểm mang về')).toBeVisible()
    await openBoard()

    const many = await rankedCommand('many')
    expect(many).toHaveLength(23)
    expect(many.slice(0, 2).map(row => row.rank)).toEqual([1, 1])
    expect(many.slice(19, 21).map(row => row.rank)).toEqual([20, 20])
    await page.getByRole('button', { name: 'Làm mới BXH' }).click()
    await assertRows(many.slice(0, 20))
    await expect(page.locator('tr[data-current]')).toContainText(user.username)
    await capture(page, 'leaderboard-ties')
    await page.getByRole('button', { name: 'Tiếp' }).click()
    await assertRows(many.slice(20))
    await expect(page.getByRole('button', { name: 'Tiếp' })).toBeDisabled()
    await page.getByRole('button', { name: 'Trước' }).click()
    await assertRows(many.slice(0, 20))

    const after = await rankedCommand('advance')
    expect(after[0]).toEqual({ username: user.username, total_points: 370, rank: 1 })
    expect(after.find(row => row.username === 'p20_rank22')?.total_points).toBe(90)
    expect(after.find(row => row.username === 'p20_rank23')?.total_points).toBe(90)
    await page.getByRole('button', { name: 'Làm mới BXH' }).click()
    await assertRows(after.slice(0, 20))
    await checkLayout(page, 'leaderboard-ranked')

    await rankedCommand('restart')
    await expect(page.getByRole('heading', { name: 'Đăng nhập để xem bảng xếp hạng' })).toBeVisible()
    await open(page, '/login')
    const retry = page.getByRole('button', { name: 'Kết nối lại' })
    if (await retry.isVisible()) await retry.click()
    await login(page, user)
    await expect(page.locator('.header-user')).toContainText(user.username)
    await openBoard()
    await assertRows(after.slice(0, 20))
  })
})

test.describe('Prompt 20 lỗi upstream thật', () => {
  test.skip(!fixtureEnabled, 'Cần cổng QA Ubuntu dành riêng cho upstream offline')
  test.afterEach(stopGateway)
  test('CON01–CON02, CON08: Gateway offline rồi C Server offline', async ({ page }) => {
    await open(page, '/login')
    await expect(page.getByRole('alert')).toHaveText('Không mở được kết nối tới Gateway.')
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeDisabled()
    await startGateway(process.env.P20_OFFLINE_TCP_PORT)
    await page.getByRole('button', { name: 'Kết nối lại' }).click()
    await expect(page.getByRole('alert')).toHaveText('Gateway không kết nối được C Server.')
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeDisabled()
    await capture(page, 'connection-offline')
  })
})
