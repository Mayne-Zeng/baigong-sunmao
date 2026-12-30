import { useState, useEffect, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  Download,
  File,
  Files,
  History,
  Pencil,
  BookOpen,
  FileText,
  LockKeyhole,
} from 'lucide-react'
import { State } from '@/shared/ui'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { ObjectBar } from '@/components/ui/workspace'
import { SourceDetails } from './SourceDetails'
import { TaskDialog } from '@/components/ui/workspace'
import { entryImpact } from './impact'
import { AssetTabs, Versions, VersionFacts, labelOf } from './Versions'
import { TypedReader, TypedDiff } from '../typed'
import {
  date,
  typeName,
  bytes,
  getSource,
  useSourceAccess,
  download,
  size,
  useLibrary,
  useLibraryState,
  explain,
  useWrite,
  type Snapshot,
  type RecordView,
  type Entry,
  type Form,
  type Point,
  type Original,
} from './service'
import { Attachment } from './Attachment'
import './library.css'

export function Back() {
  const { libraryKey, libraryPath = '/assets', librarySource } = useLibraryState()
  return (
    <Link
      className="lib-back"
      to={libraryPath}
      state={{ restoreView: libraryKey ? { key: libraryKey, path: libraryPath } : undefined }}
    >
      <ArrowLeft size={15} />
      {librarySource ? '返回原始资料' : '返回资产目录'}
    </Link>
  )
}

export function FileList({
  files,
  selected,
  onSelect,
  entry,
}: {
  files: Entry[]
  selected: string
  onSelect: (name: string) => void
  entry: string
}) {
  return (
    <nav className="lib-tree" aria-label="文件目录">
      <strong>文件目录 · {files.length}</strong>
      {files.map((f) => (
        <button
          type="button"
          aria-pressed={selected === f.path}
          onClick={() => onSelect(f.path)}
          key={f.path}
        >
          <File size={14} />
          <span>{f.path}</span>
          {entry === f.path && <small>入口</small>}
        </button>
      ))}
    </nav>
  )
}

export function SourceDownload({ source, label = '下载原件' }: { source: Original; label?: string }) {
  const access = useSourceAccess()
  const [pending, busy] = useState(false)
  const [issue, fail] = useState('')
  return (
    <div className="lib-download">
      <Button
        type="button"
        variant="outline"
        size="compact"
        loading={pending}
        onClick={async () => {
          const signal = access.current?.signal
          if (!signal) return
          busy(true)
          fail('')
          try {
            const info = await getSource(source.id, signal)
            if (!signal.aborted) download(info.path, bytes(info.content))
          } catch (e) {
            if (!signal.aborted) fail(explain(e))
          } finally {
            busy(false)
          }
        }}
      >
        <Download />
        {label}
      </Button>
      {issue && <Feedback>{issue}</Feedback>}
    </div>
  )
}

function Preview({ file, type, source }: { file: Entry; type: string; source?: Original }) {
  if (file.kind === 'typed') return <TypedReader type={type} value={file.body} />
  if (file.kind === 'binary')
    return (
      <div className="lib-empty">
        <Files />
        <h2>{file.path}</h2>
        <p>二进制文件仅可上传替换。{file.member ? '请下载原始压缩包查阅。' : '请下载后使用本地应用查看。'}</p>
        {source && (
          <>
            <Attachment key={source.id + file.path} file={file} source={source} />
            <SourceDownload source={source} />
          </>
        )}
      </div>
    )
  if (
    (type === '03.02' && /\.(mmd|mermaid)$/i.test(file.path)) ||
    (type === '03.05' && /\.(yaml|json|yml)$/i.test(file.path)) ||
    (type === '05.03' && file.path.split('/').at(-1) === 'SKILL.md')
  )
    return <TypedReader type={type} value={file.body} />
  if (/\.(md|markdown)$/i.test(file.path)) return <TypedReader type="01.01" value={file.body} />
  return (
    <div>
      <strong>{file.path}</strong>
      <pre className="lib-pre">{file.body}</pre>
    </div>
  )
}

