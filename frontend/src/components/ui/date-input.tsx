import { useFieldIssue, FieldHint } from './form'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import * as Popover from '@radix-ui/react-popover'

type Props = {
  label: string
  type: 'month' | 'date'
  id?: string
  name?: string
  required?: boolean
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
}
const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (date: Date, month: boolean) =>
  date.getFullYear() + '-' + pad(date.getMonth() + 1) + (month ? '' : '-' + pad(date.getDate()))

export function dateFromInput(text: string, month: boolean) {
  if (!(month ? /^[1-9]\d{3}-\d{2}$/ : /^[1-9]\d{3}-\d{2}-\d{2}$/).test(text)) return
  const [y, m, d = 1] = text.split('-').map(Number)
  const date = new Date(y!, m! - 1, d)
  if (stamp(date, month) === text) return date
}
function moved(date: Date, delta: number) {
  const next = new Date(date.getFullYear(), date.getMonth() + delta, 1)
  next.setDate(Math.min(date.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()))
  return next
}
export function DateInput({ label, type, id, name, required, value, defaultValue, onValueChange }: Props) {
  const month = type === 'month'
  const format = month ? 'YYYY-MM' : 'YYYY-MM-DD'
  const input = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [open, toggle] = useState(false)
  const [cursor, move] = useState(new Date())
  const [text, display] = useState(value ?? defaultValue ?? '')
  const { issue, check, edit } = useFieldIssue()
  const hintId = useId()
  const [blurred, mark] = useState(false)
  const message = '请输入有效' + (month ? '月份' : '日期') + '（' + format + '）'
  const bad = !!text && !dateFromInput(text, month)
  const problem = bad && (issue || blurred) ? { message } : issue
  const focusNext = useRef(false)
  const last = useRef(value)
  useEffect(() => {
    if (value !== undefined && value !== last.current) {
      display(value)
      last.current = value
      input.current?.setCustomValidity('')
      mark(false)
    }
  }, [value])
  useEffect(() => {
    const form = input.current?.form
    const reset = () => {
      display(value ?? defaultValue ?? '')
      input.current?.setCustomValidity('')
      mark(false)
    }
    form?.addEventListener('reset', reset)
    return () => form?.removeEventListener('reset', reset)
  }, [defaultValue, value])
  const previous = useRef(text)
  useLayoutEffect(() => {
    if (!input.current) return
    input.current.setCustomValidity(bad ? message : '')
    if (previous.current === text) return
    previous.current = text
    edit?.(input.current)
  }, [text, edit, bad, message])
  function change(next: string) {
    const bad = !!next && !dateFromInput(next, month)
    input.current?.setCustomValidity(bad ? message : '')
    display(next)
    mark(false)
    last.current = bad ? '' : next
    onValueChange?.(last.current)
  }
  function show(visible: boolean) {
    if (visible) move(dateFromInput(text, month) ?? new Date())
    toggle(visible)
  }
  function select(next: string) {
    change(next)
    toggle(false)
  }
  const y = cursor.getFullYear(),
    m = cursor.getMonth()
  const today = stamp(new Date(), month)
  const cells = Array.from(
    { length: month ? 12 : new Date(y, m + 1, 0).getDate() },
    (_, i) => new Date(y, month ? i : m, month ? 1 : i + 1),
  )
  const position = month ? m : cursor.getDate() - 1
  const offset = month ? 0 : (cells[0]!.getDay() + 6) % 7
  useEffect(() => {
    if (focusNext.current) grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus()
    focusNext.current = false
  }, [cursor])
  function keys(e: KeyboardEvent) {
    const columns = month ? 3 : 7
    const delta = (
      { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns } as Record<string, number>
    )[e.key]
    let next: Date | undefined
    if (delta) next = month ? moved(cursor, delta) : new Date(y, m, cursor.getDate() + delta)
    if (e.key === 'Home') next = cells[0]
    if (e.key === 'End') next = cells.at(-1)
    if (e.key === 'PageUp' || e.key === 'PageDown')
      next = moved(cursor, (e.key === 'PageUp' ? -1 : 1) * (month || e.shiftKey ? 12 : 1))
    if (next) {
      e.preventDefault()
      focusNext.current = true
      move(next)
    }
  }
  return (
    <Popover.Root open={open} onOpenChange={show}>
      <Popover.Anchor asChild>
        <div className="date-control">
          <input
            ref={input}
            type="text"
            autoComplete="off"
            id={id}
            aria-label={label}
            name={name}
            value={text}
            required={required}
            placeholder={problem?.inside ? problem.message : format}
            onChange={(ev) => change(ev.target.value)}
            onBlur={edit ? undefined : () => mark(bad)}
            {...check}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? hintId : undefined}
            onKeyDown={(ev) => {
              if (ev.key === 'ArrowDown') {
                ev.preventDefault()
                show(true)
              }
            }}
          />
          <Popover.Trigger className="calendar-trigger" aria-label={month ? '打开月份选择器' : '打开日期选择器'}>
            <CalendarDays size={16} />
          </Popover.Trigger>
        </div>
      </Popover.Anchor>
      {problem && <FieldHint issue={problem} id={hintId} />}
      <Popover.Portal>
        <Popover.Content
          className="calendar-menu"
          aria-label={month ? '选择月份' : '选择日期'}
          align="start"
          sideOffset={5}
          collisionPadding={10}
          onOpenAutoFocus={(ev) => {
            ev.preventDefault()
            grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus()
          }}
        >
          <div className="calendar-head">
            <button
              type="button"
              aria-label={month ? '上一年' : '上一月'}
              onClick={() => move(moved(cursor, month ? -12 : -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <strong aria-live="polite">
              {y} 年{month ? '' : ' ' + (m + 1) + ' 月'}
            </strong>
            <button
              type="button"
              aria-label={month ? '下一年' : '下一月'}
              onClick={() => move(moved(cursor, month ? 12 : 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className={month ? 'calendar-grid month-grid' : 'calendar-grid'} ref={grid} onKeyDown={keys}>
            {!month && Array.from('一二三四五六日').map((s) => <span key={s}>{s}</span>)}
            {cells.map((date, i) => {
              const key = stamp(date, month)
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={key}
                  tabIndex={i === position ? 0 : -1}
                  aria-current={key === today ? 'date' : undefined}
                  aria-pressed={text === key}
                  style={i === 0 ? { gridColumnStart: 1 + offset } : undefined}
                  onClick={() => select(key)}
                >
                  {month ? i + 1 + ' 月' : i + 1}
                </button>
              )
            })}
          </div>
          <div className="calendar-actions">
            <button type="button" onClick={() => select('')}>
              清除
            </button>
            <button type="button" onClick={() => select(today)}>
              {month ? '本月' : '今天'}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
