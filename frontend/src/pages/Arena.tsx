import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Check, Crown, Flag, LogOut, MessageSquare, Play, Radio, Shield, Swords, Trophy, Users, WifiOff } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { GameLayout } from '../components/layout'
import { AnswerOption, choices, CountdownTimer, MainIdentity, ScoreDisplay, SeatGrid, useClockRemaining, type Choice, type Clock, type Seat } from '../components/game'
import { Badge, Button, Card, EmptyState, ErrorState, Input, Modal, Toast } from '../components/ui'
import { arenaSocket } from '../services/websocket/instance'
import { chatErrorText, lobbyErrorText, validateChat, type LobbyAction } from '../features/lobby'
import { finishReasonText, gameplayErrorText, gameplayFaultText, type GameplayRequest } from '../features/gameplay'
import { canChat, useArena } from '../stores/arena'
import type { EventOf } from '../types/protocol'

type Line = { username: string; message: string }
function Chat({ lines, send, pending, error }: {
  lines: Line[]; send?: (message: string) => boolean; pending?: boolean; error?: string
}) {
  const [validation, setValidation] = useState<string>()
  const hint = useId()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!send || pending) return
    const message = String(new FormData(event.currentTarget).get('message') ?? '')
    const problem = validateChat(message)
    setValidation(problem)
    if (!problem && send(message)) event.currentTarget.reset()
  }
  return <Card className="chat"><h2><MessageSquare size={18} /> Trò chuyện</h2>
    <div className="chat-lines" role="log" aria-label="Tin nhắn" tabIndex={0}>{lines.length
      ? lines.map((line, index) => <p key={index}><strong>{line.username}</strong> {line.message}</p>)
      : <p>Chưa có tin nhắn.</p>}</div>
    <form className="chat-form" onSubmit={submit}>
      <Input aria-label="Tin nhắn" placeholder="Nhập tin nhắn" disabled={!send} name="message"
        aria-describedby={hint} onChange={() => setValidation(undefined)} />
      <Button type="submit" disabled={!send} busy={pending}>Gửi</Button>
    </form>
    <p id={hint} className="chat-hint">{send ? 'Tối đa 512 byte sau escape JSON · 1 tin mỗi 750 ms' :
      'Trò chuyện đang khóa.'}</p>
    {(validation || error) && <ErrorState text={validation ?? error ?? ''} />}
  </Card>
}

