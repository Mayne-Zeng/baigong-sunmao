import { Logs } from '@/settings/History'
import { Feedback } from '@/components/ui/feedback'
import { Form, FormArea, FormInput } from '@/components/ui/form'
import { PageHeader } from '@/shared/ui'
import { DateInput } from '@/components/ui/date-input'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { ChevronRight, ClipboardCheck, FilePenLine, FolderOpen } from 'lucide-react'
import { currentVersion, useDestination, useNavigation } from '@/shared/navigation'
import { ProductIcon } from '@/shared/Workspace'
import type { Inbox } from '@/operations/model'
import type { ReactNode } from 'react'
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { useConfirm } from '@/components/ui/confirm'
import { DraftEdits } from '@/product/DraftEdits'
import { versionHint, versionPattern, type Edition } from '@/product/model'
import { useNavigate } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Panel, State } from '@/shared/ui'
import { fields, useAction, useWork } from './Session'
import { canOwnProduct, type Fields, type Note } from './types'
import type { Product, Directory, Release } from '@/product/model'
import { useRead } from '@/shared/api'

export function CommandForm({
  op,
  data = {},
  children,
  label,
  clear = false,
  disabled = false,
  onSaved,
  checks,
  cancel,
  danger,
  confirm: askBeforeSubmit,
  secondary,
}: {
  confirm?: (submitted: Fields) => Promise<boolean>
  secondary?: { label: string; data: Fields }
  cancel?: () => void
  danger?: boolean
  op: string
  checks?: import('@/components/ui/validation').Checks
  data?: Fields
  children?: ReactNode
  label: string
  clear?: boolean
  disabled?: boolean
  onSaved?: (submitted: Fields) => void
}) {
  const fieldId = useId()
  const edit = useContext(DraftEdits)
  const baseline = useRef('')
  const observe = useCallback(
    (form: HTMLFormElement, initial: boolean) => {
      const value = JSON.stringify(fields(form))
      if (initial) baseline.current = value
      else edit?.(fieldId, baseline.current !== value)
    },
    [edit, fieldId],
  )
  const alternate = useRef(false)
  useEffect(() => () => edit?.(fieldId, false), [fieldId, edit])
  const primary = [
    'confirmCapability',
    'workspaceConfig',
    'saveAgent',
    'ask',
    'registerAsset',
    'createProduct',
    'createEdition',
    'registerProject',
    'adopt',
    'submitAssertion',
    'publish',
    'startIntake',
    'resolveIssue',
    'grantMcp',
  ].includes(op)
  const { run, busy, button, notice, clear: clearIssue } = useAction()
  return (
    <Form
      onEdit={clearIssue}
      onFields={edit ? observe : undefined}
      checks={checks}
      data-operation={op}
      className={primary ? 'actions command command-primary' : 'actions command'}
      onSubmit={async (form) => {
        if (disabled || busy) return
        const submitted = fields(form)
        const values = { ...data, ...submitted, ...(alternate.current ? secondary?.data : {}) }
        if (askBeforeSubmit && !(await askBeforeSubmit(values))) return
        await run(op, values, () => {
          if (form.isConnected && JSON.stringify(fields(form)) === JSON.stringify(submitted)) {
            if (clear) form.reset()
            if (edit) baseline.current = JSON.stringify(fields(form))
            edit?.(fieldId, false)
          }
          onSaved?.(submitted)
        })
      }}
    >
      {children}
      {cancel ? (
        <div className="modal-footer">
          <Button type="button" disabled={busy} variant="outline" onClick={cancel}>
            取消
          </Button>
          <Button
            {...button}
            disabled={busy || disabled}
            type="submit"
            variant={danger ? 'danger' : 'primary'}
          >
            {label}
          </Button>
        </div>
      ) : (
        <Button
          {...button}
          type="submit"
          disabled={busy || disabled}
          variant={primary ? 'primary' : 'outline'}
        >
          {label}
        </Button>
      )}
      {secondary && (
        <Button
          type="button"
          variant="outline"
          disabled={busy || disabled}
          onClick={(event) => {
            alternate.current = true
            try {
              event.currentTarget.form?.requestSubmit()
            } finally {
              alternate.current = false
            }
          }}
        >
          {secondary.label}
        </Button>
      )}
      {notice}
    </Form>
  )
}
export function Act({ op, data = {}, children }: { op: string; data?: Fields; children: ReactNode }) {
  const { run, busy, button, notice } = useAction()
  return (
    <>
      <Button {...button} type="button" disabled={busy} variant="outline" onClick={() => void run(op, data)}>
        {children}
      </Button>
      {notice}
    </>
  )
}
export function Input({
  name,
  label,
  value,
  optional,
  type = 'text',
  min,
  max,
  step,
  pattern,
  formatHint,
  onValueChange,
  disabled,
}: {
  name: string
  label: string
  value?: string
  optional?: boolean
  type?: string
  min?: number
  max?: number
  step?: number | 'any'
  pattern?: string
  formatHint?: string
  onValueChange?: (value: string) => void
  disabled?: boolean
}) {
  return (
    <Field caption={label} optional={optional}>
      {(id) =>
        type === 'month' || type === 'date' ? (
          <DateInput
            id={id}
            type={type}
            name={name}
            label={label}
            defaultValue={value}
            required={!optional}
          />
        ) : (
          <FormInput
            id={id}
            name={name}
            disabled={disabled}
            aria-label={label}
            required={!optional}
            min={min}
            max={max}
            step={step}
            pattern={pattern}
            data-format-hint={formatHint}
            minLength={type === 'password' ? 8 : undefined}
            type={type}
            {...(onValueChange
              ? { value: value ?? '', onChange: (event) => onValueChange(event.currentTarget.value) }
              : { defaultValue: value })}
            placeholder={'请输入' + label}
            autoComplete="off"
          />
        )
      }
    </Field>
  )
}
function NoteEditor({ n }: { n: Note }) {
  const [input, setInput] = useState<string>()
  const dirty = input !== undefined && n.statement !== input
  return (
    <Panel title="我的想法" action={<span className="badge">仅自己可见</span>}>
      <CommandForm op="editIntake" data={{ id: n.id }} label="保存修改">
        <FormArea
          name="statement"
          aria-label="原话"
          required
          value={input ?? n.statement}
          onChange={(e) => setInput(e.target.value)}
        />
      </CommandForm>
      <p>已保存原话　{n.statement}</p>
      {dirty && <p role="note">原话有未保存输入，请先核对并保存。</p>}
    </Panel>
  )
}
function InboxLinks() {
  const { a } = useWork()
  const { data, error } = useRead<Inbox>('operations')
  if (!data || error) return <State error={error} />
  const assigned = data.items.filter(
    (x) =>
      x.assignee === a.id && !data.candidates.some((c) => c.sources.includes(x.id) && c.state === '已纳入'),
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
        {a.writer ? (
          <Button asChild>
            <Link to="/products/new">
              <FilePenLine />
              新建产品
            </Link>
          </Button>
        ) : (
          <Button onClick={() => document.getElementById('idea')?.focus()}>
            <FilePenLine />
            记录想法
          </Button>
        )}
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
      {nav.data?.products.some((p) => p.ownerRef === a.id) ? (
        <>
          <h2>我的产品</h2>
          <div className="panel directory-list">
            {nav.data.products
              .filter((p) => p.ownerRef === a.id)
              .map((p, i) => (
                <Link {...destination(p)} key={p.id} className="line">
                  <div className="identity">
                    <ProductIcon index={i} />
                    <div>
                      <b>{p.name}</b>
                      <small>
                        {[p.department, currentVersion(p)?.label ?? '草稿'].filter(Boolean).join(' · ')}
                      </small>
                    </div>
                  </div>
                  <ChevronRight size={15} />
                </Link>
              ))}
          </div>
        </>
      ) : null}
      <Panel title="个人想法">
        <CommandForm op="startIntake" label="保存个人稿" clear>
          <FormArea
            name="statement"
            id="idea"
            placeholder="记下要解决的问题，可以稍后再补充。"
            aria-label="新的想法"
            required
          />
        </CommandForm>
      </Panel>
      {w.notes.map((n) => (
        <NoteEditor key={n.id} n={n} />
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
export function VersionField({
  label = '目标版本',
  value,
  change,
}: {
  label?: string
  value?: string
  change?: (v: string) => void
}) {
  return (
    <Input
      name="version"
      label={label}
      value={value}
      onValueChange={change}
      pattern={versionPattern.source}
      formatHint={versionHint}
    />
  )
}

export function useOpenEdition(productId: string) {
  const nav = useNavigation()
  const navigate = useNavigate()
  const [failed, setFailed] = useState('')
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  async function open(version: string) {
    const result = await nav.refetch()
    if (!live.current) return
    const draft = result.data?.products
      .find((x) => x.id === productId)
      ?.drafts.find((d) => d.label === version)
    if (!draft || result.error) return setFailed(version)
    void navigate({ to: '/editions/$draftId', params: { draftId: draft.id } })
  }
  return {
    open,
    recovery: failed && (
      <Feedback
        actions={
          <button type="button" onClick={() => void open(failed)}>
            重新打开
          </button>
        }
      >
        已建立 {failed}，暂时无法打开。请重新读取工作稿。
      </Feedback>
    ),
  }
}

export function FirstEdition({ p, dir }: { p: Product; dir: Directory }) {
  const [create, setCreate] = useState(false)
  const { open, recovery } = useOpenEdition(p.id)
  return (
    <div className="stack">
      <Panel
        title="准备首版"
        action={
          <button className="link" onClick={() => setCreate(!create)}>
            {create ? '收起' : '新建版本套餐'}
          </button>
        }
      >
        <p>尚无版本。建立首版后，可在产品详情完善标准、资产和代码。</p>
        {create && !recovery && (
          <CommandForm
            op="createEdition"
            label="建立工作稿"
            data={{ productId: p.id, seq: String(p.seq) }}
            onSaved={(f) => void open(f.version!)}
          >
            <VersionField value="V1.0" />
          </CommandForm>
        )}
        {recovery}
      </Panel>
      <CapabilityCatalog p={p} dir={dir} />
    </div>
  )
}

export function ProductManagement({ p }: { p: Product }) {
  const { a, w, s } = useWork()
  const ask = useConfirm()
  const people = w.people.filter((x) => canOwnProduct(x, s.presetEnabled) && x.id !== a.id)
  if (a.id !== p.ownerRef || (!people.length && !p.releases.length)) return null
  return (
    <details className="product-more">
      <summary className="link">更多</summary>
      <div className="panel manage-product stack">
        {p.releases.length > 0 && (
          <details>
            <summary>发布支持范围</summary>
            {p.releases.map((x) => (
              <Support key={x.id} id={x.id} productId={p.id} />
            ))}
          </details>
        )}
        {people.length > 0 && (
          <details>
            <summary>移交维护责任</summary>
            <CommandForm
              op="handover"
              label="确认移交"
              data={{ productId: p.id, seq: String(p.seq) }}
              confirm={(f) =>
                ask({
                  title:
                    '移交「' + p.name + '」给' + people.find((x) => x.id === f.owner)?.displayName + '？',
                  detail: '工作稿、在途回流和未完成的跟进事项将由接任人维护。原预览失效，你将失去维护权限。',
                  action: '移交产品',
                  cancel: '取消',
                })
              }
            >
              <Select field name="owner" aria-label="接任人" defaultValue="" required>
                <option value="">请选择接任人</option>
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
      </div>
    </details>
  )
}

export function CapabilityCatalog({ p, dir, edition }: { p: Product; dir: Directory; edition?: Edition }) {
  const { w } = useWork()
  const [inputs, setInputs] = useState<Fields>({})
  const data = { productId: p.id, seq: String(p.seq) }
  return (
    <Panel title={edition ? '定义与纳入能力' : '产品能力目录'}>
      {dir.definitions
        .filter(
          (d) =>
            p.capabilityIds.includes(d.id) && !edition?.capabilities.some((c) => c.capabilityId === d.id),
        )
        .map((d) => (
          <div className="line" key={d.id}>
            {d.name}
            <small>{d.statement}</small>
            {edition && (
              <>
                <span className="chip">未纳入本版</span>
                <Act op="editEdition" data={{ id: edition.id, seq: String(edition.seq), cap: d.id }}>
                  纳入 {d.name}
                </Act>
              </>
            )}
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
              <FormInput
                required
                name="statement"
                aria-label="工作定义"
                value={inputs[c.id] ?? c.statement}
                onChange={(e) => setInputs({ ...inputs, [c.id]: e.target.value })}
              />
            </CommandForm>
            {(inputs[c.id] ?? c.statement) !== c.statement ? (
              <Feedback tone="warning">请先更新定义。已保存　{c.statement}</Feedback>
            ) : (
              <CommandForm
                op="confirmCapability"
                data={{
                  ...data,
                  id: c.id,
                  ...(edition ? { edition: edition.id, editionSeq: String(edition.seq) } : {}),
                }}
                label={edition ? '确认并纳入本版' : '确认能力'}
                secondary={edition ? { label: '仅存入产品目录', data: { edition: '' } } : undefined}
              >
                <Input name="name" label="能力名称" />
              </CommandForm>
            )}
          </div>
        ))}
    </Panel>
  )
}