export function SnapshotBody({ point, type }: { point: Snapshot; type: string }) {
  const [path, open] = useState(point.content.entry)
  const file = point.content.files.find((f) => f.path === path) ?? point.content.files[0]!
  const multi = point.content.files.length > 1
  return (
    <div className={multi ? 'lib-with-tree' : ''}>
      {multi && (
        <FileList
          selected={file.path}
          files={point.content.files}
          onSelect={open}
          entry={point.content.entry}
        />
      )}
      <div className="lib-article">
        <Preview file={file} type={type} source={point.sources.find((s) => s.id === file.source)} />
      </div>
    </div>
  )
}

const purposes = { runtime: '运行必需', verification: '验证必需', history: '说明引用' }
function names(x: Form) {
  return x.links
    .map(
      (l) =>
        (l.name ?? '引用资产') + ' · ' + labelOf(l) + ' · ' + purposes[l.purpose as keyof typeof purposes],
    )
    .sort()
    .join('、')
}
function identity(x: Form) {
  return x.links
    .map((l) => [l.asset, l.version, l.purpose].join('/'))
    .sort()
    .join(',')
}
function sourceName(x: Form & { sources?: Original[] }, key: string, fallback: string) {
  const source = x.sources?.find((s) => s.id === key)
  return source
    ? source.path +
        ' · ' +
        size(source.size) +
        ' · ' +
        new Date(source.received).toLocaleString('zh-CN', {
          hour12: false,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          fractionalSecondDigits: 3,
        }) +
        ' · ' +
        (source.uploader || '未记录')
    : fallback
}
export function Differences({ before, after, type }: { before: Form; after: Form; type: string }) {
  const paths = [...new Set([...before.content.files, ...after.content.files].map((x) => x.path))]
  const changed = paths.filter((name) => {
    const a = before.content.files.find((x) => x.path === name),
      b = after.content.files.find((x) => x.path === name)
    return !a || !b || !!entryImpact(type, a, b)
  })
  const entries = [
    ['资产名称', before.name, after.name],
    ['用途说明', before.description, after.description],
    ['默认入口', before.content.entry, after.content.entry],
  ].filter(([, a, b]) => a !== b)
  if (identity(before) !== identity(after)) entries.push(['固定引用', names(before), names(after)])
  if (JSON.stringify(before.content.imports) !== JSON.stringify(after.content.imports)) {
    const describe = (x: Form) =>
      x.content.imports.map((i) => sourceName(x, i.source, '新导入') + ' · ' + i.mapping).join('、')
    entries.push(['导入来源', describe(before), describe(after)])
  }
  const single = paths.length === 1
  return (
    <div className="lib-diff">
      {entries.length > 0 && (
        <div className="lib-change-list">
          {entries.map(([label, a, b]) => (
            <div key={label}>
              <strong>{label}</strong>
              <del>{a || '未填写'}</del>
              <ins>{b || '未填写'}</ins>
            </div>
          ))}
        </div>
      )}
      {changed.length === 0 && !entries.length && <p className="lib-note">两份内容一致，没有差异。</p>}
      {changed.map((path) => {
        const from = before.content.files.find((f) => f.path === path),
          to = after.content.files.find((f) => f.path === path)
        const earlier = (before as Snapshot).sources?.find((s) => s.id === from?.source)
        const later = (after as Snapshot).sources?.find((s) => s.id === to?.source)
        const binary = from?.kind === 'binary' || to?.kind === 'binary'
        return (
          <section key={path}>
            {!(single && to?.kind === 'typed' && from?.kind === 'typed') && (
              <h3>
                {!from ? '新增' : !to ? '移除' : '修改'} · {path}
              </h3>
            )}
            {binary || from?.source !== to?.source ? (
              <div className="lib-change-list">
                <div>
                  <strong>
                    {from && to ? '替换文件' : '来源文件'}
                    {earlier && later && (
                      <small>{earlier.sha === later.sha ? ' · 原件内容相同' : ' · 原件内容不同'}</small>
                    )}
                  </strong>
                  <del>{from?.source ? sourceName(before, from.source, '原文件') : '无'}</del>
                  <ins>{to?.source ? sourceName(after, to.source, '本次上传的文件') : '无'}</ins>
                </div>
              </div>
            ) : null}
            {!binary && (
              <TypedDiff
                type={
                  (from?.kind === 'typed' && (!to || to.kind === 'typed')) || (!from && to?.kind === 'typed')
                    ? type
                    : '01.01'
                }
                before={from?.body ?? ''}
                after={to?.body ?? ''}
              />
            )}
          </section>
        )
      })}
    </div>
  )
}

