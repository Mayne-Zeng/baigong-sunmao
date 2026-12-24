import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import type { Edition } from './model'
export function CodeView({ edition }: { edition: Edition }) {
  const { data, error, refetch } = useRead<{
    id: string
    entries: { repositoryRef: string; commitRef: string; path: string; content: string }[]
  }>('code/' + edition.id)
  if (error || !data || data.id !== edition.id) return <State error={error} retry={() => void refetch()} />
  if (!edition.code.length) return <State>本版尚未固定代码提交。</State>
  return (
    <>
      {edition.code.map((pin) => {
        const files = data.entries.filter(
          (x) => x.repositoryRef === pin.repositoryRef && x.commitRef === pin.commitRef,
        )
        return (
          <details key={pin.repositoryRef + '@' + pin.commitRef + '-' + pin.module}>
            <summary>
              {pin.label} · {pin.module} · {pin.commitRef}
            </summary>
            {files.length ? (
              files.map((item) => (
                <div key={item.path}>
                  <p>{item.path}　只读 · 合成代码</p>
                  <pre>{item.content}</pre>
                </div>
              ))
            ) : (
              <State>当前固定点不可读</State>
            )}
          </details>
        )
      })}
    </>
  )
}
