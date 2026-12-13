import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Button, ConnectionStatus, ErrorState, FormField, Input, PasswordInput, Toast } from '../components/ui'
import { arenaSocket } from '../services/websocket/instance'
import { useArena, type ConnectionStatus as Status } from '../stores/arena'

type FormResult = { error?: string }
type Submit = (username: string, password: string, signal: AbortSignal) => Promise<FormResult>

const authErrors: Record<string, string> = {
  USER_EXISTS: 'Tên đăng nhập đã tồn tại.',
  INVALID_INPUT: 'Tên đăng nhập hoặc mật khẩu không hợp lệ.',
  AUTH_FAILED: 'Tên đăng nhập hoặc mật khẩu không đúng.',
  INTERNAL_ERROR: 'Máy chủ chưa xử lý được yêu cầu tài khoản. Hãy thử lại.',
}

function unsupportedCredential(value: string) {
  for (const char of value) {
    const point = char.codePointAt(0) ?? 0
    if (point < 32 || (point >= 0xd800 && point <= 0xdfff)) return true
  }
  return false
}

function requestAuth(register: boolean, username: string, password: string, signal: AbortSignal): Promise<FormResult> {
  return new Promise(resolve => {
    const type = register ? 'REGISTER' : 'LOGIN'
    const reply = register ? 'REGISTER_RESULT' : 'LOGIN_RESULT'
    const unsubscribe = useArena.subscribe((state, previous) => {
      if (state.connection !== 'CONNECTED') finish({ error: state.transportError ?? 'Kết nối đã bị gián đoạn.' })
      else if (state.received !== previous.received && state.lastEvent === reply)
        finish(state.requestError ? { error: authErrors[state.requestError] ?? 'Máy chủ từ chối yêu cầu tài khoản.' } : {})
    })
    function abort() {
      finish({})
      arenaSocket.cancelAuthentication(type)
    }
    function finish(result: FormResult) {
      unsubscribe()
      signal.removeEventListener('abort', abort)
      resolve(result)
    }
    signal.addEventListener('abort', abort, { once: true })
    if (!arenaSocket.send({ type, username, password }))
      finish({ error: 'Chưa gửi được yêu cầu. Kiểm tra kết nối và thử lại.' })
  })
}