type LobbyActions = { join?: () => void; ready?: () => void; start?: () => void; leave?: () => void; refresh?: () => void }
export function LobbyView({ seats, phase = 'WAITING', countdown, clock, connected, actions, lines = [], send, error,
  notice, pending, chatPending, chatError }:
  { seats: Seat[]; phase?: 'WAITING' | 'COUNTDOWN' | 'IN_GAME'; countdown?: number; clock?: Clock;
    connected: boolean; actions: LobbyActions; lines?: Line[]; send?: (message: string) => boolean; error?: string;
    notice?: string; pending?: LobbyAction; chatPending?: boolean; chatError?: string }) {
  const mine = seats.find(seat => seat.me)
  const readyCount = seats.filter(seat => seat.ready).length
  const waiting = phase === 'WAITING'
  const editable = connected && waiting && !pending
  const startable = editable && seats.length >= 2 && readyCount === seats.length
  return <div className="screen-stack">
    <div className="screen-heading"><div className="eyebrow"><Users size={18} /> ĐẤU TRƯỜNG TRỰC TUYẾN</div>
      <h1>Phòng chờ</h1><p>Sẵn sàng để chủ phòng bắt đầu trận đấu.</p></div>
    {error && <ErrorState text={error} />}
    {notice && <Toast>{notice}</Toast>}
    <div className="lobby-columns">
      <Card className="roster-card">
        <div className="between roster-heading"><div><h2>Người chơi</h2><p>{readyCount} sẵn sàng</p></div><Badge tone="cyan">{seats.length} / 100</Badge></div>
        <SeatGrid label="100 vị trí phòng chờ" seats={seats} />
        <div className="seat-legend"><span><Crown size={15} /> Chủ phòng</span><span className="text-success"><Check size={15} /> Sẵn sàng</span>
          <span><span className="legend-dot" /> Chưa sẵn sàng</span><span className="text-cyan">Viền xanh · Bạn</span></div>
      </Card>
      <aside className="side-stack">
        <Card className="room-actions">
          <h2><Radio size={18} /> Đấu trường 100</h2>
          {phase === 'COUNTDOWN' ? <><CountdownTimer seconds={countdown} clock={clock} label="Trận sắp bắt đầu" />
            {countdown === 0 && <p role="status">Đang chờ máy chủ mở trận.</p>}</> :
            <Badge tone={waiting ? 'cyan' : 'gold'}>{waiting ? 'Đang chờ' : 'Đang thi đấu'}</Badge>}
          {mine ? <><div className="between"><span>Vị trí hàng chờ của bạn</span><Badge tone="cyan">Số {String(mine.number).padStart(2, '0')}</Badge></div>
            <p>{mine.host ? 'Bạn là chủ phòng.' : mine.ready ? 'Bạn đã sẵn sàng.' : 'Xác nhận khi bạn sẵn sàng.'}</p>
            {mine.host && <Button tone="primary" busy={pending === 'START_GAME'} disabled={!startable} onClick={actions.start}><Play size={17} /> Bắt đầu trận đấu</Button>}
            <Button busy={pending === 'SET_READY'} disabled={!editable} onClick={actions.ready}><Check size={17} /> {mine.ready ? 'Hủy sẵn sàng' : 'Sẵn sàng'}</Button>
            <Button busy={pending === 'LEAVE_LOBBY'} disabled={!editable} onClick={actions.leave}><LogOut size={17} /> Rời phòng</Button>
            {actions.refresh && <Button busy={pending === 'GET_LOBBY'} disabled={!connected || !!pending || phase === 'IN_GAME'}
              onClick={actions.refresh}>Cập nhật danh sách</Button>}
          </> : <Button tone="primary" busy={pending === 'JOIN_LOBBY'} onClick={actions.join} disabled={!editable}><Swords size={17} /> Tham gia phòng</Button>}
        </Card>
        {(mine || lines.length > 0) && <Chat lines={lines} send={send} pending={chatPending} error={chatError} />}
      </aside>
    </div>
  </div>
}

export function LobbyPage() {
  const user = useArena(s => s.auth?.userId)
  const roster = useArena(s => s.lobby)
  const countdown = useArena(s => s.countdown?.remaining)
  const connected = useArena(s => s.connection === 'CONNECTED')
  const resume = useArena(s => s.resumeMatchId)
  const chatAllowed = useArena(canChat)
  const chat = useArena(s => s.chat)
  const pending = useArena(s => s.lobbyPending?.action)
  const error = useArena(s => s.lobbyError)
  const chatError = useArena(s => s.chatError)
  const chatPending = useArena(s => s.chatPending)
  const notice = useArena(s => s.lobbyNotice)
  const navigate = useNavigate()
  useEffect(() => useArena.subscribe((state, previous) => {
    if (state.received !== previous.received && state.lastEvent === 'LEAVE_LOBBY_RESULT' && !state.requestError)
      navigate('/')
  }), [navigate])
  const mine = roster?.players.find(row => row.user_id === user)
  const seats = roster?.players.map(row => ({ number: row.player_number, name: row.username,
    host: row.is_host, me: row.user_id === user, ready: row.ready })) ?? []
  return <>
    {resume && <div className="reconnect-strip"><WifiOff size={19} /><span>Có trận chờ xác minh quyền thi đấu.</span>
      <Link className="btn neutral" to="/reconnect">Khôi phục trận</Link></div>}
    <LobbyView seats={seats} phase={roster?.phase} countdown={countdown} connected={connected} lines={chat.filter(line => line.scope === 'LOBBY')}
      pending={pending} notice={notice} error={error ? lobbyErrorText(error) : undefined}
      chatPending={chatPending} chatError={chatError ? chatErrorText(chatError) : undefined}
      send={chatAllowed && mine ? message => arenaSocket.send({ type: 'CHAT_SEND', message }) : undefined}
      actions={{ join: () => arenaSocket.send({ type: 'JOIN_LOBBY' }), start: () => arenaSocket.send({ type: 'START_GAME' }),
        ready: () => arenaSocket.send({ type: 'SET_READY', ready: !mine?.ready }),
        leave: () => arenaSocket.send({ type: 'LEAVE_LOBBY' }), refresh: () => arenaSocket.send({ type: 'GET_LOBBY' }) }} />
  </>
}

