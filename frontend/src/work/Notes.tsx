import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, CalendarDays, Check, LockKeyhole, Plus, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { useDiscard } from '@/components/ui/use-discard'
import { PageHeader } from '@/shared/ui'
import { useAction, useWork } from './Session'
import { MemoBanner } from './MemoBanner'
import { MemoCalendar } from './MemoCalendar'
import MemoEditor from './MemoEditor'
import { clock, createdDay, dateOf, localDay } from './memoDates'
import './notes.css'

function useToday() {
  const [today, set] = useState(() => localDay(new Date()))
  useEffect(() => {
    const now = new Date()
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = window.setTimeout(() => set(localDay(new Date())), midnight.getTime() - now.getTime() + 50)
    return () => window.clearTimeout(timer)
  }, [today])
  return today
}

type Selection = { mode: 'open'; id: string } | { mode: 'new' } | { mode: 'empty'; day: string }

export default function Notes() {
  const { w, a, suspended } = useWork()
  const { run, busy, pending, button, notice, clear } = useAction()
  const today = useToday()
  const notes = useMemo(() => w.notes.filter((n) => n.owner === a.id).sort((x, y) =>
    (Date.parse(y.createdAt ?? '') || 0) - (Date.parse(x.createdAt ?? '') || 0)), [w.notes, a.id])
  const [selection, select] = useState<Selection>(() => {
    const latest = notes.find((item) => createdDay(item)) ?? notes[0]
    return latest ? { mode: 'open', id: latest.id } : { mode: 'new' }
  })
  const [all, showAll] = useState(false)
  const note = selection.mode === 'open' ? notes.find((n) => n.id === selection.id) : undefined
  const day = note ? createdDay(note) : selection.mode === 'empty' ? selection.day : today
  const creating = selection.mode === 'new'
  const [preview, setPreview] = useState(!creating)
  const [draft, setDraft] = useState<{ body: string; seq?: number }>()
  const input = useRef('')
  const text = draft?.body ?? note?.statement ?? ''
  // The cached original can still be replaced by an in-flight edit, even after undo.
  const dirty = text !== (note?.statement ?? '') || (!!note && !!draft && pending)
  const changed = !!note && dirty && draft?.seq !== note.seq
  const discard = useDiscard(dirty, '放弃未保存的备忘？', '离开后，本次未保存的输入将丢失。')
  const canSave = !busy && dirty && !!text.trim() && !changed && (creating || !!note)

  async function open(next: Selection) {
    if (busy) return
    if (next.mode === 'open' && next.id === note?.id) {
      setPreview(true)
      return
    }
    if (!(await discard())) return
    clear?.('discard')
    setDraft(undefined)
    input.current = ''
    setPreview(next.mode === 'open')
    select(next)
  }
  function changeDay(key: string) {
    const entry = notes.find((n) => createdDay(n) === key)
    if (day === key && (note || creating)) { showAll(false); return }
    void open(entry ? { mode: 'open', id: entry.id } : { mode: 'empty', day: key })
    showAll(false)
  }
  function create() {
    void open({ mode: 'new' })
    showAll(false)
  }
  function save() {
    if (!canSave) return
    const statement = text
    if (note) {
      void run('editIntake', { id: note.id, statement, seq: String(note.seq) }, () => {
        setDraft((value) => value && { ...value, seq: note.seq + 1 })
      })
    } else {
      void run('startIntake', { statement }, (id) => {
        // Text typed after submission is the next draft, not part of this receipt.
        if (id && input.current === statement) {
          setDraft(undefined)
          setPreview(true)
          select({ mode: 'open', id })
        }
      })
    }
  }
  // Clear a committed edit only after the corresponding read has caught up.
  useEffect(() => {
    if (!busy && note && draft?.body === note.statement && draft.seq === note.seq) setDraft(undefined)
  }, [busy, note, draft])

  const date = day && dateOf(day)
  return (
    <div className="work-notes">
      <PageHeader title="个人备忘录">
        <Link to="/work" className="link"><ArrowLeft size={15} />返回我的工作</Link>
        {!creating && <Button type="button" onClick={create} disabled={busy}><Plus />新建备忘</Button>}
      </PageHeader>
      <div className="memo-layout panel">
        <MemoCalendar day={day} today={today} notes={notes} active={note?.id} all={all}
          changeDay={changeDay} choose={(item) => void open({ mode: 'open', id: item.id })}
          toggle={() => showAll(!all)} busy={busy} />
        <section className="memo-page" aria-label="备忘详情" onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            save()
          }
        }}>
          <div className="memo-meta">
            <div>
              <h2>{creating ? '新建备忘' : date ? date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' }) + ' · ' + date.toLocaleDateString('zh-CN', { weekday: 'long' }) : '日期未知'}</h2>
              {note ? <div className="memo-times">
                <time dateTime={note.createdAt}>{day || '日期未知'} {clock(note.createdAt)} 创建</time>
                {note.updatedAt && note.seq > 1 && <time dateTime={note.updatedAt}>
                  {localDay(new Date(note.updatedAt)) !== day && localDay(new Date(note.updatedAt)) + ' '}{clock(note.updatedAt)} 修改
                </time>}
              </div> : creating && <small>按保存时间记录到当天</small>}
            </div>
            <div className="actions" data-fn>
              <span className="memo-private"><LockKeyhole size={13} />仅自己可见</span>
              {(creating || note) && (
                <div className="memo-modes" role="group" aria-label="显示模式">
                  <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>编辑</button>
                  <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>预览</button>
                </div>
              )}
            </div>
          </div>
          {(creating || note) ? (
            <>
              <MemoEditor key={note?.id ?? 'new'} preview={preview} label={creating ? '新的想法' : '原话'} text={text}
                change={(body) => {
                  input.current = body
                  setDraft((prior) => ({ body, seq: prior?.seq ?? note?.seq }))
                  clear?.()
                }} />
              {changed && !busy && (
                <Feedback tone="warning" actions={<Button variant="outline" size="compact" type="button"
                  onClick={() => setDraft({ body: text, seq: note.seq })}>已核对，继续编辑</Button>}>
                  <p className="memo-compare">已保存原话　{note.statement}</p>
                </Feedback>
              )}
              {notice}
              {note && !suspended && <MemoBanner key={'action-' + note.id} note={note} dirty={dirty} busy={busy} />}
              <div className="memo-footer">
                <small>Markdown　{Array.from(text).length} 字</small>
                <span className="memo-status">{dirty ? '未保存' : note ? <><Check size={14} />已保存</> : ''}</span>
                {(!preview || dirty || creating) && <Button {...button} type="button" onClick={save} disabled={!canSave} aria-keyshortcuts="Control+S Meta+S">
                  <Save />{creating ? '保存个人稿' : '保存修改'}
                </Button>}
              </div>
            </>
          ) : (
            <div className="memo-blank">
              <CalendarDays size={32} />
              <p>{selection.mode === 'empty' ? '这一天没有备忘' : busy ? '正在读取备忘…' : '暂时无法读取这条备忘'}</p>
              {!busy && <Button type="button" variant="outline" onClick={create}>新建今日备忘</Button>}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
