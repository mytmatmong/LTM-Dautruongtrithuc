import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

const root = '/dev/ui-preview'
const sizes = [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1366, height: 768 },
  { width: 1280, height: 720 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]
const screens = ['register', 'login', 'home', 'leaderboard', 'lobby', 'game']

async function game(page: Page, scenario: string) {
  await page.goto(root + '/game?case=' + scenario)
  await expect(page.getByRole('heading', { name: 'Cuộc thi', exact: true })).toBeVisible()
}

test('UI01–UI05, UI26 tài khoản, điều hướng và bàn phím', async ({ page }) => {
  await page.goto(root + '/register')
  await expect(page.getByRole('heading', { name: 'Tạo tài khoản' })).toBeVisible()
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByText('Nhập tên đăng nhập từ 3 đến 32 ký tự.')).toBeVisible()
  await expect(page.getByLabel('Tên đăng nhập')).toBeFocused()
  await page.getByLabel('Tên đăng nhập').fill('arena100')
  await page.locator('#password').fill('Preview-test')
  await page.getByLabel('Xác nhận mật khẩu').fill('Sai')
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByText('Mật khẩu xác nhận chưa khớp.')).toBeVisible()
  await page.getByLabel('Xác nhận mật khẩu').fill('Preview-test')
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Đăng ký', exact: true })).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('alert')).toHaveText('Tên đăng nhập đã tồn tại.')
  await page.locator('.auth-footer').getByRole('link', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible()
  await page.getByLabel('Tên đăng nhập').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toBeFocused()
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Hiện mật khẩu' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#password')).toHaveAttribute('type', 'text')
  await page.keyboard.press('Enter')
  await expect(page.locator('#password')).toHaveAttribute('type', 'password')
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(page.getByRole('heading', { name: 'Phòng chờ' })).toBeVisible()
})

test('UI06–UI07 BXH đồng hạng, loading, rỗng và lỗi', async ({ page }) => {
  await page.goto(root + '/leaderboard')
  const table = page.getByRole('table')
  await expect(table.getByRole('row').nth(2).getByRole('cell').first()).toHaveText('2')
  await expect(table.getByRole('row').nth(3).getByRole('cell').first()).toHaveText('2')
  await expect(table.locator('tr[data-current]')).toHaveCount(1)
  await page.getByLabel('Dữ liệu').selectOption('empty')
  await expect(page.getByRole('heading', { name: 'Chưa có thành tích để xếp hạng' })).toBeVisible()
  await page.getByLabel('Dữ liệu').selectOption('loading')
  await expect(page.getByRole('status', { name: 'Đang tải' })).toBeVisible()
  await page.getByLabel('Dữ liệu').selectOption('error')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect(table).toBeVisible()
})

