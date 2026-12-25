import { fork, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const upstream = Number(process.env.P24_SOAK_TCP ?? 0)
const seconds = Number(process.env.P24_SOAK_SECONDS ?? 1800)
const players = Number(process.env.P24_SOAK_PLAYERS ?? 100)
const minimumMatches = Number(process.env.P24G_MIN_MATCHES ?? 1)
const officialBank = process.env.P24G_OFFICIAL_BANK
const origin = 'http://127.0.0.1:' + (process.env.ARENA_E2E_PREVIEW_PORT ?? '4173')
const gatewayPort = process.env.ARENA_E2E_GATEWAY_PORT ?? '3001'
const qaSnapshot = process.env.P24_SOAK_GATEWAY_SNAPSHOT
const endpoint = 'ws://127.0.0.1:' + gatewayPort + '/ws'
const require = createRequire(new URL('../../../gateway/package.json', import.meta.url))

type Scope = { match_id?: number; round_id?: number; question_id?: number; phase_id?: number }
type Frame = Scope & {
  type: string; status?: string; main_generation?: number; remaining_ms?: number;
  phase?: string; you?: { role: number; confirmed: boolean };
  payload?: Scope & { selection_attempt?: number; reason?: string; content?: string; options?: Record<string, string> };
}
type GatewayStats = { activeTCP: number; activeWS: number; activeRoutes: number; bufferedBytes: number;
  overloads: number; transportErrors: number }
type BotSocket = { on(event: 'message', cb: (data: Buffer) => void): void;
  once(event: 'open' | 'error', cb: () => void): void; close(code: number): void;
  once(event: 'close', cb: (code: number, reason: Buffer) => void): void;
  send(data: string): void; readyState: number }

class Peer {
  private messages: Frame[] = []
  private times = new WeakMap<Frame, number>()

  receive(frame: Frame) {
    if (['REGISTER_RESULT', 'LOGIN_RESULT'].includes(frame.type)) {
      this.messages.push({ type: frame.type, status: frame.status })
    } else if (frame.type !== 'LOBBY_UPDATED') {
      this.messages.push(frame)
      this.times.set(frame, performance.now())
    }
  }

  reset() { this.messages = [] }

  async wait(type: string, accept: (frame: Frame) => boolean = () => true, timeout = 10_000) {
    const find = () => this.messages.find(frame => frame.type === type && accept(frame))
    await expect.poll(() => Boolean(find()), { timeout, message: type }).toBe(true)
    return find()!
  }

  count(type: string) { return this.messages.filter(frame => frame.type === type).length }
  receivedAt(frame: Frame) { return this.times.get(frame)! }
}

const round = (peer: Peer, id: number) => peer.wait('ROUND_STARTED', frame => frame.payload?.round_id === id, 40_000)
const scope = (frame: Frame) => ({ match_id: frame.match_id ?? frame.payload?.match_id,
  round_id: frame.payload?.round_id, question_id: frame.payload?.question_id, phase_id: frame.payload?.phase_id })
const credentials = () => ({ username: 'qa24_' + randomBytes(9).toString('hex'),
  password: randomBytes(12).toString('hex') })

async function inBatches<T>(items: readonly T[], operate: (item: T) => Promise<unknown>) {
  // Keep all routes connected while distributing lobby actions. The separate burst
  // benchmark measures sending all JOIN or Ready frames at once.
  const batchSize = 12
  for (let offset = 0; offset < items.length; offset += batchSize)
    await Promise.all(items.slice(offset, offset + batchSize).map(operate))
}

test('soak Web Arena100 với một Chromium và các bot WebSocket', async ({ browser }) => {
  test.skip(!upstream, 'Cần C Server QA riêng cho soak')
  test.setTimeout((seconds + 360) * 1000)
  expect(players).toBeGreaterThanOrEqual(4)
  expect(players).toBeLessThanOrEqual(100)
  expect(Number.isInteger(minimumMatches) && minimumMatches >= 1).toBe(true)
  const entries = officialBank
    ? JSON.parse(readFileSync(officialBank, 'utf8')) as {
        id: number; question: string; options: Record<string, string>; correct_answer: string;
      }[]
    : []
  const questions = new Map(entries.map(question => [question.id, question]))
  if (officialBank) expect(questions.size).toBe(1000)
  const choiceKeys = ['A', 'B', 'C', 'D']
  const choices = (frame: Frame) => {
    const item = questions.get(frame.payload?.question_id ?? 0)
    if (officialBank && (!item || item.question !== frame.payload?.content ||
      choiceKeys.some(key => item.options[key] !== frame.payload?.options?.[key])))
      throw new Error('Official question or options differ from the QA bank')
    if (frame.payload && 'correct_choice' in frame.payload)
      throw new Error('Question exposed a correct choice before evaluation')
    const right = item?.correct_answer ?? 'A'
    if (!choiceKeys.includes(right)) throw new Error('Invalid QA answer key')
    return { right, wrong: right === 'A' ? 'B' : 'A' }
  }
  if (qaSnapshot && !/^\/home\/van\/LTM-Arena100-p24\/run\.[A-Za-z0-9]+$/.test(qaSnapshot))
    throw new Error('Invalid Ubuntu Gateway QA snapshot')
  if (!/^\d{1,5}$/.test(gatewayPort) || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin))
    throw new Error('Invalid QA listener')
  const events = new EventEmitter()
  const local = qaSnapshot ? undefined : fork(fileURLToPath(new URL('./gateway-qa.mjs', import.meta.url)), {
    env: { ...process.env, GATEWAY_HOST: '127.0.0.1', GATEWAY_PORT: gatewayPort,
      TCP_PORT: String(upstream), ALLOWED_ORIGINS: origin, MAX_CONNECTIONS: '100' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  local?.on('message', message => events.emit('message', message))
  const sshTarget = process.env.ARENA_SSH_TARGET ?? 'van@192.168.56.102'
  const remoteNode = process.env.ARENA_REMOTE_NODE ?? 'node'
  const remote = qaSnapshot ? spawn('ssh.exe', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ServerAliveInterval=15', sshTarget,
    `cd '${qaSnapshot}'; export GATEWAY_HOST=127.0.0.1 GATEWAY_PORT=${gatewayPort} TCP_HOST=127.0.0.1 ` +
    `TCP_PORT=${upstream} MAX_CONNECTIONS=100 ALLOWED_ORIGINS=${origin}; ` +
    `exec ${remoteNode} frontend/tests/e2e/gateway-qa.mjs`],
  { stdio: ['pipe', 'pipe', 'inherit'] }) : undefined
  if (remote) createInterface({ input: remote.stdout }).on('line', (line: string) => events.emit('message', JSON.parse(line)))
  const gateway = local ?? remote!
  const exited = once(gateway, 'exit')
  const ready = once(events, 'message')
  async function metrics(action: 'metrics' | 'shutdown') {
    const response = once(events, 'message')
    if (local) local.send(action)
    else remote!.stdin.write(action + '\n')
    return (await Promise.race([response, exited.then(() => { throw new Error('QA Gateway exited during ' + action) })]))[0] as GatewayStats
  }
  const context = await browser.newContext()
  const page = await context.newPage()
  const closed: (() => Promise<unknown>)[] = []
  const pageErrors: string[] = []
  const host = new Peer()
  const auth = credentials()
  const started = performance.now()
  let matches = 0
  let reconnects = 0
  let turns = 0
  const answerTimings: number[] = []
  let maximumPending = 0
  let phase = 'boot'
  let completed = false
  const unexpectedCloses: { peer: string; code: number; phase: string }[] = []
  const recordClose = (peer: string, code: number) => {
    if (code === 1000) return
    unexpectedCloses.push({ peer, code, phase })
    console.log(JSON.stringify({ event: 'soak-unexpected-close', peer, code, phase, matches }))
  }
  const elapsed = () => (performance.now() - started) / 1000
  const sendSample = async (event: string) => {
    const upstreamMetrics = await metrics('metrics')
    maximumPending = Math.max(maximumPending, upstreamMetrics.bufferedBytes)
    console.log(JSON.stringify({ ...upstreamMetrics, event, timestamp: new Date().toISOString(),
      elapsed_s: elapsed(), matches, reconnects, players,
      gatewayHost: remote ? 'ubuntu' : 'windows', gatewayPid: local?.pid,
      runnerPid: process.pid, browser: 1, bots: players - 1, turns, jsErrors: pageErrors.length }))
  }
  try {
    await Promise.race([ready, exited.then(() => { throw new Error('QA Gateway exited') })])
    page.on('pageerror', error => pageErrors.push(error.name))
    await page.exposeFunction('arenaSoakClose', (code: number) => recordClose('browser', code))
    await context.addInitScript(() => {
      class ObservedSocket extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols)
          if (new URL(this.url).pathname !== '/ws') return
          Reflect.set(window, 'arenaQASocket', this)
          this.addEventListener('close', event => {
            const report = Reflect.get(window, 'arenaSoakClose') as ((code: number) => void) | undefined
            report?.(event.code)
          })
        }
      }
      window.WebSocket = ObservedSocket
    })
    page.on('websocket', socket => {
      if (socket.url() === endpoint) socket.on('framereceived', frame =>
        host.receive(JSON.parse(frame.payload.toString()) as Frame))
    })
    const login = async () => {
      await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible()
      const retry = page.getByRole('button', { name: 'Kết nối lại', exact: true })
      if (await retry.count()) await retry.click()
      const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true })
      await expect(submit).toBeEnabled()
      await page.getByLabel('Tên đăng nhập').fill(auth.username)
      await page.locator('#password').fill(auth.password)
      await submit.click()
      await expect(page.locator('.header-user')).toContainText(auth.username)
    }
    const closeHost = () => page.evaluate(() => new Promise<void>(resolve => {
      const socket = Reflect.get(window, 'arenaQASocket') as WebSocket | undefined
      if (!socket || socket.readyState === WebSocket.CLOSED) { resolve(); return }
      socket.addEventListener('close', () => resolve(), { once: true })
      socket.close(1000)
    }))
    closed.push(async () => { await closeHost(); await context.close() })
    await page.goto(origin + '/register')
    await page.getByLabel('Tên đăng nhập').fill(auth.username)
    await page.locator('#password').fill(auth.password)
    await page.getByLabel('Xác nhận mật khẩu').fill(auth.password)
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
    await expect(page.getByText('Đã tạo tài khoản. Bạn có thể đăng nhập.')).toBeVisible()
    await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
    await login()
    const Ws = require('ws') as new (url: string, options: { origin: string }) => BotSocket
    async function connect(index: number) {
      const peer = new Peer()
      const ws = new Ws(endpoint, { origin })
      ws.on('message', data => peer.receive(JSON.parse(data.toString()) as Frame))
      const done = new Promise<void>(resolve => ws.once('close', (code: number) => {
        recordClose('bot-' + index, code)
        resolve()
      }))
      closed.push(async () => { if (ws.readyState < 2) ws.close(1000); await done })
      await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
      const send = (type: string, fields: object = {}) => ws.send(JSON.stringify({ type, ...fields }))
      const request = async (type: string, fields: object = {}) => {
        send(type, fields)
        return peer.wait(type + '_RESULT', frame => frame.status === 'ok')
      }
      const botAuth = credentials()
      await request('REGISTER', botAuth)
      await request('LOGIN', botAuth)
      return { peer, send, request, answer: (event: Frame, choice: string) => send('ANSWER_SUBMIT', { ...scope(event), choice }) }
    }
    const bots: Awaited<ReturnType<typeof connect>>[] = []
    for (let index = 0; index < players - 1; index += 12)
      bots.push(...await Promise.all(Array.from({ length: Math.min(12, players - 1 - index) }, (_, offset) => connect(index + offset))))
    const loadedAt = elapsed()
    await sendSample('soak-ready')
    let nextSample = loadedAt + 60
    const hostAnswer = (choice: string) => page.locator('.answer-option').nth(choiceKeys.indexOf(choice)).click()
    type Bot = Awaited<ReturnType<typeof connect>>
    const answers = async (items: readonly Bot[], question: Frame, choice: (index: number) => string) => {
      const startedAt = items.map((bot, index) => {
        const sentAt = performance.now()
        bot.answer(question, choice(index))
        return sentAt
      })
      await Promise.all(items.map(async (bot, index) => {
        const ack = await bot.peer.wait('ANSWER_ACK', frame =>
          frame.status === 'ok' && (frame.round_id ?? frame.payload?.round_id) === question.payload?.round_id)
        answerTimings.push(bot.peer.receivedAt(ack) - startedAt[index]!)
      }))
    }
    while (elapsed() - loadedAt < seconds || matches < minimumMatches) {
      const mode = matches % 3
      host.reset()
      for (const bot of bots) bot.peer.reset()
      phase = 'join'
      await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
      await expect(page.locator('.seat[data-me]')).toContainText(auth.username)
      await inBatches(bots, bot => bot.request('JOIN_LOBBY'))
      await expect(page.locator('.seat[data-slot=occupied]')).toHaveCount(players)
      bots[0]!.send('CHAT_SEND', { message: 'Arena100 QA soak' })
      await bots[0]!.peer.wait('CHAT_RESULT', frame => frame.status === 'ok')
      await host.wait('CHAT_EVENT')
      phase = 'ready'
      await page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
      await inBatches(bots, bot => bot.request('SET_READY', { ready: true }))
      phase = 'selection'
      await page.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
      const selection = await host.wait('SELECTION_QUESTION', () => true, 18_000)
      await hostAnswer(choices(selection).right)
      const first = await round(host, 1)
      const firstChoices = choices(first)
      turns++
      if (mode === 0) {
        phase = 'reconnect'
        await closeHost()
        await expect(page).toHaveURL(origin + '/login')
        await expect.poll(async () => (await metrics('metrics')).activeTCP).toBe(players - 1)
        await login()
        await page.getByRole('button', { name: 'Vào lại trận' }).click()
        const state = await host.wait('MATCH_STATE')
        expect(state).toMatchObject({ phase: 'ROUND_ACTIVE', you: { role: 1, confirmed: false } })
        expect(state.remaining_ms).toBeLessThan(30_000)
        await host.wait('RECONNECT_RESULT', frame => frame.status === 'ok')
        reconnects++
      }
      phase = 'round-1'
      if (mode === 1) {
        await page.getByRole('button', { name: 'Bỏ qua câu hỏi' }).click()
        await host.wait('SKIP_RESULT', frame => frame.status === 'ok')
      }
      if (mode === 2) await answers(bots.slice(0, 1), first, () => firstChoices.right)
      const receivedAcks = answers(mode === 2 ? bots.slice(1) : bots, first,
        index => mode > 0 && index === 0 ? firstChoices.right : firstChoices.wrong)
      await Promise.all([receivedAcks,
        mode === 1 ? undefined : hostAnswer(mode === 0 ? firstChoices.right : firstChoices.wrong)])
      const winner = mode === 2 ? bots[0]!.peer : host
      if (mode > 0) {
        phase = 'round-2'
        if (mode === 2) await winner.wait('MAIN_CHANGED', frame => frame.main_generation === 2, 12_000)
        const second = await round(winner, 2)
        const secondChoices = choices(second)
        turns++
        if (mode === 2) bots[0]!.answer(second, secondChoices.right)
        else await hostAnswer(secondChoices.right)
        bots[mode - 1]!.answer(second, secondChoices.wrong)
      }
      const final = await winner.wait('GAME_FINISHED', () => true, 38_000)
      expect(final.payload?.reason).toBe('MAIN_CORRECT_LAST_SUB')
      expect(host.count('GAME_STARTED')).toBe(1)
      expect(host.count('COUNTDOWN_STARTED')).toBe(1)
      for (const bot of bots) {
        expect(bot.peer.count('GAME_STARTED')).toBe(1)
        expect(bot.peer.count('SELECTION_QUESTION')).toBe(1)
        expect(bot.peer.count('ROUND_STARTED')).toBeGreaterThanOrEqual(1)
        expect(bot.peer.count('ROUND_RESULT')).toBeGreaterThanOrEqual(1)
      }
      phase = 'archive'
      if (mode === 2) await expect(page).toHaveURL(origin + '/')
      else await page.getByRole('link', { name: 'Về trang chủ' }).click()
      bots[0]!.send('GET_LEADERBOARD', { limit: 10 })
      await bots[0]!.peer.wait('LEADERBOARD_RESULT', frame => frame.status === 'ok')
      bots[0]!.send('GET_MATCH_HISTORY', { limit: 10 })
      await bots[0]!.peer.wait('MATCH_HISTORY_RESULT', frame => frame.status === 'ok')
      // Opening these routes explicitly also covers an eliminated host whose Home page
      // mounted before the match committed and may already have completed its initial read.
      await page.getByRole('link', { name: /Bảng xếp hạng tổng/ }).first().click()
      await expect(page.getByRole('heading', { name: 'Bảng xếp hạng tổng' })).toBeVisible()
      await page.getByRole('button', { name: 'Làm mới BXH' }).click()
      await host.wait('LEADERBOARD_RESULT', frame => frame.status === 'ok')
      await page.goBack()
      await expect(page).toHaveURL(origin + '/')
      await page.getByRole('link', { name: /Lịch sử thi đấu/ }).first().click()
      await host.wait('MATCH_HISTORY_RESULT', frame => frame.status === 'ok')
      await page.goBack()
      await expect(page).toHaveURL(origin + '/')
      matches++
      expect(pageErrors).toEqual([])
      expect(unexpectedCloses).toEqual([])
      await sendSample(elapsed() >= nextSample ? 'soak-checkpoint' : 'soak-match')
      if (elapsed() >= nextSample) nextSample += 60
    }
    expect(elapsed() - loadedAt).toBeGreaterThanOrEqual(seconds)
    expect(reconnects).toBeGreaterThan(0)
    completed = true
    answerTimings.sort((a, b) => a - b)
    const p95 = answerTimings[Math.ceil(answerTimings.length * .95) - 1]
    console.log(JSON.stringify({ event: 'soak-complete', live_s: elapsed() - loadedAt,
      matches, turns, reconnects, expectedPlacements: matches * players, maximumPending,
      answerSamples: answerTimings.length, answerP95ms: p95 }))
  } catch (error) {
    console.log(JSON.stringify({ event: 'soak-failure', phase, matches, reconnects, elapsed_s: elapsed(),
      unexpectedCloses, error: error instanceof Error ? error.name : 'unknown' }))
    throw error
  } finally {
    await Promise.allSettled(closed.map(close => close()))
    if (gateway.exitCode === null && gateway.signalCode === null) {
      const final = await metrics('shutdown')
      remote?.stdin.end()
      console.log(JSON.stringify({ ...final, event: 'soak-shutdown' }))
      expect(final).toMatchObject({ activeWS: 0, activeTCP: 0, activeRoutes: 0, bufferedBytes: 0,
        overloads: 0 })
      if (completed) expect(final.transportErrors).toBe(0)
    }
    expect((await exited)[0]).toBe(0)
  }
})
