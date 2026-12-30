import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GitBranch,
  LockKeyhole,
  FileText,
  Table2,
  Plus,
  Save,
  X,
  FilePlus2,
  PencilLine,
} from 'lucide-react'
import { useConfirm } from '@/components/ui/confirm'
import { WorkSplit, ObjectBar, TaskDialog } from '@/components/ui/workspace'
import { Field } from '@/components/ui/field'
import { Form as CheckedForm, FormInput, FormArea } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Feedback } from '@/components/ui/feedback'
import { PageHeader, Panel, Search, State } from '@/shared/ui'
import { request, Failure } from '@/shared/api'
import { useWork } from '@/work/Session'
import { categories, types, validateContent, modelFields, qualityRows } from '../typed'
import { readRows, rowIssues } from '../typed/content'
import { apiOperations } from '../typed/formats'
import { Back, WithSnapshot, Differences } from './Views'
import { labelOf, VersionSuggestion } from './Versions'
import { impact } from './impact'
import type { Level } from '@/shared/version'
import { Groups } from './Library'
import { FilesEditor } from './Files'
import {
  explain,
  initial,
  date,
  typeName,
  useWrite,
  useLibraryState,
  useLibrary,
  type RecordView,
  type Original,
  type Snapshot,
  type Form,
  type Receipt,
  type Dependency,
  type Catalog,
} from './service'
import './library.css'

export function CreatePage() {
  const state = useLibraryState()
  const { assetType } = useParams({ strict: false })
  const navigate = useNavigate()
  const [group, choose] = useState(state.libraryType?.slice(0, 2) || '01')
  const [q, search] = useState('')
  const initial = categories.some((c) => c.id === group) ? group : '01'
  const term = q.trim().toLowerCase()
  const options = types.filter((t) =>
    term
      ? [t.name, t.id, t.example, t.description].join(' ').toLowerCase().includes(term)
      : t.category === initial,
  )
  const origin = {
    libraryKey: state.libraryKey,
    libraryPath: state.libraryPath,
    librarySource: state.librarySource,
  }
  if (assetType) {
    if (!types.some((t) => t.id === assetType))
      return (
        <>
          <Back />
          <State>没有找到所选类型。</State>
        </>
      )
    return (
      <Editor
        key={assetType}
        type={assetType}
        back={() =>
          void navigate({ to: '/assets/new', state: { ...origin, libraryType: assetType }, replace: true })
        }
      />
    )
  }
  return (
    <div className="library lib-create">
      <PageHeader title="选择资产类型">
        <Back />
      </PageHeader>
      <div className="filters lib-search">
        <Search
          icon
          value={q}
          label="搜索类型"
          placeholder="搜索全部 50 种类型，例如规则、接口、模型"
          onChange={search}
        />
        {q && (
          <button className="link" onClick={() => search('')}>
            清空
          </button>
        )}
      </div>
      <WorkSplit
        className="lib-chooser"
        rail={
          <Groups
            value={term ? '' : initial}
            onChange={(v) => {
              choose(v)
              search('')
            }}
          />
        }
      >
        <div className="lib-caption">
          <h2>
            {term ? '搜索结果' : categories.find((c) => c.id === initial)?.name}
            <span className="count">{options.length} 种</span>
          </h2>
          <small>选择后可编写、上传或导入</small>
        </div>
        <section className="lib-picker work-scroll-area" key={initial + term}>
          {options.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                void navigate({
                  to: '/assets/new/$assetType',
                  params: { assetType: t.id },
                  state: { ...origin, libraryType: t.id },
                })
              }
            >
              <span>
                <strong>{t.name}</strong>
                <span className="method">
                  {t.structured ? <Table2 size={14} /> : <FileText size={14} />}
                  <i>{t.id}</i>
                  {t.structured ? '结构化表单' : '文本与文档'}
                </span>
              </span>
              <span>
                <p>{t.description}</p>
                <small>例如　{t.example}</small>
              </span>
              <ArrowRight size={17} />
            </button>
          ))}
          {!options.length && <State>没有匹配的类型，请换个关键词。</State>}
        </section>
      </WorkSplit>
    </div>
  )
}

