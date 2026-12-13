import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'

const origin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const port = process.env.ARENA_E2E_GATEWAY_PORT ?? '3001'
const wsUrl = 'ws://127.0.0.1:' + port + '/ws'
const tcpBase = Number(process.env.P22_TCP_BASE ?? 0)
type Choice = 'A' | 'B' | 'C' | 'D'
type Payload = { match_id?: number; round_id?: number; phase_id?: number; question_id?: number; selection_attempt?: number;
  main_user_id?: number; main_generation?: number; cycle_round?: number; total_rounds?: number; reason?: string;
  announcement_seconds?: number; user_id?: number; main_timeout?: boolean; pool?: number; discarded?: number;
  correct_choice?: string; correct_answer?: string; timeout?: boolean; active_count?: number; skip_remaining?: number;
  options?: Record<string, string>; players?: { user_id: number; player_number: number; score_units: number }[];
  final_scores?: { user_id: number; bring_home: number; rank: number }[];
  deltas?: { user_id: number; old_score: number; new_score: number; timeout: boolean; status: number }[] }
type Frame = { type: string; status?: string; username?: string; match_id?: number; round_id?: number;
  player_count?: number; remaining_seconds?: number; bring_home?: number; phase?: string;
  error?: { code: string }; payload?: Payload; observedAt?: number }
type Peer = { seen: Frame[] }
type Actor = Peer & { page: Page; close: () => Promise<void>; username: string;
  sent: string[]; routes: string[]; errors: string[] }
type RawSocket = { on(event: 'message', cb: (data: { toString(): string }) => void): void
  once(event: 'open' | 'error' | 'close', cb: () => void): void
  send(data: string): void; close(code: number): void }
const require = createRequire(new URL('../../../gateway/package.json', import.meta.url))
let gateway: ChildProcess | undefined
let cleanup: (() => Promise<void>)[] = []

async function start(offset: number) {
  gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: port,
      TCP_PORT: String(tcpBase + offset), MAX_CONNECTIONS: '100', ALLOWED_ORIGINS: origin, WS_HEARTBEAT_MS: '120000' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  await Promise.race([once(gateway, 'message'), once(gateway, 'exit').then(() => { throw new Error('Gateway QA exited') })])
}

async function gatewayMetrics(command: 'metrics' | 'shutdown') {
  const response = once(gateway!, 'message')
  gateway!.send(command)
  return (await response)[0]
}

async function frame(peer: Peer, type: string, when: (event: Frame) => boolean = () => true, timeout = 9_000) {
  const find = () => peer.seen.find(event => event.type === type && when(event))
  await expect.poll(() => !!find(), { timeout, message: type }).toBe(true)
  return find()!
}

async function raw(player: Actor, value: object) {
  await player.page.evaluate(message => (Reflect.get(window, 'p22socket') as WebSocket).send(JSON.stringify(message)), value)
}

async function photo(actor: Actor, name: string, width = 1440, height = 900) {
  const folder = process.env.P22_SCREENSHOTS
  if (!folder) return
  await actor.page.setViewportSize({ width, height })
  expect(await actor.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await mkdir(folder, { recursive: true })
  await actor.page.screenshot({ path: join(folder, name + '.jpg'), quality: 87, animations: 'disabled' })
}

async function actor(browser: Browser): Promise<Actor> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => {
    class ObservedSocket extends window.WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (new URL(this.url).pathname === '/ws') Reflect.set(window, 'p22socket', this)
      }
    }
    window.WebSocket = ObservedSocket
  })
  const page = await context.newPage()
  const seen: Frame[] = []
  const sent: string[] = []
  const routes: string[] = []
  const errors: string[] = []
  const closeSocket = () => page.evaluate(() => new Promise<void>(resolve => {
    const socket = Reflect.get(window, 'p22socket') as WebSocket | undefined
    if (!socket || socket.readyState >= WebSocket.CLOSED) { resolve(); return }
    socket.addEventListener('close', () => resolve(), { once: true })
    socket.close(1000)
  }))
  cleanup.push(async () => { if (!page.isClosed()) await closeSocket(); await context.close() })
  page.on('pageerror', error => errors.push(error.name))
  page.on('websocket', socket => {
    if (!socket.url().endsWith('/ws')) return
    routes.push(socket.url())
    socket.on('framesent', data => sent.push((JSON.parse(data.payload.toString()) as Frame).type))
    socket.on('framereceived', data => {
      const event = JSON.parse(data.payload.toString()) as Frame
      if (event.type !== 'LOGIN_RESULT' && event.type !== 'REGISTER_RESULT') seen.push({ ...event, observedAt: performance.now() })
    })
  })
  const username = 'q22_' + randomBytes(14).toString('hex')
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
  return { page, seen, close: closeSocket, sent, errors, routes, username }
}

