import {firstVersion} from '@/shared/version'
import * as Dialog from '@radix-ui/react-dialog'
import { useDiscard } from '@/components/ui/use-discard'
import { useNavigate, useLocation } from '@tanstack/react-router'
import { Pencil, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useConfirm } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { FormArea } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { modeNames, useNavigation, type ProductSummary } from '@/shared/navigation'
import { PageHeader } from '@/shared/ui'
import { CommandForm, Input, VersionField } from '@/work/Forms'
import { DialogActionScope, useWork } from '@/work/Session'
import { canOwnProduct } from '@/work/types'
import type { Product } from './model'
import './product-info.css'

const labels = {
  name: '产品名称',
  scope: '业务范围',
  mode: '产品分型',
  department: '归属部门',
  team: '维护团队',
  lead: '产品牵头人',
  version: '初始版本号',
}
type FieldName = keyof typeof labels
type Values = Record<FieldName, string>
const fieldNames = Object.keys(labels) as FieldName[]
const initialValues = (info?: ProductSummary): Values => ({
  name: info?.name ?? '',
  scope: info?.scope ?? '',
  mode: info?.mode ?? 'whole',
  department: info?.department ?? '',
  team: info?.team ?? '',
  lead: info?.lead ?? '',
  version:firstVersion,
})
const emptyProduct = initialValues()
const shortText = (value: string) => (value.length > 100 ? '最多输入 100 个字符' : undefined)
const checks = {
  name: shortText,
  scope: (value: string) => (value.length > 2000 ? '最多输入 2000 个字符' : undefined),
  department: shortText,
  team: shortText,
  lead: shortText,
}

function useDiscardChanges(dirty: boolean) {
  return useDiscard(dirty, '放弃未保存的产品信息？', '离开后，本次填写但尚未保存的内容将丢失。')
}

function InfoFields({
  values,
  change,
  product,
}: {
  values: Values
  change: (name: FieldName, value: string) => void
  product?: Product
}) {
  const { busy } = useWork()
  const published = !!product?.releases.length
  const locked = published
  function text(name: FieldName, optional = false) {
    return (
      <Input
        name={name}
        label={labels[name]}
        value={values[name]}
        optional={optional}
        onValueChange={(value) => change(name, value)}
      />
    )
  }
  return (
    <fieldset className="product-info-fields" aria-label="产品基本信息" disabled={busy}>
      {text('name')}
      <Select
        field
        name="mode"
        aria-label={labels.mode}
        value={values.mode}
        disabled={locked || busy}
        onValueChange={(value) => change('mode', value)}
      >
        {Object.entries(modeNames).map(([mode, label]) => (
          <option value={mode} key={mode}>
            {label}
          </option>
        ))}
      </Select>
      <Field caption={labels.scope} wide>
        {(id) => (
          <FormArea
            required
            id={id}
            aria-label={labels.scope}
            name="scope"
            placeholder="说明产品服务谁、解决什么问题，以及适用的业务场景"
            value={values.scope}
            onChange={(event) => change('scope', event.currentTarget.value)}
          />
        )}
      </Field>
      {text('department', !published)}
      {text('team', !published)}
      {text('lead', true)}
      <p className="product-info-hint">
        {locked ? '已发布，产品分型不可更改。' : '首次发布后，产品分型将锁定。'}
      </p>
    </fieldset>
  )
}

export function NewProduct() {
  const { a, s, w } = useWork()
  const idea = useLocation({ select: (location) => location.state.idea })
  const note = w.notes.find((n) => n.id === idea?.id && n.owner === a.id && n.seq === idea.seq)
  const navigate = useNavigate()
  const nav = useNavigation()
  const page = useRef<HTMLDivElement>(null)
  const [productId] = useState(() => crypto.randomUUID())
  const [values, set] = useState(() => (note ? { ...emptyProduct, scope: note.statement } : emptyProduct))
  useDiscardChanges(fieldNames.some((name) => values[name] !== emptyProduct[name]))
  if (!canOwnProduct(a, s.presetEnabled)) return <Feedback>当前账号不能新建产品。</Feedback>
  return (
    <div className="product-info product-create" ref={page}>
      <PageHeader
        title="新建产品"
        subtitle="填写产品名称和业务范围即可创建。创建后会直接进入初始版本的工作稿，部门、团队和牵头人可以稍后补充。"
      >
        <span className="product-info-owner">产品负责人　{a.displayName}</span>
      </PageHeader>
      {idea && (
        <Feedback tone="info">
          {note
            ? '已将个人想法带入业务范围。创建后所有成员可见，请先删去私人内容。个人稿不会改变。'
            : '个人稿已变更或无法读取，请返回个人备忘录重新选择。'}
        </Feedback>
      )}
      <CommandForm
        op="createProduct"
        data={{ productId }}
        checks={checks}
        label="创建产品"
        cancel={() => void navigate({ to: idea ? '/work/notes' : '/products' })}
        onSaved={async () => {
          // The product and its first working draft already exist; open the draft directly.
          const { data } = await nav.refetch()
          if (!page.current) return
          const created = data?.products.find((x) => x.id === productId)
          const draft = created?.drafts[0]
          if (draft)
            void navigate({
              to: '/editions/$draftId',
              params: { draftId: draft.id },
              replace: true,
              ignoreBlocker: true,
            })
          else
            void navigate({
              to: '/products/$productId',
              params: { productId },
              replace: true,
              ignoreBlocker: true,
            })
        }}
      >
        <InfoFields values={values} change={(name, value) => set((old) => ({ ...old, [name]: value }))} />
        <VersionField
          label={labels.version}
          value={values.version}
          change={(version) => set((old) => ({ ...old, version }))}
        />
        <p>创建后进入产品详情。在草稿的「能力与资产」里建立功能清单。</p>
      </CommandForm>
    </div>
  )
}

