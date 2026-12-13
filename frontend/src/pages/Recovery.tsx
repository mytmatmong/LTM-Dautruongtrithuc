import { RotateCcw } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { Button, Card, ErrorState, Toast } from '../components/ui'
import { reconnectError } from '../features/reconnect'
import { arenaSocket } from '../services/websocket/instance'
import { useArena } from '../stores/arena'

export function RecoveryPage() {
  const match = useArena(state => state.resumeMatchId)
  const recovery = useArena(state => state.recovery)
  const connected = useArena(state => state.connection === 'CONNECTED')
  const restored = useArena(state => state.game?.eligible)
  if (restored) return <Navigate to="/game" replace />
  if (!match) return <Navigate to="/" replace />
  const terminal = ['ELIMINATED', 'MATCH_NOT_ACTIVE', 'NOT_IN_MATCH', 'LOBBY_POLICY_PENDING'].includes(recovery.error ?? '')
  return <Card className="rules">
    <div className="eyebrow"><RotateCcw size={18} /> PHỤC HỒI KẾT NỐI</div>
    <h1>Khôi phục trận {match}</h1>
    <p>Máy chủ kiểm tra quyền thi đấu và gửi trạng thái hiện tại của trận.</p>
    {recovery.pending && <Toast>Đang khôi phục trận…</Toast>}
    {recovery.error && <ErrorState text={reconnectError(recovery.error)} />}
    <div className="actions">
      {!terminal && <Button tone="primary" busy={recovery.pending} disabled={!connected}
        onClick={() => arenaSocket.send({ type: 'RECONNECT', match_id: match })}>
        {recovery.error ? 'Thử khôi phục lại' : 'Vào lại trận'}
      </Button>}
      {terminal && <Link className="btn neutral" to={'/history/' + match}>Xem chi tiết nếu trận đã chốt</Link>}
      <Link className="btn neutral" to="/">Về trang chủ</Link>
    </div>
  </Card>
}
