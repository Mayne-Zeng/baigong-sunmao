import { useEffect, useState } from 'react'
import { useLocation } from '@tanstack/react-router'
import { Avatar } from '@/shared/UserCard'
import { useWork, fields } from '@/work/Session'
import { businessLabel, identityPassword, roles } from '@/work/types'
import { Act, CommandForm, Input } from '@/work/Forms'
import { Feedback } from '@/components/ui/feedback'
import { Form } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { PageHeader, Panel, State } from '@/shared/ui'
import { fieldIssue, type Failure } from '@/shared/problems'
import { useWire } from '@/shared/api'
import type * as Wire from '@/shared/wire'
import { readingChoices } from '@/shared/preferences'
import { Link } from '@tanstack/react-router'
import './profile.css'

function Preference({ row }: { row?: Wire.Row }) {
  const saved = useWire<Wire.Memory>(row ? 'memories/' + row.id : undefined)
  if (row && (saved.error || saved.data?.kind !== 'preference' || saved.data.seq !== row.seq))
    return (
      <State error={saved.error} retry={() => void saved.refetch()}>
        正在核对本人偏好…
      </State>
    )
  const target = { kind: 'preference', memoryId: row?.id ?? '', memorySeq: String(row?.seq ?? 1) }
  return (
    <Panel title="本人通用偏好" action={<small>不随项目工具输出</small>}>
      <p>选择资产目录的默认查看方式，不保存项目原文或引用。</p>
      <CommandForm
        key={target.memoryId + target.memorySeq}
        op={row ? 'editMemory' : 'remember'}
        data={target}
        label={row ? '更新偏好' : '明确保存偏好'}
      >
        <Select
          field
          aria-label="通用偏好"
          name="text"
          required
          defaultValue={row ? saved.data?.content : ''}
        >
          <option value="">选择资产查阅顺序</option>
          {readingChoices.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </Select>
      </CommandForm>
      {row && (
        <Act op="forget" data={target}>
          删除偏好
        </Act>
      )}
    </Panel>
  )
}
export function Profile() {
  const { a, sign, busy, w } = useWork()
  const [failure, report] = useState<Failure>()
  const issue = fieldIssue('changePassword', failure)
  const problem = issue ? undefined : failure?.message
  const [changing, change] = useState(false)
  const hash = useLocation({ select: (l) => l.hash })
  useEffect(() => {
    if (!['security', 'preferences'].includes(hash)) return
    const target = document.getElementById(hash)
    target?.scrollIntoView({ block: 'start' })
    if (hash === 'security') target?.querySelector('input')?.focus({ preventScroll: true })
  }, [hash])
  const self = useWire<Wire.Account>('people/' + a.id)
  const grants = useWire<Wire.Page>(a.writer ? 'connections/grants' : undefined)
  const memories = useWire<Wire.Page>(a.writer ? 'memories' : undefined)
  return (
    <div className="stack profile-page">
      <PageHeader level={2} title="个人中心">
        <Link className="link" to="/work/notes">个人备忘录</Link>
        <Link className="link" to="/settings/$area" params={{ area: 'audit' }} hash="mine">
          我的操作记录
        </Link>
      </PageHeader>
      <section className="panel profile-basics">
        <div className="profile-person">
          <Avatar person={a} />
          <div>
            <h2>{a.displayName}</h2>
            <small>{a.loginName ?? a.id}</small>
          </div>
        </div>
        <div>
          <small>系统角色</small>
          <b>{roles[a.role]}</b>
        </div>
        <div>
          <small>业务角色</small>
          <b>{businessLabel(a)}</b>
        </div>
        <div>
          <small>账号类型</small>
          <b>{a.source === 'ldap' ? '企业账号' : a.kind === 'preset' ? '预置账号' : '个人账号'}</b>
        </div>
        <div>
          <small>登录状态</small>
          <b>{self.data?.enabled ? '已启用' : self.error ? '暂不可用' : '正在读取…'}</b>
        </div>
        {a.writer && (
          <div>
            <small>有效项目连接</small>
            <b>{grants.data?.items.filter((x) => x.state === 'active').length ?? '—'}</b>
          </div>
        )}
        {a.writer && (
          <div>
            <small>项目记忆</small>
            <b>{memories.data?.items.filter((x) => x.state !== 'preference').length ?? '—'}</b>
          </div>
        )}
      </section>
      <section id="security" className="profile-anchor">
        <Panel title="登录安全">
          <Form
            className="actions command"
            serverIssue={issue}
            checks={w.identity ? { newPassword: identityPassword } : undefined}
            onEdit={() => report(undefined)}
            onSubmit={(form) => {
              if (busy) return
              report(undefined)
              change(true)
              sign('password', fields(form), (failure) => {
                report(failure)
                change(false)
              })
            }}
          >
            <Input name="newPassword" type="password" label="新密码" disabled={busy} />
            <Button
              type="submit"
              variant="outline"
              loading={changing}
              disabled={busy}
              failed={!!problem}
              aria-describedby={problem ? 'password-issue' : undefined}
            >
              修改密码
            </Button>
            {problem && <Feedback id="password-issue">{problem}</Feedback>}
          </Form>
        </Panel>
      </section>
      {a.writer && (
        <section id="preferences" className="profile-anchor">
          {memories.data ? (
            <Preference row={memories.data.items.find((x) => x.state === 'preference')} />
          ) : (
            <State error={memories.error} retry={() => void memories.refetch()} />
          )}
        </section>
      )}
    </div>
  )
}
