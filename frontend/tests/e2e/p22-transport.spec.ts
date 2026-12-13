import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

async function fixture(page: Page) {
  let socket: WebSocketRoute | undefined
  const actions: { type: string; round_id?: number }[] = []
  await page.routeWebSocket(url => url.pathname === '/ws', route => {
    socket = route
    route.onMessage(wire => {
      const message = JSON.parse(wire.toString())
      if (message.type !== 'LOGIN') { actions.push(message); return }
      route.send(JSON.stringify({ type: 'LOGIN_RESULT', status: 'ok', session_id: 'sess_' + '4'.repeat(32),
        payload: { user_id: 1, username: 'QA Việt' } }))
    })
  })
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled()
  await page.getByLabel('Tên đăng nhập').fill('QA Việt')
  await page.locator('#password').fill('fixture22')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Đấu trường 100' })).toBeVisible()
  const send = (value: object) => socket!.send(JSON.stringify(value))
  send({ type: 'LOBBY_UPDATED', match_id: 22, phase: 'IN_GAME', player_count: 2, host_user_id: 1, players: [
    { user_id: 1, username: 'QA Việt', player_number: 7, ready: true, is_host: true },
    { user_id: 2, username: 'QA khác', player_number: 29, ready: true, is_host: false },
  ] })
  send({ type: 'GAME_STARTED', match_id: 22, player_count: 2, initial_score: 0 })
  const question = (n: number, match = 22, generation = 1) => send({ type: 'ROUND_STARTED', match_id: match, payload: {
    round_id: n, phase_id: n, question_id: n + 10, content: 'Câu mô phỏng ' + n,
    options: { A: 'Một', B: 'Hai', C: 'Ba', D: 'Bốn' }, main_generation: generation, main_user_id: 1,
    sub_timeout_seconds: 15, main_timeout_seconds: 30, total_rounds: n - 1, cycle_round: n, skip_remaining: 1,
  } })
  return { send, actions, question }
}

test('GAME09 và SYNC03: ACK trễ và event sai trận không ghi đè câu mới', async ({ page }) => {
  const { send, actions, question } = await fixture(page)
  question(1)
  const answer = page.locator('.answer-option').first()
  await answer.click()
  await expect.poll(() => actions).toEqual([expect.objectContaining({ type: 'ANSWER_SUBMIT', round_id: 1 })])
  const result = { type: 'ROUND_RESULT', round_id: 1, payload: { match_id: 22, question_id: 11, main_generation: 1,
    correct_choice: 'A', outcome: 'MAIN_CORRECT', main_timeout: false, sub_correct: 1, sub_wrong: 0,
    pool: 0, discarded: 0, announcement_seconds: 5, active_count: 2, total_rounds: 1, cycle_round: 1,
    pending_end: false, successor_skip_remaining: 0, new_main_id: 1, winner_user_id: -1,
    deltas: [{ user_id: 1, old_score: 0, score_delta: 10, new_score: 10, timeout: false, status: 1,
      role: 1, skip_remaining: 1, bring_home: null }] } }
  send(result)
  await expect(answer).toHaveAttribute('data-state', 'correct')
  send({ type: 'ROUND_ANNOUNCEMENT_ENDED', match_id: 22, round_id: 1 })
  question(2, 22, 2)
  send({ type: 'ANSWER_ACK', status: 'ok', payload: { round_id: 1, accepted: true, reception_sequence: 9 } })
  question(8, 21)
  question(8, 22, 1)
  send(result)
  await expect(page.getByRole('heading', { name: 'Câu mô phỏng 2' })).toBeVisible()
  await expect(answer).toBeEnabled()
  await expect(answer).not.toHaveAttribute('data-state', 'correct')
  await expect(page.locator('.seat[data-me]')).toHaveAttribute('data-score', '10')
  await answer.click()
  await expect.poll(() => actions.map(row => row.round_id)).toEqual([1, 2])
  send({ type: 'ANSWER_ACK', status: 'error', error: { code: 'INVALID_CHOICE' } })
  await expect(page.getByText(/Máy chủ từ chối phương án/)).toBeVisible()
  await expect(answer).toBeEnabled()
})

test('GAME11–GAME12: đổi giờ hệ thống và tab bị trì hoãn giữ deadline gốc', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-12T09:00:00Z') })
  const { question, actions } = await fixture(page)
  question(1)
  await expect(page.getByRole('timer')).toHaveText('30s')
  await page.clock.setSystemTime(new Date('2026-12-12T18:00:00Z'))
  await expect(page.getByRole('timer')).toHaveText(/^(29|30)s$/)
  await page.clock.fastForward(18_000)
  await expect(page.getByRole('timer')).toHaveText(/^(11|12)s$/)
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Trang chủ', exact: true }).click()
  await expect(page.getByRole('timer')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Câu mô phỏng 1' })).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText(/^(10|11|12)s$/)
  await page.clock.fastForward(13_000)
  await expect(page.getByRole('timer')).toHaveText('00s')
  await expect(page.locator('.answer-option').first()).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Bỏ qua câu hỏi' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Câu mô phỏng 1' })).toBeVisible()
  expect(actions).toEqual([])
})
