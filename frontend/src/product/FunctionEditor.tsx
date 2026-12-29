import * as Dialog from '@radix-ui/react-dialog'
import { useState } from 'react'
import { X } from 'lucide-react'
import { FormArea, FormInput } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { Search } from '@/shared/ui'
import { DialogActionScope, useAction, useWork } from '@/work/Session'
import { useRead } from '@/shared/api'
import { useDiscard } from '@/components/ui/use-discard'
import { useConfirm } from '@/components/ui/confirm'
import { Author } from '@/studio/Author'
import type { FileEntry, Original } from '@/studio/model'
import { CommandForm, Input } from '@/work/Forms'
import { AssetPreview, EditOriginal } from './AssetPreview'
import { Candidates } from './Candidates'
import { projectEdition, kindNames, type Props, type Focus } from './views'
import { type DraftFunction } from './daily'
import type { AssetInfo } from './model'
import './daily.css'

function OriginalForm({
  data,
  asset,
  save,
  cancel,
  used,
}: {
  data: Record<string, string>
  asset: AssetInfo
  save: () => void
  cancel: () => void
  used: string[]
}) {
  const { a } = useWork()
  const q = useRead<Original>('assets/' + asset.id)
  const item = q.data,
    rev = item?.revisions.find((x) => x.revision === asset.revision)
  const [input, change] = useState<string>(),
    [files, set] = useState<FileEntry[]>()
  const ask = useConfirm()
  if (q.isLoading) return <p>正在核对原件修订…</p>
  if (q.error || !item || !rev) return <Feedback>当前修订不可读，请返回重新选择。</Feedback>
  if (!asset.editable || item.owner !== a.id)
    return <Feedback>当前账号只能查看这份原件，请联系原件维护人。</Feedback>
  if (item.revision !== asset.revision)
    return (
      <Feedback>
        本稿固定修订 {asset.revision}，最新修订为 {item.revision}
        。请关闭弹窗，核对原件后选择「采用最新修订」。
      </Feedback>
    )
  if (item.working || item.draft !== undefined)
    return (
      <Feedback>
        资产中心有未完成的工作稿，请先完成原件编辑。
        {asset.editable && <EditOriginal id={asset.id} revision={asset.revision} name={asset.name} />}
      </Feedback>
    )
  return (
    <CommandForm
      op="maintainProduct"
      data={{
        ...data,
        action: 'revise',
        asset: asset.id,
        revision: asset.revision,
        files: JSON.stringify(files ?? rev.files ?? []),
        assetSeq: String(item.seq ?? 1),
      }}
      label="保存修订并用于本稿"
      cancel={cancel}
      onSaved={save}
      confirm={() =>
        ask({
          title: '将新修订用于当前版本草稿？',
          detail:
            '本稿以下功能将使用同一修订并重新核验：' + used.join('、') + '。其他草稿和发布版保持原修订。',
          action: '确认修订',
        })
      }
    >
      <div className="feature-note">
        {asset.name} · {asset.revision}　{used.length} 项功能正在使用
      </div>
      <Author
        kind={asset.category}
        value={input ?? rev.body}
        change={change}
        files={files ?? rev.files ?? []}
        changeFiles={set}
        original={rev.files}
        register
      />
    </CommandForm>
  )
}

type EditorProps = { view: Props; focus: Focus }

export function FunctionEditor(props: EditorProps) {
  const editor = <Editor {...props} />
  return props.focus.task === '新建能力' || props.focus.task === '编辑功能'
    ? <DialogActionScope>{editor}</DialogActionScope>
    : editor
}

