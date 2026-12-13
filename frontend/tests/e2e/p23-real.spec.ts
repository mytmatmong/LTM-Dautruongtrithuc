import { execFile, fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test as baseTest, type Browser, type Page } from '@playwright/test'

const test = baseTest.extend<{ guestBrowser: Browser }>({
  guestBrowser: async ({ playwright }, use) => {
    const browser = await playwright.chromium.launch()
    try { await use(browser) }
    finally { await browser.close() }
  },
})

const base = Number(process.env.P23_TCP_BASE ?? 0)
const origin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const gatewayPort = process.env.ARENA_E2E_GATEWAY_PORT ?? '3001'
const endpoint = 'ws://127.0.0.1:' + gatewayPort + '/ws'
const require = createRequire(new URL('../../../gateway/package.json', import.meta.url))
type Scope = { match_id?: number; round_id?: number; phase_id?: number; question_id?: number; selection_attempt?: number }
type Frame = Scope & { type: string; status?: string; phase?: string; main_generation?: number; remaining_ms?: number;
  deadline_ms?: number; error?: { code: string }; you?: { user_id: number; role: number; score: number;
    player_number: number; confirmed: boolean; skipped: boolean; skip_remaining: number };
  question?: { payload: Scope & { content?: string } } | null;
  payload?: Scope & { content?: string; reason?: string; rows?: unknown[]; main_generation?: number;
    final_scores?: { bring_home: number; rank: number }[] } }
type Peer = { frames: Frame[] }
type Player = Peer & { page: Page; username: string; routes: string[]; requests: string[];
  login: () => Promise<void>; close: () => Promise<void> }
type BotSocket = { on(event: 'message', callback: (value: { toString(): string }) => void): void;
  once(event: 'open' | 'close' | 'error', callback: () => void): void; close(code: number): void; send(value: string): void }

let gateway: ChildProcess | undefined
let cleanup: (() => Promise<void>)[] = []
let expectedTransportErrors = 0
const timings: Record<string, number[]> = {}

async function metrics(command: 'metrics' | 'shutdown') {
  const response = once(gateway!, 'message')
  gateway!.send(command)
  return (await response)[0]
}

async function start(offset: number) {
  gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: gatewayPort,
      TCP_PORT: String(base + offset), MAX_CONNECTIONS: '101', ALLOWED_ORIGINS: origin },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  await Promise.race([once(gateway, 'message'), once(gateway, 'exit').then(() => { throw new Error('Gateway QA exited') })])
}

function remote(command: string) {
  return promisify(execFile)('ssh.exe', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    'van@192.168.56.102', command])
}

async function receive(peer: Peer, type: string, check: (frame: Frame) => boolean = () => true, timeout = 10_000) {
  const find = () => peer.frames.find(frame => frame.type === type && check(frame))
  await expect.poll(() => !!find(), { timeout, message: type }).toBe(true)
  return find()!
}

async function picture(page: Page, name: string, width = 1440, height = 900) {
  const folder = process.env.P23_SCREENSHOTS
  if (!folder) return
  await page.setViewportSize({ width, height })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await mkdir(folder, { recursive: true })
  await page.screenshot({ path: join(folder, name + '.jpg'), animations: 'disabled', quality: 86 })
}

