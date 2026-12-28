import * as Popover from '@radix-ui/react-popover'
import * as Dialog from '@radix-ui/react-dialog'
import { Ellipsis, UserRoundCog, PackageCheck, X } from 'lucide-react'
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
import { useDiscard } from '@/components/ui/use-discard'
import { useConfirm } from '@/components/ui/confirm'
import { DraftEdits } from '@/product/DraftEdits'
import { versionHint, versionPattern, type Edition } from '@/product/model'
import { useNavigate } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Panel, State } from '@/shared/ui'
import { fields, useAction, useWork } from './Session'
import { canOwnProduct, type Fields, type Note } from './types'
import type { Product, Release } from '@/product/model'
import { useRead } from '@/shared/api'

export function CommandForm({
  op,
  data = {},
  children,
  label,
  tip,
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
  tip?: string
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
  const { run, busy, button, notice, serverIssue, clear: clearIssue } = useAction()
  return (
    <Form
      onEdit={clearIssue}
      serverIssue={serverIssue}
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
          data-fn-tip={tip}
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
  const { a, s } = useWork()
  const nav = useNavigation()
  const [show, toggle] = useState(false)
  useDiscard(dirty, '放弃个人稿修改？', '离开后将丢失本次尚未保存的原话。')
  const own = nav.data?.products.filter((p) => p.canEdit ?? (p.ownerRef === a.id)) ?? []
  const canUse = canOwnProduct(a, s.presetEnabled) || own.some((p) => p.drafts.length)
  const [target, select] = useState('')
  const product = own.find((p) => p.drafts.some((draft) => draft.id === target))
  const idea = { id: n.id, seq: n.seq }
  return (
    <Panel
      title="我的想法"
      action={
        <div className="actions">
          <span className="badge">仅自己可见</span>
          {canUse && (
            <Button
              type="button"
              size="compact"
              variant="outline"
              aria-expanded={show}
              data-fn-tip={dirty ? '请先保存原话' : '把已保存的原话带入产品表单，确认后才会写入'}
              disabled={dirty}
              onClick={() => toggle(!show)}
            >
              {show ? '收起' : '用于产品'}
            </Button>
          )}
        </div>
      }
    >
      <CommandForm op="editIntake" data={{ id: n.id, seq: String(n.seq) }} label="保存修改">
        <FormArea
          name="statement"
          aria-label="原话"
          required
          value={input ?? n.statement}
          onChange={(e) => setInput(e.target.value)}
        />
      </CommandForm>
      {n.question && <p>个人稿 · 待确认　{n.question}</p>}
      <p>已保存原话　{n.statement}</p>
      {show && !dirty && canUse && (
        <div className="idea-use">
          <p>先核对要带入的文字。建品后业务范围对全员可见，版本草稿仅负责人和协作者可见。</p>
          <div className="actions" data-fn>
            {canOwnProduct(a, s.presetEnabled) && <Button asChild variant="outline">
              <Link to="/products/new" state={{ idea }}>
                带入新产品
              </Link>
            </Button>}
            <Select value={target} onValueChange={select} aria-label="选择产品工作稿">
              <option value="">选择已有产品的工作稿</option>
              {own.flatMap((p) =>
                p.drafts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {p.name} · {d.label}
                  </option>
                )),
              )}
            </Select>
            {product && (
              <Button asChild>
                <Link
                  to="/editions/$draftId"
                  params={{ draftId: target }}
                  state={{
                    draftFocus: {
                      id: target,
                      product: product.id,
                      focus: { task: '新建能力', category: 'knowledge', idea },
                    },
                  }}
                >
                  核对功能草稿
                </Link>
              </Button>
            )}
          </div>
          {!own.some((p) => p.drafts.length) && <small>没有可用工作稿。可在产品详情中先新建版本套餐。</small>}
        </div>
      )}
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
  const log = useRef<HTMLDetailsElement>(null)
  const [writing, trackIdea] = useState(false)
  useDiscard(writing, '放弃未保存的想法？', '离开后将丢失本次填写的原话。')
  const recent = w.log.filter((entry) => entry.actor === a.id)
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
        <Panel
          title="最近操作"
          action={
            <button
              className="link"
              type="button"
              onClick={() => {
                if (!log.current) return
                log.current.open = true
                log.current.querySelector('summary')?.focus()
                log.current.scrollIntoView({ block: 'start' })
              }}
            >
              查看回执
            </button>
          }
        >
          {recent.length ? (
            recent.slice(0, 3).map((l, i) => (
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
        <CommandForm op="startIntake" label="保存个人稿" clear onSaved={() => trackIdea(false)}>
          <FormArea
            name="statement"
            id="idea"
            onChange={(event) => trackIdea(!!event.currentTarget.value)}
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
      <details ref={log}>
        <summary>查看操作记录</summary>
        <Logs personal />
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

export function FirstEdition({ p }: { p: Product }) {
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
        <p>尚无版本。建立首版后，可在产品详情选择功能、整理资产和固定代码。</p>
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
    </div>
  )
}

export function ProductManagement({ p, candidates }: { p: Product; candidates?: { id: string; displayName: string }[] }) {
  const { a, w, s } = useWork()
  const ask = useConfirm()
  const [mode, setMode] = useState<'scope' | 'transfer'>()
  const [menu, setMenu] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const people = candidates ?? w.people.filter((x) => canOwnProduct(x, s.presetEnabled) && x.id !== a.id)
  if (a.id !== p.ownerRef || (!people.length && (p.capabilityOnly || !p.releases.length))) return null
  const support = mode === 'scope'
  return (
    <>
      <Popover.Root open={menu} onOpenChange={setMenu}>
        <Popover.Trigger ref={trigger} className="product-more" aria-label="更多" data-fn-tip="更多产品操作">
          <Ellipsis size={17} aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="product-commands"
            data-fn
            align="end"
            sideOffset={6}
            collisionPadding={12}
            onCloseAutoFocus={(e) => {
              if (mode) e.preventDefault()
            }}
          >
            {!p.capabilityOnly && p.releases.length > 0 && (
              <Popover.Close asChild>
                <button onClick={() => setMode('scope')}>
                  <PackageCheck />
                  发布支持范围
                </button>
              </Popover.Close>
            )}
            {people.length > 0 && (
              <Popover.Close asChild>
                <button onClick={() => setMode('transfer')}>
                  <UserRoundCog />
                  移交维护责任
                </button>
              </Popover.Close>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Dialog.Root
        open={!!mode}
        onOpenChange={(open) => {
          if (!open) setMode(undefined)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className="dialog product-info product-info-drawer product-admin"
            onCloseAutoFocus={(ev) => {
              ev.preventDefault()
              trigger.current?.focus()
            }}
          >
            <Dialog.Title>{support ? '发布支持范围' : '移交维护责任'}</Dialog.Title>
            <Dialog.Description>
              {p.name} ·{' '}
              {support
                ? '管理各版本是否允许新项目采用，已绑定项目保持原版。'
                : '移交后，由接任人负责草稿、发布和项目回流。'}
            </Dialog.Description>
            <Dialog.Close className="tool" aria-label="关闭">
              <X />
            </Dialog.Close>
            {support ? (
              p.releases.map((x) => (
                <section key={x.id}>
                  <h3>{x.label}</h3>
                  <Support id={x.id} productId={p.id} />
                </section>
              ))
            ) : (
              <CommandForm
                op="handover"
                onSaved={() => setMode(undefined)}
                label="确认移交"
                cancel={() => setMode(undefined)}
                data={{ productId: p.id, seq: String(p.seq), confirmed: "yes" }}
                confirm={(f) =>
                  ask({
                    title:
                      '移交「' + p.name + '」给' + people.find((x) => x.id === f.owner)?.displayName + '？',
                    detail:
                      '工作稿、在途回流和未完成的跟进事项将由接任人维护。原预览失效，你将失去维护权限。',
                    action: '移交产品',
                    cancel: '取消',
                  })
                }
              >
                {p.capabilityOnly && <p>在途工作稿　{p.drafts.map((d) => d.label).join('、') || '无'}</p>}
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
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

export function CapabilityCatalog({
  p,
  edition,
  sources,
}: {
  p: Product
  edition: Edition
  sources: string[]
}) {
  const { w } = useWork()
  const [inputs, setInputs] = useState<Fields>({})
  const data = {
    productId: p.id,
    productSeq: String(p.seq),
    draft: edition.id,
    draftSeq: String(edition.seq),
  }
  const proposals = w.proposals.filter(
    (c) => c.productId === p.id && !!c.source && sources.includes(c.source),
  )
  if (!proposals.length) return null
  return (
    <Panel title="资料中待确认的功能">
      {proposals.map((c, index) => (
        <div key={c.id}>
          <CommandForm
            op="maintainProduct"
            label="更新定义"
            data={{ ...data, action: 'proposal-edit', proposal: c.id, proposalSeq: String(c.seq) }}
          >
            <FormInput
              required
              name="statement"
              aria-label="工作定义"
              id={index === 0 ? 'first-proposal-' + edition.id : undefined}
              value={inputs[c.id] ?? c.statement}
              onChange={(e) => setInputs({ ...inputs, [c.id]: e.target.value })}
            />
          </CommandForm>
          {(inputs[c.id] ?? c.statement) !== c.statement ? (
            <Feedback tone="warning">请先更新定义。已保存　{c.statement}</Feedback>
          ) : (
            <CommandForm
              op="maintainProduct"
              data={{ ...data, action: 'proposal', proposal: c.id, proposalSeq: String(c.seq) }}
              label="确认并纳入本版"
            >
              <Input name="name" label="能力名称" />
            </CommandForm>
          )}
        </div>
      ))}
    </Panel>
  )
}
