import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, Check, GitBranch, Plus, Save, X } from 'lucide-react'
import { useConfirm } from '@/components/ui/confirm'
import { FormInput, FormArea } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Feedback } from '@/components/ui/feedback'
import { PageHeader, Panel, Search, State } from '@/shared/ui'
import { request, Failure } from '@/shared/api'
import { useWork } from '@/work/Session'
import { categories, types, validateContent, modelFields, qualityRows } from '../typed'
import { apiOperations } from '../typed/formats'
import { Back, WithSnapshot, Differences } from './Views'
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
  type Snapshot,
  type Form,
  type Receipt,
  type Dependency,
  type Catalog,
} from './service'
import './library.css'

export function CreatePage() {
  const state = useLibraryState()
  const [group, choose] = useState(state.libraryType?.slice(0, 2) || '01')
  const [type, pick] = useState('')
  const [q, search] = useState('')
  const options = types.filter((t) =>
    q
      ? [t.name, t.id, t.description].join(' ').toLowerCase().includes(q.toLowerCase())
      : t.category === group,
  )
  if (type) return <Editor key={type} type={type} back={() => pick('')} />
  return (
    <div className="library">
      <Back />
      <PageHeader title="新建资产" subtitle="先选择资产类型。保存后仅自己可见。">
        <Search icon value={q} label="搜索类型" placeholder="搜索类型，例如规则、模型" onChange={search} />
      </PageHeader>
      <div className="lib-layout">
        <Groups
          onChange={(v) => {
            choose(v)
            search('')
          }}
          value={q ? '' : group}
        />
        <section className="lib-picker">
          <h2>
            {q ? '搜索结果' : categories.find((c) => c.id === group)?.name}{' '}
            <small>{options.length} 种类型</small>
          </h2>
          {options.map((t) => (
            <button type="button" key={t.id} onClick={() => pick(t.id)}>
              <small>{t.id}</small>
              <div>
                <strong>{t.name}</strong>
                <p>{t.description}</p>
                <small>示例　{t.example}</small>
              </div>
              <ArrowRight size={16} />
            </button>
          ))}
          {!options.length && <p>未找到匹配的类型，请换个关键词。</p>}
        </section>
      </div>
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
    <details className="panel lib-links">
      <summary>
        <GitBranch size={16} />
        引用其他资产的固定版本　{links.length}
      </summary>
      <div className="content">
        {links.map((row, i) => (
          <div className="lib-tools" key={row.asset + row.purpose}>
            <strong>
              {row.name}　V{row.version}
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
        <div className="lib-tools">
          <Select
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
          <Select aria-label="引用版本" value={version} onValueChange={pick} disabled={!selected}>
            <option value="">选择正式版本</option>
            {other.data?.points
              .filter((p) => p.version)
              .map((p) => (
                <option key={p.key} value={String(p.version)}>
                  {'V' + p.version}
                </option>
              ))}
          </Select>
          <Select aria-label="用途" value={purpose} onValueChange={purposeChange}>
            {Object.entries(purposes).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="outline"
            disabled={!version || !selected || conflict}
            onClick={() => {
              change([
                ...links,
                { asset, version: Number(version), purpose, name: selected?.name, type: selected?.type },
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
        <p className="lib-note">按用途选择整份资产的正式版本。对方更新时，这里的版本会保留。</p>
      </div>
    </details>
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
}: {
  record?: RecordView
  saved?: Snapshot
  type: string
  back?: () => void
}) {
  const navigate = useNavigate()
  const state = useLibraryState()
  const ask = useConfirm()
  const { a, busy } = useWork()
  const { send, pending, lookup, retry } = useWrite()
  const [value, set] = useState<Form>(() =>
    saved ? asForm(saved) : { name: '', description: '', content: initial(type), links: [] },
  )
  const [record, setRecord] = useState(startingRecord)
  const [external, setExternal] = useState<RecordView>()
  const [seq, advance] = useState(record?.seq)
  const [reason, explainChange] = useState('')
  const [review, reviewing] = useState(false)
  const [notice, info] = useState('')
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
  const blocked = dirty || !!reason || uploading || pending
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
  const disabled = locked || uploading || pending || busy || !!loadKey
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
    if (locked || uploading) return
    const warning = check(publish)
    if (warning) return fail(warning)
    if (publish && !reason.trim()) return fail('请填写本次版本说明。')
    fail('')
    info('')
    lock(true)
    defer(publish)
    try {
      const body = {
        ...value,
        links: value.links.map(({ asset, version, purpose }) => ({ asset, version, purpose })),
        type,
        reason: publish ? reason.trim() : '',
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
          state: { libraryKey: state.libraryKey },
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
  async function takeSnapshot(point: Snapshot) {
    if (
      await ask({
        title: '载入这份内容？',
        detail: '替换编辑区内容。已保存的草稿和版本均保留，本次操作不会生成新版本。',
        action: '载入编辑区',
      })
    ) {
      set(asForm(point))
      mark(true)
      restartFiles((x) => x + 1)
      setRestore(undefined)
      load(undefined)
      info('已载入，核对后再保存。')
    }
  }
  return (
    <div className="library lib-editor">
      {record ? (
        <Link
          className="lib-back"
          to="/assets/view/$item"
          params={{ item: record.id }}
          state={{ libraryKey: state.libraryKey }}
        >
          <ArrowLeft size={15} />
          返回资产
        </Link>
      ) : (
        <button
          type="button"
          className="lib-back"
          disabled={disabled}
          onClick={async () => {
            if (!blocked || (await blockedExit())) back?.()
          }}
        >
          <ArrowLeft size={15} />
          重新选择类型
        </button>
      )}
      <PageHeader
        title={review ? '核对新版本' : record ? '编辑资产' : '新建资产'}
        subtitle={typeName(type) + '　·　' + a.displayName + '　·　仅自己可见'}
      >
        {review ? (
          <>
            <Button disabled={disabled} variant="outline" onClick={() => reviewing(false)}>
              返回编辑
            </Button>
            <Button
              loading={locked}
              disabled={disabled || (!!latest && !verified)}
              onClick={() => void commit(true)}
            >
              <Check />
              确认保存新版本
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              loading={locked}
              disabled={disabled || !!conflict}
              onClick={() => void commit(false)}
            >
              <Save />
              保存草稿
            </Button>
            <Button
              disabled={disabled || !!conflict}
              onClick={() => {
                const warning = check(true)
                if (warning) {
                  fail(warning)
                  document.querySelector('.lib-editor')?.scrollIntoView()
                  return
                }
                fail('')
                info('')
                reviewing(true)
              }}
            >
              保存新版本
            </Button>
          </>
        )}
      </PageHeader>
      {issue && (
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
      )}
      {notice && <Feedback tone="success">{notice}</Feedback>}
      {conflict && (
        <Panel title={'与已保存内容比较 · ' + date(conflict.saved)}>
          <Differences before={conflict} after={value} type={type} />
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
      {review ? (
        <div className="lib-stack">
          <Panel title={value.name}>
            <label className="lib-field">
              版本说明
              <FormInput
                autoFocus
                required
                aria-label="版本说明"
                value={reason}
                maxLength={500}
                placeholder="本次保存了哪些内容"
                onChange={(e) => explainChange(e.target.value)}
              />
            </label>
            <p className="lib-note">
              本次将保存全部 {value.content.files.length} 个文件与 {value.links.length} 项固定引用。
            </p>
          </Panel>
          {record && latest ? (
            <Panel title={'相对 V' + latest.version + ' 的变化'}>
              {verified && baseline.data ? (
                <Differences before={baseline.data} after={value} type={type} />
              ) : (
                <State error={baseline.error} retry={() => void baseline.refetch()}>
                  请先核对当前正式版本
                </State>
              )}
            </Panel>
          ) : (
            <Panel title="首版内容">
              <p>{value.description}</p>
              {value.content.files.map((f) => (
                <p key={f.path}>
                  {f.path}　{f.kind === 'binary' ? '二进制' : f.kind === 'typed' ? typeName(type) : '文本'}
                </p>
              ))}
            </Panel>
          )}
        </div>
      ) : (
        <fieldset disabled={locked || busy || pending} className="lib-stack">
          {record && loadKey && (
            <Panel title={restore ? '从历史版本起草' : '恢复草稿'}>
              <WithSnapshot record={record} point={record.points.find((p) => p.key === loadKey)}>
                {(older) => (
                  <>
                    <Differences before={value} after={older} type={type} />
                    <div className="actions">
                      <Button
                        variant="outline"
                        onClick={() => {
                          load(undefined)
                          setRestore(undefined)
                        }}
                      >
                        取消
                      </Button>
                      <Button onClick={() => void takeSnapshot(older)}>将这份内容载入编辑区</Button>
                    </div>
                  </>
                )}
              </WithSnapshot>
            </Panel>
          )}
          <div className="panel lib-meta">
            <label className="lib-field">
              资产名称
              <FormInput
                required
                aria-label="资产名称"
                maxLength={120}
                placeholder="输入资产名称"
                value={value.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label className="lib-field">
              用途说明
              <FormArea
                rows={1}
                maxLength={2000}
                aria-label="用途说明"
                value={value.description}
                onChange={(e) => update({ description: e.target.value })}
                placeholder="说明适用场景和范围（选填）"
              />
            </label>
            {record && record.points.some((p) => !p.version) && (
              <Select
                aria-label="草稿恢复点"
                value=""
                onValueChange={(key) => {
                  setRestore(undefined)
                  load(Number(key))
                }}
              >
                <option value="">恢复草稿</option>
                {record.points
                  .filter((p) => !p.version)
                  .map((p) => (
                    <option key={p.key} value={String(p.key)}>
                      {date(p.saved) + ' · 第 ' + p.key + ' 次保存'}
                    </option>
                  ))}
              </Select>
            )}
          </div>
          {modelError && <Feedback>{modelError}</Feedback>}
          {type === '02.04' &&
            value.content.files.some((f) => f.kind === 'typed') &&
            models.map((m, i) => (
              <Button type="button" key={i} variant="outline" onClick={() => void derive(m.body)}>
                从「{m.name}」生成质量标准
              </Button>
            ))}
          <FilesEditor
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
          <Relations id={record?.id} links={value.links} change={(links) => update({ links })} />
        </fieldset>
      )}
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
  const warning = alert || point.error
  return (
    <>
      {warning && (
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
      )}
      <fieldset disabled={!!warning} style={{ minWidth: 0 }}>
        <Editor type={base.type} record={base} saved={saved} />
      </fieldset>
    </>
  )
}
