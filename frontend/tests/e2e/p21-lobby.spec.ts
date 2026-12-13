import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'

const origin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const gatewayPort = process.env.ARENA_E2E_GATEWAY_PORT ?? '3001'
const endpoint = 'ws://127.0.0.1:' + gatewayPort + '/ws'
const qa = !!process.env.P21_TWO_PORT
let gateway: ChildProcess | undefined

type Seat = { user_id: number; player_number: number; ready: boolean; is_host: boolean }
type Frame = { type: string; status?: string; match_id?: number; phase?: string; remaining_seconds?: number;
  countdown_id?: number; players?: Seat[]; player_count?: number; error?: { code: string };
  message?: string; username?: string; payload?: { content?: string; question_id?: number; options?: object } }
type Metrics = { activeWS: number; activeTCP: number; activeRoutes: number; bufferedBytes: number; transportErrors: number }
type Wire = { on(event: 'message', callback: (frame: { toString(): string }) => void): void;
  once(event: 'open' | 'error' | 'close', callback: () => void): void;
  send(frame: string): void; close(code?: number): void }
const require = createRequire(new URL('../../../gateway/package.json', import.meta.url))
const openBots = new Set<Wire>()

function metrics(command: 'metrics' | 'shutdown') {
  const child = gateway!
  return new Promise<Metrics>(resolve => {
    child.once('message', value => resolve(value as Metrics))
    child.send(command)
  })
}

async function start(port: string | undefined) {
  if (!port) throw new Error('Thiếu cổng QA Prompt 21')
  gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: gatewayPort,
      TCP_PORT: port, MAX_CONNECTIONS: '101', ALLOWED_ORIGINS: origin },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  await Promise.race([once(gateway, 'message'), once(gateway, 'exit').then(() => { throw new Error('Gateway QA exited') })])
}

async function screenshot(page: Page, name: string) {
  const folder = process.env.P21_SCREENSHOTS
  if (!folder) return
  await mkdir(folder, { recursive: true })
  await page.screenshot({ path: join(folder, name + '.jpg'), quality: 87, animations: 'disabled' })
}

async function client(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => {
    const Native = window.WebSocket
    class Observed extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (new URL(this.url).pathname === '/ws') Reflect.set(window, 'qaLobbySocket', this)
      }
    }
    window.WebSocket = Observed
  })
  const page = await context.newPage()
  const events: Frame[] = []
  const sends: string[] = []
  const routes: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.name))
  page.on('websocket', socket => {
    if (!socket.url().endsWith('/ws')) return
    routes.push(socket.url())
    socket.on('framesent', frame => sends.push((JSON.parse(frame.payload.toString()) as Frame).type))
    socket.on('framereceived', frame => {
      const value = JSON.parse(frame.payload.toString()) as Frame
      if (!['LOGIN_RESULT', 'REGISTER_RESULT'].includes(value.type)) events.push(value)
    })
  })
  const username = 'p21_' + randomBytes(14).toString('hex')
  const password = randomBytes(12).toString('hex')
  await page.goto(origin + '/register')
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
  return { page, context, events, sends, routes, username, errors }
}