test('UI08–UI11 roster 2, 50, 100, Ready, chủ phòng và countdown', async ({ page }) => {
  await page.goto(root + '/lobby?size=2')
  const grid = page.getByRole('region', { name: '100 vị trí phòng chờ' })
  await expect(grid.getByRole('listitem')).toHaveCount(100)
  await expect(grid.locator('[data-slot=occupied]')).toHaveCount(2)
  await expect(grid.locator('[data-me]')).toContainText('Chủ phòng')
  const start = page.getByRole('button', { name: 'Bắt đầu trận đấu' })
  await expect(start).toBeEnabled()
  await page.getByRole('button', { name: 'Hủy sẵn sàng' }).click()
  await expect(start).toBeDisabled()
  await expect(grid.locator('[data-me]')).toContainText('Chưa sẵn sàng')
  await page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await start.click()
  await expect(page.getByRole('timer')).toHaveText('10s')
  await expect(start).toBeDisabled()
  await page.getByLabel('Số người').selectOption('50')
  await expect(grid.locator('[data-slot=occupied]')).toHaveCount(50)
  await page.getByLabel('Số người').selectOption('100')
  await expect(grid.locator('[data-slot=occupied]')).toHaveCount(100)
  await expect(grid.getByRole('listitem').last()).toContainText('100')
  expect(await grid.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
})

test('UI12–UI18 MAIN, SUB, đáp án, deadline, gửi, bỏ qua và công bố', async ({ page }) => {
  await game(page, 'main')
  await expect(page.getByRole('heading', { name: 'Người chơi chính' })).toBeVisible()
  await expect(page.locator('.hud-metrics').getByText('MAIN', { exact: true })).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText('30s')
  await expect(page.locator('.answer-option')).toHaveCount(4)
  await page.locator('.answer-option').nth(1).click()
  await expect(page.getByText('Đã gửi đáp án.')).toBeVisible()
  await expect(page.locator('.answer-option[data-state=selected]')).toHaveCount(1)
  await expect(page.locator('.answer-option[data-state=correct]')).toHaveCount(0)
  await game(page, 'sub')
  await expect(page.locator('.hud-metrics').getByText('SUB', { exact: true })).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText('15s')
  await expect(page.getByRole('button', { name: 'Bỏ qua câu hỏi' })).toHaveCount(0)
  await game(page, 'main')
  await page.getByRole('button', { name: 'Bỏ qua câu hỏi' }).click()
  await expect(page.getByText('MAIN đã bỏ qua câu hỏi.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Kết quả lượt' })).toBeVisible()
  for (const [scenario, outcome] of [['main-right', 'MAIN trả lời đúng.'], ['main-wrong', 'MAIN trả lời sai.'],
    ['sub-right', 'Bạn trả lời đúng.'], ['sub-wrong', 'Bạn trả lời sai.'], ['timeout', 'MAIN hết thời gian.']] as const) {
    await game(page, scenario)
    await expect(page.getByText(outcome, { exact: true })).toBeVisible()
    await expect(page.locator('.answer-option[data-state=correct]')).toHaveCount(1)
  }
  await game(page, 'waiting')
  await expect(page.getByText('Máy chủ đang tổng hợp kết quả.')).toBeVisible()
  await game(page, 'selection')
  await expect(page.getByRole('timer')).toHaveText('15s')
  await game(page, 'retry')
  await expect(page.getByRole('heading', { name: 'Chưa có người trả lời đúng' })).toBeVisible()
  await game(page, 'announce')
  await expect(page.getByRole('timer')).toHaveText('05s')
})

