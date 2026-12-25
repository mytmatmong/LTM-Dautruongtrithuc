import { memo, useEffect, useState } from 'react'
import { Check, Crown, Timer, WifiOff, X } from 'lucide-react'
import { Avatar, ProgressBar } from './ui'

export const choices = ['A', 'B', 'C', 'D'] as const
export type Choice = (typeof choices)[number]

export type Seat = { number: number; name: string; me?: boolean; host?: boolean; ready?: boolean;
  main?: boolean; eliminated?: boolean; answered?: boolean; online?: boolean; score?: number }

const SeatCell = memo(function SeatCell({ number, name, me, host, ready, main, eliminated, answered, online, score }:
  Omit<Seat, 'name'> & { name?: string }) {
  const label = String(number).padStart(2, '0')
  const details = [name ?? 'Trống', host && 'Chủ phòng', me && 'Bạn', main && 'MAIN', eliminated && 'Bị loại',
    answered && 'Đã trả lời', ready === true && 'Sẵn sàng', ready === false && 'Chưa sẵn sàng',
    online === false && 'Mất kết nối', score !== undefined && nf.format(score) + ' điểm'].filter(Boolean).join(' · ')
  return <li data-slot={name ? 'occupied' : 'empty'} data-ready={ready || undefined} data-me={me || undefined}
    data-main={main || undefined} data-eliminated={eliminated || undefined} data-score={score} className="seat" title={label + ' · ' + details}>
    <span className="seat-number">{label}{me && <span className="seat-me-tag">Bạn</span>}</span>
    {name && <span className="seat-symbol" aria-hidden="true">
      {eliminated ? <X size={13} /> : online === false ? <WifiOff size={13} /> :
        host || main ? <Crown size={13} /> : ready || answered ? <Check size={13} /> : <span />}</span>}
    <span className="seat-name" aria-hidden="true">{name || '–'}</span>
    {score !== undefined && <small className="seat-score" aria-hidden="true">{nf.format(score)} đ</small>}
    <span className="sr-only">{details}</span>
  </li>
})
export const PlayerSlot = SeatCell

export function SeatGrid({ seats, compact = false, label }: { seats: Seat[]; compact?: boolean; label: string }) {
  const slots = new Map(seats.map(seat => [seat.number, seat]))
  return <div className={'seat-scroll' + (compact ? ' compact' : '')} tabIndex={0} role="region" aria-label={label}>
    <ul className="seat-grid">{Array.from({ length: 100 }, (_, index) => {
      const number = index + 1
      return <PlayerSlot {...slots.get(number)} key={number} number={number} />
    })}</ul>
  </div>
}

export type Clock = { receivedAt: number; remainingMs: number }
const remainingAtNow = (clock: Clock) => Math.max(0, clock.remainingMs - (performance.now() - clock.receivedAt))

export function useClockRemaining(clock?: Clock) {
  const [elapsed, setElapsed] = useState<{ clock: Clock; remaining: number }>()
  useEffect(() => {
    if (!clock || remainingAtNow(clock) === 0) return
    function update() {
      if (!clock) return
      const remaining = remainingAtNow(clock)
      setElapsed({ clock, remaining })
      if (remaining === 0) window.clearInterval(id)
    }
    const id = window.setInterval(update, 250)
    return () => window.clearInterval(id)
  }, [clock])
  return clock ? Math.min(remainingAtNow(clock), elapsed?.clock === clock ? elapsed.remaining : clock.remainingMs) : undefined
}

export function CountdownTimer({ seconds, clock, label = 'Thời gian còn lại', bar = false }:
  { seconds?: number; clock?: Clock; label?: string; bar?: boolean }) {
  const remaining = useClockRemaining(clock) ?? (seconds === undefined ? undefined : seconds * 1000)
  const display = remaining === undefined ? '—' : String(Math.ceil(remaining / 1000)).padStart(2, '0') + 's'
  return <div className={'timer' + (remaining !== undefined && remaining <= 5000 ? ' urgent' : '')}>
    <div className="timer-readout"><Timer size={19} /><span>{label}</span><strong role="timer">{display}</strong></div>
    {bar && remaining !== undefined && <ProgressBar value={remaining} max={Math.max(1000, clock?.remainingMs ?? remaining)} label={label} />}
  </div>
}

const nf = new Intl.NumberFormat('vi-VN')
export function ScoreDisplay({ score, label = 'Điểm' }: { score?: number; label?: string }) {
  return <span className="score-display"><span>{label}</span><strong key={score}>{score === undefined ? '—' : nf.format(score)}</strong></span>
}

export function AnswerOption({ choice, children, status, disabled, onSelect }: {
  choice: Choice; children: string; status?: 'selected' | 'correct' | 'wrong'; disabled?: boolean; onSelect?: () => void
}) {
  return <button type="button" className="answer-option" data-state={status} disabled={disabled}
    aria-pressed={status === 'selected' || undefined} onClick={onSelect}>
    <span className="choice-letter">{choice}</span><span>{children}</span>
    {status === 'correct' && <><Check size={20} /><span className="sr-only">Đúng</span></>}
    {status === 'wrong' && <><X size={20} /><span className="sr-only">Sai</span></>}
  </button>
}

export function MainIdentity({ seat }: { seat?: Seat }) {
  return seat ? <div className="main-identity"><Avatar name={seat.name} /><div><strong>{seat.name}</strong>
    <small>{'Số ' + String(seat.number).padStart(2, '0') +
      (seat.eliminated ? ' · Bị loại' : seat.online === false ? ' · Mất kết nối' : seat.answered ? ' · Đã xác nhận' : ' · Đang thi đấu')}</small></div></div>
    : <p>Đang chờ xác nhận người chơi chính.</p>
}