type Player = Awaited<ReturnType<typeof client>>
const roster = (p: Player) => p.page.locator('.seat[data-slot=occupied]')
const readySlots = (p: Player) => p.page.locator('.seat[data-ready]')
const myNumber = (p: Player) => p.page.locator('.seat[data-me] .seat-number').innerText()
const startButton = (p: Player) => p.page.getByRole('button', { name: 'Bắt đầu trận đấu' })
const room = (p: Player) => p.page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Phòng chờ' })
async function sendRaw(p: Player, frame: object) {
  await p.page.evaluate(value => (Reflect.get(window, 'qaLobbySocket') as WebSocket).send(JSON.stringify(value)), frame)
}
async function joinRoom(p: Player, double = false) {
  const link = p.page.getByRole('link', { name: 'Tham gia đấu trường' })
  if (double) await link.evaluate(node => { if (node instanceof HTMLElement) { node.click(); node.click() } })
  else await link.click()
  await expect(p.page).toHaveURL(/\/lobby$/)
  await expect(p.page.locator('.seat[data-me]')).toContainText(p.username)
}
async function ack(p: Player, type: string, error?: string) {
  await expect.poll(() => p.events.some(frame => frame.type === type && (error ? frame.error?.code === error : frame.status === 'ok')))
    .toBe(true)
}
async function ready(p: Player, double = false) {
  const button = p.page.getByRole('button', { name: 'Sẵn sàng', exact: true })
  if (double) await button.evaluate(node => { if (node instanceof HTMLElement) { node.click(); node.click() } })
  else await button.click()
  await ack(p, 'SET_READY_RESULT')
  await expect(p.page.locator('.seat[data-me]')).toHaveAttribute('data-ready', 'true')
}
async function chat(p: Player, message: string) {
  await p.page.getByRole('textbox', { name: 'Tin nhắn', exact: true }).fill(message)
  await p.page.getByRole('textbox', { name: 'Tin nhắn', exact: true }).press('Enter')
}
async function confirmGame(p: Player, number: string) {
  await expect(p.page).toHaveURL(/\/game$/, { timeout: 18_000 })
  await expect(p.page.getByRole('heading', { name: 'Câu mẫu chọn MAIN của Arena100?' })).toBeVisible()
  await expect(p.page.locator('.seat[data-me] .seat-number')).toHaveText(number)
  await expect(p.page.locator('.answer-option')).toHaveCount(4)
  expect(p.events.filter(frame => frame.type === 'GAME_STARTED')).toHaveLength(1)
  expect(p.events.filter(frame => frame.type === 'COUNTDOWN_STARTED').map(frame => frame.remaining_seconds)).toEqual([10])
  expect(p.events.filter(frame => frame.type === 'SELECTION_QUESTION')).toHaveLength(1)
  expect(p.routes).toHaveLength(1)
  expect(p.errors).toEqual([])
}

