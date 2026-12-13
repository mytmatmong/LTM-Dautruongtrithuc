import { useState } from 'react'
import { Film, FlaskConical } from 'lucide-react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom'
import { AppHeader } from '../components/layout'
import { Button, Card } from '../components/ui'
import type { Choice, Clock, Seat } from '../components/game'
import { AuthView } from './Account'
import { GameView, LobbyView, type GameModel } from './Arena'
import { HomeView, LeaderboardView, RulesView } from './Portal'

const root = '/dev/ui-preview'
const name = 'Minh Anh'
const names = ['Nguyễn Hoàng Minh Anh', 'Quang Huy', 'Khánh Linh', 'Bảo Trâm', 'Thanh Phong', 'Mai Phương', 'Hải Nam',
  'Phương Thảo', 'Đức Huy', 'Hà My', 'Hồng Anh', 'Gia Bảo', 'Tuấn Minh', 'Ngọc Bích', 'Việt Anh', 'Diệu Linh']
const tabs = { home: 'Trang chủ', login: 'Đăng nhập', register: 'Đăng ký', leaderboard: 'BXH tổng', lobby: 'Phòng chờ', game: 'Cuộc thi' }
const board = names.map((username, index) => ({ user_id: index + 1, username, rank: index === 2 ? 2 : index + 1,
  total_points: index === 0 ? 24500 : index <= 2 ? 21800 : 19000 - index * 850 }))
const roster = (size: number): Seat[] => Array.from({ length: size }, (_, index) => ({
  number: index + 1, me: index === 0, host: index === 0, name: names[index % names.length] + (index >= names.length ? ' ' + (index + 1) : ''),
  ready: true, score: [150, 125, 110, 105][index % 4],
}))

// Samples exist only in the development route.
const demoQuestion = {
  content: 'Trong Hệ Mặt Trời, hành tinh nào có thời gian tự quay quanh trục ngắn nhất?',
  options: { A: 'Sao Thủy', B: 'Sao Mộc', C: 'Sao Hỏa', D: 'Sao Kim' },
}
const longQuestion = {
  content: 'Trong một giải đấu kiến thức có nhiều vòng liên tiếp, nhóm của bạn ghi lại từng lượt trả lời của người chơi để nghiên cứu cách đọc và hiển thị nội dung tiếng Việt trên màn hình điện thoại. Cách trình bày nào giúp người xem phân biệt đầy đủ câu hỏi, các phương án và thời gian còn lại mà vẫn có thể dùng bàn phím để chọn một phương án?',
  options: { A: 'Cho nội dung dài tự xuống dòng và giữ các nút trả lời theo thứ tự đọc.',
    B: 'Đặt tất cả nội dung trên một dòng, kể cả khi phải cuộn ngang để đọc.',
    C: 'Cắt phần lớn câu hỏi và chỉ hiển thị ký hiệu của các phương án.',
    D: 'Ẩn đồng hồ và tiêu đề cho đến khi người chơi chọn xong phương án.' },
}
const gameScenarios: Record<string, string> = {
  main: 'MAIN đang trả lời', sub: 'SUB đang trả lời', count: 'Đếm ngược', selection: 'Chọn MAIN',
  retry: 'Chọn MAIN lại', announce: 'Công bố MAIN', submitted: 'Đã gửi đáp án', waiting: 'Chờ công bố',
  'main-right': 'MAIN đúng', 'main-wrong': 'MAIN sai', skip: 'MAIN bỏ qua', 'sub-right': 'SUB đúng',
  'sub-wrong': 'SUB sai', timeout: 'Hết thời gian', eliminated: 'Bị loại', successor: 'Chuyển MAIN',
  exhausted: 'Hết câu hỏi', finished: 'Kết thúc trận', disconnected: 'Mất kết nối', long: 'Nội dung dài',
}

function startLobbyClock(): Clock {
  return { receivedAt: performance.now(), remainingMs: 10_000 }
}

