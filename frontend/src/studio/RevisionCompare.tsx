import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import type { Original, Revision } from './model'
import { StructuredDiff, TypedDiff } from './typed/Diff'
import { originalChanges } from './originalChanges'

export function OriginalDifferences({ changes }: { changes: ReturnType<typeof originalChanges> }) {
  const { source, target, files, rows } = changes
  if (!changes.suggestion) return <p className="lib-note">两份内容一致，无需保存新版本。</p>
  return (
    <section className="lib-diff original-diff" aria-label="原件变化">
      {source !== target && <TypedDiff type="01.01" before={source} after={target} />}
      {rows.length > 0 && <StructuredDiff changes={rows} />}
      {files.map((file) => (
        <details key={file.path} open={files.length === 1}>
          <summary>
            {file.action} · {file.path}
          </summary>
          <TypedDiff type="01.01" before={file.before} after={file.after} />
        </details>
      ))}
    </section>
  )
}

export function RevisionCompare({
  id,
  previous,
  current,
}: {
  id: string
  previous: string
  current: Revision
}) {
  const q = useRead<Original>('assets/' + id + '/revisions/' + encodeURIComponent(previous))
  const before = q.data?.revisions.find((r) => r.revision === previous)
  if (q.error || !before || q.data?.id !== id)
    return (
      <State error={q.error} retry={q.error ? () => void q.refetch() : undefined}>
        正在读取封存原文…
      </State>
    )
  return (
    <section className="revision-comparison" aria-label="修订对照">
      <OriginalDifferences changes={originalChanges(q.data.category, before, current)} />
    </section>
  )
}