test('UI19–UI22 loại, tiếp nhiệm, kết nối lại và kết thúc', async ({ page }) => {
  await game(page, 'eliminated')
  await expect(page.locator('[data-me][data-eliminated]')).toContainText('Bị loại')
  await game(page, 'successor')
  await expect(page.getByRole('heading', { name: 'Công bố MAIN kế nhiệm' })).toBeVisible()
  await expect(page.locator('.main-identity')).toContainText('Quang Huy')
  await game(page, 'disconnected')
  await expect(page.getByText('Mất kết nối với máy chủ.')).toBeVisible()
  await expect(page.locator('.answer-option').first()).toBeDisabled()
  await page.getByRole('button', { name: 'Kết nối lại' }).click()
  await expect(page.locator('.answer-option').first()).toBeEnabled()
  await game(page, 'exhausted')
  await expect(page.getByRole('dialog')).toContainText('Đã hết ngân hàng câu hỏi.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await game(page, 'finished')
  await expect(page.getByRole('dialog', { name: 'Kết thúc trận đấu' })).toBeVisible()
  await page.getByRole('dialog').getByRole('link', { name: 'Về trang chủ' }).click()
  await expect(page).toHaveURL(/ui-preview\/home$/)
})

test('UI23–UI25 sáu màn hình ở sáu viewport và preview tách WebSocket', async ({ page }) => {
  test.setTimeout(90_000)
  const sockets: string[] = []
  const errors: string[] = []
  page.on('websocket', socket => sockets.push(socket.url()))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const matrix = process.env.ARENA_E2E_VISUAL_MATRIX
  if (matrix) await mkdir(matrix, { recursive: true })
  for (const size of sizes) {
    await page.setViewportSize(size)
    for (const screen of screens) {
      await page.goto(root + '/' + screen)
      const heading = page.getByRole('heading', { level: 1 })
      await expect(heading).toBeVisible()
      await expect(heading).toHaveCSS('color', 'rgb(244, 248, 255)')
      expect(await page.evaluate(() => document.documentElement.scrollWidth), screen + ' @' + size.width).toBeLessThanOrEqual(size.width)
      if (matrix) await page.screenshot({ path: join(matrix, size.width + 'x' + size.height + '-' + screen + '.jpg'),
        quality: 77, animations: 'disabled' })
    }
  }
  const answer = page.locator('.answer-option').last()
  await expect(answer).toBeVisible()
  expect((await answer.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  await expect(page.locator('.question-card h2')).toContainText('hành tinh nào có thời gian tự quay quanh trục ngắn nhất?')
  await expect(page.locator('.main-identity')).toContainText('Nguyễn Hoàng Minh Anh')
  expect(sockets.filter(url => url.endsWith('/ws'))).toEqual([])
  expect(errors).toEqual([])
})

test('UI evidence screenshots', async ({ page }) => {
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const folder = process.env.ARENA_E2E_SCREENSHOTS ?? fileURLToPath(new URL('../../../docs/screenshots/p19/', import.meta.url))
  await mkdir(folder, { recursive: true })
  async function capture(file: string, route: string, width = 1440, height = 900) {
    await page.setViewportSize({ width, height })
    await page.goto(root + route)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: join(folder, file + '.jpg'), type: 'jpeg', quality: 88, animations: 'disabled' })
  }
  for (const screen of screens) await capture(screen, '/' + screen + (screen === 'lobby' ? '?size=2' : screen === 'game' ? '?case=selection' : ''))
  await capture('lobby-100', '/lobby?size=100')
  await capture('game-main', '/game?case=main')
  await capture('game-sub', '/game?case=sub')
  await capture('round-result', '/game?case=sub-wrong')
  await capture('mobile', '/game?case=main', 390, 844)
})

test('QA trạng thái trận trên desktop và điện thoại', async ({ page }) => {
  test.setTimeout(90_000)
  const labels = [
    ['main', 'Câu hỏi đang diễn ra'], ['sub', 'Câu hỏi đang diễn ra'], ['count', 'Trận sắp bắt đầu'],
    ['selection', 'Chọn MAIN'], ['retry', 'Chưa có người trả lời đúng'], ['announce', 'Công bố MAIN'],
    ['submitted', 'Đã gửi đáp án.'], ['waiting', 'Chờ Server công bố'], ['main-right', 'MAIN trả lời đúng.'],
    ['main-wrong', 'MAIN trả lời sai.'], ['skip', 'MAIN đã bỏ qua câu hỏi.'], ['sub-right', 'Bạn trả lời đúng.'],
    ['sub-wrong', 'Bạn trả lời sai.'], ['timeout', 'MAIN hết thời gian.'], ['eliminated', 'Bạn đã bị loại'],
    ['successor', 'Công bố MAIN kế nhiệm'], ['exhausted', 'Đã hết ngân hàng câu hỏi.'],
    ['finished', 'Kết thúc trận đấu'], ['disconnected', 'Mất kết nối với máy chủ.'],
  ] as const
  const matrix = process.env.ARENA_E2E_VISUAL_MATRIX
  const states = matrix && join(matrix, 'states')
  if (states) await mkdir(states, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await game(page, 'main')
    for (const [scenario, label] of labels) {
      await page.getByLabel('Trạng thái').selectOption(scenario)
      await expect(page).toHaveURL(new RegExp('case=' + scenario + '$'))
      await expect(page.locator('.game-layout').getByText(label).first()).toBeVisible()
      if (scenario === 'main' || scenario === 'sub')
        await expect(page.locator('.hud-metrics').getByText(scenario.toUpperCase(), { exact: true })).toBeVisible()
      if (scenario === 'timeout') await expect(page.getByRole('timer')).toHaveText('00s')
      if (scenario === 'eliminated') await expect(page.locator('li[data-me][data-eliminated]')).toHaveCount(1)
      if (scenario === 'finished' || scenario === 'exhausted')
        await expect(page.getByRole('dialog', { name: 'Kết thúc trận đấu' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
      if (states) await page.screenshot({ path: join(states, size.width + '-' + scenario + '.jpg'),
        quality: 77, animations: 'disabled' })
      if (scenario === 'finished' || scenario === 'exhausted') await page.keyboard.press('Escape')
    }
  }
})

test('QA nội dung dài, focus, tương phản và reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await game(page, 'long')
  const question = page.locator('.question-card h2')
  await expect(question).toContainText('để nghiên cứu cách đọc và hiển thị nội dung tiếng Việt')
  const lastAnswer = page.locator('.answer-option').last()
  await expect(lastAnswer).toContainText('Ẩn đồng hồ và tiêu đề')
  await expect(page.locator('.main-identity')).toContainText('Nguyễn Hoàng Minh Anh Trần Phương Thảo')
  expect(await question.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.locator('.answer-option').nth(2).focus()
  await page.keyboard.press('Tab')
  await expect(lastAnswer).toBeFocused()
  await expect(lastAnswer).toHaveCSS('outline-style', 'solid')
  const ratios = await page.evaluate(() => {
    function luminance(color: string) {
      const values = color.match(/[\d.]+/g)?.slice(0, 3).map(value => Number(value) / 255) ?? []
      return values.reduce((sum, value, index) => {
        const linear = value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
        return sum + linear * ([.2126, .7152, .0722][index] ?? 0)
      }, 0)
    }
    return ['.answer-option', '.choice-letter', '.seat[data-main]', '.seat[data-slot=occupied]:not([data-main])'].map(selector => {
      const el = document.querySelector(selector)
      if (!el) throw new Error('Thiếu thành phần để đo tương phản ' + selector)
      const style = getComputedStyle(el)
      const colors = [luminance(style.color), luminance(style.backgroundColor)]
      return Number(((Math.max(...colors) + .05) / (Math.min(...colors) + .05)).toFixed(2))
    })
  })
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5)
  console.log('P19QA contrast answer/letter/MAIN/SUB=' + ratios.join('/'))
  await expect(page.locator('.game-layout')).toHaveCSS('animation-duration', '0.26s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await page.locator('.game-layout').evaluate(node => Number.parseFloat(getComputedStyle(node).animationDuration)))
    .toBeLessThan(.001)
  const matrix = process.env.ARENA_E2E_VISUAL_MATRIX
  if (matrix) await page.screenshot({ path: join(matrix, '390-long.jpg'), quality: 78, animations: 'disabled', fullPage: true })
})

test('QA 100 vị trí giữ DOM ổn định qua 20 cập nhật Ready', async ({ page }) => {
  await page.goto(root + '/lobby?size=100')
  await expect(page.locator('.seat[data-slot=occupied]')).toHaveCount(100)
  const grid = page.locator('.seat-grid')
  const timing = await grid.evaluate(async node => {
    const before = Array.from(node.children)
    const room = document.querySelector('.room-actions')
    const ready = room?.querySelector<HTMLButtonElement>('button:nth-of-type(2)')
    const mine = node.querySelector('[data-me]')
    if (!ready || !mine) throw new Error('Thiếu nút Ready hoặc ô người chơi')
    const updates: number[] = []
    for (let i = 0; i < 20; i++) {
      const started = performance.now()
      const duration = await new Promise<number>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          clearTimeout(timeout)
          observer.disconnect()
          resolve(performance.now() - started)
        })
        const timeout = window.setTimeout(() => { observer.disconnect(); reject(new Error('Không nhận cập nhật Ready')) }, 1000)
        observer.observe(mine, { attributes: true, attributeFilter: ['data-ready'] })
        ready.click()
      })
      updates.push(duration)
    }
    updates.sort((a, b) => a - b)
    return { total: updates.length, stable: before.every((seat, index) => node.children[index] === seat),
      p95Ms: updates[Math.ceil(updates.length * .95) - 1], maxMs: updates.at(-1) }
  })
  expect(timing).toMatchObject({ total: 20, stable: true })
  await expect(grid.locator('[data-ready]')).toHaveCount(100)
  console.log('P19QA roster Ready, click-to-DOM ms ' + JSON.stringify(timing))
})