function SampleLobby({ size, scenario }: { size: number; scenario: string | null }) {
  const [mineReady, setReady] = useState(true)
  const [inside, setInside] = useState(true)
  const [clock, setClock] = useState(() => scenario === 'countdown' ? startLobbyClock() : undefined)
  const [lines, setLines] = useState([{ username: 'Quang Huy', message: 'Chào mọi người, mình sẵn sàng rồi!' },
    { username: 'Khánh Linh', message: 'Chúc cả phòng thi tốt nhé.' }])
  const countdown = clock !== undefined
  return <LobbyView seats={inside ? roster(size).map(seat => seat.me ? { ...seat, ready: mineReady } : seat) : []}
    connected phase={countdown ? 'COUNTDOWN' : 'WAITING'} clock={clock}
    actions={{ ready: () => setReady(!mineReady), start: () => setClock(startLobbyClock()),
      join: () => setInside(true), leave: () => setInside(false) }}
    lines={lines} send={!countdown ? message => { setLines([...lines, { username: name, message }]); return true } : undefined} />
}

function SampleGame({ scenario, onReconnect }: { scenario: string; onReconnect: () => void }) {
  const [submitted, setSubmitted] = useState<Choice>()
  const [skipped, setSkipped] = useState(false)
  const beforeRoles = ['count', 'selection', 'retry'].includes(scenario)
  const role = ['sub', 'sub-right', 'sub-wrong', 'eliminated', 'successor'].includes(scenario) ? 'SUB' : 'MAIN'
  const result = ['main-right', 'main-wrong', 'sub-right', 'sub-wrong', 'timeout', 'eliminated', 'skip'].includes(scenario) || skipped
  const waiting = scenario === 'waiting'
  const selectable = ['main', 'sub', 'selection', 'long'].includes(scenario)
  const showingQuestion = selectable || result || ['waiting', 'submitted', 'disconnected'].includes(scenario)
  const rows = roster(100).map((seat, index) => ({ ...seat, host: false, ready: undefined,
    main: !beforeRoles && index === (role === 'MAIN' ? 0 : 1), eliminated: (scenario === 'eliminated' && index === 0) || (result && index === 6),
    answered: !beforeRoles && index > 1 && index % 4 !== 0,
    name: scenario === 'long' && index === 0 ? 'Nguyễn Hoàng Minh Anh Trần Phương Thảo' : seat.name }))
  const end = scenario === 'exhausted' ? 'Đã hết ngân hàng câu hỏi. Điểm mang về được ghi nhận.' :
    scenario === 'finished' ? 'Nguyễn Hoàng Minh Anh thắng trận. Bạn có thể xem kết quả cuối trận.' : undefined
  const labels: Record<string, string> = { retry: 'Chưa có người trả lời đúng', count: 'Trận sắp bắt đầu',
    selection: 'Chọn MAIN', announce: 'Công bố MAIN', waiting: 'Chờ Server công bố', successor: 'Công bố MAIN kế nhiệm',
    eliminated: 'Bạn đã bị loại', disconnected: 'Đang chờ kết nối', exhausted: 'Hết ngân hàng câu hỏi', finished: 'Trận đã kết thúc' }
  const outcomes: Record<string, string> = { 'main-right': 'MAIN trả lời đúng.', 'main-wrong': 'MAIN trả lời sai.',
    'sub-right': 'Bạn trả lời đúng.', 'sub-wrong': 'Bạn trả lời sai.', timeout: 'MAIN hết thời gian.',
    eliminated: 'Bạn đã bị loại. Máy chủ gửi RETURN_HOME để đưa bạn về trang chủ.', skip: 'MAIN đã bỏ qua câu hỏi.' }
  const model: GameModel = {
    role: beforeRoles ? undefined : role,
    title: result ? labels[scenario] ?? 'Công bố kết quả lượt' : labels[scenario] ?? 'Câu hỏi đang diễn ra',
    message: scenario === 'submitted' || submitted ? 'Đã gửi đáp án.' : waiting ? 'Máy chủ đang tổng hợp kết quả.' :
      scenario === 'retry' ? 'Đang chờ câu hỏi chọn MAIN tiếp theo.' : undefined,
    round: beforeRoles ? undefined : 7, cycle: beforeRoles ? undefined : 7, active: result ? 98 : 100,
    main: rows.find(seat => seat.main), seats: rows, skip: !beforeRoles && role === 'MAIN' ? 2 : undefined,
    seconds: scenario === 'count' ? 10 : scenario === 'selection' ? 15 : scenario === 'announce' ? 5 :
      scenario === 'timeout' ? 0 : scenario === 'sub' ? 15 : selectable ? 30 : undefined,
    question: showingQuestion ? (scenario === 'long' ? longQuestion : demoQuestion) : undefined,
    selected: submitted ?? (scenario === 'submitted' ? 'B' : undefined),
    picked: scenario === 'sub-wrong' || scenario === 'main-wrong' ? 'C' : undefined, correct: result ? 'B' : undefined,
    locked: !selectable || !!submitted || result, connected: scenario !== 'disconnected', ownScore: 150,
    outcome: skipped ? outcomes.skip : outcomes[scenario], end, result: !!end,
  }
  return <GameView model={model} onAnswer={selectable ? setSubmitted : undefined} onSkip={scenario === 'main' ? () => setSkipped(true) : undefined}
    reconnect={onReconnect} home={root + '/home'} />
}

