import { PageHeader } from '@/shared/ui'
import { DateInput } from '@/components/ui/date-input'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { readingChoices } from '@/shared/preferences'
import type * as Wire from '@/shared/wire'
import { ChevronRight, ClipboardCheck, FilePenLine, FolderOpen } from 'lucide-react'
import { currentVersion, useDestination, useNavigation } from '@/shared/navigation'
import { ProductIcon } from '@/shared/Workspace'
import type { Inbox } from '@/operations/model'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Panel, State } from '@/shared/ui'
import { fields, useWork } from './Session'
import type { Fields, Note } from './types'
import type { Product, Row, Directory, Release } from '@/product/model'
import { useRead, useWire } from '@/shared/api'

export function CommandForm({
  op,
  data = {},
  children,
  label,
  clear = false,
  disabled = false,
  onSaved,
}: {
  op: string
  data?: Fields
  children?: ReactNode
  label: string
  clear?: boolean
  disabled?: boolean
  onSaved?: (submitted: Fields) => void
}) {
  const { run, busy } = useWork()
  return (
    <form
      data-operation={op}
      className={
        'actions command ' +
        ([
          'ask',
          'registerAsset',
          'createEdition',
          'registerProject',
          'adopt',
          'submitAssertion',
          'publish',
          'startIntake',
          'resolveIssue',
          'grantMcp',
        ].includes(op)
          ? 'command-primary'
          : '')
      }
      onSubmit={async (e) => {
        const invalid = e.defaultPrevented
        e.preventDefault()
        if (disabled || invalid) return
        const form = e.currentTarget
        const submitted = fields(form)
        await run(op, { ...data, ...submitted }, () => {
          onSaved?.(submitted)
          if (clear && form.isConnected && JSON.stringify(fields(form)) === JSON.stringify(submitted)) form.reset()
        })
      }}
    >
      {children}
      <Button type="submit" disabled={busy || disabled} variant="outline">
        {label}
      </Button>
    </form>
  )
}
export function Act({ op, data = {}, children }: { op: string; data?: Fields; children: ReactNode }) {
  const { run, busy } = useWork()
  return (
    <Button type="button" disabled={busy} variant="outline" onClick={() => void run(op, data)}>
      {children}
    </Button>
  )
}
export function Input({
  name,
  label,
  value,
  optional,
  type = 'text',
}: {
  name: string
  label: string
  value?: string
  optional?: boolean
  type?: string
}) {
  return (
    <Field caption={label} optional={optional}>
      {(id) =>
        type === 'month' || type === 'date' ? (
          <DateInput id={id} type={type} name={name} label={label} defaultValue={value} required={!optional} />
        ) : (
          <input
            id={id}
            name={name}
            aria-label={label}
            required={!optional}
            type={type}
            defaultValue={value}
            placeholder={'请输入' + label}
            autoComplete="off"
          />
        )
      }
    </Field>
  )
}
function NoteEditor({ n, products }: { n: Note; products: Row[] }) {
  const { a } = useWork()
  const data = { id: n.id }
  const [input, setInput] = useState<string>()
  const dirty = input !== undefined && n.statement !== input
  const editable = ['个人稿', '已认领', '已退回'].includes(n.state)

  return (
    <Panel title={n.name || '我的想法'} action={<span className="badge">{n.state}</span>}>
      {editable ? (
        <CommandForm op="editIntake" data={data} label="保存修改">
          <textarea
            name="statement"
            aria-label="原话"
            required
            value={input ?? n.statement}
            onChange={(e) => setInput(e.target.value)}
          />
        </CommandForm>
      ) : dirty ? (
        <textarea aria-label="保留的输入" readOnly value={input} />
      ) : null}
      <p>已保存原话　{n.statement}</p>
      <p>待核问题　适用哪些场景？达到上限时如何处理？</p>
      {n.history.map((h, i) => (
        <p key={i}>{h}</p>
      ))}
      {dirty && <p role="note">原话有未保存输入，请先核对并保存。</p>}
      {!dirty && a.writer && n.state === '个人稿' && (
        <CommandForm op="actIntake" data={{ ...data, action: 'claim' }} label="部门认领">
          <Input name="department" label="认领部门" />
        </CommandForm>
      )}
      {!dirty && ['已认领', '已退回'].includes(n.state) && (
        <>
          <CommandForm op="actIntake" data={{ ...data, action: 'submit' }} label="提交准入">
            <Input name="name" label="产品名称" value={n.name} />
            <Select field name="mode" aria-label="产品分型" defaultValue={n.mode ?? 'whole'}>
              <option value="whole">整套产品统一型</option>
              <option value="core">核心能力统一型</option>
              <option value="interface">业务与接口统一型</option>
            </Select>
            <Input name="basis" label="重叠核对依据" />
          </CommandForm>
          {products.length > 0 && (
            <details>
              <summary>转投已有产品</summary>
              <CommandForm op="actIntake" data={{ ...data, action: 'redirect' }} label="确认转投">
                <Select field name="productId" aria-label="转投产品">
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
                <Input name="basis" label="转投依据" />
              </CommandForm>
            </details>
          )}
        </>
      )}
      {n.state === '待准入' && a.id === n.owner && <p>等待准入核定人处理。</p>}
      {n.state === '待准入' && a.approver && a.id !== n.owner && (
        <>
          <CommandForm op="actIntake" data={{ ...data, action: 'admit' }} label="准入并建产品">
            <Input name="basis" label="准入依据" />
          </CommandForm>
          <CommandForm op="actIntake" data={{ ...data, action: 'return' }} label="退回补正">
            <Input name="basis" label="退回原因" />
          </CommandForm>
        </>
      )}
      {n.productId && (
        <Link className="link" to="/products/$productId" params={{ productId: n.productId }}>
          打开产品 →
        </Link>
      )}
    </Panel>
  )
}
function InboxLinks() {
  const { a } = useWork()
  const { data, error } = useRead<Inbox>('operations')
  if (!data || error) return <State error={error} />
  const assigned = data.items.filter(
    (x) => x.assignee === a.id && !data.candidates.some((c) => c.sources.includes(x.id) && c.state === '已纳入'),
  )
  return (
    <Panel
      title={
        <>
          待我处理　<span className="count">{assigned.length}</span>
        </>
      }
    >
      {!assigned.length && (
        <div className="quiet">
          <ClipboardCheck />
          <p>暂无待核实差异</p>
        </div>
      )}
      {assigned.map((i) => (
        <Link className="line" key={i.id} to="/operations/$receiptId" params={{ receiptId: i.id }}>
          <div className="identity">
            <span className="tile hue-1">
              <ClipboardCheck />
            </span>
            <div>
              <b>{i.asset}</b>
              <small>
                {i.name} · {i.receipt}
              </small>
            </div>
          </div>
          <small>继续核实 →</small>
        </Link>
      ))}
    </Panel>
  )
}
export function MyWork() {
  const { w, a } = useWork()
  const nav = useNavigation()
  const destination = useDestination()
  const products = useRead<{ items: Row[] }>('products')
  return (
    <div className="stack work-page">
      <PageHeader
        title="我的工作"
        subtitle={
          <>
            {a.displayName} · {a.id}
          </>
        }
      >
        <Button onClick={() => document.getElementById('idea')?.focus()}>
          <FilePenLine />
          起草产品
        </Button>
      </PageHeader>
      <div className="work-summary">
        {a.writer && <InboxLinks />}
        <Panel title="最近操作">
          {w.log.length ? (
            w.log.slice(0, 3).map((l, i) => (
              <div className="line" key={i}>
                <b>{l.result}</b>
                <small>{new Date(l.when).toLocaleString()}</small>
              </div>
            ))
          ) : (
            <div className="quiet">
              <FolderOpen />
              <p>你的操作会显示在这里</p>
            </div>
          )}
        </Panel>
      </div>
      {nav.data?.products.length ? (
        <>
          <h2>我的产品</h2>
          <div className="panel directory-list">
            {nav.data.products.map((p, i) => (
              <Link {...destination(p)} key={p.id} className="line">
                <div className="identity">
                  <ProductIcon index={i} />
                  <div>
                    <b>{p.name}</b>
                    <small>
                      {[p.department, currentVersion(p)?.label ?? '待发布'].filter(Boolean).join(' · ')}
                    </small>
                  </div>
                </div>
                <ChevronRight size={15} />
              </Link>
            ))}
          </div>
        </>
      ) : null}
      <Panel title="从一句话开始">
        <CommandForm op="startIntake" label="保存个人稿" clear>
          <textarea
            name="statement"
            id="idea"
            placeholder="记下要解决的问题，可以稍后再补充。"
            aria-label="新的想法"
            required
          />
        </CommandForm>
      </Panel>
      {w.notes.map((n) => (
        <NoteEditor key={n.id} n={n} products={products.data?.items ?? []} />
      ))}
      {w.transfers.map((t, i) => (
        <p key={i}>交接记录　{t}</p>
      ))}
      <details>
        <summary>查看操作记录</summary>
        <Logs />
      </details>
    </div>
  )
}
function Logs() {
  const { w, a } = useWork()
  const [receipt, open] = useState('')
  const audit = useWire<Wire.Row>(receipt ? 'audit/' + encodeURIComponent(receipt) : undefined)
  return (
    <Panel title="操作记录与回执">
      {w.log.length ? (
        w.log.map((l, i) => (
          <div key={i} className="line">
            <span>
              {l.actor} · {l.op}　{l.result}
            </span>
            <small>
              {new Date(l.when).toLocaleString()}　{l.key}
            </small>
            {l.actor === a.id && l.key && (
              <button className="link" onClick={() => open(receipt === l.key ? '' : l.key)}>
                {receipt === l.key ? '收起核对' : '核对操作'}
              </button>
            )}
            {receipt && receipt === l.key && (
              <small>
                {audit.data?.id === receipt
                  ? '已留存 · ' + audit.data.label
                  : audit.error
                    ? '暂不可核实'
                    : '正在核对…'}
              </small>
            )}
          </div>
        ))
      ) : (
        <State>暂无记录</State>
      )}
    </Panel>
  )
}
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
        <Select field aria-label="通用偏好" name="text" required defaultValue={row ? saved.data?.content : ''}>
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
export function Accounts() {
  const { a, w, s, sign } = useWork()
  const self = useWire<Wire.Account>('people/' + a.id)
  const policy = useWire<Wire.Policy>(a.admin ? 'login-policy' : undefined)
  const grants = useWire<Wire.Page>(a.writer ? 'connections/grants' : undefined)
  const memories = useWire<Wire.Page>(a.writer ? 'memories' : undefined)
  return (
    <div className="stack accounts">
      <PageHeader title="账号与权限" subtitle="维护个人账号、工作区授权，查阅操作回执。"></PageHeader>
      <Panel
        title={a.displayName}
        action={
          <button
            className="link"
            onClick={() => {
              if (confirm('清除此浏览器全部合成样本并退出？')) sign('reset')
            }}
          >
            复位本机样本
          </button>
        }
      >
        {self.data && (
          <p>
            本人账号　{self.data.id}　·　{self.data.enabled ? '已启用' : '已停用'}　·　
            {self.data.mustChange ? '需更新密码' : '密码已设置'}
          </p>
        )}
        {grants.data && memories.data && (
          <p>
            有效项目连接　{grants.data.items.filter((x) => x.state === 'active').length}　·　本人项目记忆　
            {memories.data.items.filter((x) => x.state !== 'preference').length} 份
          </p>
        )}
        <form
          className="actions command"
          onSubmit={(ev) => {
            ev.preventDefault()
            sign('password', fields(ev.currentTarget))
          }}
        >
          <Input name="newPassword" type="password" label="新密码" />
          <Button variant="outline">修改密码</Button>
        </form>
      </Panel>
      {a.writer && memories.data && <Preference row={memories.data.items.find((x) => x.state === 'preference')} />}
      {a.admin && (
        <>
          <Panel
            title="新增成员"
            action={
              <Act op="setPolicy" data={{ enabled: String(!(policy.data?.presetEnabled ?? s.presetEnabled)) }}>
                {(policy.data?.presetEnabled ?? s.presetEnabled) ? '关闭预置入口' : '开放预置入口'}
              </Act>
            }
          >
            <CommandForm op="createAccount" label="创建账号" clear>
              <Input name="id" label="登录名" />
              <Input name="name" label="显示名称" />
              <Input type="password" name="password" label="临时密码" />
              <Select field name="alias" aria-label="人员归属">
                <option value="">新人员</option>
                {w.people.map((x) => (
                  <option key={x.id} value={x.id}>
                    同一人员 · {x.displayName}（{x.id}）
                  </option>
                ))}
              </Select>
              <small>同一人员的多个账号不能互相核验，权限仍需单独授予。</small>
            </CommandForm>
          </Panel>
          <Panel title="工作区授权">
            {w.people.map((p) => (
              <details key={p.id}>
                <summary>
                  {p.displayName} · {p.id}　{p.enabled ? (p.writer ? '产品协作' : '仅个人稿') : '停用'}
                </summary>
                {p.id !== a.id ? (
                  <>
                    <CommandForm
                      op={p.writer ? 'restrict' : 'grantRole'}
                      data={{ id: p.id }}
                      label={p.writer ? '收回协作权限' : '授权产品协作'}
                    >
                      <Input name="basis" label="授权依据" />
                    </CommandForm>
                    <CommandForm op="manageAccount" data={{ id: p.id }} label={p.enabled ? '停用' : '启用'}>
                      <Input name="basis" label="审批依据" />
                    </CommandForm>
                    <CommandForm op="manageAccount" data={{ id: p.id, action: 'reset' }} label="重置密码" clear>
                      <Input name="basis" label="重置依据" />
                      <Input name="password" type="password" label="新临时密码" />
                    </CommandForm>
                  </>
                ) : (
                  <p>本人账号</p>
                )}
              </details>
            ))}
          </Panel>
        </>
      )}
      {w.transfers.map((t, i) => (
        <p key={i}>交接记录　{t}</p>
      ))}
      <Logs />
    </div>
  )
}
function Support({ id, productId }: { id: string; productId: string }) {
  const q = useRead<Release>('releases/' + id)
  if (!q.data || q.data.productId !== productId || q.isError) return <State error={q.error} />
  return (
    <CommandForm
      op="support"
      data={{ id, productId, seq: String(q.data.supportEpoch), accepting: String(!q.data.accepting) }}
      label={q.data.accepting ? '停止新采用' : '恢复新采用'}
    >
      <b>{q.data.version}</b>
      <Input name="basis" label="支持决定依据" />
    </CommandForm>
  )
}
export function ProductEditor({ p, dir }: { p: Product; dir: Directory }) {
  const { a, w } = useWork()
  const [inputs, setInputs] = useState<Fields>({})
  const [create, setCreate] = useState(false)
  const data = { productId: p.id, seq: String(p.seq) }
  const people = w.people.filter((x) => x.writer && x.enabled && x.id !== a.id)
  return (
    <>
      {p.drafts.map((d) => (
        <Link key={d.id} className="pick" to="/editions/$draftId" params={{ draftId: d.id }}>
          {d.label} · 版本工作稿 →
        </Link>
      ))}
      {a.id === p.ownerRef && (
        <>
          <Panel
            title="版本工作稿"
            action={
              <button className="link" onClick={() => setCreate(!create)}>
                {create ? '收起' : '新建版本套餐'}
              </button>
            }
          >
            {create && (
              <CommandForm op="createEdition" label="建立工作稿" data={data}>
                {p.releases.length > 0 && (
                  <Select field name="parent" aria-label="来源版">
                    {p.releases.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                )}
                <Input name="version" label="目标版本" value={!p.releases.length ? 'V1.0' : ''} />
              </CommandForm>
            )}
          </Panel>
          {p.releases.length > 0 && (
            <details>
              <summary>发布支持范围</summary>
              {p.releases.map((x) => (
                <Support key={x.id} id={x.id} productId={p.id} />
              ))}
            </details>
          )}
          <Panel title="产品能力目录">
            {dir.definitions
              .filter((d) => p.capabilityIds.includes(d.id))
              .map((d) => (
                <div className="line" key={d.id}>
                  {d.name}
                  <small>{d.statement}</small>
                </div>
              ))}
            <CommandForm op="startCapability" label="起草能力" data={data} clear>
              <Input name="statement" label="一句话描述能力" />
            </CommandForm>
            {w.proposals
              .filter((c) => c.productId === p.id)
              .map((c) => (
                <div key={c.id}>
                  <CommandForm op="editCapability" label="更新定义" data={{ ...data, id: c.id }}>
                    <input
                      name="statement"
                      aria-label="工作定义"
                      value={inputs[c.id] ?? c.statement}
                      onChange={(e) => setInputs({ ...inputs, [c.id]: e.target.value })}
                    />
                  </CommandForm>
                  {(inputs[c.id] ?? c.statement) !== c.statement ? (
                    <p role="alert">请先更新定义。已保存　{c.statement}</p>
                  ) : (
                    <CommandForm op="confirmCapability" data={{ ...data, id: c.id }} label="确认能力">
                      <Input name="name" label="能力名称" />
                    </CommandForm>
                  )}
                </div>
              ))}
          </Panel>
          {people.length > 0 && (
            <details>
              <summary>移交维护责任</summary>
              <CommandForm op="handover" label="确认移交" data={data}>
                <Select field name="owner" aria-label="接任人">
                  {people.map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.displayName}
                    </option>
                  ))}
                </Select>
                <Input name="basis" label="交接依据" />
              </CommandForm>
            </details>
          )}
        </>
      )}
    </>
  )
}