export type Question = { content: string; options: Partial<Record<Choice, string>> }
export type GameModel = {
  round?: number; cycle?: number; active?: number; role?: 'MAIN' | 'SUB'; title: string; message?: string;
  main?: Seat; seats: Seat[]; skip?: number; clock?: Clock; seconds?: number; question?: Question;
  correct?: string; selected?: Choice; picked?: Choice; locked?: boolean; connected?: boolean;
  ownScore?: number; outcome?: string; end?: string; result?: boolean; pending?: boolean;
  completed?: number; initialCount?: number; fault?: string
}

export function GameView({ model, onAnswer, onSkip, reconnect, home = '/', details, chat }:
  { model: GameModel; onAnswer?: (choice: Choice) => void; onSkip?: () => void; reconnect?: () => void; home?: string;
    details?: ReactNode; chat?: ReactNode }) {
  const [resultDismissed, dismiss] = useState(false)
  const remaining = useClockRemaining(model.clock)
  const expired = !!onAnswer && remaining === 0
  const disabled = model.locked || expired || model.pending || model.connected === false
  const mySeat = model.seats.find(seat => seat.me)
  const hud = <div className="game-hud">
    <div className="hud-identity"><span className="tile-icon"><Swords size={22} /></span><div>
      <h1>Cuộc thi</h1><p>{model.round ? 'Lượt ' + model.round : 'Chuẩn bị thi đấu'}{model.cycle ? ' · Lượt chu kỳ ' + model.cycle : ''}</p>
      {model.completed !== undefined && <p>Đã chốt {model.completed} lượt</p>}
    </div></div>
    <div className="hud-metrics"><Badge tone={model.role === 'MAIN' ? 'gold' : 'cyan'}>{model.role ?? 'Chọn vai'}</Badge>
      <Badge><Users size={15} /> {model.active === undefined ? '—' : model.active +
        (model.initialCount === undefined ? ' còn thi' : ' / ' + model.initialCount + ' còn thi')}</Badge>
      {mySeat && <Badge>Số của bạn {String(mySeat.number).padStart(2, '0')}</Badge>}
      <ScoreDisplay score={model.ownScore} label="Điểm của bạn" /></div>
  </div>
  const players = <div className="side-stack">
    <Card className="main-card"><div className="between"><h2><Crown size={20} /> Người chơi chính</h2><Badge tone="gold">MAIN</Badge></div>
      <MainIdentity seat={model.main} />
      {model.main && <div className="between"><ScoreDisplay score={model.main.score} />
        {model.skip !== undefined && <span className="skip-count">Bỏ qua còn {model.skip}</span>}</div>}
    </Card>
    <Card className="game-roster"><div className="between roster-heading"><h2><Shield size={18} /> Đấu trường</h2><Badge tone="cyan">SUB</Badge></div>
      <SeatGrid label="100 vị trí đấu trường" compact seats={model.seats} />
      <div className="seat-legend"><span><Crown size={14} /> MAIN</span><span className="text-cyan">Viền xanh · Bạn</span><span><span className="legend-dot" /> Đã tham gia</span></div>
    </Card>
    {chat}
  </div>

  return <GameLayout hud={hud} players={players}>
    {model.connected === false && <div className="reconnect-strip"><WifiOff size={20} /><span>Mất kết nối với máy chủ.</span>
      {reconnect && <Button onClick={reconnect}>Kết nối lại</Button>}</div>}
    <Card className="question-card">
      <div className="between question-meta"><div className="eyebrow"><span />{model.title}</div>
        <CountdownTimer seconds={remaining === undefined ? model.seconds : Math.ceil(remaining / 1000)} /></div>
      {model.question ? <><h2>{model.question.content}</h2><div className="answers">
        {choices.map(choice => {
          const option = model.question?.options[choice]
          if (option === undefined) return null
          const marked = model.correct === choice ? 'correct' :
            model.picked === choice && model.correct ? 'wrong' : model.selected === choice ? 'selected' : undefined
          return <AnswerOption key={choice} choice={choice} status={marked} onSelect={() => onAnswer?.(choice)}
            disabled={!onAnswer || disabled}>{option}</AnswerOption>
        })}
      </div></> : <div className="phase-state"><span className="tile-icon"><Flag size={25} /></span><h2>{model.title}</h2></div>}
      {model.message && <Toast>{model.message}</Toast>}
      {model.fault && <ErrorState text={model.fault} />}
      {expired && !model.message && <Toast>Đã hết thời gian trả lời. Đang chờ máy chủ.</Toast>}
      {model.role === 'MAIN' && !!model.skip && onSkip && !expired && <Button onClick={onSkip}
        disabled={disabled}>Bỏ qua câu hỏi</Button>}
      {model.pending && <p role="status">Đang chờ máy chủ xác nhận…</p>}
    </Card>
    {model.outcome && <Card className="outcome"><h2><Trophy size={20} /> Kết quả lượt</h2><p>{model.outcome}</p>{details}</Card>}
    {model.end && <Card className="outcome"><h2>Kết thúc trận đấu</h2><p>{model.end}</p><Link className="btn neutral" to={home}>Về trang chủ</Link></Card>}
    {model.result && model.end && !resultDismissed && <Modal title="Kết thúc trận đấu" onClose={() => dismiss(true)}>
      <p>{model.end}</p><Link className="btn primary" to={home}>Về trang chủ <ArrowLeft size={17} /></Link>
    </Modal>}
  </GameLayout>
}