test('QA timer dừng tại 0, remount một lần và dọn khi rời màn hình', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    const timers = new Set<number>()
    const browserWindow: Window = window
    const schedule = browserWindow.setInterval
    const cancel = browserWindow.clearInterval
    browserWindow.setInterval = (handler, delay, ...args) => {
      const id = schedule(handler, delay, ...args)
      if (delay === 250) timers.add(id)
      return id
    }
    browserWindow.clearInterval = id => {
      if (id !== undefined) timers.delete(id)
      cancel(id)
    }
    Object.defineProperty(window, 'qaCountdownIntervals', { value: timers })
  })
  const countTimers = () => page.evaluate(() => (Reflect.get(window, 'qaCountdownIntervals') as Set<number>).size)
  await page.goto(root + '/lobby?size=100&case=countdown')
  const timer = page.getByRole('timer')
  await expect(timer).toHaveText('10s')
  await expect.poll(countTimers).toBe(1)
  await page.clock.runFor(2300)
  await expect(timer).toHaveText('08s')
  await expect.poll(countTimers).toBe(1)
  await expect(page.locator('.seat[data-slot=occupied]')).toHaveCount(100)
  await page.clock.runFor(8000)
  await expect(timer).toHaveText('00s')
  await expect.poll(countTimers).toBe(0)
  const previewNav = page.getByRole('navigation', { name: 'Màn hình preview' })
  for (let cycle = 0; cycle < 3; cycle++) {
    await previewNav.getByRole('link', { name: 'Phòng chờ' }).click()
    await page.getByRole('button', { name: 'Bắt đầu trận đấu' }).click()
    await expect.poll(countTimers).toBe(1)
    await previewNav.getByRole('link', { name: 'Cuộc thi' }).click()
    await expect.poll(countTimers).toBe(0)
  }
})

