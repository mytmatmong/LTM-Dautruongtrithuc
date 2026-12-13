import { useEffect, useRef, useState, type ReactNode } from 'react'
import { History } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '../components/ui'
import { finishReasonText } from '../features/gameplay'
import { archiveError, type DetailSection } from '../features/matchArchive'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'
import type { DetailPlayer, DetailRound, DetailSummary, HistoryRow } from '../types/protocol'

const size = 20
const sections: { id: DetailSection; title: string }[] = [
  { id: 'SUMMARY', title: 'Tổng quan' }, { id: 'MY_RESULT', title: 'Kết quả của bạn' },
  { id: 'PLAYERS', title: 'Người chơi' }, { id: 'ROUNDS', title: 'Các lượt thi' },
]

function readTime(value: string | null) {
  return value ?? '—'
}

function personalVerdict(row: HistoryRow, userId: number | undefined) {
  if (row.status === 2) return 'Bị loại'
  if (row.winner_user_id === userId) return 'Chiến thắng'
  if (row.winner_user_id !== null) return 'Đã hoàn thành'
  return row.reason === 'ALL_WRONG' ? 'Không người thắng' : 'Đã chốt'
}

function useArchivePage(matchId?: number, section?: DetailSection) {
  const userId = useArena(state => state.auth?.userId)
  const connected = useArena(state => state.connection === 'CONNECTED')
  const query = useArena(state => matchId === undefined ? state.history : state.detail)
  const [offset, setOffset] = useState(0)
  const requested = useRef<string>(undefined)
  const scope = query.scope
  const matching = scope?.offset === offset && scope.matchId === matchId && scope.section === section
  const key = [userId, matchId, section, offset].join(':')
  const request = () => matchId === undefined
    ? arenaSocket.send({ type: 'GET_MATCH_HISTORY', offset, limit: size })
    : arenaSocket.send({ type: 'GET_MATCH_DETAIL', match_id: matchId, section, offset, limit: size })

  useEffect(() => {
    if (!userId || !connected || query.loading || requested.current === key) return
    const sent = matchId === undefined
      ? arenaSocket.send({ type: 'GET_MATCH_HISTORY', offset, limit: size })
      : arenaSocket.send({ type: 'GET_MATCH_DETAIL', match_id: matchId, section, offset, limit: size })
    if (sent) requested.current = key
  }, [connected, key, matchId, offset, query.loading, section, userId])

  return { page: matching && !query.loading && !query.error ? query.page : undefined,
    error: matching ? query.error : undefined, waiting: query.loading || !matching, connected, userId, offset,
    setOffset, request }
}

function ArchiveBody({ query, children }: { query: ReturnType<typeof useArchivePage>; children: ReactNode }) {
  const { connected, error, waiting, page, offset, setOffset, request } = query
  if (!connected) return <Card><ErrorState text="Kết nối chưa sẵn sàng để đọc dữ liệu trận đấu." /></Card>
  if (error) return <Card><ErrorState text={archiveError(error)} retry={request} /></Card>
  if (waiting || !page) return <Card><Skeleton /></Card>
  return <>
    {children}
    <div className="between archive-controls">
      <div className="actions">
        {(offset > 0 || page.has_more) && <>
          <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - size))}>Trang trước</Button>
          <Button disabled={!page.has_more} onClick={() => setOffset(offset + page.count)}>Trang tiếp</Button>
        </>}
        <Button onClick={request}>Làm mới</Button>
      </div>
      <span>Trang {Math.floor(offset / size) + 1}</span>
    </div>
  </>
}

export function HistoryPage() {
  const query = useArchivePage()
  const rows = query.page?.rows.filter((row): row is HistoryRow => 'ended_at' in row && 'bring_home' in row) ?? []
  return <div className="screen-stack">
    <div className="screen-heading"><div className="eyebrow"><History size={17} /> THÀNH TÍCH</div><h1>Lịch sử thi đấu</h1></div>
    <ArchiveBody query={query}>
      {rows.length ? <div className="archive-list">{rows.map(row => <Card key={row.match_id} className="rules archive-entry">
        <div className="between"><h2>Trận {row.match_id}</h2><Badge>{personalVerdict(row, query.userId)}</Badge></div>
        <p>{readTime(row.started_at)} · {row.player_count} người · {row.total_rounds} lượt</p>
        <p>{row.bring_home} điểm mang về{row.rank !== null && ' · Hạng ' + row.rank}</p>
        <p>{finishReasonText(row.reason)}</p>
        <Link className="btn neutral" to={'/history/' + row.match_id}>Xem chi tiết trận {row.match_id}</Link>
      </Card>)}</div> : <Card><EmptyState title="Chưa có trận đã hoàn thành" /></Card>}
    </ArchiveBody>
  </div>
}