const mySeat = (p: Actor) => p.page.locator('.seat[data-me]')
const mainCard = (p: Actor) => p.page.locator('.main-card')
const options = (p: Actor) => p.page.locator('.answer-option')
const timer = (p: Actor) => p.page.getByRole('timer')
const skip = (p: Actor) => p.page.getByRole('button', { name: 'Bỏ qua câu hỏi' })
const chat = (p: Actor) => p.page.getByRole('textbox', { name: 'Tin nhắn', exact: true })
const startButton = (p: Actor) => p.page.getByRole('button', { name: 'Bắt đầu trận đấu' })
const nav = (p: Actor, label: string) => p.page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: label, exact: true })

async function joinLobby(player: Actor) {
  if (!player.page.url().endsWith('/')) await nav(player, 'Trang chủ').click()
  await player.page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(player.page).toHaveURL(origin + '/lobby')
  await expect(mySeat(player)).toContainText(player.username)
}

async function ready(player: Actor) {
  await player.page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(mySeat(player)).toHaveAttribute('data-ready', 'true')
}

function actionScope(event: Frame) {
  return { match_id: event.match_id, round_id: event.payload?.round_id,
    phase_id: event.payload?.phase_id, question_id: event.payload?.question_id }
}

async function choose(player: Actor, choice: Choice, twice = false) {
  const button = options(player).nth(choice.charCodeAt(0) - 65)
  if (twice) await button.evaluate(node => { if (node instanceof HTMLElement) { node.click(); node.click() } })
  else await button.click()
}

const round = (player: Peer, n: number, match = 1) =>
  frame(player, 'ROUND_STARTED', event => event.match_id === match && event.payload?.round_id === n, 36_000)
const result = (player: Peer, n: number, match = 1) =>
  frame(player, 'ROUND_RESULT', event => event.payload?.match_id === match && event.round_id === n, 37_000)
const final = (player: Peer, reason: string, match = 1) =>
  frame(player, 'GAME_FINISHED', event => event.match_id === match && event.payload?.reason === reason, 14_000)

async function selection(players: [Actor, ...Actor[]], match = 1, attempt = 1) {
  await startButton(players[0]).click()
  await Promise.all(players.map(player => frame(player, 'SELECTION_QUESTION', event => event.match_id === match &&
    event.payload?.selection_attempt === attempt, 16_000)))
  await Promise.all(players.map(player => expect(options(player)).toHaveCount(4)))
}

async function pickMain(host: Actor, sub?: Actor, match = 1, attempt = 1) {
  await choose(host, 'A', true)
  await frame(host, 'SELECTION_ANSWER_RESULT', event => event.status === 'ok' &&
    event.payload?.selection_attempt === attempt && event.payload.match_id === match)
  if (sub) await choose(sub, 'A')
  const assigned = await frame(host, 'ROLE_ASSIGNED', event => event.match_id === match, 18_000)
  expect(assigned.payload?.announcement_seconds).toBe(5)
  await expect(mainCard(host)).toContainText(host.username)
  return assigned.payload!.main_user_id!
}