const phaseTitles: Record<string, string> = {
  SELECTING_MAIN: 'Chọn MAIN', ANNOUNCING_MAIN: 'Công bố MAIN', ROUND_ACTIVE: 'Đang thi đấu',
  ROUND_EVALUATING: 'Chờ Server công bố', ROUND_ANNOUNCING: 'Công bố kết quả', ANNOUNCING_SUCCESSOR: 'MAIN kế nhiệm',
  TRANSITION: 'Chờ lượt tiếp theo',
}
const outcomeDescriptions: Record<string, string> = {
  MAIN_CORRECT: 'MAIN trả lời đúng.', MAIN_WRONG: 'MAIN trả lời sai.', MAIN_SKIPPED: 'MAIN đã sử dụng quyền bỏ qua.',
}
type ActiveGame = NonNullable<ReturnType<typeof useArena.getState>['game']>

function MatchChat({ scope }: { scope: 'ROUND_RESULT' | 'POSTGAME' }) {
  const allowed = useArena(canChat)
  const lines = useArena(s => s.chat)
  const pending = useArena(s => s.chatPending)
  const code = useArena(s => s.chatError)
  return <Chat lines={lines.filter(line => line.scope === scope)} pending={pending}
    error={code ? chatErrorText(code) : undefined}
    send={allowed ? message => arenaSocket.send({ type: 'CHAT_SEND', message }) : undefined} />
}