async function browserPlayer(browser: Browser): Promise<Player> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => {
    class QA extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (new URL(this.url).pathname !== '/ws') return
        const began = performance.now()
        this.addEventListener('open', () => {
          const sample = Reflect.get(window, 'p23ConnectionSample') as ((ms: number) => void) | undefined
          sample?.(performance.now() - began)
        })
        Reflect.set(window, 'p23Socket', this)
        this.addEventListener('message', event => {
          const type = JSON.parse(event.data).type
          if (type === 'ANSWER_ACK' && Reflect.get(window, 'p23DropAnswerAck')) {
            Reflect.set(window, 'p23DropAnswerAck', false)
            event.stopImmediatePropagation()
          }
          if (type === 'RECONNECT_RESULT' && Reflect.get(window, 'p23HoldRecoveryAck')) {
            Reflect.set(window, 'p23HoldRecoveryAck', false)
            Reflect.set(window, 'p23RecoveryAck', event.data)
            event.stopImmediatePropagation()
          }
        })
      }
    }
    window.WebSocket = QA
  })
  const page = await context.newPage()
  await page.exposeFunction('p23ConnectionSample', (duration: number) => {
    (timings.handshake ??= []).push(duration)
  })
  const frames: Frame[] = [], routes: string[] = [], requests: string[] = []
  const errors: string[] = []
  const begun = new Map<string, number>()
  const recorded: Record<string, string> = {
    LOGIN_RESULT: 'LOGIN', RECONNECT_RESULT: 'RECONNECT', MATCH_HISTORY_RESULT: 'GET_MATCH_HISTORY',
    MATCH_DETAIL_RESULT: 'GET_MATCH_DETAIL', LEADERBOARD_RESULT: 'GET_LEADERBOARD',
  }
  page.on('pageerror', error => errors.push(error.name))
  page.on('websocket', socket => {
    if (!socket.url().endsWith('/ws')) return
    routes.push(socket.url())
    const opened = performance.now()
    let first = true
    socket.on('framesent', frame => {
      const type = (JSON.parse(frame.payload.toString()) as Frame).type
      requests.push(type)
      begun.set(type, performance.now())
      if (first) { (timings.routeToFirstRequest ??= []).push(performance.now() - opened); first = false }
    })
    socket.on('framereceived', frame => {
      const message = JSON.parse(frame.payload.toString()) as Frame
      const request = recorded[message.type]
      const sent = request === undefined ? undefined : begun.get(request)
      if (request && sent !== undefined && message.status === 'ok') (timings[request] ??= []).push(performance.now() - sent)
      if (message.type === 'MATCH_STATE') {
        const since = begun.get('RECONNECT')
        if (since !== undefined) (timings.snapshot ??= []).push(performance.now() - since)
      }
      if (message.type !== 'LOGIN_RESULT' && message.type !== 'REGISTER_RESULT') frames.push(message)
    })
  })
  const username = 'q23_' + randomBytes(10).toString('hex')
  const password = randomBytes(12).toString('hex')
  const close = () => page.evaluate(() => new Promise<void>(resolve => {
    const socket = Reflect.get(window, 'p23Socket') as WebSocket | undefined
    if (!socket || socket.readyState === WebSocket.CLOSED) { resolve(); return }
    socket.addEventListener('close', () => resolve(), { once: true })
    socket.close(1000)
  }))
  cleanup.push(async () => {
    if (!page.isClosed()) await close()
    await context.close()
    expect(errors).toEqual([])
  })
  async function login() {
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
    if (await page.getByRole('button', { name: 'Kết nối lại', exact: true }).count())
      await page.getByRole('button', { name: 'Kết nối lại', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
    await page.getByLabel('Tên đăng nhập').fill(username)
    await page.locator('#password').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await expect(page.locator('.header-user')).toContainText(username)
  }
  await page.goto(origin + '/register')
  await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill(username)
  await page.locator('#password').fill(password)
  await page.getByLabel('Xác nhận mật khẩu').fill(password)
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
  await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
  await login()
  return { page, username, frames, routes, requests, close, login }
}

const answer = (player: Player, index = 0) => player.page.locator('.answer-option').nth(index)
const seat = (player: Player) => player.page.locator('.seat[data-me]')
const skip = (player: Player) => player.page.getByRole('button', { name: 'Bỏ qua câu hỏi' })

async function joinRoom(player: Player) {
  await player.page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(seat(player)).toContainText(player.username)
}

const ready = (player: Player) => player.page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
async function begin(host: Player) {
  await host.page.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
  return receive(host, 'SELECTION_QUESTION', () => true, 18_000)
}
const round = (peer: Peer, id: number) => receive(peer, 'ROUND_STARTED', frame => frame.payload?.round_id === id, 38_000)
async function drop(player: Player, photo?: string) {
  const now = performance.now()
  await player.close()
  await expect(player.page).toHaveURL(origin + '/login')
  await expect(player.page.locator('.answer-option')).toHaveCount(0)
  ;(timings.disconnectToLogin ??= []).push(performance.now() - now)
  if (photo) await picture(player.page, photo)
}
async function resume(player: Player, phase: string, pendingPhoto = false) {
  const previous = player.frames.length
  const loginStarted = performance.now()
  await player.login()
  const loginConfirmedAt = performance.now()
  await expect(player.page.getByRole('heading', { name: /Khôi phục trận/ })).toBeVisible()
  if (pendingPhoto) await player.page.evaluate(() => Reflect.set(window, 'p23HoldRecoveryAck', true))
  await player.page.getByRole('button', { name: 'Vào lại trận' }).evaluate(button => {
    if (button instanceof HTMLElement) { button.click(); button.click() }
  })
  const peer = { frames: [] as Frame[] }
  await expect.poll(() => {
    peer.frames = player.frames.slice(previous)
    return peer.frames.some(frame => frame.type === 'MATCH_STATE')
  }).toBe(true)
  const snapshot = await receive(peer, 'MATCH_STATE')
  expect(snapshot.phase).toBe(phase)
  expect(JSON.stringify(snapshot)).not.toMatch(/"(?:session_id|password|correct_answer)"/)
  if (snapshot.question) expect(snapshot.question.payload).not.toHaveProperty('correct_choice')
  if (pendingPhoto) {
    await expect(player.page.getByText('Đang khôi phục trận…')).toBeVisible()
    await expect(player.page.locator('.answer-option')).toHaveCount(0)
    await picture(player.page, '11-recovering')
    await expect.poll(() => player.page.evaluate(() => !!Reflect.get(window, 'p23RecoveryAck'))).toBe(true)
    await player.page.evaluate(() => {
      const socket = Reflect.get(window, 'p23Socket') as WebSocket
      const data = Reflect.get(window, 'p23RecoveryAck')
      Reflect.deleteProperty(window, 'p23RecoveryAck')
      socket.dispatchEvent(new MessageEvent('message', { data }))
    })
  }
  await expect(player.page).toHaveURL(origin + '/game')
  await expect(player.page.getByText('Đã khôi phục trận đấu từ máy chủ.')).toBeVisible()
  expect(peer.frames.findIndex(frame => frame.type === 'RECONNECT_RESULT')).toBeGreaterThan(peer.frames.indexOf(snapshot))
  ;(timings.manualLoginToRestored ??= []).push(performance.now() - loginStarted)
  ;(timings.loginConfirmedToRestored ??= []).push(performance.now() - loginConfirmedAt)
  return snapshot
}
async function choose(player: Player, index = 0) { await answer(player, index).click() }
async function raw(player: Player, message: object) {
  await player.page.evaluate(value => (Reflect.get(window, 'p23Socket') as WebSocket).send(JSON.stringify(value)), message)
}

test.describe('Prompt 23 với C Server và Gateway thật', () => {
  test.skip(!base, 'Cần các cổng QA Prompt 23')
  test.afterEach(async () => {
    const callbacks = cleanup
    cleanup = []
    const closed = await Promise.allSettled(callbacks.map(close => close()))
    if (gateway?.connected) {
      const exited = once(gateway, 'exit')
      expect(await metrics('shutdown')).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0,
        bufferedBytes: 0, transportErrors: expectedTransportErrors, overloads: 0 })
      expect((await exited)[0]).toBe(0)
      gateway = undefined
    }
    expect(closed.every(item => item.status === 'fulfilled')).toBe(true)
    expectedTransportErrors = 0
    console.log(JSON.stringify({ event: 'p23-browser-timings', samples: timings }))
    for (const key of Object.keys(timings)) delete timings[key]
  })

  test('A/B/C/G: MAIN phục hồi, SUB mất ACK, chơi hết trận và xem lại sau restart', async ({ browser }) => {
    test.setTimeout(110_000)
    await start(0)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(browser)])
    await host.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
    await expect(host.page.getByText('Chưa có trận đã hoàn thành')).toBeVisible()
    await picture(host.page, '06-history-empty', 1920, 1080)
    await host.page.getByRole('link', { name: 'Trang chủ', exact: true }).click()
    for (const player of [host, guest]) await joinRoom(player)
    const hostSeat = (await seat(host).locator('.seat-number').innerText()).trim()
    const guestSeat = (await seat(guest).locator('.seat-number').innerText()).trim()
    await Promise.all([ready(host), ready(guest)])
    await begin(host)
    await choose(host)
    const first = await round(host, 1)
    await raw(host, { type: 'GET_MATCH_DETAIL', match_id: first.match_id, section: 'ROUNDS' })
    const active = await receive(host, 'MATCH_DETAIL_RESULT', frame => frame.error?.code === 'MATCH_NOT_AVAILABLE')
    expect(active.payload).toBeUndefined()
    await drop(host, '09-10-disconnect-login')
    const recoveredMain = await resume(host, 'ROUND_ACTIVE', true)
    expect(recoveredMain.you).toMatchObject({ role: 1, player_number: Number(hostSeat), score: 0, skip_remaining: 1, confirmed: false })
    expect(recoveredMain.remaining_ms).toBeLessThan(30_000)
    expect(recoveredMain.question?.payload.question_id).toBe(first.payload?.question_id)
    await expect(answer(host)).toBeEnabled()
    await picture(host.page, '12-recovered-main')

    await guest.page.evaluate(() => Reflect.set(window, 'p23DropAnswerAck', true))
    await choose(guest)
    await receive(guest, 'ANSWER_ACK', frame => frame.status === 'ok')
    await expect(guest.page.getByText('Đang chờ máy chủ xác nhận…')).toBeVisible()
    await drop(guest)
    const recoveredSub = await resume(guest, 'ROUND_ACTIVE')
    expect(recoveredSub.you).toMatchObject({ role: 2, player_number: Number(guestSeat), confirmed: true })
    expect(recoveredSub.remaining_ms).toBeLessThan(15_000)
    await expect(answer(guest)).toBeDisabled()
    await expect(guest.page.getByText(/Đã gửi đáp án/)).toBeVisible()
    await picture(guest.page, '13-14-recovered-sub-confirmed', 1366, 768)
    await picture(guest.page, '16-mobile-gameplay', 390, 844)
    expect(guest.requests.filter(type => type === 'ANSWER_SUBMIT')).toHaveLength(1)
    await choose(host)
    await round(host, 2)
    await expect(guest.page.locator('.seat[data-slot=occupied]')).toHaveCount(2)
    await expect(seat(guest)).toHaveAttribute('data-score', '10')
    await Promise.all([choose(host), choose(guest, 1)])
    await expect(guest.page.getByText('Bạn đã bị loại. Điểm mang về 0.')).toBeVisible()
    await picture(guest.page, '04-eliminated')
    const finished = await receive(host, 'GAME_FINISHED')
    expect(finished.payload?.final_scores).toEqual([expect.objectContaining({ bring_home: 30, rank: 1 })])
    await expect(host.page.getByText('Người thắng:')).toContainText(host.username)
    await picture(host.page, '01-main-wins')
    await expect(guest.page).toHaveURL(origin + '/')
    await expect(guest.page.locator('.header-user')).toContainText(guest.username)
    expect(guest.frames.some(frame => frame.type === 'GAME_FINISHED')).toBe(false)
    await host.page.getByRole('link', { name: 'Chi tiết trận', exact: true }).click()
    await expect(host.page.getByRole('heading', { name: 'Tổng quan trận' })).toBeVisible()
    await host.page.getByRole('button', { name: 'Kết quả của bạn' }).click()
    await expect(host.page.getByRole('row').filter({ hasText: host.username })).toContainText('30')
    await host.page.getByRole('button', { name: 'Các lượt thi' }).click()
    await expect(host.page.getByText('Điểm của bạn 10 → 30')).toBeVisible()
    await picture(host.page, '08-detail', 390, 844)
    await guest.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
    await expect(guest.page.getByText('0 điểm mang về', { exact: true })).toBeVisible()
    await guest.page.getByRole('link', { name: /Xem chi tiết trận/ }).click()
    await guest.page.getByRole('button', { name: 'Kết quả của bạn' }).click()
    await expect(guest.page.getByRole('row').filter({ hasText: guest.username })).toContainText('Bị loại')
    const stranger = await browserPlayer(browser)
    await stranger.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
    await expect(stranger.page.getByText('Chưa có trận đã hoàn thành')).toBeVisible()
    await stranger.page.goto(origin + '/history/' + finished.match_id)
    await expect(stranger.page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
    await stranger.login()
    await expect(stranger.page).toHaveURL(origin + '/history/' + finished.match_id)
    await expect(stranger.page.getByRole('alert')).toContainText('không có quyền xem')
    await raw(stranger, { type: 'GET_MATCH_DETAIL', match_id: finished.match_id, section: 'SUMMARY' })
    await receive(stranger, 'MATCH_DETAIL_RESULT', frame => frame.error?.code === 'MATCH_NOT_AVAILABLE')
    await stranger.page.goto(origin + '/history/999998')
    await stranger.login()
    await expect(stranger.page.getByRole('alert')).toContainText('không có quyền xem')
    await raw(host, { type: 'RECONNECT', match_id: finished.match_id })
    await receive(host, 'RECONNECT_RESULT', frame => frame.error?.code === 'MATCH_NOT_ACTIVE')
    await host.page.getByRole('link', { name: 'Về lịch sử', exact: true }).click()
    const archivedLink = 'Xem chi tiết trận ' + finished.match_id
    await expect(host.page.getByRole('link', { name: archivedLink })).toBeVisible()
    await host.page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
    await expect(host.page.getByRole('row').filter({ hasText: host.username })).toContainText('30')

    const snapshot = process.env.P23_VM_DIR
    if (snapshot && /^\/home\/van\/LTM-Arena100-(?:p2[34]|p24g)\/run\.[A-Za-z0-9]+$/.test(snapshot)) {
      await Promise.all([host.close(), guest.close(), stranger.close()])
      await remote('bash ' + snapshot + '/p23-server.sh restart 43431')
      await host.page.goto(origin + '/login')
      await host.login()
      await host.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
      await expect(host.page.getByRole('link', { name: archivedLink })).toBeVisible()
      await host.page.getByRole('link', { name: archivedLink }).click()
      await host.page.getByRole('button', { name: 'Kết quả của bạn' }).click()
      await expect(host.page.getByRole('row').filter({ hasText: host.username })).toContainText('30')
      await host.page.getByRole('link', { name: 'Bảng xếp hạng', exact: true }).click()
      await expect(host.page.getByRole('row').filter({ hasText: host.username })).toContainText('30')
    }
  })

  test('D/E: phục hồi chọn MAIN, bỏ qua và công bố MAIN kế nhiệm', async ({ browser }) => {
    test.setTimeout(120_000)
    await start(1)
    const group = await Promise.all([browserPlayer(browser), browserPlayer(browser), browserPlayer(browser)])
    const [host, guest, other] = group
    for (const player of group) await joinRoom(player)
    await Promise.all(group.map(ready))
    await begin(host)
    await drop(guest)
    const selection = await resume(guest, 'SELECTING_MAIN')
    expect(selection.remaining_ms).toBeLessThan(15_000)
    await expect(answer(guest)).toBeEnabled()
    await choose(host)
    await receive(host, 'ROLE_ASSIGNED', () => true, 20_000)
    await drop(other)
    const announce = await resume(other, 'ANNOUNCING_MAIN')
    expect(announce.question).toBeNull()
    await round(host, 1)
    await skip(host).click()
    await receive(host, 'SKIP_RESULT', frame => frame.status === 'ok')
    await drop(host)
    const skipped = await resume(host, 'ROUND_ACTIVE')
    expect(skipped.you).toMatchObject({ skipped: true, confirmed: true, skip_remaining: 0 })
    await expect(answer(host)).toBeDisabled()
    await expect(skip(host)).toHaveCount(0)
    await Promise.all([choose(guest), choose(other)])
    await round(host, 2)
    await expect(skip(host)).toHaveCount(0)
    await choose(guest)
    await receive(guest, 'ANSWER_ACK', frame => frame.payload?.round_id === 2)
    await Promise.all([choose(other), choose(host, 1)])
    await receive(other, 'ROUND_RESULT', frame => frame.round_id === 2)
    await drop(other)
    const result = await resume(other, 'ROUND_ANNOUNCING')
    expect(result.question).toBeNull()
    await expect(other.page.getByRole('heading', { name: 'Kết quả lượt' })).toBeVisible()
    await receive(guest, 'MAIN_CHANGED')
    await drop(guest)
    const successor = await resume(guest, 'ANNOUNCING_SUCCESSOR')
    expect(successor.main_generation).toBe(2)
    expect(successor.you).toMatchObject({ role: 1, score: 20, skip_remaining: 1 })
    await round(guest, 3)
    await expect(seat(guest)).toHaveAttribute('data-score', '20')
    await drop(guest)
    const next = await resume(guest, 'ROUND_ACTIVE')
    expect(next.round_id).toBe(3)
    expect(next.main_generation).toBe(2)
    await Promise.all([choose(guest), choose(other, 1)])
    await receive(guest, 'GAME_FINISHED', frame => frame.payload?.reason === 'MAIN_CORRECT_LAST_SUB')
    await guest.page.getByRole('link', { name: 'Chi tiết trận', exact: true }).click()
    await guest.page.getByRole('button', { name: 'Các lượt thi' }).click()
    await expect(guest.page.getByText(/MAIN kế nhiệm #/)).toBeVisible()
    await expect(guest.page.getByRole('heading', { name: 'Lượt 3', exact: true })).toBeVisible()
    await drop(guest)
  })

  test('ca 100 người: hai Chromium và 98 bot, MAIN phục hồi sau khi slot được trả', async ({ browser, guestBrowser }) => {
    test.setTimeout(140_000)
    await start(2)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(guestBrowser)])
    for (const player of [host, guest]) await joinRoom(player)
    const Ws = require('ws') as new (url: string, config: { origin: string }) => BotSocket
    async function connect(index: number) {
      const socket = new Ws(endpoint, { origin })
      const peer: Peer = { frames: [] }
      socket.on('message', data => {
        const frame = JSON.parse(data.toString()) as Frame
        peer.frames.push(frame.type === 'REGISTER_RESULT' || frame.type === 'LOGIN_RESULT'
          ? { type: frame.type, status: frame.status } : frame)
      })
      const closed = new Promise<void>(resolve => socket.once('close', resolve))
      cleanup.push(async () => { socket.close(1000); await closed })
      await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
      const send = (type: string, fields: object = {}) => socket.send(JSON.stringify({ type, ...fields }))
      async function request(type: string, fields: object = {}) {
        send(type, fields)
        await receive(peer, type + '_RESULT', frame => frame.status === 'ok')
      }
      const auth = { username: 'b23_' + index + '_' + randomBytes(4).toString('hex'), password: randomBytes(12).toString('hex') }
      await request('REGISTER', auth)
      await request('LOGIN', auth)
      await request('JOIN_LOBBY')
      return { ...peer, send, request }
    }
    const bots: Awaited<ReturnType<typeof connect>>[] = []
    for (let offset = 0; offset < 98; offset += 14)
      bots.push(...await Promise.all(Array.from({ length: Math.min(14, 98 - offset) }, (_, i) => connect(offset + i))))
    await expect(host.page.locator('.seat[data-slot=occupied]')).toHaveCount(100)
    await Promise.all([ready(host), ready(guest), ...bots.map(bot => bot.request('SET_READY', { ready: true }))])
    await begin(host)
    await choose(host)
    const live = await round(host, 1)
    expect(await metrics('metrics')).toMatchObject({ activeWS: 100, activeTCP: 100 })
    const blocked = await browser.newContext()
    cleanup.push(() => blocked.close())
    const probe = await blocked.newPage()
    const attempts: string[] = []
    probe.on('websocket', socket => attempts.push(socket.url()))
    expectedTransportErrors = 1
    await probe.goto(origin + '/login')
    await expect(probe.getByRole('alert')).toContainText('Có thể đã đủ kết nối TCP')
    await expect(probe.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeDisabled()
    await picture(probe, '15-capacity-denied')
    expect(attempts).toHaveLength(1)
    await drop(host)
    const releasedAt = performance.now()
    await expect.poll(async () => Number((await remote('ss -H -tn state established sport = :43433 | wc -l')).stdout),
      { timeout: 5000 }).toBe(99)
    ;(timings.slotObserved ??= []).push(performance.now() - releasedAt)
    const restored = await resume(host, 'ROUND_ACTIVE')
    expect(restored.you?.role).toBe(1)
    expect(await metrics('metrics')).toMatchObject({ activeWS: 100, activeTCP: 100 })
    await expect(host.page.locator('.seat[data-slot=occupied]')).toHaveCount(100)
    await expect(answer(host)).toBeEnabled()
    bots.forEach(bot => bot.send('ANSWER_SUBMIT', { match_id: live.match_id, round_id: live.payload?.round_id,
      phase_id: live.payload?.phase_id, question_id: live.payload?.question_id, choice: 'B' }))
    await Promise.all([choose(host), choose(guest, 1)])
    const result = await receive(host, 'GAME_FINISHED', frame => frame.payload?.reason === 'MAIN_CORRECT_LAST_SUB')
    expect(result.payload?.final_scores).toEqual([expect.objectContaining({ bring_home: 1000, rank: 1 })])
    await expect(host.page).toHaveURL(origin + '/results')
    expect(host.routes).toHaveLength(2)
    expect(host.requests.filter(type => type === 'RECONNECT')).toHaveLength(1)
  })

  test('kết quả đồng hạng khi hết câu, chi tiết và bảo vệ dữ liệu phiên', async ({ browser }) => {
    test.setTimeout(85_000)
    await start(3)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(browser)])
    for (const player of [host, guest]) await joinRoom(player)
    await Promise.all([ready(host), ready(guest)])
    await begin(host)
    await choose(host)
    await round(host, 1)
    await Promise.all([choose(host), choose(guest)])
    const finished = await receive(host, 'GAME_FINISHED', frame => frame.payload?.reason === 'QUESTION_BANK_EXHAUSTED')
    expect(finished.payload?.final_scores?.map(row => [row.bring_home, row.rank])).toEqual([[10, 1], [10, 1]])
    await expect(host.page.getByText('Đã hết ngân hàng câu hỏi.')).toBeVisible()
    await picture(host.page, '05-exhaustion-tie')
    await host.page.getByRole('link', { name: 'Chi tiết trận', exact: true }).click()
    await host.page.getByRole('button', { name: 'Người chơi', exact: true }).click()
    await expect(host.page.getByRole('row')).toHaveCount(3)
    expect(await host.page.evaluate(() => ({
      local: Object.keys(localStorage), session: Object.keys(sessionStorage), url: location.search,
    }))).toEqual({ local: [], session: [], url: '?section=PLAYERS' })
    await host.page.getByRole('button', { name: 'Đăng xuất' }).click()
    await expect(host.page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
    await expect(host.page.getByRole('row').filter({ hasText: guest.username })).toHaveCount(0)
  })

  test('lịch sử nhiều trang từ SQLite, thứ tự và lỗi trận chưa chốt', async ({ browser }) => {
    const directory = process.env.P23_VM_DIR
    test.skip(!directory, 'Cần snapshot Ubuntu riêng cho fixture phân trang')
    test.setTimeout(45_000)
    if (!/^\/home\/van\/LTM-Arena100-(?:p2[34]|p24g)\/run\.[A-Za-z0-9]+$/.test(directory!)) throw new Error('Invalid QA snapshot')
    await start(4)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(browser)])
    if (![host.username, guest.username].every(name => /^q23_[a-f0-9]{20}$/.test(name))) throw new Error('Invalid QA account')
    await remote('python3 ' + directory + '/vb/tests/p23_seed_history.py ' + directory + ' ' + host.username + ' ' + guest.username)
    await host.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
    const links = host.page.getByRole('link', { name: /Xem chi tiết trận/ })
    await expect(links).toHaveCount(20)
    await expect(links.first()).toHaveText('Xem chi tiết trận 23')
    await expect(host.page.getByText('32 điểm mang về · Hạng 1', { exact: true })).toBeVisible()
    await picture(host.page, '07-history-many', 1366, 768)
    await host.page.getByRole('button', { name: 'Trang tiếp' }).click()
    await expect(links).toHaveCount(3)
    await expect(links.first()).toHaveText('Xem chi tiết trận 3')
    await expect(host.page.getByRole('button', { name: 'Trang tiếp' })).toBeDisabled()
    await picture(host.page, '16-mobile-history', 390, 844)
    await host.page.getByRole('button', { name: 'Trang trước' }).click()
    await expect(links.first()).toHaveText('Xem chi tiết trận 23')
    await raw(host, { type: 'GET_MATCH_DETAIL', match_id: 24, section: 'ROUNDS' })
    const denied = await receive(host, 'MATCH_DETAIL_RESULT', frame => frame.error?.code === 'MATCH_NOT_AVAILABLE')
    expect(denied.payload).toBeUndefined()
    await guest.page.getByRole('link', { name: /Lịch sử thi đấu/ }).click()
    await expect(guest.page.getByText('0 điểm mang về', { exact: true })).toHaveCount(20)
  })

  test('SUB thắng và trận tiếp theo không có người thắng', async ({ browser }) => {
    test.setTimeout(110_000)
    await start(3)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(browser)])
    for (const player of [host, guest]) await joinRoom(player)
    await Promise.all([ready(host), ready(guest)])
    const initial = await begin(host)
    await choose(host)
    await round(host, 1)
    await Promise.all([choose(host, 1), choose(guest)])
    const won = await receive(guest, 'GAME_FINISHED', frame => frame.payload?.reason === 'SOLE_CORRECT_SUB')
    await expect(guest.page.getByText('Người thắng:')).toContainText(guest.username)
    await picture(guest.page, '02-sub-wins')
    await expect(host.page).toHaveURL(origin + '/')
    await guest.page.getByRole('link', { name: 'Về trang chủ', exact: true }).click()
    for (const player of [host, guest]) await joinRoom(player)
    await Promise.all([ready(host), ready(guest)])
    await host.page.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
    await receive(host, 'SELECTION_QUESTION', frame => frame.match_id !== initial.match_id, 18_000)
    await choose(host)
    await receive(host, 'ROUND_STARTED', frame => frame.match_id !== won.match_id, 23_000)
    await Promise.all([choose(host, 1), choose(guest, 1)])
    await receive(host, 'MATCH_ENDED_NO_WINNER')
    await expect(host.page.getByText(/Không có người thắng/)).toBeVisible()
    await expect(guest.page.getByText(/Không có người thắng/)).toBeVisible()
    await picture(host.page, '03-no-winner')
  })

  test('F: SUB đã hết hạn bị từ chối phục hồi', async ({ browser }) => {
    test.setTimeout(77_000)
    await start(0)
    const [host, guest] = await Promise.all([browserPlayer(browser), browserPlayer(browser)])
    for (const player of [host, guest]) await joinRoom(player)
    await Promise.all([ready(host), ready(guest)])
    await begin(host)
    await choose(host)
    await round(host, 1)
    await drop(guest)
    await expect(host.page.getByRole('timer')).toHaveText(/^(13|14)s$/, { timeout: 20_000 })
    await guest.login()
    await guest.page.getByRole('button', { name: 'Vào lại trận' }).click()
    await receive(guest, 'RECONNECT_RESULT', frame => frame.error?.code === 'DEADLINE_PASSED')
    await expect(guest.page.getByRole('alert')).toContainText('Đã qua hạn của pha hiện tại')
    await expect(guest.page.locator('.answer-option')).toHaveCount(0)
    await picture(guest.page, '15-deadline-denied')
    await choose(host)
    await receive(host, 'GAME_FINISHED')
    expect(guest.requests.filter(type => type === 'RECONNECT')).toHaveLength(1)
  })
})
