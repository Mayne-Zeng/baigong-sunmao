import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import type { Original, Revision } from './model'

export function RevisionCompare({ id, previous, current }: { id: string; previous: string; current: Revision }) {
  const q = useRead<Original>('assets/' + id + '/revisions/' + encodeURIComponent(previous))
  const before = q.data?.revisions.find((r) => r.revision === previous)
  if (q.error || !before || q.data?.id !== id)
    return (
      <State error={q.error} retry={q.error ? () => void q.refetch() : undefined}>
        正在读取封存原文…
      </State>
    )
  const oldFiles = new Map(before.files?.map((f) => [f.path, f.body]))
  const files = new Map(current.files?.map((f) => [f.path, f.body]))
  const paths = [...new Set([...oldFiles.keys(), ...files.keys()])].filter(
    (path) => oldFiles.get(path) !== files.get(path),
  )
  return (
    <section className="revision-comparison" aria-label="修订对照">
      <div className="line">
        <h3>原文对照</h3>
        <small>
          {before.body === current.body ? '正文一致' : '正文有变化'} · {paths.length} 个文件有变化
        </small>
      </div>
      <div className="revision-pair">
        {[before, current].map((rev) => (
          <div key={rev.revision}>
            <b>{rev.versionLabel??'v'+rev.revision}</b>
            <pre>{rev.body}</pre>
          </div>
        ))}
      </div>
      {paths.map((path) => (
        <details key={path}>
          <summary>
            {files.has(path) ? (oldFiles.has(path) ? '调整' : '新增') : '移除'}　{path}
          </summary>
          <div className="revision-pair">
            {[oldFiles, files].map((source, i) => (
              <pre key={i}>{source.get(path) ?? '此修订无该文件'}</pre>
            ))}
          </div>
        </details>
      ))}
    </section>
  )
}