export default function Preview() {
  const { screen = 'home' } = useParams()
  const [params, setParams] = useSearchParams()
  const requestedSize = Number(params.get('size'))
  const size = [2, 50, 100].includes(requestedSize) ? requestedSize : 100
  const caseName = params.get('case')
  const mode = caseName ?? 'main'
  const showAuth = screen === 'login' || screen === 'register'
  const pageTitle = tabs[screen as keyof typeof tabs]
  return <div className="preview">
    <AppHeader preview status={mode === 'disconnected' ? 'ERROR' : 'CONNECTED'} username={showAuth ? undefined : name} />
    <main id="main" className="shell view-main">
      <div className="preview-tools">
        <div className="preview-label"><FlaskConical size={18} /><strong>Preview UI</strong><span>Dữ liệu minh họa · Tách khỏi máy chủ</span></div>
        <nav aria-label="Màn hình preview">{Object.entries(tabs).map(([key, label]) =>
          <NavLink key={key} to={root + '/' + key}>{label}</NavLink>)}</nav>
        {screen === 'lobby' && <div className="preview-settings">
          <label>Số người <select value={size} onChange={event => setParams({ size: event.target.value, ...(caseName ? { case: caseName } : {}) })}>
            <option value="2">2</option><option value="50">50</option><option value="100">100</option></select></label>
          <Button onClick={() => setParams({ size: String(size), ...(caseName ? {} : { case: 'countdown' }) })}>
            {caseName ? 'Hiện phòng chờ' : 'Hiện countdown'}</Button>
        </div>}
        {screen === 'game' && <label className="preview-settings">Trạng thái <select value={mode} onChange={event => setParams({ case: event.target.value })}>
          {Object.entries(gameScenarios).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
        {screen === 'leaderboard' && <label className="preview-settings">Dữ liệu <select value={caseName ?? 'data'} onChange={event => setParams({ case: event.target.value })}>
          <option value="data">Có xếp hạng</option><option value="empty">Rỗng</option><option value="loading">Đang tải</option><option value="error">Lỗi</option></select></label>}
      </div>
      {screen === 'home' && <HomeView preview />}
      {showAuth && <AuthView preview register={screen === 'register'} key={screen} status="CONNECTED"
        submit={(username) => new Promise(resolve => setTimeout(() => resolve(username === 'arena100' ? { error: 'Tên đăng nhập đã tồn tại.' } : {}), 650))} />}
      {screen === 'leaderboard' && <LeaderboardView rows={caseName === 'empty' ? [] : board} userId={1} loading={caseName === 'loading'}
        error={caseName === 'error' ? 'Không tải được bảng xếp hạng.' : undefined} fetchPage={() => setParams({ case: 'data' })} />}
      {screen === 'lobby' && <SampleLobby key={size + ':' + caseName} scenario={caseName} size={size} />}
      {screen === 'game' && <SampleGame key={mode} scenario={mode} onReconnect={() => setParams({ case: 'main' })} />}
      {screen === 'rules' && <RulesView />}
      {screen === 'history' && <Card><div className="empty-state"><Film size={24} /><h1>Lịch sử thi đấu</h1><Link to={root + '/home'}>Về trang chủ preview</Link></div></Card>}
      {!pageTitle && screen !== 'rules' && screen !== 'history' && <Card><h1>Không tìm thấy màn hình preview</h1><Link to={root + '/home'}>Về preview</Link></Card>}
    </main>
  </div>
}