function Editor({ view, focus }: EditorProps) {
  const { pending, button } = useAction()
  const { product: p, edition: e, dir } = view
  const { w, a: actor } = useWork()
  const note = w.notes.find(
    (n) => n.owner === actor.id && n.id === focus.idea?.id && n.seq === focus.idea.seq,
  )
  const [seq, rebase] = useState(() => ({
    draft: e.id,
    draftSeq: String(e.seq),
    productId: p.id,
    productSeq: String(p.seq),
  }))
  const [dirty, mark] = useState(false),
    [query, search] = useState(''),
    [body, setBody] = useState(''),
    [files, edit] = useState<FileEntry[]>([])
  const discard = useDiscard(
    (dirty && focus.task !== '关联资产') || !!body || !!files.length,
    '放弃未保存的内容？',
    '离开后，本次尚未保存的输入会丢失。',
    '放弃并返回',
  )
  const close = () => view.requestEdit(undefined)
  const cancel = async () => {
    if (await discard()) close()
  }
  const { caps, pins } = projectEdition(view)
  const items: DraftFunction[] = caps.flatMap((c) =>
    c.name
      ? [
          {
            id: c.capabilityId,
            name: c.name,
            domain: c.domain ?? '未分组',
            statement: c.statement ?? '',
            requirement: c.requirement,
            variation: c.variation,
            assets: pins
              .filter((pin) => pin.uses.some((u) => u.capabilityId === c.capabilityId))
              .map((pin) => ({ id: pin.assetId, revision: pin.revision })),
          },
        ]
      : [],
  )
  const latest = items.find((x) => x.id === focus.cap)
  const [baseline, remember] = useState(latest)
  const [local, setLocal] = useState<Record<string, string>>({})
  const current = p.capabilityOnly && focus.task === '编辑功能' ? baseline : latest
  const changed = seq.draftSeq !== String(e.seq) || seq.productSeq !== String(p.seq)
  const fields = { domain: '一级分组', name: '功能名称', statement: '业务定义', requirement: '统一要求', variation: '地方可调整范围' }
  function input(key: keyof typeof fields) {
    if (!p.capabilityOnly) return { defaultValue: current?.[key], readOnly: pending }
    return {
      readOnly: pending,
      value: local[key] ?? current?.[key] ?? '',
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.currentTarget.value
        setLocal((previous) => ({ ...previous, [key]: value }))
      },
    }
  }
  const { task, category } = focus
  const data = { ...seq, cap: focus.cap ?? '', category }
  const matched = dir.assets.filter(
    (x) =>
      x.productIds?.includes(p.id) &&
      x.category === category &&
      x.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const batch = task === '新建能力' || task === '导入功能清单' || task === '从资产提炼'
  const asset = dir.assets.find((x) => x.id === focus.asset)
  const used = items.filter((c) => c.assets.some((x) => x.id === focus.asset))
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value && !button.loading) void cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={'dialog feature-editor ' + (task === '编辑功能' ? 'feature-narrow' : task === '新建能力' ? 'cap-create' : '')}
          onOpenAutoFocus={(event) => {
            if (task !== '新建能力') return
            const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(p.capabilityOnly ? 'textarea' : 'input:not([type=hidden],[type=checkbox])')
            if (field) { event.preventDefault(); field.focus() }
          }}
          onPointerDownOutside={(ev) => ev.preventDefault()}
        >
          <div className="heading">
            <Dialog.Title>{task}</Dialog.Title>
            <Dialog.Close className="tool" aria-label="关闭" disabled={button.loading}>
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {p.name} / {e.version} 工作稿{current ? ' / ' + current.name : ''}
            {!batch && task !== '编辑功能' ? ' / ' + kindNames[category] : ''}
          </Dialog.Description>
          <div
            className="feature-editor-body"
            onChangeCapture={(ev) => {
              if ((ev.target as HTMLInputElement).type !== 'search') mark(true)
            }}
          >
            {p.capabilityOnly && changed && (
              baseline && !latest ? (
                <Feedback tone="warning">此功能已被移出本稿。你的输入已保留，可复制后关闭。不能写入其他功能。</Feedback>
              ) : (
                <Feedback tone="warning" actions={
                  <Button type="button" variant="outline" onClick={() => {
                    remember(latest)
                    rebase({ ...seq, draftSeq: String(e.seq), productSeq: String(p.seq) })
                  }}>已核对，按新版本继续</Button>
                }>
                  本稿有更新。请核对已保存的值，继续后保留你的修改，其他字段使用最新值。
                  {latest && (Object.keys(fields) as (keyof typeof fields)[]).map((key) =>
                    baseline?.[key] !== latest[key] && (
                      <p key={key}>{fields[key]}　原值「{baseline?.[key] || '空'}」　最新「{latest[key] || '空'}」</p>
                    ))}
                </Feedback>
              )
            )}
            {focus.idea && (
              <Feedback tone="info">
                {note
                  ? '请核对业务说明并删去私人内容。确认加入后只改本工作稿。'
                  : '个人稿已变更或无法读取，请返回个人备忘录重新选择。'}
              </Feedback>
            )}
            {batch ? (
              <Candidates
                locked={pending}
                singleSentence={p.capabilityOnly}
                mode={task}
                initial={
                  note && task === '新建能力'
                    ? [{ source: '本人确认的想法', name: '', domain: '', statement: note.statement,
                        intakeId: note.id, intakeSeq: note.seq }]
                    : undefined
                }
                data={seq}
                caps={items}
                assets={dir.assets}
                close={cancel}
                done={(name) => {
                  close()
                  view.selectCap(name)
                }}
              />
            ) : !current ? (
              <Feedback>所选草稿没有这项功能，请关闭后核对功能清单。</Feedback>
            ) : task === '编辑功能' ? (
              <CommandForm
                op="maintainProduct"
                label="保存到本稿"
                disabled={p.capabilityOnly && (changed || !latest)}
                data={{ ...data, action: 'define' }}
                cancel={cancel}
                onSaved={close}
              >
                <div className="daily-fields">
                  <label>
                    一级分组
                    <FormInput
                      aria-label="一级分组"
                      name="domain"
                      {...input('domain')}
                      required
                      maxLength={80}
                    />
                  </label>
                  <label>
                    功能名称
                    <FormInput
                      aria-label="功能名称"
                      name="name"
                      {...input('name')}
                      required
                      maxLength={120}
                    />
                  </label>
                  <label>
                    业务定义
                    <FormArea
                      aria-label="业务定义"
                      name="statement"
                      {...input('statement')}
                      required
                      maxLength={2000}
                    />
                  </label>
                  <label>
                    统一要求
                    <FormArea
                      aria-label="统一要求"
                      name="requirement"
                      {...input('requirement')}
                      placeholder="例如，主号不可删除"
                    />
                  </label>
                  <label>
                    地方可调整范围
                    <FormArea
                      aria-label="地方可调整范围"
                      name="variation"
                      {...input('variation')}
                      placeholder="例如，群组人数上限按业务配置确定"
                    />
                  </label>
                </div>
              </CommandForm>
            ) : task === '关联资产' ? (
              <>
                <Search
                  icon
                  label="搜索可关联原件"
                  placeholder={'搜索本产品的' + kindNames[category]}
                  value={query}
                  onChange={search}
                />
                <div className="link-sources">
                  {matched.map((item) => {
                    const pin = pins.find((x) => x.assetId === item.id)
                    const linked = current.assets.some((x) => x.id === item.id)
                    return (
                      <div className="feature-library-row" key={item.id}>
                        <div>
                          <AssetPreview id={item.id} revision={pin?.revision ?? item.revision} fixed={!!pin}>
                            <button type="button" className="candidate-name" data-fn-tip="预览将关联的修订">
                              <b>{item.name}</b>
                            </button>
                          </AssetPreview>
                          <small>
                            {pin ? '本稿固定 ' + pin.revision : '原件修订 ' + item.revision}
                            {item.listedIn?.includes(p.id) ? ' · 公共资产' : ''}
                          </small>
                        </div>
                        {linked ? (
                          <span className="chip">已关联</span>
                        ) : (
                          <CommandForm
                            op="maintainProduct"
                            label="关联此原件"
                            data={{
                              ...data,
                              action: 'link',
                              asset: item.id,
                              revision: pin?.revision ?? item.revision,
                            }}
                            onSaved={close}
                          >
                            <></>
                          </CommandForm>
                        )}
                      </div>
                    )
                  })}
                  {!matched.length && <p>本产品当前分类没有匹配的原件。</p>}
                </div>
                <div className="modal-footer">
                  <Button variant="outline" onClick={cancel}>
                    取消
                  </Button>
                  <Button onClick={() => view.requestEdit({ ...focus, task: '新增资产' })}>新增并关联</Button>
                </div>
              </>
            ) : task === '新增资产' ? (
              <CommandForm
                op="maintainProduct"
                label="新建并关联本稿"
                data={{ ...data, action: 'create', files: JSON.stringify(files) }}
                onSaved={close}
                cancel={cancel}
              >
                <Input name="name" label="资产名称" />
                <Author
                  kind={category}
                  value={body}
                  change={setBody}
                  register
                  files={files}
                  changeFiles={edit}
                />
              </CommandForm>
            ) : asset && used.some((c) => c.id === current.id) ? (
              <OriginalForm
                data={data}
                asset={{ ...asset, revision: current.assets.find((x) => x.id === asset.id)!.revision }}
                used={used.map((c) => c.name)}
                save={close}
                cancel={cancel}
              />
            ) : (
              <Feedback>当前草稿中找不到该原件，请核对实际引用。</Feedback>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