test('QA listener chờ ACK, một lần gửi và dọn khi unmount, socket giả lập', async ({ page }) => {
  const requests: string[] = []
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(url => url.pathname === '/ws', route => {
    socket = route
    route.onMessage(message => { requests.push(JSON.parse(message.toString()).type) })
  })
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'Đã kết nối' })).toBeVisible()
  expect(socket).toBeDefined()
  const send = (message: object) => socket?.send(JSON.stringify(message))
  send({ type: 'LOGIN_RESULT', status: 'ok', session_id: 'sess_' + '0'.repeat(32),
    payload: { user_id: 1, username: 'QA Listener' } })
  send({ type: 'LOBBY_UPDATED', match_id: 1, player_count: 2, phase: 'WAITING', host_user_id: 1,
    players: [{ user_id: 1, username: 'QA Listener', player_number: 1, ready: true, is_host: true },
      { user_id: 2, username: 'Fixture', player_number: 2, ready: true, is_host: false }] })
  await page.getByRole('link', { name: 'Tham gia đấu trường' }).click()
  await expect(page.locator('.seat[data-ready]')).toHaveCount(2)
  send({ type: 'GAME_STARTED', match_id: 1, player_count: 2, initial_score: 100 })
  send({ type: 'SELECTION_QUESTION', match_id: 1, payload: { question_id: 1, content: 'Câu mẫu QA?',
    options: { A: 'Một', B: 'Hai', C: 'Ba', D: 'Bốn' }, selection_attempt: 1, timeout_seconds: 15 } })
  await expect(page.getByRole('heading', { name: 'Câu mẫu QA?' })).toBeVisible()
  await page.evaluate(async () => {
    type Listener = (...args: unknown[]) => void
    const moduleUrl = new URL('/src/stores/arena.ts', location.origin).href
    const { useArena } = await import(moduleUrl) as { useArena: { subscribe(listener: Listener): () => void } }
    const originalSubscribe = useArena.subscribe
    let sequence = 0
    const active = new Set<number>()
    useArena.subscribe = listener => {
      const id = ++sequence
      active.add(id)
      const release = originalSubscribe(listener)
      return () => { active.delete(id); release() }
    }
    Reflect.set(window, 'qaExplicitListeners', active)
  })
  const activeListeners = () => page.evaluate(() => Array.from(Reflect.get(window, 'qaExplicitListeners') as Set<number>))
  await page.locator('.answer-option').first().evaluate(button => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('Thiếu nút đáp án')
    button.click()
    button.click()
  })
  await expect(page.getByText('Đang chờ máy chủ xác nhận…')).toBeVisible()
  await expect.poll(() => requests).toEqual(['SELECTION_ANSWER'])
  const pending = await activeListeners()
  expect(pending).toHaveLength(0)
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ' }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  await expect.poll(async () => (await activeListeners()).filter(id => pending.includes(id))).toEqual([])
})
