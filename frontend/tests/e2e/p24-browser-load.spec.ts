import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { freemem, totalmem } from 'node:os'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const tcp = Number(process.env.P24_BROWSER_TCP ?? 0)
const players = Number(process.env.P24_CHROMIUM_COUNT ?? 10)
const origin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const gatewayPort = process.env.ARENA_E2E_GATEWAY_PORT ?? '3001'
const gibibyte = 1024 ** 3
const minFree = 1 * gibibyte
type MatchEvent = { type: string; status?: string; payload?: { reason?: string; round_id?: number } }
type Player = { page: Page; frames: MatchEvent[]; sockets: number; errors: string[] }

test(`Arena100: ${players} Chromium độc lập`, async ({ browser }) => {
  test.skip(!tcp, 'Cần C Server QA riêng cho tải Chromium')
  test.setTimeout(400_000)
  expect([10, 25, 50, 75, 100]).toContain(players)
  const gateway = fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: gatewayPort,
      TCP_PORT: String(tcp), ALLOWED_ORIGINS: origin, MAX_CONNECTIONS: '100' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  const exited = once(gateway, 'exit')
  const contexts: BrowserContext[] = []
  const stage: Player[] = []
  const snapshot = (phase: string) => console.log(JSON.stringify({ event: 'browser-capacity', phase,
    requested: players, contexts: contexts.length, authenticated: stage.length,
    ramTotalMiB: Math.round(totalmem() / 1024 ** 2), freeMiB: Math.round(freemem() / 1024 ** 2), gatewayPid: gateway.pid }))
  async function metrics(action: 'metrics' | 'shutdown') {
    const response = once(gateway, 'message')
    gateway.send(action)
    return (await response)[0]
  }
  function checkMemory() {
    if (freemem() < minFree) {
      snapshot('ram-guard')
      throw new Error('QA_RAM_GUARD: Windows còn dưới 1 GiB RAM trống')
    }
  }
  try {
    await Promise.race([once(gateway, 'message'), exited.then(() => { throw new Error('QA Gateway exited') })])
    const initialFree = freemem()
    snapshot('before')
    checkMemory()
    for (let offset = 0; offset < players; offset += 5) {
      const created = await Promise.all(Array.from({ length: Math.min(5, players - offset) }, async () => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        contexts.push(context)
        await context.addInitScript(() => {
          class ObservedSocket extends WebSocket {
            constructor(url: string | URL, protocols?: string | string[]) {
              super(url, protocols)
              if (new URL(this.url).pathname === '/ws') Reflect.set(window, 'arenaQASocket', this)
            }
          }
          window.WebSocket = ObservedSocket
        })
        const page = await context.newPage()
        const state: Player = { page, frames: [], sockets: 0, errors: [] }
        page.on('pageerror', err => state.errors.push(err.name))
        page.on('websocket', socket => {
          if (!socket.url().endsWith('/ws')) return
          state.sockets++
          socket.on('framereceived', frame => {
            const event = JSON.parse(frame.payload.toString()) as MatchEvent
            if (['COUNTDOWN_STARTED', 'GAME_STARTED', 'ANSWER_ACK', 'GAME_FINISHED', 'ROUND_RESULT'].includes(event.type))
              state.frames.push(event)
          })
        })
        const username = 'chrome24_' + randomBytes(7).toString('hex')
        const password = randomBytes(12).toString('hex')
        await page.goto(origin + '/register')
        await page.getByLabel('Tên đăng nhập').fill(username)
        await page.locator('#password').fill(password)
        await page.getByLabel('Xác nhận mật khẩu').fill(password)
        await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
        await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
        await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
        await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible()
        await page.getByLabel('Tên đăng nhập').fill(username)
        await page.locator('#password').fill(password)
        await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
        await expect(page.locator('.header-user')).toContainText(username)
        return state
      }))
      stage.push(...created)
      snapshot('authenticated')
      checkMemory()
    }
    const host = stage[0]!.page
    const joinRoom = (player: Player) => player.page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
    await joinRoom(stage[0]!)
    await expect(host.locator('.seat[data-me]')).toBeVisible()
    await Promise.all(stage.slice(1).map(joinRoom))
    await expect(host.locator('.seat[data-slot=occupied]')).toHaveCount(players, { timeout: 20_000 })
    const integers = await host.locator('.seat[data-slot=occupied] .seat-number').allTextContents()
    expect(new Set(integers).size).toBe(players)
    expect(await metrics('metrics')).toMatchObject({ activeWS: players, activeTCP: players, activeRoutes: players })
    const screenshots = process.env.P24_SCREENSHOTS
    if (screenshots && players === 100) {
      await mkdir(screenshots, { recursive: true })
      await host.screenshot({ path: join(screenshots, '06-lobby-100-chromium.jpg'), quality: 86 })
    }
    await Promise.all(stage.map(player => player.page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()))
    await host.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
    await expect(host.locator('.answer-option').first()).toBeEnabled({ timeout: 18_000 })
    await host.locator('.answer-option').nth(0).click()
    await expect(host.locator('.hud-identity p').first()).toHaveText('Lượt 1 · Lượt chu kỳ 1', { timeout: 26_000 })
    const burst = performance.now()
    await Promise.all(stage.map((player, index) => player.page.locator('.answer-option').nth(index === 0 ? 0 : 1).click()))
    await expect.poll(() => stage.filter(player => player.frames.some(frame => frame.type === 'ANSWER_ACK' &&
      frame.status === 'ok' && frame.payload?.round_id === 1)).length, { timeout: 15_000 }).toBe(players)
    const browserAckMs = performance.now() - burst
    await expect(host).toHaveURL(origin + '/results', { timeout: 22_000 })
    expect(stage[0]!.frames.some(frame => frame.type === 'GAME_FINISHED' &&
      frame.payload?.reason === 'MAIN_CORRECT_LAST_SUB')).toBe(true)
    for (const player of stage) {
      expect(player.frames.filter(frame => frame.type === 'COUNTDOWN_STARTED')).toHaveLength(1)
      expect(player.frames.filter(frame => frame.type === 'GAME_STARTED')).toHaveLength(1)
      expect(player.sockets).toBe(1)
      expect(player.errors).toEqual([])
    }
    console.log(JSON.stringify({ event: 'browser-load-complete', players, browserAckMs,
      freeMiB: Math.round(freemem() / 1024 ** 2), initialFreeMiB: Math.round(initialFree / 1024 ** 2),
      gateway: await metrics('metrics') }))
  } finally {
    await Promise.allSettled(contexts.map(async context => {
      for (const page of context.pages()) {
        await page.evaluate(() => new Promise<void>(resolve => {
          const socket = Reflect.get(window, 'arenaQASocket') as WebSocket | undefined
          if (!socket || socket.readyState === WebSocket.CLOSED) { resolve(); return }
          socket.addEventListener('close', () => resolve(), { once: true })
          socket.close(1000)
        })).catch(() => undefined)
      }
      await context.close()
    }))
    if (gateway.connected) {
      await expect.poll(async () => (await metrics('metrics') as { activeTCP: number }).activeTCP).toBe(0)
      const final = await metrics('shutdown')
      console.log(JSON.stringify(final))
      expect(final).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0, overloads: 0, bufferedBytes: 0,
        transportErrors: 0 })
    }
    expect((await exited)[0]).toBe(0)
  }
})
