import * as Popover from '@radix-ui/react-popover'
import { Link, useLocation } from '@tanstack/react-router'
import {
  Activity,
  BookOpen,
  History,
  KeyRound,
  LogOut,
  Settings,
  UserRound,
  SlidersHorizontal,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useWork } from '@/work/Session'
import { roles, type Person } from '@/work/types'
import './user-card.css'

export function Avatar({ person }: { person: Person }) {
  return (
    <span aria-hidden className={'person-mark role-' + person.role}>
      {person.displayName.slice(0, 1)}
    </span>
  )
}
export function UserCard({ help }: { help: () => void }) {
  const { a, busy, sign, suspended } = useWork()
  const [open, set] = useState(false)
  const path = useLocation({ select: (l) => l.href })
  useEffect(() => set(false), [path, suspended])
  const active =
    path.startsWith('/settings/') ||
    (a.admin && (path === '/accounts' || (!a.writer && path === '/assistant')))
  return (
    <div className="user-card">
      <Popover.Root open={open && !suspended} onOpenChange={set}>
        <Popover.Trigger
          className="user-trigger"
          aria-label={'个人菜单 · ' + a.displayName}
          data-fn-tip="个人中心与快捷操作"
        >
          <Avatar person={a} />
          <span className="user-caption">
            <b>{a.displayName}</b>
            <small>{a.loginName ?? a.id}</small>
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="start"
            sideOffset={12}
            collisionPadding={12}
            className="user-menu"
            aria-label="个人快捷操作"
          >
            <div className="menu-identity">
              <Avatar person={a} />
              <span className="user-caption">
                <b>{a.displayName}</b>
                <small>
                  {roles[a.role]} · {a.loginName ?? a.id}
                </small>
              </span>
            </div>
            <Popover.Close asChild>
              <Link to="/profile">
                <UserRound />
                个人中心
              </Link>
            </Popover.Close>
            <Popover.Close asChild>
              <Link to="/profile" hash="security">
                <KeyRound />
                修改密码
              </Link>
            </Popover.Close>
            {a.writer && (
              <Popover.Close asChild>
                <Link to="/profile" hash="preferences">
                  <SlidersHorizontal />
                  个人偏好
                </Link>
              </Popover.Close>
            )}
            <Popover.Close asChild>
              <Link to="/profile" hash="activity">
                <History />
                我的操作记录
              </Link>
            </Popover.Close>
            <div className="menu-rule" />
            <Popover.Close asChild>
              <Link to="/settings/$area" params={{ area: 'services' }}>
                <Activity />
                服务状态
              </Link>
            </Popover.Close>
            <Popover.Close asChild>
              <button type="button" onClick={help}>
                <BookOpen />
                使用指引
              </button>
            </Popover.Close>
            <div className="menu-rule" />
            <button type="button" className="menu-logout" disabled={busy} onClick={() => sign('logout')}>
              <LogOut />
              退出登录
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Link
        className="user-settings"
        aria-label="系统设置"
        data-fn-tip="系统设置"
        data-active={active || undefined}
        {...(a.admin
          ? { to: '/accounts' as const }
          : { to: '/settings/$area' as const, params: { area: 'workspace' } })}
      >
        <Settings size={19} strokeWidth={1.75} />
      </Link>
    </div>
  )
}