function CopyDialog({ point }: { point: Snapshot }) {
  const [open, toggle] = useState(false)
  const { send, pending } = useWrite()
  const [confirmed, mark] = useState(point.replicated)
  const [verified, verify] = useState(false)
  useEffect(() => {
    if (!verified) return
    const hide = window.setTimeout(() => verify(false), 5000)
    return () => window.clearTimeout(hide)
  }, [verified])
  const [issue, fail] = useState(''),
    [working, busy] = useState(false)
  return (
    <>
      <Button type="button" variant="subtle" size="compact" onClick={() => toggle(true)}>
        副本管理
      </Button>
      {open && (
        <TaskDialog
          busy={working || pending}
          onClose={() => toggle(false)}
          title="副本管理"
          description={point.name + ' · ' + labelOf(point)}
        >
          <div className="library lib-stack">
            <div className="lib-tools">
              <span>{confirmed ? '本版已有可核对的副本。' : '为本版内容及原始文件建立一份只读副本。'}</span>
              <Button
                size="compact"
                variant="outline"
                loading={working}
                onClick={async () => {
                  fail('')
                  verify(false)
                  busy(true)
                  try {
                    await send(
                      'copyPersonal',
                      'library/' + point.id + '/copies',
                      { key: String(point.key) },
                      point.id,
                    )
                    mark(true)
                    verify(true)
                  } catch (e) {
                    fail(explain(e))
                  } finally {
                    busy(false)
                  }
                }}
              >
                {pending ? '按原请求重试' : confirmed ? '重新核对副本' : '建立本地副本'}
              </Button>
            </div>
            {verified && !issue && <Feedback tone="success">副本已核对，文件与本版一致。</Feedback>}
            {issue && <Feedback>{issue}</Feedback>}
          </div>
        </TaskDialog>
      )}
    </>
  )
}
export function Evidence({ point }: { point: Snapshot }) {
  return (
    <div className="lib-evidence">
      <VersionFacts
        label={point.version ? labelOf(point) : '草稿'}
        author={point.author}
        reason={point.reason}
        saved={point.saved}
        files={point.content.files.length}
        links={point.links.length}
      />
      {point.links.length > 0 && (
        <section>
          <h3>固定引用</h3>
          {point.links.map((x) => (
            <div key={x.asset + x.purpose}>
              {purposes[x.purpose as keyof typeof purposes]} ·{' '}
              <Link
                className="link"
                to="/assets/view/$item/version/$version"
                params={{ item: x.asset, version: String(x.version) }}
              >
                {x.name}　{labelOf(x)}
              </Link>
            </div>
          ))}
        </section>
      )}

      {!!point.sources.length && (
        <section>
          <h3>原始资料 · {point.sources.length}</h3>
          {point.sources.map((x) => (
            <div key={x.id} className="source-row">
              <FileText size={18} />
              <div>
                <SourceDetails
                  source={x}
                  mappings={point.content.imports
                    .filter((item) => item.source === x.id)
                    .map((item) => item.mapping)}
                />
                <small>
                  {x.uploader || '未记录'} · {date(x.received)} · {size(x.size)}
                </small>
              </div>
              <SourceDownload source={x} />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
export function WithRecord({
  id,
  children,
}: {
  id: string
  children: (x: RecordView, retry: () => void) => ReactNode
}) {
  const { data, error, refetch, isFetchedAfterMount } = useLibrary<RecordView>('/' + id)
  if (error || !data || !isFetchedAfterMount)
    return (
      <>
        <Back />
        <State error={error} retry={() => void refetch()} />
      </>
    )
  if (data.id !== id || !data.points.length)
    return (
      <>
        <Back />
        <Feedback
          actions={
            <button type="button" onClick={() => void refetch()}>
              重新核对
            </button>
          }
        >
          无法核对这份资产，请重新读取或返回目录。
        </Feedback>
      </>
    )
  return <>{children(data, () => void refetch())}</>
}
export function WithSnapshot({
  record,
  point,
  children,
}: {
  record: RecordView
  point?: Point
  children: (x: Snapshot) => ReactNode
}) {
  const { data, error, refetch } = useLibrary<Snapshot>('/' + record.id + '/points/' + point?.key, !!point)
  if (!point) return <Feedback>指定的版本不存在，请检查地址。</Feedback>
  if (error || !data) return <State error={error} retry={() => void refetch()} />
  if (
    data.key !== point.key ||
    data.id !== record.id ||
    data.digest !== point.digest ||
    data.version !== point.version
  )
    return (
      <Feedback
        actions={
          <button type="button" onClick={() => void refetch()}>
            重试
          </button>
        }
      >
        所选版本有变，请重新读取。
      </Feedback>
    )
  return <>{children(data)}</>
}
// A delayed receipt can refer to an older release. Replace the default URL
// once, keeping directory context and letting the fixed reader recheck access.
function SavedVersion({ id, version }: { id: string; version: number }) {
  const navigate = useNavigate()
  const { libraryKey, libraryPath, libraryPublished } = useLibraryState()
  useEffect(() => {
    void navigate({
      to: '/assets/view/$item/version/$version',
      params: { item: id, version: String(version) },
      state: { libraryKey, libraryPath, libraryPublished },
      replace: true,
    })
  }, [id, version, navigate, libraryKey, libraryPath, libraryPublished])
  return <State>正在读取已保存的版本…</State>
}

export function ReadPage({ id, version }: { id: string; version?: string }) {
  const { libraryKey, libraryPath, libraryPublished } = useLibraryState()
  const [details, setDetails] = useState(false)
  const origin = { libraryKey, libraryPath }
  return (
    <div className="library">
      <WithRecord id={id}>
        {(record, retry) => {
          const latest = record.points.find((p) => p.version)
          const saved = libraryPublished
          const point = saved
            ? record.points.find((p) => p.key === saved.key && p.digest === saved.digest && p.version)
            : version
              ? record.points.find((p) => p.version && String(p.version) === version)
              : (latest ?? record.points[0])
          if (saved) {
            if (
              saved.id !== id ||
              saved.account !== record.owner ||
              !point?.version ||
              (version && String(point.version) !== version)
            ) {
              return (
                <>
                  <Back />
                  <Feedback
                    actions={
                      <button type="button" onClick={retry}>
                        重新核对
                      </button>
                    }
                  >
                    已收到保存回执，暂时无法核对对应版本。
                  </Feedback>
                </>
              )
            }
            if (!version && point !== latest) return <SavedVersion id={id} version={point.version} />
          }
          return (
            <WithSnapshot record={record} point={point}>
              {(x) => (
                <>
                  <ObjectBar
                    icon={<BookOpen />}
                    title={x.name}
                    status={
                      <span className="object-state" data-tone={x.version ? 'current' : 'draft'}>
                        {x.version ? labelOf(x) : '草稿'}
                      </span>
                    }
                    meta={
                      <>
                        <span>{typeName(record.type)}</span>
                        <span>
                          {x.author} · {date(x.saved)}
                        </span>
                        <span>
                          <LockKeyhole size={13} />
                          仅自己可见
                        </span>
                      </>
                    }
                    actions={
                      <>
                        <Back />
                        <Button asChild variant="outline">
                          <Link
                            to="/assets/history/$item"
                            params={{ item: id }}
                            state={{
                              ...origin,
                              libraryCompare: x.version ?? undefined,
                              libraryReturnVersion: version,
                            }}
                          >
                            <History />
                            版本历史
                          </Link>
                        </Button>
                        {!version ? (
                          <Button asChild>
                            <Link to="/assets/edit/$item" params={{ item: id }} state={origin}>
                              <Pencil />
                              {record.points[0]?.version ? '编辑' : '继续编辑草稿'}
                            </Link>
                          </Button>
                        ) : (
                          <Button asChild>
                            <Link to="/assets/view/$item" params={{ item: id }} state={origin}>
                              查看当前版本
                            </Link>
                          </Button>
                        )}
                      </>
                    }
                  />
                  <AssetTabs
                    details={details}
                    change={setDetails}
                    actions={
                      details && x.version && record.replica ? (
                        <CopyDialog point={x} key={x.key} />
                      ) : undefined
                    }
                  />
                  {details ? (
                    <article className="panel lib-reading">
                      <Evidence point={x} key={x.key} />
                    </article>
                  ) : (
                    <>
                      {!version && latest && record.points[0]?.version === null && (
                        <Feedback tone="info">正在阅读 {labelOf(latest)}，另有一份未定版的草稿。</Feedback>
                      )}
                      {x.description && <p className="lib-description">{x.description}</p>}
                      <article className="panel lib-reading">
                        <SnapshotBody key={x.key} type={record.type} point={x} />
                      </article>
                    </>
                  )}
                </>
              )}
            </WithSnapshot>
          )
        }}
      </WithRecord>
    </div>
  )
}
function Timeline({ record }: { record: RecordView }) {
  const { libraryKey, libraryPath, libraryCompare, libraryDirect, libraryReturnVersion } = useLibraryState()
  const versions = record.points.filter((p) => p.version)
  const start = versions.find((p) => p.version === libraryCompare) ?? versions[0]
  const [target, setTarget] = useState(String(start?.version ?? ''))
  const [base, setBase] = useState(String(versions.find((p) => p !== start)?.version ?? ''))
  const current = versions.find((p) => String(p.version) === target)
  const compare = versions.find((p) => String(p.version) === base)
  const [info, show] = useState(false)
  return (
    <>
      <ObjectBar
        icon={<History />}
        title="版本历史"
        status={<span className="object-state">{versions.length} 个版本</span>}
        meta={
          <>
            <span>{record.points[0]!.name}</span>
            <span>{typeName(record.type)}</span>
          </>
        }
        actions={
          libraryDirect ? (
            <Back />
          ) : libraryReturnVersion ? (
            <Link
              className="lib-back"
              to="/assets/view/$item/version/$version"
              params={{ item: record.id, version: libraryReturnVersion }}
              state={{ libraryKey, libraryPath }}
            >
              <ArrowLeft size={15} />
              返回资产
            </Link>
          ) : (
            <Link
              className="lib-back"
              to="/assets/view/$item"
              params={{ item: record.id }}
              state={{ libraryKey, libraryPath }}
            >
              <ArrowLeft size={15} />
              返回资产
            </Link>
          )
        }
      />
      {!current ? (
        <State>当前只有草稿，保存新版本后可在这里比较。</State>
      ) : (
        <Versions
          details={info}
          active={target}
          base={base}
          items={versions.map((p) => ({ ...p, version: String(p.version) }))}
          choose={(v) => {
            setTarget(v)
            if (v === base) setBase(target)
          }}
          compare={(v) => {
            setBase(v)
            show(false)
          }}
          inspect={() => show(true)}
          actions={
            <>
              <Button asChild variant="outline" size="compact">
                <Link
                  to="/assets/edit/$item"
                  params={{ item: record.id }}
                  state={{ libraryKey, libraryPath, libraryRestore: current.key }}
                >
                  从此版起草
                </Link>
              </Button>
            </>
          }
        >
          <WithSnapshot record={record} point={current}>
            {(value) =>
              info ? (
                <Evidence key={value.key} point={value} />
              ) : compare ? (
                <WithSnapshot record={record} point={compare}>
                  {(from) => <Differences before={from} after={value} type={record.type} />}
                </WithSnapshot>
              ) : (
                <SnapshotBody key={value.key} point={value} type={record.type} />
              )
            }
          </WithSnapshot>
        </Versions>
      )}
    </>
  )
}
export function HistoryPage({ id }: { id: string }) {
  return (
    <div className="library">
      <WithRecord id={id}>{(record) => <Timeline record={record} />}</WithRecord>
    </div>
  )
}
