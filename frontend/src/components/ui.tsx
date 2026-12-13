import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertCircle, Eye, EyeOff, LoaderCircle, X } from 'lucide-react'
import type { ConnectionStatus as Status } from '../stores/arena'

export function Spinner() { return <LoaderCircle className="spinner" size={18} aria-hidden="true" /> }

export function Button({ children, tone = 'neutral', busy, disabled, className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'neutral' | 'primary' | 'danger'; busy?: boolean }) {
  return <button type="button" {...props} aria-busy={busy || undefined} disabled={disabled || busy}
    className={`btn ${tone} ${className}`}>{busy && <Spinner />}{children}</button>
}

export function IconButton({ label, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <Button {...props} className="icon-btn" aria-label={label} title={label}>{children}</Button>
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`field ${props.className ?? ''}`} />
}

export function FormField({ label, id, error, children }: { label: string; id: string; error?: string; children: ReactNode }) {
  return <div className="form-field"><label htmlFor={id}>{label}</label>{children}
    {error && <small id={id + '-error'} className="text-danger">{error}</small>}</div>
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false)
  return <div className="password-field">
    <Input {...props} type={shown ? 'text' : 'password'} />
    <IconButton label={shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setShown(!shown)}>
      {shown ? <EyeOff size={18} /> : <Eye size={18} />}
    </IconButton>
  </div>
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>
}

export function Avatar({ name }: { name: string }) {
  return <span aria-hidden="true" className="avatar">{name.trim().slice(0, 2).toLocaleUpperCase('vi')}</span>
}

export function Toast({ children }: { children: ReactNode }) {
  return <p role="status" className="toast">{children}</p>
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div role="status" aria-label="Đang tải" className="skeleton-list">
    {Array.from({length: rows}, (_, i) => <div className="skeleton" key={i} />)}
  </div>
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><h2>{title}</h2>{children}</div>
}

export function ErrorState({ text, retry }: { text: string; retry?: () => void }) {
  return <div className="error-state"><p role="alert"><AlertCircle size={18} />{text}</p>
    {retry && <Button onClick={retry}>Thử lại</Button>}</div>
}

const connectionText: Record<Status, string> = {
  DISCONNECTED: 'Đã ngắt', CONNECTING: 'Đang kết nối', CONNECTED: 'Đã kết nối',
  RECONNECTING: 'Đang kết nối lại', ERROR: 'Mất kết nối',
}
export function ConnectionStatus({ status }: { status: Status }) {
  return <Badge tone={status === 'CONNECTED' ? 'success' : status === 'ERROR' ? 'danger' : 'neutral'}>
    <span className="status-dot" /><span role="status">{connectionText[status]}</span>
  </Badge>
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useId()
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="modal card" aria-labelledby={label} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <div className="between"><h2 id={label}>{title}</h2><IconButton label="Đóng" onClick={onClose}><X size={18} /></IconButton></div>
    {children}
  </dialog>
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  return <progress className="progress" value={Math.max(0, Math.min(max, value))} max={max} aria-label={label} />
}