export function AuthView({ register = false, status, submit, reconnect, preview = false, transportError, notice }:
  { register?: boolean; status: Status; submit: Submit; reconnect?: () => void; preview?: boolean; transportError?: string; notice?: string }) {
  const form = useRef<HTMLFormElement>(null)
  const active = useRef<AbortController>(undefined)
  useEffect(() => () => active.current?.abort(), [])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [response, setResponse] = useState<FormResult>()
  const base = import.meta.env.DEV && preview ? '/dev/ui-preview' : ''
  const title = register ? 'Tạo tài khoản' : 'Đăng nhập'
  const fields = (name: string) => ({ id: name, name, 'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? name + '-error' : undefined })

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current || status !== 'CONNECTED') return
    const values = new FormData(event.currentTarget)
    const username = String(values.get('username') ?? '')
    const password = String(values.get('password') ?? '')
    const utf8 = new TextEncoder()
    const issues: typeof errors = {}
    if (!username || (register && Array.from(username).length < 3))
      issues.username = register ? 'Nhập tên đăng nhập từ 3 đến 32 ký tự.' : 'Nhập tên đăng nhập.'
    else if (utf8.encode(username).length > (register ? 32 : 63) || unsupportedCredential(username))
      issues.username = register ? 'Tên đăng nhập tối đa 32 byte UTF-8 và không chứa ký tự điều khiển.' : 'Tên đăng nhập không hợp lệ.'
    if (!password) issues.password = 'Nhập mật khẩu.'
    else if ((register && utf8.encode(password).length < 6) || utf8.encode(password).length > 127 || unsupportedCredential(password))
      issues.password = register ? 'Mật khẩu cần từ 6 đến 127 byte UTF-8 và không chứa ký tự điều khiển.' : 'Mật khẩu không hợp lệ.'
    if (register && password !== values.get('confirmation')) issues.confirmation = 'Mật khẩu xác nhận chưa khớp.'
    setErrors(issues)
    setResponse(undefined)
    const first = Object.keys(issues)[0]
    if (first) { form.current?.querySelector<HTMLInputElement>('#' + first)?.focus(); return }
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    for (const field of event.currentTarget.querySelectorAll<HTMLInputElement>('#password, #confirmation')) field.value = ''
    try {
      const result = await submit(username, password, controller.signal)
      if (!controller.signal.aborted) setResponse(result)
    } finally {
      active.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <article className="auth card">
    <div className="auth-art">
      <div className="auth-art-copy"><span className="eyebrow">ĐẤU TRƯỜNG TRỰC TUYẾN</span>
        <p>Đấu trường<br /><strong>trí thức</strong></p>
        <span>Thi đấu trực tuyến từ 2 đến 100 người.</span>
      </div>
    </div>
    <div className="auth-content">
      <div className="auth-inner">
        <div className="auth-heading"><div className="tile-icon">{register ? <UserRound /> : <LockKeyhole />}</div>
          <ConnectionStatus status={status} /></div>
        <h1>{title}</h1>
        <p>{register ? 'Tạo tên người chơi để vào đấu trường.' : 'Đăng nhập để tham gia đấu trường.'}</p>
        <form ref={form} className="form-stack" onSubmit={handle} noValidate>
          <FormField id="username" label="Tên đăng nhập" error={errors.username}>
            <Input {...fields('username')} autoComplete="username" placeholder="Nhập tên đăng nhập" />
          </FormField>
          <FormField id="password" label="Mật khẩu" error={errors.password}>
            <PasswordInput {...fields('password')} autoComplete={register ? 'new-password' : 'current-password'} placeholder="Nhập mật khẩu" />
          </FormField>
          {register && <FormField id="confirmation" label="Xác nhận mật khẩu" error={errors.confirmation}>
            <PasswordInput {...fields('confirmation')} autoComplete="new-password" placeholder="Nhập lại mật khẩu" />
          </FormField>}
          {(transportError || response?.error) && <ErrorState text={transportError ?? response?.error ?? ''} />}
          {notice && <Toast>{notice}</Toast>}
          {response && !response.error && <Toast>{register ? 'Đã tạo tài khoản. Bạn có thể đăng nhập.' : 'Đăng nhập thành công.'}</Toast>}
          <Button tone="primary" busy={busy} disabled={status !== 'CONNECTED'} type="submit">
            {register ? 'Đăng ký' : 'Đăng nhập'} <ArrowRight size={17} />
          </Button>
          {reconnect && ['ERROR', 'DISCONNECTED'].includes(status) &&
            <Button onClick={reconnect}>Kết nối lại</Button>}
        </form>
        <p className="auth-footer">{register ? 'Đã có tài khoản?' : 'Bạn chưa có tài khoản?'}{' '}
          <Link to={base + (register ? '/login' : '/register')}>{register ? 'Đăng nhập' : 'Đăng ký'}</Link></p>
        {import.meta.env.DEV && !preview && <Link className="debug-link" to="/dev/connection">Mở kiểm thử kết nối</Link>}
      </div>
    </div>
  </article>
}

export function AuthPage({ register = false }: { register?: boolean }) {
  const status = useArena(state => state.connection)
  const auth = useArena(state => state.auth)
  const transportError = useArena(state => state.transportError)
  const notice = useArena(state => state.sessionNotice)
  const location = useLocation()
  const resume = useArena(state => state.resumeMatchId)
  const target: unknown = location.state?.next
  const archive = typeof target === 'string' && /^\/history(?:\/\d+)?(?:\?section=(?:SUMMARY|MY_RESULT|PLAYERS|ROUNDS))?$/.test(target)
  const next = resume ? '/reconnect' : archive || target === '/lobby' ? target : '/'
  if (auth && !register) return <Navigate to={next} replace />
  if (auth && register) return <Navigate to="/" replace />
  return <AuthView key={String(register)} register={register} status={status} reconnect={() => arenaSocket.connect()}
    transportError={transportError} notice={notice ?? (resume ? 'Hãy đăng nhập lại bằng tài khoản đang thi đấu để khôi phục trận.' : undefined)}
    submit={(username, password, signal) => requestAuth(register, username, password, signal)} />
}