function RoundDetails({ result, mine, role, eliminated = [] }: {
  result: EventOf<'ROUND_RESULT'>['payload']
  mine: EventOf<'ROUND_RESULT'>['payload']['deltas'][number] | undefined
  role?: 'MAIN' | 'SUB'; eliminated?: number[]
}) {
  const verdict = mine?.timeout ? 'Hết thời gian' : role === 'MAIN' && result.outcome === 'MAIN_SKIPPED'
    ? 'Đã bỏ qua' : mine?.status === 2 ? 'Trả lời sai' : 'Trả lời đúng'
  const roster = useArena(s => s.lobby)
  const names = new Map(roster?.players.map(player => [player.user_id, player.username]))
  return <div className="round-details">
    {mine && <p><strong>{verdict}</strong> · Điểm trước lượt {mine.old_score} · Thay đổi {mine.score_delta > 0 ? '+' : ''}{mine.score_delta} · Điểm hiện tại {mine.new_score}</p>}
    <p>Còn {result.active_count} người thi · Quỹ điểm {result.pool} · Phần dư {result.discarded}</p>
    {eliminated.length > 0 && <p>Bị loại sau lượt: {eliminated.map(id => names.get(id) ?? 'Người chơi #' + id).join(', ')}</p>}
  </div>
}

function LiveRound({ game }: { game: ActiveGame }) {
  const roster = useArena(s => s.lobby)
  const userId = useArena(s => s.auth?.userId)
  const connected = useArena(s => s.connection === 'CONNECTED')
  const question = game.question
  const result = game.phase === 'ROUND_ANNOUNCING' ? game.result?.payload : undefined
  const mine = result?.deltas.find(row => row.user_id === userId)
  const scoreRows = new Map(game.scores?.map(row => [row.user_id, row]))
  const snapshots = new Map(game.snapshot?.players.map(row => [row.user_id, row]))
  const players = roster?.players ?? game.recoveredPlayers ?? []
  const acknowledged = game.action?.status === 'accepted' || game.snapshot?.you.confirmed || game.snapshot?.you.skipped
  const seats = players.map(player => {
    const score = scoreRows.get(player.user_id)
    const snapshot = snapshots.get(player.user_id)
    const own = player.user_id === userId
    return { name: player.username, number: player.player_number, main: player.user_id === game.main,
      me: own, eliminated: score?.status === 2 || (own && game.elimination !== undefined),
      score: snapshot?.score ?? score?.score ?? game.initialScore,
      online: snapshot?.online ?? (score?.status === 3 ? false : 'online' in player ? player.online : undefined),
      answered: own && acknowledged }
  })
  const action = game.action
  const choice = action && 'choice' in action.request ? action.request.choice as Choice : undefined
  const pending = action?.status === 'pending' && !result
  const rejected = action?.status === 'rejected' && !result
  const locked = !!acknowledged || (!!rejected && action.code !== 'INVALID_CHOICE')
  const selectable = game.eligible && game.elimination === undefined && !game.fault && connected && !!question &&
    (game.phase === 'SELECTING_MAIN' || game.phase === 'ROUND_ACTIVE')
  const canSkip = selectable && game.phase === 'ROUND_ACTIVE' && game.role === 'MAIN' &&
    !!game.skipRemaining && !locked && !pending
  function send(answer?: Choice) {
    if (!question) return
    let request: GameplayRequest
    if (question.type === 'SELECTION_QUESTION') {
      if (!answer) return
      request = { type: 'SELECTION_ANSWER', choice: answer, match_id: game.id,
        selection_attempt: question.payload.selection_attempt, question_id: question.payload.question_id }
    } else {
      const scope = { match_id: game.id, round_id: question.payload.round_id,
        phase_id: question.payload.phase_id, question_id: question.payload.question_id }
      request = answer ? { ...scope, type: 'ANSWER_SUBMIT', choice: answer } : { ...scope, type: 'SKIP_REQUEST' }
    }
    arenaSocket.send(request)
  }
  const retry = game.attempt > 0 && game.phase === 'SELECTING_MAIN' && !question
  const title = game.fault ? 'Trận đấu tạm dừng' : retry ? 'Chưa có người chọn đúng MAIN' :
    phaseTitles[game.phase] ?? 'Trận đấu'
  const message = game.elimination !== undefined ? 'Bạn đã bị loại. Điểm mang về ' + game.elimination + '.' :
    rejected ? gameplayErrorText(action.code) : acknowledged && !result
      ? (action?.request.type === 'SKIP_REQUEST' || game.snapshot?.you.skipped
        ? 'Máy chủ đã xác nhận bỏ qua. Đang chờ công bố.' : 'Đã gửi đáp án. Đang chờ công bố.') : undefined

  return <>
    {game.recovered && <Toast>Đã khôi phục trận đấu từ máy chủ.</Toast>}
    <GameView onAnswer={selectable ? send : undefined} onSkip={canSkip ? () => send() : undefined}
    chat={<MatchChat scope="ROUND_RESULT" />}
    details={result && <RoundDetails result={result} mine={mine} role={game.role} eliminated={game.eliminatedThisRound} />}
    model={{ round: game.round || undefined, completed: game.completed, cycle: game.cycle, active: game.activeCount,
      initialCount: game.initialCount, role: game.role, title, message, main: seats.find(seat => seat.main),
      seats, skip: game.skipRemaining, clock: game.clock, question: question?.payload ?? (result && game.roundQuestion?.payload),
      correct: result?.correct_choice, selected: rejected ? undefined : choice, picked: result && acknowledged ? choice : undefined,
      locked, pending, connected, ownScore: seats.find(seat => seat.me)?.score, fault: game.fault && gameplayFaultText(game.fault),
      outcome: result ? outcomeDescriptions[result.outcome] + (result.main_timeout ? ' MAIN hết thời gian.' : '') +
        ' Đáp án đúng: ' + result.correct_choice + '.' : undefined }} />
  </>
}