test.describe('Prompt 21 Lobby C Server thật', () => {
  test.skip(!qa, 'Cần các cổng C QA Prompt 21')
  test.afterEach(async () => {
    for (const bot of openBots) bot.close(1000)
    openBots.clear()
    if (!gateway?.connected) return
    const exited = once(gateway, 'exit')
    expect(await metrics('shutdown')).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0, bufferedBytes: 0, transportErrors: 0 })
    expect((await exited)[0]).toBe(0)
    gateway = undefined
  })

  test('A/D: hai context, chat thật, Ready/START trùng và nhận câu đầu', async ({ browser }) => {
    test.setTimeout(70_000)
    await start(process.env.P21_TWO_PORT)
    const host = await client(browser)
    const guest = await client(browser)
    await joinRoom(host, true)
    expect(host.sends.filter(kind => kind === 'JOIN_LOBBY')).toHaveLength(1)
    await expect(startButton(host)).toBeDisabled()
    await sendRaw(host, { type: 'START_GAME' })
    await ack(host, 'START_GAME_RESULT', 'NOT_ENOUGH_PLAYERS')
    await joinRoom(guest)
    await expect(roster(host)).toHaveCount(2)
    await expect(roster(guest)).toHaveCount(2)
    const hostNumber = await myNumber(host)
    const guestNumber = await myNumber(guest)
    expect(hostNumber).not.toBe(guestNumber)
    for (const number of [hostNumber, guestNumber]) {
      expect(+number).toBeGreaterThanOrEqual(1)
      expect(+number).toBeLessThanOrEqual(100)
    }
    await expect(host.page.locator('.seat[data-me]')).toContainText('Chủ phòng')
    await expect(startButton(guest)).toHaveCount(0)
    await expect(startButton(host)).toBeDisabled()
    await host.page.setViewportSize({ width: 1920, height: 1080 })
    expect(await host.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920)
    await screenshot(host.page, 'two-waiting-host')
    await host.page.setViewportSize({ width: 1440, height: 900 })
    await guest.page.setViewportSize({ width: 1366, height: 768 })
    expect(await guest.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366)
    await screenshot(guest.page, 'guest')
    await sendRaw(guest, { type: 'START_GAME' })
    await ack(guest, 'START_GAME_RESULT', 'UNAUTHORIZED')
    await expect(guest.page.locator('.header-user')).toContainText(guest.username)
    await sendRaw(host, { type: 'START_GAME' })
    await ack(host, 'START_GAME_RESULT', 'NOT_READY')

    const vietnamese = 'Xin chào "Đấu trường" ' + String.fromCharCode(92) + ' chữ Việt'
    await chat(host, vietnamese)
    await expect(guest.page.getByRole('log')).toContainText(vietnamese)
    const message = guest.events.find(frame => frame.type === 'CHAT_EVENT' && frame.message === vietnamese)
    expect(message?.username).toBe(host.username)
    await chat(host, 'Tin gấp thứ hai')
    await expect(host.page.getByRole('alert')).toContainText('750 ms')
    await expect(guest.page.getByRole('log')).not.toContainText('Tin gấp thứ hai')
    const inert = '<script type="text/plain">Tin thử</script>'
    await chat(guest, inert)
    await expect(host.page.getByRole('log')).toContainText(inert)
    await expect(host.page.locator('.chat-lines script')).toHaveCount(0)
    await screenshot(host.page, 'vietnamese-chat')
    const before = host.sends.filter(kind => kind === 'CHAT_SEND').length
    await chat(host, 'ệ'.repeat(171))
    await expect(host.page.getByRole('alert')).toContainText('512 byte')
    await chat(host, 'a'.repeat(513))
    await expect(host.page.getByRole('alert')).toContainText('512 byte')
    expect(host.sends.filter(kind => kind === 'CHAT_SEND')).toHaveLength(before)
    const boundary = 'ệ'.repeat(170) + '"'
    await host.page.waitForTimeout(780)
    await chat(host, boundary)
    await expect(guest.page.getByRole('log')).toContainText(boundary)
    expect(await guest.page.getByRole('log').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)

    const guestId = guest.events.find(frame => frame.players?.length === 2)?.players?.find(player => !player.is_host)?.user_id
    expect(guestId).toBeDefined()
    await sendRaw(host, { type: 'SET_READY', ready: true, user_id: guestId })
    await expect(guest.page.locator('.seat[data-me]')).not.toHaveAttribute('data-ready', 'true')
    await expect(host.page.getByRole('button', { name: 'Hủy sẵn sàng' })).toBeEnabled()
    await host.page.getByRole('button', { name: 'Hủy sẵn sàng' }).click()
    await expect(host.page.getByRole('button', { name: 'Sẵn sàng', exact: true })).toBeEnabled()
    const previousReady = host.sends.filter(kind => kind === 'SET_READY').length
    await ready(host, true)
    expect(host.sends.filter(kind => kind === 'SET_READY')).toHaveLength(previousReady + 1)
    await ready(guest)
    await expect(readySlots(host)).toHaveCount(2)
    await expect(readySlots(guest)).toHaveCount(2)
    await screenshot(host.page, 'two-ready')
    const previousStart = host.sends.filter(kind => kind === 'START_GAME').length
    await startButton(host).evaluate(node => { if (node instanceof HTMLElement) { node.click(); node.click() } })
    await expect(host.page.getByRole('timer')).toHaveText('10s')
    await expect(guest.page.getByRole('timer')).toHaveText('10s')
    expect(host.sends.filter(kind => kind === 'START_GAME')).toHaveLength(previousStart + 1)
    await expect(guest.page.getByRole('textbox', { name: 'Tin nhắn', exact: true })).toBeDisabled()
    await sendRaw(host, { type: 'START_GAME' })
    await ack(host, 'START_GAME_RESULT', 'INVALID_STATE')
    await sendRaw(guest, { type: 'SET_READY', ready: false })
    await ack(guest, 'SET_READY_RESULT', 'INVALID_STATE')
    await expect(readySlots(host)).toHaveCount(2)
    await sendRaw(guest, { type: 'CHAT_SEND', message: 'Bị khóa' })
    await ack(guest, 'CHAT_RESULT', 'CHAT_LOCKED')
    await screenshot(host.page, 'countdown')
    await Promise.all([confirmGame(host, hostNumber), confirmGame(guest, guestNumber)])
    await screenshot(host.page, 'first-question')
    expect(host.sends.filter(kind => kind === 'JOIN_LOBBY')).toHaveLength(1)
    expect(guest.sends.filter(kind => kind === 'JOIN_LOBBY')).toHaveLength(1)
  })

  test('B: ba người, từ chối host rời, LEAVE và JOIN lại', async ({ browser }) => {
    test.setTimeout(65_000)
    await start(process.env.P21_THREE_PORT)
    const [host, guest, third] = await Promise.all([client(browser), client(browser), client(browser)])
    await joinRoom(host)
    await joinRoom(guest)
    await joinRoom(third)
    await expect(roster(host)).toHaveCount(3)
    await guest.page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ' }).click()
    await expect(guest.page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
    await room(guest).click()
    await expect(roster(guest)).toHaveCount(3)
    expect(guest.sends).not.toContain('LEAVE_LOBBY')
    await guest.page.getByRole('button', { name: 'Cập nhật danh sách' }).click()
    await ack(guest, 'GET_LOBBY_RESULT')
    await host.page.getByRole('button', { name: 'Rời phòng' }).click()
    await expect(host.page.getByRole('alert')).toContainText('Chủ phòng chưa thể rời')
    await expect(roster(host)).toHaveCount(3)
    await ready(host)
    await ready(guest)
    await expect(startButton(host)).toBeDisabled()
    await third.page.getByRole('button', { name: 'Rời phòng' }).click()
    await expect(third.page).toHaveURL(origin + '/')
    await expect(roster(host)).toHaveCount(2)
    await joinRoom(third)
    await expect(third.page.locator('.seat[data-me]')).not.toHaveAttribute('data-ready', 'true')
    await third.page.getByRole('button', { name: 'Rời phòng' }).click()
    await expect(roster(guest)).toHaveCount(2)
    await expect(startButton(host)).toBeEnabled()
    await startButton(host).click()
    const joinDenied = third.page.getByRole('link', { name: 'Tham gia đấu trường' })
    await expect(joinDenied).toBeVisible()
    await expect(host.page.getByRole('timer')).toBeVisible()
    await joinDenied.click()
    await expect(third.page.getByRole('alert')).toContainText('Pha hiện tại của phòng')
    await expect(third.page).toHaveURL(origin + '/')
    await expect(host.page).toHaveURL(/\/game$/, { timeout: 18_000 })
    await expect(guest.page).toHaveURL(/\/game$/, { timeout: 18_000 })
  })

  test('C: mất kết nối lúc countdown, Server quay về WAITING', async ({ browser }) => {
    test.setTimeout(55_000)
    await start(process.env.P21_CANCEL_PORT)
    const [host, guest] = await Promise.all([client(browser), client(browser)])
    await joinRoom(host)
    await joinRoom(guest)
    await chat(guest, 'Phiên cũ sẽ được dọn')
    await expect(host.page.getByRole('log')).toContainText('Phiên cũ sẽ được dọn')
    await ready(host)
    await ready(guest)
    await startButton(host).click()
    await expect(host.page.getByRole('timer')).toHaveText('10s')
    await guest.page.evaluate(() => (Reflect.get(window, 'qaLobbySocket') as WebSocket).close(1000))
    await expect(guest.page).toHaveURL(/\/login$/)
    await expect(guest.page.getByRole('alert')).toContainText('Kết nối đã bị gián đoạn')
    await screenshot(guest.page, 'lobby-disconnected')
    await expect(roster(host)).toHaveCount(1)
    await expect(host.page.getByText(/Máy chủ đã hủy đếm ngược/)).toBeVisible({ timeout: 16_000 })
    await expect(host.page.getByRole('timer')).toHaveCount(0)
    await expect(host.page).toHaveURL(/\/lobby$/)
    expect(host.events.some(frame => frame.type === 'GAME_STARTED')).toBe(false)
    await host.page.reload()
    await expect(host.page).toHaveURL(/\/login$/)
    await expect(host.page.getByRole('log')).toHaveCount(0)
  })

  test('load hỗn hợp: hai trình duyệt và 98 bot WebSocket thật', async ({ browser }) => {
    test.setTimeout(115_000)
    await start(process.env.P21_MIX_PORT)
    const Ws = require('ws') as new (url: string, options: { origin: string }) => Wire
    const [host, guest] = await Promise.all([client(browser), client(browser)])
    await joinRoom(host)
    await joinRoom(guest)
    async function bot(index: number) {
      const ws = new Ws(endpoint, { origin })
      openBots.add(ws)
      const events = new Map<string, Frame>()
      ws.on('message', data => {
        const frame = JSON.parse(data.toString()) as Frame
        events.set(frame.type, frame)
      })
      await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
      const name = 'p21_bot' + String(index).padStart(3, '0')
      const password = randomBytes(12).toString('hex')
      async function request(type: string, fields: object = {}) {
        events.delete(type + '_RESULT')
        ws.send(JSON.stringify({ type, ...fields }))
        await expect.poll(() => events.get(type + '_RESULT')?.status, { timeout: 8000 }).toBe('ok')
      }
      await request('REGISTER', { username: name, password })
      await request('LOGIN', { username: name, password })
      await request('JOIN_LOBBY')
      return { ready: () => request('SET_READY', { ready: true }), join: () => request('JOIN_LOBBY'),
        leave: () => request('LEAVE_LOBBY'), events }
    }
    const bots: Awaited<ReturnType<typeof bot>>[] = []
    for (let i = 0; i < 98; i += 14)
      bots.push(...await Promise.all(Array.from({ length: Math.min(14, 98 - i) }, (_, j) => bot(i + j))))
    await expect(roster(host)).toHaveCount(100)
    await expect(roster(guest)).toHaveCount(100)
    const leaving = bots.slice(0, 4)
    await Promise.all(leaving.map(item => item.leave()))
    await expect(roster(host)).toHaveCount(96)
    await expect(roster(guest)).toHaveCount(96)
    await Promise.all(leaving.map(item => item.join()))
    await expect(roster(host)).toHaveCount(100)
    await expect(roster(guest)).toHaveCount(100)
    const hostNumbers = await roster(host).locator('.seat-number').allTextContents()
    expect(new Set(hostNumbers).size).toBe(100)
    expect(await metrics('metrics')).toMatchObject({ activeWS: 100, activeTCP: 100, activeRoutes: 100, transportErrors: 0 })
    await screenshot(host.page, 'lobby-100')
    await guest.page.setViewportSize({ width: 390, height: 844 })
    await expect(guest.page.getByRole('heading', { name: 'Phòng chờ' })).toBeVisible()
    expect(await guest.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(await guest.page.getByRole('region', { name: '100 vị trí phòng chờ' }).evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    await guest.page.getByRole('region', { name: '100 vị trí phòng chờ' }).focus()
    await guest.page.keyboard.press('Tab')
    const guestReady = guest.page.getByRole('button', { name: 'Sẵn sàng', exact: true })
    await expect(guestReady).toBeFocused()
    await expect(guestReady).toHaveCSS('outline-style', 'solid')
    await screenshot(guest.page, 'lobby-mobile')
    const hostNumber = await myNumber(host)
    const guestNumber = await myNumber(guest)
    await Promise.all([ready(host), ready(guest), ...bots.map(item => item.ready())])
    const observed = performance.now()
    await expect(readySlots(host)).toHaveCount(100)
    await expect(readySlots(guest)).toHaveCount(100)
    console.log(JSON.stringify({ p21_mixed: 100, browser_ready_dom_observed_ms: Math.round(performance.now() - observed) }))
    await startButton(host).click()
    await Promise.all([confirmGame(host, hostNumber), confirmGame(guest, guestNumber)])
    await expect.poll(() => bots.filter(item => item.events.has('SELECTION_QUESTION')).length).toBe(98)
  })

  test('JOIN02: yêu cầu JOIN chưa xác thực bị C Server từ chối', async ({ page }) => {
    await start(process.env.P21_GUARD_PORT)
    await page.goto(origin + '/lobby')
    await expect(page).toHaveURL(/\/login$/)
    const code = await page.evaluate(url => new Promise<string>((resolve, reject) => {
      const socket = new WebSocket(url)
      socket.onopen = () => socket.send(JSON.stringify({ type: 'JOIN_LOBBY' }))
      socket.onclose = event => reject(new Error('QA socket closed before JOIN_RESULT (' + event.code + ')'))
      socket.onerror = () => reject(new Error('QA WebSocket unavailable'))
      socket.onmessage = event => {
        const frame = JSON.parse(event.data)
        socket.close(1000)
        resolve(frame.error?.code)
      }
    }), endpoint)
    expect(code).toBe('UNAUTHORIZED')
  })
})