function Relations({
  links,
  change,
  id,
}: {
  links: Dependency[]
  change: (x: Dependency[]) => void
  id?: string
}) {
  const catalog = useLibrary<Catalog>('')
  const [asset, choose] = useState('')
  const [version, pick] = useState('')
  const [purpose, purposeChange] = useState('runtime')
  const other = useLibrary<RecordView>('/' + asset, !!asset)
  const selected = catalog.data?.items.find((i) => i.id === asset)
  const purposes: Record<string, string> = {
    runtime: '运行必需',
    verification: '验证必需',
    history: '说明引用',
  }
  const conflict = links.some(
    (x) => x.asset === asset && (x.version !== Number(version) || x.purpose === purpose),
  )
  return (
    <div className="lib-links">
      <div className="lib-related">
        {!links.length && (
          <p className="lib-note">还没有引用其他资产。选择资产和正式版本后，指定它的用途。</p>
        )}
        {links.map((row, i) => (
          <div className="lib-tools" key={row.asset + row.purpose}>
            <strong>
              {row.name}　{labelOf(row)}
            </strong>
            {purposes[row.purpose]}
            <button
              className="tool"
              aria-label={'移除引用' + row.name}
              onClick={() => change(links.filter((_, k) => k !== i))}
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
      <div className="lib-related-form">
        <Select
          field
          searchable
          aria-label="引用资产"
          value={asset}
          onValueChange={(v) => {
            choose(v)
            pick('')
          }}
        >
          <option value="">选择已有资产</option>
          {catalog.data?.items
            .filter((x) => x.id !== id && x.version)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name + ' · ' + typeName(x.type)}
              </option>
            ))}
        </Select>
        <Select
          field
          searchable
          aria-label="引用版本"
          value={version}
          onValueChange={pick}
          disabled={!selected}
        >
          <option value="">选择正式版本</option>
          {other.data?.points
            .filter((p) => p.version)
            .map((p) => (
              <option key={p.key} value={String(p.version)}>
                {labelOf(p)}
              </option>
            ))}
        </Select>
        <Select field aria-label="用途" value={purpose} onValueChange={purposeChange}>
          {Object.entries(purposes).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </Select>
        <Button
          type="button"
          variant="outline"
          disabled={
            !version ||
            !selected ||
            conflict ||
            !!other.error ||
            !other.data?.points.some((p) => p.version === Number(version))
          }
          data-fn-tip={
            conflict ? '请先解决版本或用途冲突' : !selected || !version ? '请选择资产和正式版本' : '添加引用'
          }
          onClick={() => {
            change([
              ...links,
              {
                asset,
                version: Number(version),
                versionLabel: other.data?.points.find((p) => p.version === Number(version))?.versionLabel,
                purpose,
                name: other.data?.points.find((p) => p.version === Number(version))?.name ?? selected?.name,
                type: selected?.type,
              },
            ])
            choose('')
            pick('')
          }}
        >
          <Plus />
          添加引用
        </Button>
      </div>
      {conflict && version && <Feedback>同一份资产只能引用一个固定版本，同一用途只需添加一次。</Feedback>}
      {(catalog.error || other.error) && <Feedback>暂时无法读取可用版本，请重新选择。</Feedback>}
    </div>
  )
}

function skillPaths(form: Form) {
  const { entry, files } = form.content
  const prefix = entry.slice(0, entry.lastIndexOf('/') + 1)
  if (
    entry !== prefix + 'SKILL.md' ||
    prefix.split('/').length > 2 ||
    files.some((f) => !f.path.startsWith(prefix))
  )
    return 'SKILL.md 必须位于整个技能包的根目录。'
  const text = files.find((f) => f.path === entry)?.body ?? ''
  for (const match of text.matchAll(/\]\(\s*<?([^\s)>]+)>?/g)) {
    const ref = match[1]!.split('#')[0]!.split('?')[0]!
    if (!ref || /^[a-z]+:/i.test(ref)) continue
    const path = prefix + ref.replace(/^\.\//, '')
    if (!files.some((f) => f.path === path))
      return '技能包缺少引用文件「' + path + '」。请补充后再保存新版本。'
  }
}

function asForm(saved: Snapshot): Form {
  return { name: saved.name, description: saved.description, links: saved.links, content: saved.content }
}

function Editor({
  record: startingRecord,
  saved,
  type,
  back,
  warningPanel,
}: {
  warningPanel?: React.ReactNode
  record?: RecordView
  saved?: Snapshot
  type: string
  back?: () => void
}) {
  const navigate = useNavigate()
  const state = useLibraryState()
  const ask = useConfirm()
  const { busy } = useWork()
  const { send, pending, lookup, retry } = useWrite()
  const [value, set] = useState<Form>(() =>
    saved ? asForm(saved) : { name: '', description: '', content: initial(type), links: [] },
  )
  const [sources, remember] = useState<Original[]>(saved?.sources ?? [])
  const previewValue = { ...value, sources }
  const [record, setRecord] = useState(startingRecord)
  const [external, setExternal] = useState<RecordView>()
  const [seq, advance] = useState(record?.seq)
  const [validating, validate] = useState(0)
  const operation = useRef<'draft' | 'version'>('draft')
  const [linkDraft, editLinks] = useState<Dependency[]>()
  const [override, selectLevel] = useState<Level>()
  const [reason, explainChange] = useState('')
  const [review, reviewing] = useState(false)
  const [notice, info] = useState('')
  useEffect(() => {
    if (!notice) return
    const hide = window.setTimeout(() => info(''), 5000)
    return () => window.clearTimeout(hide)
  }, [notice])

  const [issue, fail] = useState('')
  const [dirty, mark] = useState(false)
  const [locked, lock] = useState(false)
  const [uploading, upload] = useState(false)
  const [conflict, compare] = useState<Snapshot>()
  const [restore, setRestore] = useState(state.libraryRestore)
  const [loadKey, load] = useState(restore)
  const [restart, restartFiles] = useState(0)
  const leaving = useRef(false)
  const [deferred, defer] = useState(false)
  const latest = record?.points.find((p) => p.version)
  const baseline = useLibrary<Snapshot>(
    '/' + record?.id + '/points/' + latest?.key,
    !!(review && record && latest),
  )
  const verified =
    !!latest &&
    !!baseline.data &&
    !baseline.isFetching &&
    !baseline.error &&
    baseline.data.id === record?.id &&
    baseline.data.key === latest.key &&
    baseline.data.digest === latest.digest
  const suggestion =
    verified && baseline.data
      ? impact(type, baseline.data, {
          ...value,
          name: value.name.trim(),
          description: value.description.trim(),
        })
      : undefined
  const changed = !latest || !!suggestion
  const [models, setModels] = useState<{ name: string; body: string }[]>([])
  const [modelError, modelIssue] = useState('')
  const modelsKey = JSON.stringify(value.links.filter((x) => x.type === '02.01'))
  useEffect(() => {
    if (!['02.03', '02.04'].includes(type)) return
    const controller = new AbortController()
    const links = JSON.parse(modelsKey) as Dependency[]
    setModels([])
    modelIssue('')
    void Promise.all(
      links.map(async (x) => {
        const root = 'library/' + x.asset
        const history = await request<RecordView>(root, { signal: controller.signal })
        const entry = history.points.find((p) => p.version === x.version)
        if (!entry || history.type !== '02.01') throw Error('请核对引用的数据模型版本。')
        const data = await request<Snapshot>(root + '/points/' + entry.key, { signal: controller.signal })
        const file = data.content.files.find((f) => f.kind === 'typed')
        if (!file || data.id !== x.asset || data.version !== x.version)
          throw Error('该版本没有可直接带入的表字段。')
        return { name: data.name, body: file.body }
      }),
    )
      .then((rows) => {
        if (!controller.signal.aborted) setModels(rows)
      })
      .catch((e) => {
        if (!controller.signal.aborted) modelIssue(explain(e))
      })
    return () => controller.abort()
  }, [type, modelsKey])
  async function derive(model: string) {
    const content = qualityRows(model)
    if (content === '[]') return fail('没有可派生的检查项，或生成数量超过 2,000 条或 4 MiB。请核对模型范围。')
    if (
      !(await ask({
        title: '按固定模型生成质量标准？',
        detail: '将用派生的字段约束替换当前表行，附件保留。',
        action: '生成标准',
      }))
    )
      return
    update({
      content: {
        ...value.content,
        files: value.content.files.map((x) => (x.kind === 'typed' ? { ...x, body: content } : x)),
      },
    })
  }
  const linksChanged = linkDraft !== undefined && JSON.stringify(linkDraft) !== JSON.stringify(value.links)
  const blocked = dirty || !!reason || uploading || pending || linksChanged
  const blockedExit = () =>
    ask({
      title: '离开编辑？',
      detail: '未保存的修改将丢失。已接收的原件仍在原始资料中。',
      action: '放弃修改',
      cancel: '继续编辑',
    })
  useBlocker({
    shouldBlockFn: async () =>
      !leaving.current && (locked || uploading || (blocked && !(await blockedExit()))),
    enableBeforeUnload: blocked || locked,
  })
  const disabled = !!warningPanel || locked || uploading || pending || busy || !!loadKey || !!linkDraft
  function update(next: Partial<Form>) {
    set((prev) => ({ ...prev, ...next }))
    fail('')
    mark(true)
    info('')
  }
  function check(publish: boolean) {
    if (!value.name.trim()) return '请填写资产名称。'
    if (!publish) return
    const file = value.content.files.find((x) => x.path === value.content.entry)
    if (!file) return '请选择默认入口。'
    if (type === '08.01' && file.kind !== 'typed') return '请填写仓库和完整提交号，或先导入为结构化记录。'
    if (type === '05.03') {
      const issue = skillPaths(value)
      if (issue) return issue
    }
    if (file.kind === 'typed') return validateContent(type, file.body)
    if (file.kind === 'text' && !file.body.trim()) return '默认入口文件不能为空。'
    if (file.kind === 'text' && type === '03.02' && /\.(mmd|mermaid)$/i.test(file.path))
      return validateContent(type, file.body)
    if (file.kind === 'text' && type === '03.05' && /\.(yaml|yml|json)$/i.test(file.path)) {
      try {
        apiOperations(file.body)
      } catch (e) {
        return explain(e)
      }
    }
    if (type === '05.03') {
      if (file.path.split('/').at(-1) !== 'SKILL.md') return '请选择根目录中的 SKILL.md 作为入口。'
      return validateContent(type, file.body)
    }
  }
  async function commit(publish: boolean, recover?: () => Promise<Receipt>) {
    if (!recover && publish && latest && !verified) return fail('请先读取并核对正式版本。')
    if (warningPanel || locked || uploading || busy || linkDraft || (pending && !recover)) return
    const warning = check(publish)
    if (warning) return fail(warning)
    if (publish && !recover && !changed) return
    fail('')
    info('')
    lock(true)
    defer(publish)
    try {
      const body = {
        ...value,
        links: value.links.map(({ asset, version, purpose }) => ({ asset, version, purpose })),
        type,
        reason: publish ? reason.trim() || suggestion?.message || '首次发布' : '',
        ...(publish && latest ? { changeKind: override ?? suggestion?.level } : {}),
        publish,
      }
      const result = recover
        ? await recover()
        : record
          ? await send('savePersonal', 'library/' + record.id + '/points', body, record.id, seq)
          : await send('createPersonal', 'library', body)
      mark(false)
      advance(result.seq)
      compare(undefined)
      if (publish || !record) {
        leaving.current = true
        await navigate({
          to: publish ? '/assets/view/$item' : '/assets/edit/$item',
          params: { item: result.id },
          state: { libraryKey: state.libraryKey, libraryPath: state.libraryPath },
          replace: true,
        })
      } else {
        info('草稿已保存，正式版本保持不变。')
        const after = await request<RecordView>('library/' + record.id).catch(() => undefined)
        if (after?.id === record.id && after.seq === result.seq) setRecord(after)
      }
    } catch (e) {
      fail(explain(e))
      if (e instanceof Failure && e.code === 'VERSION_CHANGED' && record) {
        reviewing(false)
        try {
          const next = await request<RecordView>('library/' + record.id)
          const latest = await request<Snapshot>('library/' + record.id + '/points/' + next.seq)
          if (
            next.id === record.id &&
            latest.id === record.id &&
            latest.key === next.seq &&
            next.points[0]?.digest === latest.digest
          ) {
            setExternal(next)
            compare(latest)
          }
        } catch (err) {
          fail(explain(err))
        }
      }
    } finally {
      lock(false)
    }
  }
  const editorRoot = useRef<HTMLDivElement>(null)
  function cancelRestore() {
    if (!restore)
      requestAnimationFrame(() =>
        editorRoot.current
          ?.querySelector<HTMLButtonElement>('[aria-label="草稿恢复点"]')
          ?.focus({ preventScroll: true }),
      )
    setRestore(undefined)
    load(undefined)
  }
  function takeSnapshot(point: Snapshot) {
    set(asForm(point))
    remember(point.sources)
    mark(true)
    restartFiles((x) => x + 1)
    cancelRestore()
    fail('')
    info('已载入，核对后再保存。')
  }
  const problem = issue ? (
    <Feedback
      actions={
        pending ? (
          <div className="actions">
            <Button size="compact" onClick={() => void commit(deferred, lookup)}>
              核对原操作
            </Button>
            <Button size="compact" onClick={() => void commit(deferred, retry)}>
              重试原请求
            </Button>
          </div>
        ) : undefined
      }
    >
      {issue}
    </Feedback>
  ) : null
  const location = { libraryKey: state.libraryKey, libraryPath: state.libraryPath }
  const restorePoint = record?.points.find((p) => p.key === loadKey)
  const savedPoints = record?.points.filter((p) => !p.version) ?? []
  const hint = uploading
    ? '请完成文件操作或取消'
    : conflict
      ? '请先核对其他窗口的更改'
      : pending
        ? '请先核对原操作'
        : loadKey
          ? '请先处理恢复内容'
          : undefined
  function proceed() {
    if (disabled || conflict) return
    if (operation.current === 'draft') {
      void commit(false)
      return
    }
    const warning = check(true)
    if (warning) {
      const current = value.content.files.find((f) => f.path === value.content.entry)
      const rows =
        current?.kind === 'typed' && types.find((t) => t.id === type)?.structured
          ? readRows(type, current.body)
          : undefined
      const first = rows && rowIssues(type, rows)[0]
      fail(first?.missing || first?.field ? '' : warning)
      validate((x) => x + 1)
      return
    }
    fail('')
    info('')
    selectLevel(undefined)
    reviewing(true)
  }
  const submit = (what: 'draft' | 'version') => {
    operation.current = what
    const form = document.getElementById('asset-properties')
    if (form instanceof HTMLFormElement) form.requestSubmit()
  }
  return (
    <div ref={editorRoot} className="library lib-editor">
      <ObjectBar
        sticky
        icon={record ? <PencilLine /> : <FilePlus2 />}
        title={record ? record.points[0]!.name : '新建' + typeName(type)}
        status={
          record ? (
            <span className="object-state" data-tone={dirty ? 'draft' : 'muted'}>
              {dirty ? '未保存' : record.points[0]?.version ? '编辑中' : '草稿'}
            </span>
          ) : undefined
        }
        meta={
          <>
            {record && <span>{typeName(type)}</span>}
            {latest && <span>当前 {labelOf(latest)}</span>}
            <span>
              <LockKeyhole size={13} />
              仅自己可见
            </span>
            {!record && (
              <button type="button" className="link" disabled={disabled} onClick={() => back?.()}>
                重新选择类型
              </button>
            )}
          </>
        }
        actions={
          <>
            {record && !state.libraryDirect ? (
              <Link className="link" to="/assets/view/$item" params={{ item: record.id }} state={location}>
                <ArrowLeft size={15} />
                返回资产
              </Link>
            ) : (
              <Back />
            )}
            <Button
              type="button"
              variant="outline"
              data-fn-tip={hint}
              loading={locked && !deferred}
              disabled={disabled || !!conflict}
              onClick={() => submit('draft')}
            >
              <Save />
              保存草稿
            </Button>
            <Button
              type="button"
              data-fn-tip={hint || '核对改动并保存完整版本'}
              disabled={disabled || !!conflict}
              onClick={() => submit('version')}
            >
              保存新版本
            </Button>
          </>
        }
      />
      {!review && problem}
      {notice && <Feedback tone="success">{notice}</Feedback>}
      {conflict && (
        <Panel title={'与已保存内容比较 · ' + date(conflict.saved)}>
          <Differences before={conflict} after={previewValue} type={type} />
          <div className="actions">
            <Button
              variant="outline"
              onClick={async () => {
                if (
                  !(await ask({
                    title: '载入已保存内容？',
                    detail: '将替换当前编辑区。未保存的输入会丢失。',
                    action: '确认载入',
                  }))
                )
                  return
                set(asForm(conflict))
                remember(conflict.sources)
                setRecord(external)
                advance(conflict.key)
                mark(false)
                restartFiles((x) => x + 1)
                compare(undefined)
                fail('')
              }}
            >
              载入已保存内容
            </Button>
            <Button
              onClick={() => {
                setRecord(external)
                advance(conflict.key)
                compare(undefined)
                fail('')
                mark(true)
                info('已核对差异，保留我的输入。请确认后再保存。')
              }}
            >
              核对后保留我的输入
            </Button>
          </div>
        </Panel>
      )}
      {review && (
        <TaskDialog
          blocked={warningPanel}
          wide
          title="核对新版本"
          description={value.name + '　·　' + typeName(type)}
          onClose={() => reviewing(false)}
          busy={locked || pending}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={locked || pending}
                onClick={() => reviewing(false)}
              >
                返回编辑
              </Button>
              <Button
                form="version-form"
                type="submit"
                disabled={disabled || !changed || (!!latest && !verified)}
                loading={locked}
                data-fn-tip={
                  latest && !verified
                    ? '请先核对当前正式版本'
                    : !changed
                      ? '没有改动，无需另存版本'
                      : '保存为完整版本'
                }
              >
                <Check />
                确认保存新版本
              </Button>
            </>
          }
        >
          <div className="library lib-stack">
            <VersionSuggestion
              current={latest ? labelOf(latest) : undefined}
              suggested={suggestion}
              override={override}
              change={selectLevel}
              disabled={locked || pending}
            />
            {record && latest ? (
              <section className="review-changes">
                <h3>相对 {labelOf(latest)} 的变化</h3>
                {verified && baseline.data ? (
                  <Differences before={baseline.data} after={previewValue} type={type} />
                ) : (
                  <State error={baseline.error} retry={() => void baseline.refetch()}>
                    请先核对当前正式版本
                  </State>
                )}
              </section>
            ) : (
              <section className="review-changes">
                <h3>首版内容</h3>
                {value.description && <p>{value.description}</p>}
                <p>
                  {value.content.files.length} 个文件 · {value.links.length} 项引用
                </p>
                {value.links.map((link) => (
                  <p key={link.asset + link.purpose}>
                    {link.name} · {labelOf(link)}
                  </p>
                ))}
                {value.content.files.length > 1 &&
                  value.content.files.map((f) => (
                    <div key={f.path}>
                      {f.path}
                      {f.path === value.content.entry ? '（入口）' : ''}
                    </div>
                  ))}
              </section>
            )}
            {changed && (
              <CheckedForm id="version-form" onSubmit={() => void commit(true)}>
                <Field caption="变更说明" optional>
                  {(id) => (
                    <FormInput
                      id={id}
                      name="reason"
                      data-initial-focus
                      aria-label="变更说明"
                      disabled={locked || pending}
                      maxLength={500}
                      value={reason}
                      onChange={(e) => {
                        explainChange(e.target.value)
                        fail('')
                      }}
                      placeholder={'留空自动记录「' + (suggestion?.message ?? '首次发布') + '」'}
                    />
                  )}
                </Field>
              </CheckedForm>
            )}
            {problem}
          </div>
        </TaskDialog>
      )}
      {linkDraft && (
        <TaskDialog
          blocked={warningPanel}
          title="引用资产"
          description="每份引用固定到一个正式版本，加入编辑稿后随资产保存。"
          wide
          onClose={() => editLinks(undefined)}
          actions={
            <>
              <Button variant="outline" onClick={() => editLinks(undefined)}>
                取消
              </Button>
              <Button
                disabled={!linksChanged || !!warningPanel || busy}
                data-fn-tip={linksChanged ? '应用到本次编辑稿' : '请先添加或移除引用'}
                onClick={() => {
                  update({ links: linkDraft })
                  editLinks(undefined)
                  info('引用已更新到编辑稿。')
                }}
              >
                应用到编辑稿
              </Button>
            </>
          }
        >
          <div className="library">
            <Relations id={record?.id} links={linkDraft} change={editLinks} />
          </div>
        </TaskDialog>
      )}
      <fieldset disabled={locked || busy || pending || review || !!linkDraft} className="lib-stack">
        {record && loadKey && (
          <TaskDialog
            wide
            blocked={warningPanel}
            title={
              restore ? '从 ' + (restorePoint ? labelOf(restorePoint) : '历史版本') + ' 起草' : '恢复草稿'
            }
            description={
              (restorePoint ? date(restorePoint.saved) + ' · ' : '') +
              '核对当前编辑稿与所选内容的差异。载入只替换编辑稿，已保存的版本保持不变。'
            }
            onClose={cancelRestore}
          >
            <div className="library lib-stack">
              <WithSnapshot record={record} point={restorePoint}>
                {(older) => {
                  const differs = impact(type, previewValue, older)
                  return (
                    <>
                      {differs ? (
                        <>
                          <div className="recovery-direction">
                            当前编辑稿 <ArrowRight size={16} />
                            {restore ? '所选版本' : '所选草稿'}
                          </div>
                          <Differences before={previewValue} after={older} type={type} />
                        </>
                      ) : (
                        <p className="lib-note">所选内容与当前编辑稿一致，无需恢复。</p>
                      )}
                      <div className="actions restore-actions" data-fn>
                        <Button type="button" variant="outline" onClick={cancelRestore}>
                          {differs ? '取消' : '关闭并返回'}
                        </Button>
                        {differs && (
                          <Button
                            type="button"
                            disabled={busy || !!warningPanel}
                            onClick={() => takeSnapshot(older)}
                          >
                            {dirty ? '替换未保存的编辑稿' : '载入编辑稿'}
                          </Button>
                        )}
                      </div>
                    </>
                  )
                }}
              </WithSnapshot>
            </div>
          </TaskDialog>
        )}
        <CheckedForm id="asset-properties" className="form-grid lib-meta" onSubmit={proceed}>
          <Field caption="资产名称">
            {(id) => (
              <FormInput
                required
                name="name"
                id={id}
                aria-label="资产名称"
                maxLength={120}
                value={value.name}
                placeholder={'为' + typeName(type) + '命名'}
                onChange={(e) => update({ name: e.target.value })}
              />
            )}
          </Field>
          <Field caption="用途说明" optional>
            {(id) => (
              <FormArea
                name="description"
                id={id}
                rows={1}
                maxLength={2000}
                aria-label="用途说明"
                placeholder="适用场景和范围"
                value={value.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            )}
          </Field>
        </CheckedForm>
        {modelError && <Feedback>{modelError}</Feedback>}
        {type === '02.04' &&
          value.content.files.some((f) => f.kind === 'typed') &&
          models.map((m, i) => (
            <Button
              type="button"
              key={i}
              variant="outline"
              disabled={disabled}
              onClick={() => void derive(m.body)}
            >
              从「{m.name}」生成质量标准
            </Button>
          ))}
        <FilesEditor
          remember={(source) =>
            remember((prev) => (prev.some((item) => item.id === source.id) ? prev : [...prev, source]))
          }
          warningPanel={warningPanel}
          validation={validating}
          tools={
            <>
              {savedPoints.length > 0 && (
                <Select
                  searchable
                  aria-label="草稿恢复点"
                  disabled={disabled}
                  value=""
                  onValueChange={(key) => {
                    setRestore(undefined)
                    load(Number(key))
                  }}
                >
                  <option value="">恢复草稿</option>
                  {savedPoints.map((p) => (
                    <option key={p.key} value={String(p.key)}>
                      {date(p.saved) + ' · 第 ' + p.key + ' 次保存'}
                    </option>
                  ))}
                </Select>
              )}
              <Button
                type="button"
                size="compact"
                variant="subtle"
                disabled={disabled}
                onClick={() => editLinks(value.links)}
              >
                <GitBranch />
                引用资产{value.links.length ? ' (' + value.links.length + ')' : ''}
              </Button>
            </>
          }
          modelFields={models.flatMap((m) => modelFields(m.body))}
          key={restart}
          type={type}
          value={value.content}
          update={(content) => update({ content })}
          autoName={(name) =>
            set((x) => ({
              ...x,
              name:
                x.name ||
                name
                  .split('/')
                  .at(-1)!
                  .replace(/\.[^.]+$/, ''),
            }))
          }
          status={upload}
          sourceId={state.librarySource}
        />
      </fieldset>
    </div>
  )
}

// Keep the initial editor mounted when a background read fails transiently.
// Permission loss must still discard the entire restricted subtree.
function unavailable(error: Error | null) {
  return (
    !!error &&
    !(
      error instanceof Failure &&
      ['TEMPORARY', 'RATE_LIMIT', 'STORAGE_UNAVAILABLE', 'LOCATION_UNKNOWN', 'VERSION_CHANGED'].includes(
        error.code,
      )
    )
  )
}
export function EditPage({ id }: { id: string }) {
  const query = useLibrary<RecordView>('/' + id)
  const record = query.data
  if (!record || record.id !== id || !record.points.length || unavailable(query.error))
    return (
      <>
        <Back />
        <State error={query.error} retry={() => void query.refetch()} />
      </>
    )
  return <InitialRecord key={id} value={record} alert={query.error} reload={() => void query.refetch()} />
}
function InitialRecord({
  value,
  alert,
  reload,
}: {
  value: RecordView
  alert: Error | null
  reload: () => void
}) {
  const [base] = useState(value)
  const original = base.points[0]!
  const point = useLibrary<Snapshot>('/' + base.id + '/points/' + original.key)
  const saved = point.data
  if (
    !saved ||
    saved.id !== base.id ||
    saved.key !== original.key ||
    saved.digest !== original.digest ||
    unavailable(point.error)
  )
    return (
      <>
        <Back />
        <State error={point.error} retry={() => void point.refetch()} />
      </>
    )
  const warning = (alert || point.error) && (
    <Feedback
      actions={
        <Button
          variant="outline"
          size="compact"
          onClick={() => {
            if (alert) reload()
            if (point.error) void point.refetch()
          }}
        >
          重新读取
        </Button>
      }
    >
      读取失败，已保留编辑输入，核对后可继续。
    </Feedback>
  )
  return (
    <>
      {warning}
      <fieldset disabled={!!warning} style={{ minWidth: 0 }}>
        <Editor type={base.type} record={base} saved={saved} warningPanel={warning} />
      </fieldset>
    </>
  )
}