export function GamePage() {
  const game = useArena(s => s.game)
  return game ? <LiveRound key={game.id} game={game} />
    : <Card><EmptyState title="Chưa có trận đang diễn ra" /></Card>
}

export function ResultsPage() {
  const final = useArena(s => s.final)
  const userId = useArena(s => s.auth?.userId)
  const mine = final?.payload.final_scores.find(row => row.user_id === userId)
  if (!final) return <Card><EmptyState title="Chưa có kết quả trận đấu"><Link to="/">Về trang chủ</Link></EmptyState></Card>

  return <div className="screen-stack">
    <Card className="rules"><div className="eyebrow"><Trophy size={20} /> KẾT QUẢ</div><h1>Kết thúc trận đấu</h1>
      {final.payload.winner_username && <p>Người thắng: <strong>{final.payload.winner_username}</strong></p>}
      <p>Trận {final.match_id} · {final.payload.total_rounds} lượt</p>
      <p>{finishReasonText(final.payload.reason)}</p>
      <div className="actions">{mine && <Badge tone="gold">Hạng {mine.rank}</Badge>}
        {mine && <ScoreDisplay score={mine.score} label="Điểm cuối trận" />}
        <ScoreDisplay score={mine?.bring_home ?? 0} label="Điểm mang về" /></div>
      <div className="actions">
        <Link to="/" className="btn primary">Về trang chủ</Link>
        <Link to={'/history/' + final.match_id} className="btn neutral">Chi tiết trận</Link>
        <Link to="/history" className="btn neutral">Lịch sử thi đấu</Link>
        <Link to="/lobby" className="btn neutral">Đến phòng chờ</Link>
      </div>
    </Card>
    {!!final.payload.final_scores.length && <Card className="ranking">
      <div className="table-heading"><Trophy size={18} /><h2>Bảng kết quả</h2></div>
      <div className="archive-table"><table>
        <thead><tr><th scope="col">Hạng</th><th scope="col">Người chơi</th><th scope="col">Điểm cuối</th><th scope="col">Mang về</th></tr></thead>
        <tbody>{final.payload.final_scores.map(row => <tr key={row.user_id} data-current={row.user_id === userId || undefined}>
          <td>{row.rank}</td><td>{row.username}</td><td>{row.score}</td><td>{row.bring_home}</td>
        </tr>)}</tbody>
      </table></div>
    </Card>}
    <MatchChat scope="POSTGAME" />
  </div>
}
