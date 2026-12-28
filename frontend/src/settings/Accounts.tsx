import { Search } from '@/shared/ui'
import { useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import {
  Building2,
  Ellipsis,
  KeyRound,
  Trash2,
  UserRoundCheck,
  UserRoundPlus,
  UserRoundX,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { PageHeader, State } from '@/shared/ui'
import { Avatar } from '@/shared/UserCard'
import { useWork } from '@/work/Session'
import { roles, type Person } from '@/work/types'
import { AccountDialog, type Mode } from './AccountDialog'

export default function Accounts() {
  const { w, a, busy } = useWork()
  const [text, search] = useState('')
  const [system, filterSystem] = useState('')
  const [role, filterRole] = useState('')
  const [source, filterSource] = useState('')
  const [state, filterState] = useState('')
  const [sort, turn] = useState(firstPage)
  const [dialog, show] = useState<{ mode: Mode; person?: Person; returnFocus?: Element | null }>()
  const filtered = w.people.filter(
    (p) =>
      (!source || source === (p.kind === 'preset' ? 'preset' : p.source)) &&
      (!system || p.role === system) &&
      (!role ||
        (role === 'member' ? !p.businessRoles?.length : p.businessRoles?.some((key) => key === role))) &&
      (!state ||
        (state === 'held' && (p.held || p.roleHeld)) ||
        (!p.held &&
          ((state === 'disabled' && !p.enabled) ||
            (state === 'enabled' && p.enabled) ||
            (state === 'change' && p.enabled && p.mustChange)))) &&
      (p.displayName + ' ' + (p.loginName ?? p.id)).toLowerCase().includes(text.trim().toLowerCase()),
  )
  const { rows, info } = paginate(filtered, sort, 10)
  function clear() {
    search('')
    filterSystem('')
    filterRole('')
    filterSource('')
    filterState('')
    turn(firstPage)
  }
  const held = w.people.filter((p) => p.held || p.roleHeld).length
  const roleHolds = w.people.filter((p) => p.roleHeld).length
  const disabled = w.people.filter((p) => !p.held && !p.enabled).length
  const active = w.people.filter((x) => x.enabled && !x.held).length
  return (
    <section className="account-page" aria-label="账号管理">
      <PageHeader
        level={2}
        title="成员账号"
        subtitle={
          <>
            已启用 {active}　·　已停用 {disabled}
            {held > 0 && '　·　限制待核 ' + held}
            {roleHolds > 0 && '（含角色待核 ' + roleHolds + '）'}
          </>
        }
      >
        {!w.identity && (
          <Button variant="outline" disabled={busy} onClick={() => show({ mode: 'directory' })}>
            <Building2 />
            企业目录
          </Button>
        )}
        <Button disabled={busy} onClick={() => show({ mode: 'create' })}>
          <UserRoundPlus />
          新增账号
        </Button>
      </PageHeader>
      <div className="filters account-filters">
        <Search
          icon
          label="搜索账号"
          value={text}
          onChange={(text) => {
            search(text)
            turn(firstPage)
          }}
          placeholder="搜索姓名或登录名"
        />
        <Select
          aria-label="账号类型筛选"
          value={source}
          onValueChange={(v) => {
            filterSource(v)
            turn(firstPage)
          }}
        >
          <option value="">全部类型</option>
          <option value="personal">个人账号</option>
          {w.identity ? <option value="preset">预置账号</option> : <option value="ldap">企业账号</option>}
        </Select>
        <Select
          aria-label="系统角色筛选"
          value={system}
          onValueChange={(value) => {
            filterSystem(value)
            turn(firstPage)
          }}
        >
          <option value="">全部系统角色</option>
          <option value="admin">系统管理员</option>
          <option value="member">普通成员</option>
        </Select>
        <Select
          aria-label="业务角色筛选"
          value={role}
          onValueChange={(v) => {
            filterRole(v)
            turn(firstPage)
          }}
        >
          <option value="">全部业务角色</option>
          {Object.entries(roles)
            .filter(([key]) => key !== 'admin')
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </Select>
        <Select
          aria-label="账号状态筛选"
          value={state}
          onValueChange={(v) => {
            filterState(v)
            turn(firstPage)
          }}
        >
          <option value="">全部状态</option>
          <option value="enabled">已启用</option>
          <option value="disabled">已停用</option>
          <option value="change">待改密</option>
          {w.identity && <option value="held">限制待核</option>}
        </Select>
        {(text || system || role || state || source) && (
          <button className="link" onClick={clear}>
            重置筛选
          </button>
        )}
        <small aria-live="polite" className="ml-auto">
          共 {filtered.length} 个账号
        </small>
      </div>
      <div className="panel data-table management-table">
        <table aria-label="成员账号">
          <thead>
            <tr>
              <th>成员 / 登录名</th>
              <th>账号类型</th>
              <th>系统角色</th>
              <th>业务角色</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const isSelf = p.id === a.id
              const samePerson = isSelf || p.samePerson
              const open = (mode: Mode) => show({ mode, person: p, returnFocus: document.activeElement })
              return (
                <tr key={p.id}>
                  <td>
                    <button className="member-link" aria-haspopup="dialog" onClick={() => open('detail')}>
                      <Avatar person={p} />
                      <span>
                        <b>{p.displayName}</b>
                        {isSelf && <em>本人</em>}
                        <small>{p.loginName ?? p.id}</small>
                      </span>
                    </button>
                  </td>
                  <td>
                    {p.source === 'ldap' ? (
                      <span className="enterprise-source">
                        <Building2 size={14} />
                        企业账号
                      </span>
                    ) : p.kind === 'preset' ? (
                      '预置账号'
                    ) : (
                      '个人账号'
                    )}
                  </td>
                  <td>{roles[p.role]}</td>
                  <td>
                    <div className="access-tags">
                      {p.businessRoles?.length ? (
                        p.businessRoles.map((key) => <span key={key}>{roles[key]}</span>)
                      ) : (
                        <small>普通成员</small>
                      )}
                      {p.roleHeld && <small>角色限制待核</small>}
                    </div>
                  </td>
                  <td>
                    <span
                      className={
                        'account-state ' + (p.held || !p.enabled ? 'off' : p.mustChange ? 'pending' : '')
                      }
                    >
                      {p.held ? '限制待核' : !p.enabled ? '已停用' : p.mustChange ? '待改密' : '已启用'}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions" data-fn>
                      {p.source === 'personal' && !p.held ? (
                        <button className="link" disabled={busy} onClick={() => open('edit')}>
                          编辑
                        </button>
                      ) : (
                        <button className="link" aria-haspopup="dialog" onClick={() => open('detail')}>
                          详情
                        </button>
                      )}
                      {!p.held &&
                        !p.roleHeld &&
                        !samePerson &&
                        (p.enabled || p.admin || !!p.businessRoles?.length) && (
                          <button className="link" disabled={busy} onClick={() => open('access')}>
                            {p.enabled ? '赋权' : '收权'}
                          </button>
                        )}
                      {samePerson ? (
                        <button className="link" aria-haspopup="dialog" onClick={() => open('detail')}>
                          详情
                        </button>
                      ) : (
                        p.source === 'personal' && !p.held && <More person={p} open={open} />
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length ? (
          <State>
            没有匹配的账号。
            <button type="button" className="link" onClick={clear}>
              清除筛选
            </button>
          </State>
        ) : (
          <Pagination info={info} change={turn} />
        )}
      </div>
      {dialog && (
        <AccountDialog
          key={dialog.mode}
          {...dialog}
          close={() => show(undefined)}
          change={(mode) => show({ ...dialog, mode })}
          created={() => {
            clear()
            turn({ page: Math.floor(w.people.length / 10), all: false })
            show(undefined)
          }}
        />
      )}
    </section>
  )
}

function More({ person: p, open }: { person: Person; open: (mode: Mode) => void }) {
  const [visible, set] = useState(false)
  const { busy } = useWork()
  const Power = p.enabled ? UserRoundX : UserRoundCheck
  return (
    <Popover.Root open={visible} onOpenChange={set}>
      <Popover.Trigger disabled={busy} className="tool" aria-label={'更多操作 · ' + (p.loginName ?? p.id)}>
        <Ellipsis />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={5}
          collisionPadding={12}
          className="user-menu account-more"
          aria-label="账号操作"
          onCloseAutoFocus={(e) => {
            if (document.querySelector('.settings-dialog')) e.preventDefault()
          }}
        >
          <Popover.Close asChild>
            <button onClick={() => open('reset')}>
              <KeyRound />
              重置密码
            </button>
          </Popover.Close>
          <Popover.Close asChild>
            <button onClick={() => open('status')}>
              <Power />
              {p.enabled ? '停用账号' : '启用账号'}
            </button>
          </Popover.Close>
          {!Object.hasOwn(roles, p.id) && (
            <Popover.Close asChild>
              <button className="menu-logout" onClick={() => open('remove')}>
                <Trash2 />
                删除账号
              </button>
            </Popover.Close>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