function Summary({ row }: { row: DetailSummary }) {
  return <Card className="rules">
    <h2>Tổng quan trận</h2>
    <dl className="archive-facts">
      <div><dt>Bắt đầu</dt><dd>{readTime(row.started_at)}</dd></div>
      <div><dt>Kết thúc</dt><dd>{readTime(row.ended_at)}</dd></div>
      <div><dt>Người tham gia</dt><dd>{row.player_count}</dd></div>
      <div><dt>Tổng số lượt</dt><dd>{row.total_rounds}</dd></div>
      <div><dt>Lý do kết thúc</dt><dd>{finishReasonText(row.reason)}</dd></div>
      {row.winner_user_id && <div><dt>Người thắng</dt><dd>Tài khoản #{row.winner_user_id}</dd></div>}
    </dl>
  </Card>
}

function Players({ rows, personal }: { rows: DetailPlayer[]; personal: boolean }) {
  return <Card className="ranking">
    <div className="table-heading"><h2>{personal ? 'Kết quả của bạn' : 'Bảng kết quả trận'}</h2></div>
    <div className="archive-table"><table>
      <thead><tr>{['Người chơi', 'Số', 'Trạng thái', 'Điểm cuối', 'Mang về', 'Hạng'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.user_id}>
        <td>{row.display_name}</td><td>{row.player_number}</td>
        <td>{row.status === 2 ? 'Bị loại' : row.role === 1 ? 'MAIN' : row.role === 2 ? 'SUB' : 'Đã hoàn thành'}</td>
        <td>{row.score}</td><td>{row.bring_home}</td><td>{row.rank ?? '—'}</td>
      </tr>)}</tbody>
    </table></div>
  </Card>
}

function Rounds({ rows, userId }: { rows: DetailRound[]; userId?: number }) {
  if (!rows.length) return <Card><EmptyState title="Trận chưa có lượt thi được ghi nhận" /></Card>
  return <div className="archive-list">{rows.map(row => <Card className="rules archive-entry" key={row.round_id}>
    <h2>Lượt {row.round_id}</h2>
    <p>MAIN #{row.main_user_id}{row.main_generation !== null && ' · Chu kỳ MAIN ' + row.main_generation}</p>
    <p>{row.outcome === 'MAIN_CORRECT' ? 'MAIN trả lời đúng' : row.outcome === 'MAIN_WRONG' ? 'MAIN trả lời sai'
      : row.outcome === 'MAIN_SKIPPED' ? 'MAIN bỏ qua' : 'Chưa có kết quả lượt'}</p>
    {row.old_score !== null && row.new_score !== null && <p>Điểm của bạn {row.old_score} → {row.new_score}
      {row.score_delta !== null && ' · Thay đổi ' + row.score_delta}</p>}
    {row.timed_out === 1 ? <Badge>Hết thời gian</Badge> : row.my_answer_correct !== null ?
      <Badge>{row.my_answer_correct === 1 ? 'Đáp án của bạn đúng' : 'Đáp án của bạn sai'}</Badge> :
      row.main_user_id === userId && row.outcome === 'MAIN_SKIPPED' ? <Badge>Bạn đã bỏ qua</Badge> : null}
    {row.player_status === 2 && <p>Trạng thái của bạn · Bị loại</p>}
    {row.next_main_id !== null && row.next_main_id > 0 && row.next_main_id !== row.main_user_id &&
      <p>MAIN kế nhiệm #{row.next_main_id}</p>}
  </Card>)}</div>
}

function DetailSectionPage({ matchId, section }: { matchId: number; section: DetailSection }) {
  const query = useArchivePage(matchId, section)
  const rows = query.page?.rows ?? []
  const summary = rows.find((row): row is DetailSummary => 'cycle_rounds' in row)
  return <ArchiveBody query={query}>
    {summary && <Summary row={summary} />}
    {(section === 'MY_RESULT' || section === 'PLAYERS') &&
      <Players personal={section === 'MY_RESULT'} rows={rows.filter((row): row is DetailPlayer => 'display_name' in row)} />}
    {section === 'ROUNDS' && <Rounds userId={query.userId} rows={rows.filter((row): row is DetailRound => 'round_id' in row)} />}
  </ArchiveBody>
}

export function MatchDetailPage() {
  const { matchId } = useParams()
  const [page, setPage] = useSearchParams()
  const id = Number(matchId)
  const valid = /^\d+$/.test(matchId ?? '') && Number.isSafeInteger(id) && id > 0
  const section = sections.find(tab => tab.id === page.get('section'))?.id ?? 'SUMMARY'
  return <div className="screen-stack">
    <div className="screen-heading"><div className="eyebrow"><History size={17} /> THÀNH TÍCH</div>
      <h1>Chi tiết trận đấu{valid && ' ' + id}</h1><Link to="/history">Về lịch sử</Link>
    </div>
    {valid ? <>
      <div className="actions" role="group" aria-label="Nội dung chi tiết">
        {sections.map(tab => <Button key={tab.id} tone={tab.id === section ? 'primary' : 'neutral'}
          aria-pressed={tab.id === section} onClick={() => setPage({ section: tab.id })}>{tab.title}</Button>)}
      </div>
      <DetailSectionPage key={id + ':' + section} matchId={id} section={section} />
    </> : <ErrorState text="Mã trận đấu không hợp lệ." />}
  </div>
}
