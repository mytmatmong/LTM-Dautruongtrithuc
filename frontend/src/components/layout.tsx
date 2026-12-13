import type { ReactNode } from 'react'
import { LogOut, Swords } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import type { ConnectionStatus as Status } from '../stores/arena'
import { Avatar, ConnectionStatus, IconButton } from './ui'

export function Brand({ to = '/' }: { to?: string }) {
  return <Link to={to} className="brand" aria-label="Arena100 – Trang chủ">
    <span className="brand-mark"><Swords size={21} aria-hidden="true" /></span>
    <span>ARENA<span className="wordmark-accent">100</span><small>ĐẤU TRƯỜNG TRÍ THỨC</small></span>
  </Link>
}

export function AppHeader({ status, username, logout, logoutPending, preview = false }:
  { status: Status; username?: string; logout?: () => void; logoutPending?: boolean; preview?: boolean }) {
  const root = import.meta.env.DEV && preview ? '/dev/ui-preview' : ''
  return <header className="app-header">
    <div className="shell header-row">
      <Brand to={root ? root + '/home' : '/'} />
      <nav aria-label="Điều hướng chính">
        <NavLink to={root ? root + '/home' : '/'} end>Trang chủ</NavLink>
        <NavLink to={root + '/leaderboard'}>Bảng xếp hạng</NavLink>
        <NavLink to={root + '/lobby'}>Phòng chờ</NavLink>
      </nav>
      <div className="header-tools">
        <ConnectionStatus status={status} />
        {username ? <div className="header-user"><Avatar name={username} /><span>{username}</span>
          {logout && <IconButton label="Đăng xuất" disabled={logoutPending} aria-busy={logoutPending}
            onClick={logout}><LogOut size={18} /></IconButton>}</div>
          : <Link className="btn neutral" to={root + '/login'}>Đăng nhập</Link>}
      </div>
    </div>
  </header>
}

export function GameLayout({ hud, players, children }: { hud: ReactNode; players: ReactNode; children: ReactNode }) {
  return <div className="game-layout">
    {hud}
    <div className="game-columns"><section className="question-column" aria-label="Câu hỏi">{children}</section>
      <aside className="players-column" aria-label="Người chơi trong trận">{players}</aside></div>
  </div>
}
