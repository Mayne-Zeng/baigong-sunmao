import { useTools } from '@/shared/Workspace'
import { useView } from '@/shared/HistoryView'
import { Pagination, paginate, firstPage } from '@/components/ui/pagination'
import { useDiscard } from '@/components/ui/use-discard'
import { FormArea, FormInput } from '@/components/ui/form'
import { PageHeader } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { HostControls, useHost } from './HostControls'
import { types, policyKey, allowed, type OutputKind } from './returnPolicy'
import { TaskReview, Adaptation } from './TaskReview'
import { RelatedItems, ReceiptTrace } from './Trace'
import { Scope } from './Scope'
import { InstanceSettings } from './Settings'
import { ProjectActions } from './ProjectActions'
import { ChevronRight, Folder, Plus, ArrowLeft, ClipboardCheck, ArrowRight, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNavigation, currentVersion } from '@/shared/navigation'
import { useState, useEffect } from 'react'
import { Link } from '@tanstack/react-router'
import { useRead } from '@/shared/api'
import { State, Panel, Search } from '@/shared/ui'
import { useWork } from '@/work/Session'
import { Act, CommandForm, Input } from '@/work/Forms'
import type { Projects, TaskView } from './model'
export function List(): React.ReactElement {
  const { a } = useWork()
  const canCreate = a.businessRoles?.includes('project')
  const { data, error, refetch } = useRead<Projects>('projects')
  const [mode, set] = useState('整版')
  const [show, display] = useState(false)
  const [tab, change] = useView('project-tab', 0)
  const [method, filter] = useView('project-mode', '')
  const [productId, productFilter] = useView('project-product', '')
  const [query, search] = useView('project-query', '')
  const [position, turn] = useView('project-page', firstPage)
  const [dirty, mark] = useState(false)
  const discard = useDiscard(dirty, '放弃登记项目？', '填写的项目信息、组合和范围将一并清除。')
  function close() {
    display(false)
    mark(false)
    choose('')
    set('整版')
  }
  const nav = useNavigation()

  const [template, choose] = useState('')
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  const versions = data.releases
    .filter((x) => x.accepting)
    .map((x) => (
      <option key={x.id} value={x.id}>
        {x.name}
      </option>
    ))
  const records = data.list
    .slice()
    .reverse()
    .map((p) => ({
      p,
      meta: nav.data?.projects.find((x) => x.id === p.id),
      name:
        p.mode === '整版'
          ? data.releases
              .filter((x) => p.refs.includes(x.id))
              .map((x) => x.name)
              .join(' + ')
          : p.target,
    }))
  const matches = records.filter(
    (x) =>
      (!productId ||
        (productId === 'unbound'
          ? x.meta?.bindings.length === 0
          : x.meta?.bindings.some((b) => b.productId === productId))) &&
      (!method || x.p.mode === method) &&
      [
        x.p.name,
        x.name,
        x.meta?.owner,
        x.p.task,
        x.p.phase,
        x.p.code,
        x.p.department,
        x.p.recipient,
        x.p.engineering,
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  )
  const groups = [
    matches,
    matches.filter((x) => x.meta?.pending),
    matches.filter((x) => x.meta?.receipts === 0),
  ]
  const visible = groups[tab] ?? []
  const { rows, info } = paginate(visible, position)
  function reset() {
    turn(firstPage)
    change(0)
    search('')
    filter('')
    productFilter('')
  }
  return (
    <>
      <PageHeader title="项目管理" subtitle="查看项目引用的产品版本、回流成果和待处理差异。">
        {canCreate && (
          <Button
            variant={show ? 'outline' : 'primary'}
            onClick={async () => {
              if (!show) display(true)
              else if (await discard()) close()
            }}
          >
            {!show && <Plus />}
            {show ? '取消创建' : '创建项目'}
          </Button>
        )}
      </PageHeader>
      {canCreate && show && (
        <div className="project-create" onInput={() => mark(true)} onChange={() => mark(true)}>
          <Panel title="登记项目" action={<small>登记人为项目负责人</small>}>
            <CommandForm
              op="registerProject"
              label="核对并登记"
              clear
              onSaved={() => {
                close()
                reset()
              }}
            >
              <Input name="name" label="项目名称" />
              <Input name="phase" label="本期范围" />
              <Select
                field
                aria-label="采用方式"
                name="mode"
                value={mode}
                onValueChange={(next) => set(next)}
              >
                {['整版', '首建', '单借'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
              {mode === '整版' ? (
                <>
                  <Select
                    field
                    aria-label="组合模板"
                    name="template"
                    value={template}
                    onValueChange={(next) => choose(next)}
                  >
                    <option value="">手动组合</option>
                    {data.templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} · {t.refs.join(' + ')}
                      </option>
                    ))}
                  </Select>
                  <Select field name="release" disabled={!!template} aria-label="接收整版">
                    {versions}
                  </Select>
                  <Select field name="extra" disabled={!!template} aria-label="组合版本">
                    <option value="">不组合</option>
                    {versions}
                  </Select>
                </>
              ) : mode === '首建' ? (
                <Input name="origin" label="首建来源及制品" />
              ) : (
                <>
                  <Select field name="main" aria-label="单借主件">
                    <option value="">选择公共主件</option>
                    {data.assets.map((x) => (
                      <option value={x.id} key={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </Select>
                  <Input name="basis" label="独立使用依据" />
                </>
              )}
              <details className="project-identifiers">
                <summary>项目编号、归属与工程来源（选填）</summary>
                <div className="registration-fields">
                  <Input optional name="code" label="项目编号" />
                  <Input optional name="department" label="归属单位" />
                  <Input optional name="recipient" label="接收单位" />
                  <Input optional name="engineering" label="工程来源" />
                </div>
                <small>同名项目请填写独立编号、归属和接收单位，核对本期范围后再登记。</small>
              </details>
            </CommandForm>
          </Panel>
        </div>
      )}
      <div className="tabs project-filters">
        {['全部项目', '有待处理', '暂无回流'].map((label, i) => (
          <button
            key={i}
            aria-pressed={tab === i}
            onClick={() => {
              change(i)
              turn(firstPage)
            }}
          >
            {label} {groups[i]?.length}
          </button>
        ))}
        <div className="actions ml-auto">
          <Select
            aria-label="关联产品筛选"
            value={productId}
            onValueChange={(next) => {
              productFilter(next)
              turn(firstPage)
            }}
          >
            <option value="">全部产品</option>
            {nav.data?.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="unbound">未绑定整版</option>
          </Select>
          <Select
            aria-label="采用方式筛选"
            value={method}
            onValueChange={(next) => {
              filter(next)
              turn(firstPage)
            }}
          >
            <option value="">全部方式</option>
            {['整版', '首建', '单借'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </Select>
          <Search
            icon
            placeholder="查找项目、产品或负责人"
            label="查找项目"
            value={query}
            onChange={(text) => {
              search(text)
              turn(firstPage)
            }}
          />
        </div>
      </div>
      <div className="panel table-list">
        <div className="project-row list-heading">
          <span>项目 / 负责人</span>
          <span>引用依据</span>
          <span>最近回流</span>
          <span>回执</span>
          <span>回流任务</span>
        </div>
        {rows.map(({ p, meta, name }) => (
          <Link className="project-row" key={p.id} to="/projects/$projectId" params={{ projectId: p.id }}>
            <div className="identity">
              <span className={'tile ' + (meta?.pending ? 'hue-2' : '')}>
                <Folder />
              </span>
              <div>
                <b>{p.name}</b>
                <small>{[meta?.owner ?? '待核', p.phase, p.code].filter(Boolean).join(' · ')}</small>
              </div>
            </div>
            <div>
              {name}
              <small>{p.mode}采用</small>
            </div>
            <span>{meta?.last ?? '—'}</span>
            <span>{meta ? meta.receipts + ' 份' : '待核'}</span>
            <div className="actions">
              <span className={'chip ' + (meta?.pending ? 'warn' : '')}>
                {meta?.pending ? meta.pending + ' 待处理' : meta?.receipts ? '已处理' : '暂无回流'}
              </span>
              <ChevronRight size={16} />
            </div>
          </Link>
        ))}
        {!visible.length && (
          <State>
            没有匹配项目。
            {(!!query || !!method || !!productId || tab !== 0) && (
              <button type="button" className="link" onClick={reset}>
                清除筛选
              </button>
            )}
          </State>
        )}
      </div>
      {info.pages > 1 && <Pagination info={info} change={turn} />}
    </>
  )
}
function Task({ task }: { task: TaskView }) {
  const { a, w } = useWork()
  const { project: p, connection: c, items } = task
  const nav = useNavigation()
  const targets = nav.data?.projects.find((row) => row.id === p.id)?.bindings ?? []
  const composite = p.mode === '整版' && p.refs.length > 1
  const [destination, choose] = useState('')
  const [selectedAsset, selectAsset] = useState<string>()
  const [sharing, share] = useState(false)
  const [excerpt, redact] = useState('')
  const [audience, setAudience] = useState('product')
  const resetShare = () => {
    choose('')
    selectAsset(undefined)
    share(false)
    redact('')
    setAudience('product')
  }
  const eligible = composite ? items.filter((x) => x.releaseIds?.includes(destination)) : items
  const selectedVersion = targets.find((target) => target.releaseId === destination)
  const receiver = nav.data?.products.find((product) => product.id === selectedVersion?.productId)
  const asset = eligible.find((x) => x.id === (selectedAsset ??
    (!composite && c.accepted ? c.source?.sourceId : eligible.length === 1 ? eligible[0]?.id : '')))
  const data = {
    id: p.id,
    linkId: p.linkId,
    loadId: p.loadId,
    taskRef: p.taskRef,
    adviceId: c.adviceId ?? '',
    grantId: c.grantId ?? '',
    modelAllowed: String(c.model),
    instanceId: p.instanceId,
    memoryId: c.memoryId ?? '',
    memorySeq: String(c.memorySeq ?? 1),
  }
  const [drafts, update] = useState<Partial<Record<OutputKind, string>>>({})
  const [kind, selectKind] = useState<OutputKind>('design')
  const draft = drafts[kind]
  const returning = draft ?? (c.accepted && kind === 'design' ? c.advice : '') ?? ''
  const edit = (value: string | undefined | ((old: string | undefined) => string | undefined)) =>
    update((prev) => ({ ...prev, [kind]: typeof value === 'function' ? value(prev[kind]) : value }))
  const storageKey = policyKey(p.instanceId, a.id)
  const policy = useHost(storageKey)
  const mayReturn = allowed(policy, kind)
  const [q, search] = useState('')
  const filtered = items.filter((x) => x.name.includes(q))
  return (
    <>
      <Panel
        title="原任务依据"
        action={
          <span className="badge">
            {p.target} · {p.task}
          </span>
        }
      >
        <details>
          <summary>查看实装清单 · {items.length}</summary>
          <Search label="检索任务资产" value={q} onChange={search} />
          {!filtered.length && <State>未找到匹配的实装原件。</State>}
          {filtered.map((x) => (
            <details key={x.id + ':' + x.revision}>
              <summary>
                {x.name}　{x.revision}
              </summary>
              <pre>{x.body}</pre>
            </details>
          ))}
        </details>
        {task.pendingReviews?.map((r) => (
          <p key={r.id}>
            {r.sender} 请你核实　{r.name} · {r.revision}　请按本人权限查阅实装清单。
          </p>
        ))}
        <CommandForm op="advise" data={data} label="按绑定版提问">
          <Input name="question" label="原任务问题" />
          <Select field aria-label="限定原件" name="focus">
            <option value="">自动匹配本任务原件</option>
            {items.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · {x.revision}
              </option>
            ))}
          </Select>
        </CommandForm>
        {c.advice && (
          <>
            <pre>{c.advice}</pre>
            <p>引用　{c.citation}</p>
            <RelatedItems key={c.adviceId} connection={c} task={task} />
            <TaskReview key={'review-' + c.adviceId} task={task} />
            <Adaptation key={'adapt-' + c.adviceId} task={task} data={data} apply={edit} />
            {!c.accepted && (
              <details key={'actions-' + c.adviceId}>
                <summary>修订建议或转交核实</summary>
                {c.write && !c.paused && (
                  <CommandForm
                    op="decideAdvice"
                    label="采用修改稿"
                    data={{ ...data, action: 'edit' }}
                    onSaved={(f) => edit(f.edit)}
                  >
                    <FormArea aria-label="修订建议" name="edit" defaultValue={c.advice} required />
                  </CommandForm>
                )}
                <p>仅转交原件定位。接手人需用自己的项目连接查阅，不能查看你的问题、对话和个人记忆。</p>
                <CommandForm op="decideAdvice" data={{ ...data, action: 'handoff' }} label="转交原件核实">
                  <Select field name="person" aria-label="接手核实人" required>
                    {w.people
                      .filter((x) => x.enabled && x.writer && x.id !== a.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.displayName}
                        </option>
                      ))}
                  </Select>
                </CommandForm>
              </details>
            )}
            {!c.accepted && (
              <div className="actions">
                {c.write && !c.paused && (
                  <Act op="decideAdvice" data={{ ...data, action: 'accept' }}>
                    带入回传草稿
                  </Act>
                )}
                <Act op="decideAdvice" data={{ ...data, action: 'reject' }}>
                  拒绝建议
                </Act>
              </div>
            )}
          </>
        )}
        <details>
          <summary>本人项目记忆</summary>
          <CommandForm op={c.memoryId ? 'editMemory' : 'remember'} data={data} label="明确保存">
            <Input key={c.memory} name="text" label="仅本人可见" value={c.memory} />
          </CommandForm>
          {c.memory && (
            <div className="line">
              <span>{c.memory}</span>
              <Act op="forget" data={data}>
                删除记忆
              </Act>
            </div>
          )}
        </details>
      </Panel>
      {task.receipts
        .filter((r) => r.owner === a.id && !r.withdrawn && r.loadRef === p.loadId)
        .map((r) => (
          <details key={r.id}>
            <summary>
              本次实装回执　{r.event}　·　{r.state}
            </summary>
            <p>撤回后将停止使用本份内容，保留回执和其他有效来源。</p>
            <CommandForm
              op="revoke_result"
              data={{ ...data, receipt: r.id, event: r.event }}
              label="从原任务撤回"
            >
              <label>
                <FormInput type="checkbox" name="confirm" required /> 已核对本份来源
              </label>
            </CommandForm>
          </details>
        ))}
      <HostControls storageKey={storageKey} kind={kind} />
      {c.write && !c.paused ? (
        <Panel title="确认回传" action={<small>本人确认 · 仅回传到本机实例</small>}>
          <CommandForm
            key={kind + String(c.accepted)}
            op="submit_confirmed_result"
            disabled={!mayReturn}
            onSaved={(submitted) => {
              edit((current) => (current === submitted.body ? undefined : current))
              resetShare()
            }}
            data={{ ...data, target: p.target, kind, storageKey }}
            label="确认回传成果"
            clear
          >
            <Select
              field
              aria-label="成果类型"
              value={kind}
              onValueChange={(next) => {
                resetShare()
                selectKind(next as OutputKind)
              }}
            >
              {Object.entries(types).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            {!mayReturn && <p role="note">当前工程未允许此类成果回传，正文仅留在本机。</p>}
            <FormArea
              readOnly={!mayReturn}
              name="body"
              aria-label="回传正文"
              placeholder="只填写允许回传的内容"
              required
              value={returning}
              onChange={(e) => edit(e.target.value)}
            />
            <Input name="event" label="原任务事件号" />
            <Input optional name="previous" label="前序回传事件号" />
            <Select
              field
              name="audience"
              aria-label="共享稿受众"
              value={audience}
              onValueChange={setAudience}
            >
              <option value="product">本产品协作者</option>
              <option value="maintainer">仅产品维护人</option>
            </Select>
            <Input key={'condition:' + destination} name="condition" optional label="适用条件" />
            {composite && (
              <Select
                field
                required
                name="releaseId"
                aria-label="回传产品版本"
                value={destination}
                onValueChange={(next) => {
                  if (next === destination) return
                  resetShare()
                  choose(next)
                }}
              >
                <option value="">选择本次回传的产品版本</option>
                {targets.map((b) => (
                  <option key={b.releaseId} value={b.releaseId}>
                    {nav.data?.products.find((x) => x.id === b.productId)?.name} · {b.version}
                  </option>
                ))}
              </Select>
            )}
            <Select
              key={'asset:' + destination}
              field
              name="asset"
              aria-label="涉及原件"
              required
              value={asset?.id ?? ''}
              onValueChange={(next) => {
                if (asset?.id && asset.id !== next) {
                  share(false)
                  redact('')
                  setAudience('product')
                }
                selectAsset(next)
              }}
            >
              <option value="">选择实际使用的原件</option>
              {eligible.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            <label>
              <input
                name="share"
                type="checkbox"
                checked={sharing}
                onChange={(e) => share(e.target.checked)}
              />{' '}
              允许提炼共享稿
            </label>
            <label>
              允许共享的片段（选填）
              <FormArea
                name="excerpt"
                value={excerpt}
                onChange={(event) => redact(event.target.value)}
                aria-label="允许共享的片段"
                placeholder="勾选共享后，仅这段文字可交给产品负责人。请先去掉客户信息。"
              />
            </label>
            {mayReturn && (
              <details className="project-identifiers return-preview">
                <summary>预览回传与共享范围</summary>
                <small>
                  {p.name} · {p.task} · {types[kind]} · {composite
                    ? receiver && selectedVersion ? receiver.name + ' ' + selectedVersion.version : '请选择回传产品版本'
                    : p.target}
                  {' · '}{asset ? asset.name + ' · 修订 ' + asset.revision : '请选择原件'}
                </small>
                <p>项目回执正文</p>
                <pre>{returning || '还未填写正文'}</pre>
                <p>
                  {sharing
                    ? '共享稿受众 · ' + (audience === 'product' ? '本产品协作者' : '仅产品维护人')
                    : '不提炼共享稿'}
                </p>
                {sharing && (
                  <pre>{excerpt.trim() || '尚未指定可直接共享的片段，其他维护人不能查看回执正文。'}</pre>
                )}
              </details>
            )}
            <label>
              <FormInput key={destination + '/' + asset?.id} name="confirm" type="checkbox" required /> 已在原任务确认
            </label>
          </CommandForm>
        </Panel>
      ) : (
        <p>{c.paused ? '已暂停回传，仍可读取任务依据。' : '需要单独授权回传。'}</p>
      )}
    </>
  )
}
export function Detail({ id }: { id: string }) {
  const { a } = useWork()
  const { data: t, error, refetch } = useRead<TaskView>('projects/' + id)
  const nav = useNavigation()
  const { projectTab: part, openProjectTab: open } = useTools()
  const expiry = t?.connection.expiresAt
  const [expired, expire] = useState('')
  useEffect(() => {
    if (!expiry) return
    const timer = window.setTimeout(
      () => {
        expire(expiry)
        void refetch()
      },
      Math.max(0, Date.parse(expiry) - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [expiry, refetch])
  if (expiry && (expired === expiry || Date.parse(expiry) <= Date.now()))
    return <State retry={() => void refetch()}>本人授权已到期，正在核对连接。</State>
  if (!t || error) return <State error={error} retry={() => void refetch()} />
  if (
    t.project?.id !== id ||
    t.connection?.project !== id ||
    t.connection.person !== a.id ||
    !Array.isArray(t.receipts) ||
    t.receipts.some((r) => r.project !== id || r.task !== t.project.task || r.target !== t.project.target)
  )
    return (
      <State error={new Error('无法核实项目、任务或本人连接，请重新读取。')} retry={() => void refetch()} />
    )
  const { project: p, matches, connection: c } = t
  const data = {
    id,
    linkId: p.linkId,
    refsInScope: p.refs.join('~'),
    instanceId: p.instanceId,
    grantId: c.grantId ?? '',
    epoch: String(c.epoch),
  }
  const meta = nav.data?.projects.find((x) => x.id === id)
  const bindings = (meta?.bindings ?? []).map((b) => ({
    ...b,
    product: nav.data?.products.find((x) => x.id === b.productId),
  }))
  const records = t.receipts.filter((r) => !r.withdrawn)
  const tasks = records.filter((r) => meta?.pendingIds.includes(r.id))
  const active = part ?? (matches ? '成果回流' : '接入与实装')
  const tabs = ['成果回流', '回流记录', '引用资产', '交付智能体', '接入与实装']
  return (
    <div className="project-detail">
      <Link className="link" to="/projects">
        <ArrowLeft size={15} />
        返回项目
      </Link>
      <div className="page-head">
        <div className="identity">
          <span className="tile">
            <Folder />
          </span>
          <div>
            <h1>{p.name}</h1>
            <p>
              {p.mode + ' · ' + p.target}　{meta?.owner}　{p.task || '待绑定'}
            </p>
          </div>
        </div>
        <ProjectActions
          key={[a.id, p.id, p.instanceId, ...p.refs].join('~')}
          project={p}
          connect={() => open(matches ? '交付智能体' : '接入与实装')}
        />
      </div>
      {(p.code || p.department || p.recipient || p.engineering) && (
        <p className="project-info">
          {[p.code, p.department, p.recipient, p.engineering, p.phase].filter(Boolean).join(' · ')}
        </p>
      )}
      <div className="facts-strip">
        <div>
          <small>项目引用的产品版本</small>
          {bindings.length ? (
            bindings.map(({ product, releaseId, version }) =>
              product ? (
                <Link
                  key={releaseId}
                  className="link"
                  to="/products/$productId/releases/$releaseId"
                  params={{ productId: product.id, releaseId }}
                >
                  {product.name} {version}
                  <ArrowRight size={14} />
                </Link>
              ) : (
                <b key={releaseId}>{version} · 待核</b>
              ),
            )
          ) : (
            <b>{p.target}</b>
          )}
        </div>
        <div>
          <small>产品当前发布</small>
          {bindings.length ? (
            bindings.map(({ product, releaseId }) => (
              <b key={releaseId}>
                {bindings.length > 1 && product && product.name + ' · '}
                {product ? (currentVersion(product)?.label ?? '待核') : '待核'}
              </b>
            ))
          ) : (
            <b>—</b>
          )}
        </div>
        <div>
          <small>最近回流</small>
          <b>{meta?.last ?? '—'}</b>
        </div>
        <div>
          <small>回流相关资产</small>
          <b>
            {c.read
              ? new Set(records.filter((r) => r.asset).map((r) => r.asset)).size + ' / ' + t.items.length
              : '待授权'}
          </b>
        </div>
      </div>
      <div className="tabs">
        {tabs.map((name) => (
          <button
            key={name}
            id={name === '交付智能体' ? 'project-assistant' : undefined}
            aria-pressed={active === name}
            onClick={() => open(name)}
          >
            {name}
            {name === '回流记录'
              ? ' ' + records.length
              : name === '引用资产' && c.read
                ? ' ' + t.items.length
                : ''}
          </button>
        ))}
      </div>
      {active === '成果回流' && (
        <>
          <div className="line" data-fn>
            <div>
              <h2 className="actions">
                <Sparkles size={16} />
                成果回流任务
              </h2>
              <p>
                {records.length} 份回执 · {tasks.length} 份共享成果待处理
              </p>
            </div>
            <button className="link" onClick={() => open('回流记录')}>
              查看回流记录 <ArrowRight size={15} />
            </button>
          </div>
          <div className="panel task-list">
            {tasks.map((r) => (
              <Link className="line" to="/operations/$receiptId" key={r.id} params={{ receiptId: r.id }}>
                <div className="identity">
                  <span className="tile hue-1">
                    <ClipboardCheck />
                  </span>
                  <div>
                    <b>{nav.data?.tasks.find((x) => x.id === r.id)?.name ?? r.task}</b>
                    <small>
                      {r.event} · {r.target}
                    </small>
                  </div>
                </div>
                <span className="chip">{r.state}</span>
                <span className="link ml-auto">处理差异 →</span>
              </Link>
            ))}
            {!tasks.length && <State>暂无待处理的共享成果。</State>}
          </div>
        </>
      )}
      <div hidden={active !== '接入与实装'}>
        <Panel
          title={p.mode + ' · ' + p.target}
          action={
            <span className="badge">{matches ? '实装一致' : p.installed ? '实装偏差' : '实装待核'}</span>
          }
        >
          <p>
            本期范围　{p.phase}　原任务　{p.task || '待绑定'}　实际加载　{p.installed || '待核'}
          </p>
          <p>固定依据　{p.refs.join('~')}</p>
          <Scope project={p} />
          {p.mode === '首建' && (
            <p>
              首建制品　{p.target}　登记人及时间　{p.materials}
            </p>
          )}
          {!!p.loadHistory?.length && (
            <details>
              <summary>实装历史 · {p.loadHistory.length} 次</summary>
              {p.loadHistory.map((x) => (
                <div className="line" key={x.id}>
                  <b>
                    {x.version} · {x.state === 'verified' ? '一致' : '有偏差'}
                  </b>
                  <small>{[...x.refs, ...x.modules].filter(Boolean).join('、') || '未提供加载依据'}</small>
                  <small>
                    {x.by} · {new Date(x.at).toLocaleString()}
                  </small>
                </div>
              ))}
            </details>
          )}
          {p.mode === '整版' && p.owner === a.id && (
            <details>
              <summary>保存组合模板</summary>
              <CommandForm op="createTemplate" data={data} label="保存组合" clear>
                <Input name="name" label="模板名称" />
              </CommandForm>
            </details>
          )}
          {!!p.modules?.length && <p>仓库与提交　{p.modules.join('~')}</p>}
          {p.owner === a.id &&
            (!p.task && p.mode === '整版' && !p.refs.every((x) => p.confirmedScopes?.includes(x)) ? (
              <p>全部接收版本的本期范围核实后，可绑定原任务。</p>
            ) : !p.task ? (
              <CommandForm op="bindTask" data={data} label="绑定任务">
                <Input name="task" label="原任务编号" />
                <Input name="module" label="工程模块" optional value={p.name} />
              </CommandForm>
            ) : (
              <details>
                <summary>核对实装</summary>
                <CommandForm op="recordLoad" data={data} label="登记实装" onSaved={() => open('接入与实装')}>
                  <Input name="version" label="实际加载版本" />
                  {!!p.modules?.length && <Input name="modules" label="实装模块与提交" />}
                  {p.mode !== '首建' && <Input name="refs" label="实际加载标识" />}
                </CommandForm>
              </details>
            ))}
        </Panel>
      </div>
      {active === '引用资产' && (
        <Panel title="固定引用">
          {!matches || !c.read ? (
            <State>
              请先核实实装，并开通本人连接。
              <button className="link" onClick={() => open(matches ? '交付智能体' : '接入与实装')}>
                前往核对
              </button>
            </State>
          ) : (
            t.items.map((x) => (
              <details key={x.id}>
                <summary>
                  {x.name} · {x.revision}
                </summary>
                <pre>{x.body}</pre>
              </details>
            ))
          )}
        </Panel>
      )}
      <div className="project-connection" hidden={active !== '交付智能体'}>
        {!matches && active === '交付智能体' && (
          <State>
            请先核对实装。
            <button className="link" onClick={() => open('接入与实装')}>
              核对依据
            </button>
          </State>
        )}
        {matches && (
          <Panel
            title="本人项目连接"
            action={<small>{c.paused ? '已暂停' : c.read ? '已连接' : '未授权'}</small>}
          >
            {!c.read || c.paused ? (
              <CommandForm op="grantMcp" data={data} label={c.paused ? '重新核权并恢复' : '授权连接'}>
                <label>
                  <input type="checkbox" name="consent" /> 允许读取本实例
                </label>
                <label>
                  <input type="checkbox" name="model" /> 允许模型使用原文
                </label>
                <label>
                  <input name="write" type="checkbox" /> 允许确认后回传
                </label>
              </CommandForm>
            ) : (
              <div className="line">
                <span>
                  {c.model ? '读取与模型使用' : '仅限本人读取'}
                  {c.expiresAt && <small>　授权至 {new Date(c.expiresAt).toLocaleTimeString()}</small>}
                </span>
                <div className="actions">
                  <Act op="pause" data={data}>
                    暂停回传
                  </Act>
                  <Act op="endMcp" data={data}>
                    撤销连接
                  </Act>
                </div>
              </div>
            )}
          </Panel>
        )}
        {matches && c.read && <Task task={t} key={[id, p.loadId, c.grantId].join('~')} />}
        <InstanceSettings project={p} />
      </div>
      <div hidden={active !== '回流记录'}>
        <Panel title="回执与核证">
          {!t.receipts.length && <State>暂无回执</State>}
          {t.receipts.map((r) => {
            const target = { id, linkId: p.linkId, receipt: r.id, event: r.event }
            return (
              <div key={r.id}>
                <div className="line">
                  <b>
                    {r.event} ·{' '}
                    {bindings.length > 1 && r.releaseId
                      ? bindings
                          .filter((b) => b.releaseId === r.releaseId)
                          .map((b) => [b.product?.name, b.version].join(' · '))
                          .join('') || '待核'
                      : r.target}{' '}
                    · 第 {r.seq} 次记录
                  </b>
                  <span>{r.state}</span>
                </div>
                <pre>{r.body}</pre>
                <ReceiptTrace receipt={r} />
                {r.confirmedExample && r.inclusionId && (
                  <p>
                    已核实新版反例　{r.confirmedExample} · 固定修订 {r.sourceRev}
                  </p>
                )}
                {r.execution && (
                  <p>
                    原执行　{r.execution} · {r.environment} · {r.participants}
                  </p>
                )}
                {meta?.pendingIds.includes(r.id) && (
                  <Link className="link" to="/operations/$receiptId" params={{ receiptId: r.id }}>
                    处理差异 →
                  </Link>
                )}
                {r.history?.map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
                {r.owner === a.id && c.write && !c.paused && !r.withdrawn && (
                  <details>
                    <summary>核实错版风险</summary>
                    <CommandForm op="verifyPause" data={target} label="核实并暂停">
                      <Input name="basis" label="风险依据" />
                    </CommandForm>
                  </details>
                )}
                {r.owner === a.id && !r.withdrawn && (
                  <Act op="withdraw" data={target}>
                    撤回本份来源
                  </Act>
                )}
                {c.read && r.share && !r.auditor && r.owner !== a.id && (
                  <CommandForm op="verifyExternal" data={target} label="核实原执行">
                    <Input name="evidence" label="独立执行编号" />
                    <Input name="version" label="原执行版本" />
                    <Input name="task" label="原任务标识" />
                    <Input name="refs" label="实际装配标识" />
                    <Input name="participants" label="参与人账号，用逗号分开" />
                    <Input name="environment" label="核验环境" />
                    <details>
                      <summary>关联实际执行的新增反例</summary>
                      <Input name="counterexample" label="已纳入的反例原文" optional />
                      <Input name="exampleProof" label="独立执行凭据" optional />
                      <p>须在其他项目按目标修订实际执行，并有独立凭据。只装载版本不计入。</p>
                    </details>
                    <label>
                      <input name="recovery" type="checkbox" /> 装配恢复核证
                    </label>
                    <Input name="failure" label="中断与恢复依据" optional />
                    <label>
                      <input name="reproduced" type="checkbox" /> 独立复现通过
                    </label>
                    <label>
                      <input name="complete" type="checkbox" /> 已核对环境、装配与全部检查
                    </label>
                  </CommandForm>
                )}
                {r.auditor === a.id && c.read && !r.withdrawn && (
                  <CommandForm op="correctEvidence" data={target} label="追加更正">
                    <Input name="previous" label="前序号" />
                    <Input name="reason" label="更正依据" />
                  </CommandForm>
                )}
              </div>
            )
          })}
        </Panel>
      </div>
    </div>
  )
}
