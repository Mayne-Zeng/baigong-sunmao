import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Select } from './select'

export type PageChoice = { page: number; all: boolean }
export const firstPage: PageChoice = { page: 0, all: false }

export function paginate<T>(items: T[], { page, all }: PageChoice, size = 7) {
  const pages = Math.ceil(items.length / size)
  const current = Math.min(page, Math.max(0, pages - 1))
  const start = all ? 0 : current * size
  const rows = all ? items : items.slice(start, start + size)
  return { rows, info: { page: current, pages, all, start, end: start + rows.length, total: items.length } }
}
export function Pagination({
  info,
  change,
}: {
  info: ReturnType<typeof paginate>['info']
  change: (next: PageChoice) => void
}) {
  const { page, pages, all, start, end, total } = info
  function turn(index: number) {
    change({ all: false, page: index })
  }
  return (
    <div className="pagination">
      <span aria-live="polite">
        {start + 1} – {end} / {total} 项
      </span>
      {pages > 1 && (
        <div className="actions ml-auto">
          {!all && (
            <>
              <button
                type="button"
                className="tool"
                aria-label="上一页"
                disabled={!page}
                onClick={() => turn(page - 1)}
              >
                <ChevronLeft />
              </button>
              <Select aria-label="选择页码" value={page} onValueChange={(next) => turn(Number(next))}>
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1} / {pages}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                className="tool"
                disabled={page >= pages - 1}
                aria-label="下一页"
                onClick={() => turn(page + 1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
          <button type="button" className="link" onClick={() => change({ page, all: !all })}>
            {all ? '分页查看' : '展开全部'}
          </button>
        </div>
      )}
    </div>
  )
}