export function EditProduct({
  trigger,
  p,
  info,
  stale,
  retry,
}: {
  trigger: React.Ref<HTMLButtonElement>
  p: Product
  info: ProductSummary
  stale: boolean
  retry: () => void
}) {
  const { suspended, busy } = useWork()
  const current = initialValues(info)
  const [original, open] = useState<Values>()
  const [changes, set] = useState<Partial<Values>>({})
  // On a refresh, follow the latest saved values only for fields the owner did not edit.
  const locked = !!p.releases.length
  const ask = useConfirm()
  const values = { ...current, ...changes, mode: locked ? current.mode : (changes.mode ?? current.mode) }
  const modified = fieldNames.filter((name) => values[name] !== current[name])
  const conflicts = modified.filter((name) => current[name] !== original?.[name])
  const discard = useDiscardChanges(!!original && !!modified.length)
  async function close() {
    if (!busy && (await discard())) open(undefined)
  }
  return (
    <Dialog.Root
      open={!!original && !suspended}
      onOpenChange={(next) => {
        if (!next) return void close()
        set({})
        open(current)
      }}
    >
      <Dialog.Trigger
        ref={trigger}
        className="action-icon"
        aria-label="编辑基本信息"
        data-fn-tip="编辑基本信息"
        disabled={busy || stale}
      >
        <Pencil size={14} aria-hidden />
      </Dialog.Trigger>
      {original && (
        <DialogActionScope>
          <Dialog.Portal>
            <Dialog.Overlay className="overlay" />
            <Dialog.Content className="dialog product-info product-info-drawer">
              <Dialog.Title>编辑基本信息</Dialog.Title>
              <Dialog.Description>
                {p.name} · 保存不会改动历史版本或项目绑定。负责人请通过「移交维护责任」变更。
              </Dialog.Description>
              <CommandForm
                op="editProduct"
                data={{ productId: p.id, seq: String(p.seq), mode: values.mode, confirmMode: modified.includes('mode') ? 'yes' : 'no' }}
                checks={checks}
                disabled={stale || !modified.length}
                label="保存修改"
                confirm={
                  modified.includes('mode') && (p.capabilityOnly || p.drafts.length)
                    ? () =>
                        ask({
                          title: '更改产品分型？',
                          detail: '保留业务资料与资产，原预览将失效。请按新分型重新核对交付内容。',
                          action: '更改并保存',
                        })
                    : undefined
                }
                cancel={() => void close()}
                onSaved={() => open(undefined)}
              >
                <InfoFields
                  values={values}
                  product={p}
                  change={(name, value) => set((old) => ({ ...old, [name]: value }))}
                />
                {stale ? (
                  <Feedback
                    tone="warning"
                    actions={
                      <button type="button" onClick={retry}>
                        重新读取
                      </button>
                    }
                  >
                    产品信息未同步，请重新读取后核对。
                  </Feedback>
                ) : conflicts.length > 0 ? (
                  <Feedback tone="warning">
                    以下字段有更新。请核对已保存的内容，继续保存将以你的输入为准。
                    {conflicts.map((name) => (
                      <p key={name}>
                        {labels[name]}：{name === 'mode' ? modeNames[info.mode] : current[name] || '未填写'}
                      </p>
                    ))}
                  </Feedback>
                ) : null}
              </CommandForm>
              <Dialog.Close className="tool" disabled={busy} aria-label="关闭">
                <X />
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </DialogActionScope>
      )}
    </Dialog.Root>
  )
}