test.describe('Prompt 22 gameplay với C Server thật', () => {
  test.skip(!tcpBase, 'Cần các cổng C QA Prompt 22')
  test.afterEach(async () => {
    const callbacks = cleanup
    cleanup = []
    const errors = (await Promise.allSettled(callbacks.map(close => close()))).filter(outcome => outcome.status === 'rejected')
    if (gateway?.connected) {
      const exited = once(gateway, 'exit')
      expect(await gatewayMetrics('shutdown')).toMatchObject({
        activeWS: 0, activeTCP: 0, activeRoutes: 0, bufferedBytes: 0, transportErrors: 0, overloads: 0,
      })
      expect((await exited)[0]).toBe(0)
      gateway = undefined
    }
    expect(errors).toEqual([])
  })

  test('A/D/G: chọn lại, SUB timeout, MAIN thắng và trận kế tiếp không người thắng', async ({ browser }) => {
    test.setTimeout(130_000)
    await start(0)
    const [host, guest] = await Promise.all([actor(browser), actor(browser)])
    for (const player of [host, guest]) await joinLobby(player)
    const seat = await mySeat(host).locator('.seat-number').innerText()
    await Promise.all([ready(host), ready(guest)])
    await selection([host, guest])
    await expect(timer(host)).toHaveText('15s')
    await expect(chat(guest)).toBeDisabled()
    await photo(host, '01-selection', 1920, 1080)
    await Promise.all([choose(host, 'B'), choose(guest, 'B')])
    await frame(host, 'SELECTION_RETRY', () => true, 18_000)
    await frame(guest, 'SELECTION_QUESTION', event => event.payload?.selection_attempt === 2)
    expect(host.seen.some(event => event.type === 'PLAYER_ELIMINATED')).toBe(false)
    expect(await pickMain(host, guest, 1, 2)).toBeGreaterThan(0)
    expect(host.sent.filter(type => type === 'SELECTION_ANSWER')).toHaveLength(2)
    await expect(mySeat(host)).toHaveAttribute('data-score', '0')
    await expect(mySeat(host).locator('.seat-number')).toHaveText(seat)
    await photo(host, '02-main-announcement')
    const question = await round(guest, 1)
    expect(Object.keys(question.payload!.options!).sort()).toEqual(['A', 'B', 'C', 'D'])
    expect(question.payload).not.toHaveProperty('correct_choice')
    expect(question.payload).not.toHaveProperty('correct_answer')
    await expect(timer(host)).toHaveText('30s')
    await expect(timer(guest)).toHaveText('15s')
    await expect(skip(guest)).toHaveCount(0)
    await expect(options(host).first()).toBeEnabled()
    await photo(host, '03-main-playing')
    await photo(guest, '04-sub-playing', 1366, 768)
    await photo(guest, '15-mobile', 390, 844)
    await expect(timer(guest)).toHaveText('00s', { timeout: 17_000 })
    await expect(options(guest).first()).toBeDisabled()
    await expect(options(guest).first()).not.toHaveAttribute('data-state', 'correct')
    await raw(guest, { type: 'ANSWER_SUBMIT', ...actionScope(question), choice: 'A' })
    await frame(guest, 'ANSWER_ACK', event => event.error?.code === 'TIMEOUT')
    await choose(host, 'A', true)
    await frame(host, 'ANSWER_ACK', event => event.status === 'ok' && event.payload?.round_id === 1)
    expect(host.sent.filter(type => type === 'ANSWER_SUBMIT')).toHaveLength(1)
    const verdict = await result(host, 1)
    expect(verdict.payload?.deltas?.find(delta => delta.timeout)).toMatchObject({ timeout: true, status: 2 })
    await expect(mySeat(host)).toHaveAttribute('data-score', '20')
    await expect(options(host).first()).toHaveAttribute('data-state', 'correct')
    await photo(host, '08-round-result', 1280, 720)
    await frame(guest, 'PLAYER_ELIMINATED', event => event.bring_home === 0)
    await expect(guest.page.getByText('Bạn đã bị loại. Điểm mang về 0.')).toBeVisible()
    await photo(guest, '09-sub-eliminated')
    const first = await final(host, 'MAIN_CORRECT_LAST_SUB')
    expect(first.payload?.final_scores).toEqual([expect.objectContaining({ bring_home: 20, rank: 1 })])
    await expect(host.page.getByText('Người thắng:')).toContainText(host.username)
    await photo(host, '12-winner')
    await expect(guest.page).toHaveURL(origin + '/')
    expect(guest.seen.some(event => event.type === 'GAME_FINISHED')).toBe(false)
    await expect(guest.page.locator('.header-user')).toContainText(guest.username)

    for (const player of [host, guest]) await joinLobby(player)
    await Promise.all([ready(host), ready(guest)])
    await selection([host, guest], 2)
    await pickMain(host, undefined, 2)
    await round(host, 1, 2)
    await expect(mySeat(host)).toHaveAttribute('data-score', '0')
    await Promise.all([choose(host, 'B'), choose(guest, 'B')])
    for (const player of [host, guest]) {
      await frame(player, 'MATCH_ENDED_NO_WINNER')
      await expect(player.page).toHaveURL(origin + '/')
      await expect(player.page.getByText(/Không có người thắng/)).toBeVisible()
      expect(player.routes).toHaveLength(1)
      expect(player.errors).toEqual([])
    }
  })

  test('B/C: bỏ qua có quỹ điểm, chat công bố và chuyển MAIN theo thứ tự tiếp nhận', async ({ browser }) => {
    test.setTimeout(105_000)
    await start(1)
    const players = await Promise.all([actor(browser), actor(browser), actor(browser), actor(browser)])
    const [host, guest, second, eliminated] = players
    for (const player of players) await joinLobby(player)
    const successorSeat = await mySeat(guest).locator('.seat-number').innerText()
    await Promise.all(players.map(ready))
    await selection(players)
    await pickMain(host)
    await round(host, 1)
    await expect(skip(host)).toBeEnabled()
    await expect(chat(host)).toBeDisabled()
    await choose(host, 'A')
    await frame(host, 'ANSWER_ACK', event => event.status === 'ok')
    await expect(host.page.getByText(/Đã gửi đáp án/)).toBeVisible()
    await expect(options(host).first()).toHaveAttribute('data-state', 'selected')
    await photo(host, '06-answer-confirmed')
    await Promise.all([guest, second, eliminated].map(player => choose(player, 'A')))
    await result(host, 1)
    await expect(chat(host)).toBeEnabled()
    await chat(host).fill('Kiểm tra chat lúc công bố lượt.')
    await chat(host).press('Enter')
    await expect(guest.page.getByRole('log')).toContainText('Kiểm tra chat lúc công bố lượt.')

    const question = await round(host, 2)
    await skip(host).evaluate(button => {
      if (!(button instanceof HTMLButtonElement)) return
      button.click()
      button.click()
      const answer = document.querySelector<HTMLButtonElement>('.answer-option')
      answer?.click()
    })
    await frame(host, 'SKIP_RESULT', event => event.status === 'ok' && event.payload?.round_id === 2)
    expect(host.sent.filter(type => type === 'SKIP_REQUEST')).toHaveLength(1)
    expect(host.sent.filter(type => type === 'ANSWER_SUBMIT')).toHaveLength(1)
    await expect(host.page.getByText(/Máy chủ đã xác nhận bỏ qua/)).toBeVisible()
    await expect(mainCard(host)).toContainText('Bỏ qua còn 1')
    await photo(host, '07-skip-confirmed')
    await raw(guest, { type: 'SKIP_REQUEST', ...actionScope(question) })
    await frame(guest, 'SKIP_RESULT', event => event.error?.code === 'INVALID_ROLE')
    await Promise.all([choose(guest, 'A'), choose(second, 'A'), choose(eliminated, 'B')])
    const skipped = await result(host, 2)
    expect(skipped.payload).toMatchObject({ pool: 15, discarded: 1, active_count: 3 })
    await expect(mySeat(host)).toHaveAttribute('data-score', '5')
    await expect(mySeat(guest)).toHaveAttribute('data-score', '27')
    await expect(guest.page.locator('.round-details')).toContainText('Thay đổi +17')
    await expect(eliminated.page.getByText(/Bạn đã bị loại/)).toBeVisible()
    await expect(chat(eliminated)).toBeDisabled()

    const later = await round(host, 3)
    await expect(mainCard(host)).toContainText('Bỏ qua còn 0')
    await expect(skip(host)).toHaveCount(0)
    await raw(host, { type: 'SKIP_REQUEST', ...actionScope(later) })
    await frame(host, 'SKIP_RESULT', event => event.error?.code === 'SKIP_USED')
    await choose(guest, 'A')
    await frame(guest, 'ANSWER_ACK', event => event.payload?.round_id === 3)
    await Promise.all([choose(host, 'B'), choose(second, 'A')])
    await result(host, 3)
    await expect(host.page.getByText(/Bạn đã bị loại/)).toBeVisible()
    await photo(host, '10-main-eliminated')
    const [change, otherChange] = await Promise.all([frame(guest, 'MAIN_CHANGED'), frame(second, 'MAIN_CHANGED')])
    expect(change.payload).toBeUndefined()
    expect(change).toMatchObject({ main_generation: 2, score: 39, skip_remaining: 1, announcement_seconds: 5 })
    await expect(mainCard(guest)).toContainText(guest.username)
    await expect(mySeat(guest).locator('.seat-number')).toHaveText(successorSeat)
    await expect(chat(guest)).toBeDisabled()
    await photo(guest, '11-successor')
    const [next, otherNext] = await Promise.all([round(guest, 4), round(second, 4)])
    const successorMs = [next.observedAt! - change.observedAt!, otherNext.observedAt! - otherChange.observedAt!]
    expect(successorMs.every(ms => ms > 4500 && ms < 8000)).toBe(true)
    console.log(JSON.stringify({ event: 'p22-successor-duration', browserMs: successorMs.map(Math.round) }))
    expect(next.payload).toMatchObject({ total_rounds: 3, cycle_round: 1, main_generation: 2 })
    await expect(host.page).toHaveURL(origin + '/')
    expect(host.seen.some(event => event.type === 'ROUND_STARTED' && event.payload?.round_id === 4)).toBe(false)
    await Promise.all([choose(guest, 'A'), choose(second, 'B')])
    await result(guest, 4)
    await final(guest, 'MAIN_CORRECT_LAST_SUB')
    await expect(guest.page.getByText('Người thắng:')).toContainText(guest.username)
    expect(players.every(player => player.routes.length === 1 && player.errors.length === 0)).toBe(true)
  })

  for (const transfer of [false, true]) {
    test(transfer ? 'E2: chuyển MAIN ở lượt 20 và chơi lượt 21' : 'E1: hoàn thành chu kỳ MAIN 20 lượt', async ({ browser }) => {
      test.setTimeout(210_000)
      await start(transfer ? 3 : 2)
      const pair = await Promise.all([actor(browser), actor(browser)])
      const [host, second] = pair
      const third = transfer ? await actor(browser) : undefined
      const players: [Actor, Actor, ...Actor[]] = third ? [...pair, third] : pair
      for (const player of players) await joinLobby(player)
      await Promise.all(players.map(ready))
      await selection(players)
      await pickMain(host)
      for (let n = 1; n <= 20; n++) {
        const current = await round(host, n)
        expect(current.payload).toMatchObject({ total_rounds: n - 1, cycle_round: n, main_generation: 1 })
        if (!transfer && n === 1) await skip(host).click()
        else await choose(host, transfer && n === 20 ? 'B' : 'A')
        await choose(second, 'A')
        if (third) {
          await frame(second, 'ANSWER_ACK', event => event.payload?.round_id === n)
          await choose(third, 'A')
        }
        await result(second, n)
      }
      if (third) {
        const current = await round(second, 21)
        expect(current.payload).toMatchObject({ total_rounds: 20, cycle_round: 1, main_generation: 2 })
        await expect(second.page.locator('.game-hud')).toContainText('Lượt 21 · Lượt chu kỳ 1')
        await choose(second, 'A')
        await choose(third, 'B')
        await result(second, 21)
      }
      const completed = await final(second, transfer ? 'MAIN_CORRECT_LAST_SUB' : 'MAIN_CYCLE_COMPLETED')
      expect(completed.payload?.total_rounds).toBe(transfer ? 21 : 20)
      await expect(second.page).toHaveURL(origin + '/results')
      expect(players.every(player => player.routes.length === 1 && player.errors.length === 0)).toBe(true)
    })
  }

  test('F: hết câu hỏi, giữ điểm và đồng hạng', async ({ browser }) => {
    test.setTimeout(65_000)
    await start(4)
    const [host, guest] = await Promise.all([actor(browser), actor(browser)])
    for (const player of [host, guest]) await joinLobby(player)
    await Promise.all([ready(host), ready(guest)])
    await selection([host, guest])
    await pickMain(host)
    await round(host, 1)
    await Promise.all([choose(host, 'A'), choose(guest, 'A')])
    await result(host, 1)
    for (const player of [host, guest]) {
      const completed = await final(player, 'QUESTION_BANK_EXHAUSTED')
      expect(completed.payload?.final_scores?.map(row => [row.bring_home, row.rank])).toEqual([[10, 1], [10, 1]])
      await expect(player.page.getByText(/Đã hết ngân hàng câu hỏi/)).toBeVisible()
      await expect(player.page.getByText('Hạng 1')).toBeVisible()
    }
    await photo(host, '13-bank-exhausted')
  })

  test('lỗi lưu SQLite không phát kết quả và mất kết nối không phát lại gameplay', async ({ browser }) => {
    test.setTimeout(66_000)
    await start(5)
    const [host, guest] = await Promise.all([actor(browser), actor(browser)])
    for (const player of [host, guest]) await joinLobby(player)
    await Promise.all([ready(host), ready(guest)])
    await selection([host, guest])
    await pickMain(host)
    await round(host, 1)
    await Promise.all([choose(host, 'A'), choose(guest, 'B')])
    await result(host, 1)
    await frame(host, 'ERROR', event => event.error?.code === 'MATCH_FINALIZATION_FAILED')
    await expect(host.page.getByRole('alert')).toContainText('lỗi khi lưu kết quả trận')
    expect(host.seen.some(event => event.type === 'GAME_FINISHED')).toBe(false)
    await expect(host.page).toHaveURL(origin + '/game')
    await host.close()
    await expect(host.page).toHaveURL(origin + '/login')
    await expect(host.page.getByRole('alert')).toContainText('Kết nối đã bị gián đoạn')
    await photo(host, '14-disconnected')
    await host.page.getByRole('button', { name: 'Kết nối lại' }).click()
    await expect(host.page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
    expect(host.sent.filter(type => type === 'ANSWER_SUBMIT')).toHaveLength(1)
  })

  test('hai Chromium và 98 bot cùng chơi hết trận, chuyển MAIN và bỏ qua', async ({ browser }) => {
    test.setTimeout(130_000)
    await start(6)
    const [host, guest] = await Promise.all([actor(browser), actor(browser)])
    for (const player of [host, guest]) await joinLobby(player)
    const Ws = require('ws') as new (url: string, options: { origin: string }) => RawSocket
    let largest = 0
    async function connect(index: number) {
      const ws = new Ws(wsUrl, { origin })
      const opened = new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
      const closed = new Promise<void>(resolve => ws.once('close', resolve))
      cleanup.push(async () => { ws.close(1000); await closed })
      const peer: Peer = { seen: [] }
      ws.on('message', data => {
        const text = data.toString()
        const event = JSON.parse(text) as Frame
        if (event.type !== 'LOGIN_RESULT' && event.type !== 'REGISTER_RESULT') peer.seen.push(event)
        else peer.seen.push({ type: event.type, status: event.status })
        largest = Math.max(largest, Buffer.byteLength(text))
      })
      await opened
      const send = (type: string, fields: object = {}) => ws.send(JSON.stringify({ type, ...fields }))
      async function request(type: string, fields: object = {}) {
        send(type, fields)
        await frame(peer, type + '_RESULT', event => event.status === 'ok')
      }
      const username = 'qa22bot_' + String(index).padStart(3, '0') + '_' + randomBytes(4).toString('hex')
      const password = randomBytes(12).toString('hex')
      await request('REGISTER', { username, password })
      await request('LOGIN', { username, password })
      await request('JOIN_LOBBY')
      return { ...peer, send, request }
    }
    const bots: Awaited<ReturnType<typeof connect>>[] = []
    for (let index = 0; index < 98; index += 14)
      bots.push(...await Promise.all(Array.from({ length: Math.min(14, 98 - index) }, (_, i) => connect(index + i))))
    const occupied = (player: Actor) => player.page.locator('.seat[data-slot=occupied]')
    await expect(occupied(guest)).toHaveCount(100)
    expect(new Set(await occupied(guest).locator('.seat-number').allTextContents()).size).toBe(100)
    expect(await gatewayMetrics('metrics')).toMatchObject({ activeWS: 100, activeTCP: 100, activeRoutes: 100 })
    await Promise.all([ready(host), ready(guest), ...bots.map(bot => bot.request('SET_READY', { ready: true }))])
    await selection([host, guest])
    const mainId = await pickMain(host)
    const initial = await round(guest, 1)
    expect(initial.payload?.main_user_id).toBe(mainId)
    for (const player of [host, guest]) {
      await expect(occupied(player)).toHaveCount(100)
      await expect(player.page.locator('.seat[data-score="0"]')).toHaveCount(100)
      await expect(player.page.locator('.seat[data-main]')).toHaveCount(1)
    }
    await photo(host, '05-gameplay-100')
    await choose(guest, 'A')
    await frame(guest, 'ANSWER_ACK', event => event.payload?.round_id === 1)
    const burst = performance.now()
    bots.forEach((bot, index) => bot.send('ANSWER_SUBMIT', { ...actionScope(initial), choice: index === 97 ? 'B' : 'A' }))
    await choose(host, 'B')
    await Promise.all(bots.map(bot => frame(bot, 'ANSWER_ACK', event => event.status === 'ok' && event.payload?.round_id === 1)))
    const allAckMs = Math.round(performance.now() - burst)
    await result(guest, 1)
    const scoreStart = performance.now()
    await expect(guest.page.locator('.seat[data-eliminated]')).toHaveCount(2)
    await expect(guest.page.locator('.seat[data-score="10"]')).toHaveCount(98)
    const browserRenderMs = Math.round(performance.now() - scoreStart)
    const change = await frame(guest, 'MAIN_CHANGED', () => true, 10_000)
    expect(change).toMatchObject({ main_generation: 2, announcement_seconds: 5, skip_remaining: 1 })
    await expect(mainCard(guest)).toContainText(guest.username)
    await expect(host.page).toHaveURL(origin + '/')

    const second = await round(guest, 2)
    await skip(guest).click()
    await frame(guest, 'SKIP_RESULT', event => event.status === 'ok')
    bots.slice(0, 97).forEach((bot, index) =>
      bot.send('ANSWER_SUBMIT', { ...actionScope(second), choice: index === 0 ? 'A' : 'B' }))
    const skipped = await result(guest, 2)
    expect(skipped.payload).toMatchObject({ pool: 965, active_count: 2 })
    const third = await round(guest, 3)
    bots[0]!.send('ANSWER_SUBMIT', { ...actionScope(third), choice: 'B' })
    await choose(guest, 'A')
    await result(guest, 3)
    await final(guest, 'MAIN_CORRECT_LAST_SUB')
    await expect(guest.page.getByText('Người thắng:')).toContainText(guest.username)
    for (const bot of bots) {
      expect(bot.seen.filter(event => event.type === 'GAME_STARTED')).toHaveLength(1)
      expect(bot.seen.filter(event => event.type === 'COUNTDOWN_STARTED')).toHaveLength(1)
    }
    expect(bots[97]!.seen.some(event => event.type === 'ROUND_STARTED' && event.payload?.round_id === 2)).toBe(false)
    expect(host.routes).toHaveLength(1)
    expect(guest.routes).toHaveLength(1)
    expect([...host.errors, ...guest.errors]).toEqual([])
    console.log(JSON.stringify({ event: 'p22-browser-100', allAckMs, browserRenderMs, largest,
      gateway: await gatewayMetrics('metrics') }))
  })
})
