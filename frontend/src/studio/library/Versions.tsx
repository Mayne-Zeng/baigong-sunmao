import type { ReactNode } from 'react'
import { GitCompareArrows, BookOpen } from 'lucide-react'
import { WorkSplit } from '@/components/ui/workspace'
import { Select } from '@/components/ui/select'
import { date } from './service'

export type VersionRow = { version: string; reason?: string; author?: string; saved?: string }
export function Versions({
  items,
  active,
  base,
  choose,
  compare,
  actions,
  children,
  details,
}: {
  items: VersionRow[]
  active: string
  base?: string
  choose: (version: string) => void
  compare: (version: string) => void
  details?: boolean
  actions: ReactNode
  children: ReactNode
}) {
  const current = items.find((row) => row.version === active)
  const others = items.filter((row) => row.version !== active)
  return (
    <WorkSplit
      className="lib-history"
      rail={
        <nav className="lib-timeline" aria-label="版本时间轴">
          {items.map((row, i) => (
            <button
              type="button"
              key={row.version}
              aria-pressed={active === row.version}
              onClick={() => choose(row.version)}
            >
              <b>
                V{row.version} {i === 0 && <span className="object-state">当前版本</span>}
              </b>
              <span>{row.reason || '未填写说明'}</span>
              <small>
                {row.author} {row.saved && <time>{date(row.saved)}</time>}
              </small>
            </button>
          ))}
        </nav>
      }
    >
      <div className="bar">
        <h2>
          {details ? (
            <>V{active} 版本信息</>
          ) : base ? (
            <>
              <GitCompareArrows size={17} />
              <span>
                V{base} → V{active}
              </span>
            </>
          ) : (
            <>
              <BookOpen size={17} />V{active}
            </>
          )}
        </h2>
        <div className="actions" data-fn>
          {others.length > 0 && (
            <div className="lib-switch">
              <button type="button" aria-pressed={!details && !base} onClick={() => compare('')}>
                阅读此版
              </button>
              <button
                type="button"
                aria-pressed={!details && !!base}
                onClick={() => {
                  compare(base || others[0]!.version)
                }}
              >
                版本比较
              </button>
            </div>
          )}
          {base && !details && (
            <Select aria-label="对比基准" value={base} onValueChange={compare}>
              {others.map((row) => (
                <option key={row.version} value={row.version}>
                  基准 V{row.version}
                </option>
              ))}
            </Select>
          )}
          {actions}
        </div>
      </div>
      <div className="work-scroll-area" key={active + ':' + base}>
        {!base && !details && <div className="lib-history-note">{current?.reason}</div>}
        {children}
      </div>
    </WorkSplit>
  )
}
