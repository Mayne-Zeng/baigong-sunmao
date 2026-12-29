import { ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import { calendarDays, clock, createdDay, dateOf, localDay, memoTitle, monthStart } from './memoDates'
import type { Note } from './types'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']

export function MemoCalendar({ day, today, notes, active, all, changeDay, choose, toggle, busy }: {
  day: string
  today: string
  notes: Note[]
  active?: string
  all: boolean
  changeDay: (key: string) => void
  choose: (note: Note) => void
  toggle: () => void
  busy: boolean
}) {
  const shown = day || today
  const month = dateOf(shown)
  const counts = new Map<string, number>()
  for (const note of notes) {
    const key = createdDay(note)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  function step(offset: number) {
    const first = localDay(monthStart(shown, offset))
    const latest = notes.find((item) => createdDay(item).startsWith(first.slice(0, 7)))
    changeDay(latest ? createdDay(latest) : first)
  }
  const list = all ? notes : notes.filter((n) => createdDay(n) === day)
  return (
    <aside className="memo-calendar" aria-label="备忘日历">
      <div className="memo-month">
        <h2 aria-live="polite">{month.getFullYear()} 年 {month.getMonth() + 1} 月</h2>
        <div data-fn>
          <button className="tool" aria-label="上个月" disabled={busy} onClick={() => step(-1)}><ChevronLeft /></button>
          <button className="memo-today" disabled={busy} onClick={() => changeDay(today)}>今天</button>
          <button className="tool" aria-label="下个月" disabled={busy} onClick={() => step(1)}><ChevronRight /></button>
        </div>
      </div>
      <div className="memo-days" role="group" aria-label="按创建日期查看">
        {weekdays.map((label) => <small key={label}>{label}</small>)}
        {calendarDays(shown).map((key) => {
          const count = counts.get(key) ?? 0
          return (
            <button key={key} aria-label={key + '，' + count + ' 条备忘'} aria-pressed={key === day}
              aria-current={key === today ? 'date' : undefined} disabled={busy}
              data-outside={key.slice(0, 7) !== shown.slice(0, 7) || undefined}
              onClick={() => changeDay(key)}>
              {Number(key.slice(8))}
              {count > 0 && <i aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="memo-list-heading">
        <h3>{all ? '全部备忘' : day ? (month.getMonth() + 1) + ' 月 ' + month.getDate() + ' 日' : '日期未知'}
          <span className="count">{list.length}</span>
        </h3>
        <button type="button" className="link" onClick={toggle}>{all ? '查看当天' : '查看全部'}</button>
      </div>
      <div className="memo-list">
        {list.length ? list.map((item) => {
          const date = createdDay(item)
          return (
            <button type="button" key={item.id} aria-pressed={active === item.id} disabled={busy}
              onClick={() => choose(item)}>
              <FileText size={15} />
              <span>{memoTitle(item.statement)}</span>
              <time dateTime={item.createdAt}>{all && date ? date.slice(5).replace('-', '/') + ' ' : ''}{clock(item.createdAt)}</time>
            </button>
          )
        }) : <p className="memo-muted">{all ? '暂无备忘' : '当天没有记录'}</p>}
      </div>
    </aside>
  )
}
