import { createPortal } from 'react-dom'
import {canonicalVersion,firstVersion,versionChecks} from '@/shared/version'
import * as Popover from '@radix-ui/react-popover'
import * as Dialog from '@radix-ui/react-dialog'
import { Ellipsis, UserRoundCog, PackageCheck, X } from 'lucide-react'
import { Feedback } from '@/components/ui/feedback'
import { Form, FormInput } from '@/components/ui/form'
import { DateInput } from '@/components/ui/date-input'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { useNavigation } from '@/shared/navigation'
import type { ReactNode } from 'react'
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { useConfirm } from '@/components/ui/confirm'
import { DraftEdits } from '@/product/DraftEdits'
import { versionHint, versionPattern, type Edition } from '@/product/model'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Panel, State } from '@/shared/ui'
import { fields, useAction, useWork } from './Session'
import { canOwnProduct, type Fields } from './types'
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
  footerStart,
  submitHost,
}: {
  submitHost?: HTMLElement | null
  footerStart?: ReactNode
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
  onSaved?: (submitted: Fields,createdId?:string) => void
}) {
  const createsVersion=['createEdition','createProduct','adopt'].includes(op)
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
  const submitButton = (
    <Button
      {...button}
      data-fn-tip={tip}
      form={submitHost ? fieldId : undefined}
      type="submit"
      disabled={busy || disabled}
      variant={primary ? 'primary' : 'outline'}
    >
      {label}
    </Button>
  )
  return (
    <Form
      id={submitHost ? fieldId : undefined}
      onEdit={clearIssue}
      serverIssue={serverIssue}
      onFields={edit ? observe : undefined}
      checks={createsVersion?{...checks,...versionChecks}:checks}
      data-operation={op}
      className={primary ? 'actions command command-primary' : 'actions command'}
      onSubmit={async (form) => {
        if (disabled || busy) return
        const submitted = fields(form)
        const values = { ...data, ...submitted, ...(alternate.current ? secondary?.data : {}) }
        if (createsVersion && values.version) values.version=canonicalVersion(values.version)
        if (askBeforeSubmit && !(await askBeforeSubmit(values))) return
        await run(op, values, (createdId) => {
          if (form.isConnected && JSON.stringify(fields(form)) === JSON.stringify(submitted)) {
            if (clear) form.reset()
            if (edit) baseline.current = JSON.stringify(fields(form))
            edit?.(fieldId, false)
          }
          onSaved?.(op==='createEdition'?values:submitted,createdId)
        })
      }}
    >
      {children}
      {cancel ? (
        <div className="modal-footer">
          {footerStart}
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
      ) : submitHost === undefined ? submitButton : submitHost && createPortal(submitButton, submitHost)}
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
  change,disabled,
}: {
  disabled?:boolean
  label?: string
  value?: string
  change?: (v: string) => void
}) {
  return (
    <Input
      name="version" disabled={disabled}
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
      ?.drafts.find((d) => canonicalVersion(d.label)===canonicalVersion(version))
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
            <VersionField value={firstVersion} />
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
