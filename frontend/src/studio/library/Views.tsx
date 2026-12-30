import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Download, File, Files, History, Pencil } from 'lucide-react'
import { State, PageHeader, Panel } from '@/shared/ui'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { TypedReader, TypedDiff } from '../typed'
import {
  date,
  typeName,
  bytes,
  getSource,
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
  const { libraryKey } = useLibraryState()
  return (
    <Link
      className="lib-back"
      to="/assets"
      state={{ restoreView: libraryKey ? { key: libraryKey, path: '/assets' } : undefined }}
    >
      <ArrowLeft size={15} />
      资产中心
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
          busy(true)
          fail('')
          try {
            const info = await getSource(source.id)
            download(info.path, bytes(info.content))
          } catch (e) {
            fail(explain(e))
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

function summary(x: Form) {
  return [
    x.name,
    x.description,
    x.content.entry,
    ...x.links.map((l) => l.asset + ' · V' + l.version + ' · ' + l.purpose),
    ...x.content.imports.map((i) => i.mapping + ' · ' + i.source),
  ]
}
export function Differences({ before, after, type }: { before: Form; after: Form; type: string }) {
  const paths = [...new Set([...before.content.files, ...after.content.files].map((x) => x.path))]
  const left = summary(before),
    right = summary(after)
  const changed = paths.filter(
    (path) =>
      JSON.stringify(before.content.files.find((f) => f.path === path)) !==
      JSON.stringify(after.content.files.find((f) => f.path === path)),
  )
  return (
    <div className="lib-diff">
      {JSON.stringify(left) !== JSON.stringify(right) && (
        <TypedDiff type="01.01" before={left.join('\n')} after={right.join('\n')} />
      )}
      {changed.length === 0 && <p className="lib-note">正文和文件没有变化。</p>}
      {changed.map((path) => {
        const from = before.content.files.find((f) => f.path === path)
        const to = after.content.files.find((f) => f.path === path)
        return (
          <section key={path}>
            <h3>
              {!from ? '新增' : !to ? '删除' : '修改'} · {path}
            </h3>
            {from?.kind === 'binary' || to?.kind === 'binary' ? (
              <p>
                原件记录　{from?.source || '无'} → {to?.source || '无'}
              </p>
            ) : (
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

const purposes = { runtime: '运行必需', verification: '验证必需', history: '说明引用' }
export function Evidence({ point, record }: { point: Snapshot; record: RecordView }) {
  const { send, pending } = useWrite()
  const [confirmed, mark] = useState(point.replicated)
  const [issue, fail] = useState(''),
    [working, busy] = useState(false)
  return (
    <div className="lib-evidence">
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
                {x.name}　V{x.version}
              </Link>
            </div>
          ))}
        </section>
      )}
      {!!point.sources.length && (
        <section>
          <h3>原始资料 · {point.sources.length}</h3>
          {point.sources.map((x) => (
            <div key={x.id} className="lib-source">
              <Files size={17} />
              <div>
                <strong>{x.path}</strong>
                <small>
                  {x.origin} · {date(x.received)} · {size(x.size)}
                </small>
                {point.content.imports
                  .filter((i) => i.source === x.id)
                  .map((i, k) => (
                    <p key={k}>{i.mapping}</p>
                  ))}
                <details>
                  <summary>文件摘要</summary>
                  <code>SHA-256　{x.sha}</code>
                </details>
              </div>
              <SourceDownload source={x} />
            </div>
          ))}
        </section>
      )}
      <details>
        <summary>版本信息与存储</summary>
        <p>
          由 {point.author} 于 {date(point.saved)} 保存。{point.reason}
        </p>
        <small>内容摘要　{point.digest}</small>
        {point.version && record.replica && (
          <div className="lib-tools">
            <span>{confirmed ? '已建立本地副本' : '当前版本保存在主卷'}</span>
            <Button
              size="compact"
              variant="outline"
              loading={working}
              onClick={async () => {
                fail('')
                busy(true)
                try {
                  await send(
                    'copyPersonal',
                    'library/' + point.id + '/copies',
                    { key: String(point.key) },
                    point.id,
                  )
                  mark(true)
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
        )}
        {issue && <Feedback>{issue}</Feedback>}
      </details>
    </div>
  )
}

export function WithRecord({ id, children }: { id: string; children: (x: RecordView) => ReactNode }) {
  const { data, error, refetch, isFetchedAfterMount } = useLibrary<RecordView>('/' + id)
  if (error || !data || !isFetchedAfterMount)
    return (
      <>
        <Back />
        <State error={error} retry={() => void refetch()} />
      </>
    )
  if (data.id !== id || !data.points.length) return <Feedback>无法核对这份资产，请返回目录。</Feedback>
  return <>{children(data)}</>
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
  if (data.key !== point.key || data.id !== record.id || data.digest !== point.digest)
    return <Feedback>所选版本有变，请重新读取。</Feedback>
  return <>{children(data)}</>
}
export function ReadPage({ id, version }: { id: string; version?: string }) {
  const { libraryKey } = useLibraryState()
  return (
    <div className="library">
      <WithRecord id={id}>
        {(record) => {
          const latest = record.points.find((p) => p.version)
          const point = version
            ? record.points.find((p) => String(p.version) === version && p.version)
            : (latest ?? record.points[0])
          return (
            <>
              <Back />
              <WithSnapshot record={record} point={point}>
                {(x) => (
                  <>
                    <PageHeader
                      title={x.name}
                      subtitle={[
                        typeName(record.type),
                        x.version ? 'V' + x.version : '草稿',
                        x.author,
                        date(x.saved),
                      ].join('　·　')}
                    >
                      <Button asChild variant="outline">
                        <Link to="/assets/history/$item" params={{ item: id }} state={{ libraryKey }}>
                          <History />
                          版本历史
                        </Link>
                      </Button>
                      {!version && (
                        <Button asChild>
                          <Link to="/assets/edit/$item" params={{ item: id }} state={{ libraryKey }}>
                            <Pencil />
                            {record.points[0]?.version ? '编辑' : '继续编辑草稿'}
                          </Link>
                        </Button>
                      )}
                    </PageHeader>
                    {!version && latest && record.points[0]?.version === null && (
                      <Feedback tone="info">当前显示 V{latest.version}，另有一份未定版的草稿。</Feedback>
                    )}
                    <article className="panel lib-reading">
                      {x.description && <p className="lib-description">{x.description}</p>}
                      <SnapshotBody key={x.key} type={record.type} point={x} />
                      <Evidence key={'e' + x.key} point={x} record={record} />
                    </article>
                  </>
                )}
              </WithSnapshot>
            </>
          )
        }}
      </WithRecord>
    </div>
  )
}

function Timeline({ record }: { record: RecordView }) {
  const { libraryKey } = useLibraryState()
  const versions = record.points.filter((p) => p.version)
  const [key, select] = useState(versions[0]?.key)
  const [base, change] = useState(versions[1]?.key)
  const point = versions.find((p) => p.key === key)
  const compare = versions.find((p) => p.key === base)
  return (
    <>
      <Link className="lib-back" to="/assets/view/$item" params={{ item: record.id }} state={{ libraryKey }}>
        <ArrowLeft size={15} />
        返回资产
      </Link>
      <PageHeader
        title="版本历史"
        subtitle={record.points[0]!.name + '　·　' + versions.length + ' 个正式版本'}
      />
      {!point ? (
        <State>当前只有草稿。保存新版本后会在这里显示。</State>
      ) : (
        <div className="lib-history">
          <nav className="panel lib-timeline" aria-label="版本时间轴">
            {versions.map((p, i) => (
              <button
                type="button"
                key={p.key}
                aria-pressed={key === p.key}
                onClick={() => {
                  select(p.key)
                  if (base === p.key) change(key)
                }}
              >
                <b>
                  V{p.version} {i === 0 && <small>当前版本</small>}
                </b>
                <span>{p.reason}</span>
                <small>
                  {p.author} · {date(p.saved)}
                </small>
              </button>
            ))}
          </nav>
          <div>
            <Panel
              title={'V' + point.version}
              action={
                <div className="actions">
                  <Select
                    aria-label="对比基准"
                    value={String(base ?? '')}
                    onValueChange={(v) => change(v ? Number(v) : undefined)}
                  >
                    <option value="">阅读此版</option>
                    {versions
                      .filter((p) => p.key !== key)
                      .map((p) => (
                        <option key={p.key} value={String(p.key)}>
                          与 V{p.version} 比较
                        </option>
                      ))}
                  </Select>
                  <Button asChild variant="outline" size="compact">
                    <Link
                      to="/assets/edit/$item"
                      params={{ item: record.id }}
                      state={{ libraryKey, libraryRestore: point.key }}
                    >
                      从此版起草
                    </Link>
                  </Button>
                </div>
              }
            >
              <WithSnapshot record={record} point={point}>
                {(current) => (
                  <>
                    {compare ? (
                      <WithSnapshot record={record} point={compare}>
                        {(from) => (
                          <>
                            <h3>
                              V{compare.version} → V{point.version}
                            </h3>
                            <Differences
                              key={from.key + '-' + current.key}
                              before={from}
                              after={current}
                              type={record.type}
                            />
                          </>
                        )}
                      </WithSnapshot>
                    ) : (
                      <SnapshotBody key={current.key} point={current} type={record.type} />
                    )}
                    <Evidence key={'e' + current.key} point={current} record={record} />
                  </>
                )}
              </WithSnapshot>
            </Panel>
          </div>
        </div>
      )}
    </>
  )
}
export function HistoryPage({ id }: { id: string }) {
  return (
    <div className="library">
      <WithRecord id={id}>{(x) => <Timeline record={x} />}</WithRecord>
    </div>
  )
}
