import { FormInput, FormArea } from '@/components/ui/form'
import { useConfirm } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { Plus, Trash2 } from 'lucide-react'
import type { Kind } from '@/product/model'
import { formats, readEntries, writeEntries, type Entry } from './entries'
import './editor.css'
export function EntryEditor({
  kind,
  value,
  change,
}: {
  kind: Kind
  value: string
  change: (next: string) => void
}) {
  const ask = useConfirm()
  const { intro, rows, invalid } = readEntries(kind, value)
  if (invalid) return <Feedback>结构化原文已改动，请先核对表格列与编号。原文仍保留。</Feedback>
  const set = (next: Entry[]) => change(writeEntries(kind, intro, next))
  return (
    <div className="entry-editor">
      {rows.length > 0 && (
        <label>
          原件说明
          <FormArea
            aria-label="原件说明"
            value={intro}
            placeholder="补充适用范围或出处（选填）"
            onChange={(ev) => change(writeEntries(kind, ev.target.value, rows))}
          />
        </label>
      )}
      {Object.entries(formats[kind]).map(([type, fields]) => {
        const group = rows.filter((r) => r.type === type)
        return (
          <section key={type}>
            <div className="line">
              <b>
                {type}
                {group.length ? ' · ' + group.length : ''}
              </b>
              <button
                className="link"
                type="button"
                onClick={() =>
                  set([...rows, { id: crypto.randomUUID().slice(0, 8), type, cells: fields.map(() => '') }])
                }
              >
                <Plus size={14} />
                添加{type}
              </button>
            </div>
            {group.length > 0 && (
              <div className="entry-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>编号</th>
                      {fields.map((f) => (
                        <th key={f}>{f}</th>
                      ))}
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((row, i) => (
                      <tr key={row.id}>
                        <td>
                          <small>{row.id}</small>
                        </td>
                        {row.cells.map((s, n) => (
                          <td key={n}>
                            <FormInput
                              aria-label={type + ' ' + (i + 1) + ' ' + fields[n]}
                              value={s}
                              placeholder={fields[n]}
                              data-hint-position="below"
                              required={n < 2}
                              onChange={(ev) =>
                                set(
                                  rows.map((x) =>
                                    x.id === row.id
                                      ? {
                                          ...x,
                                          cells: x.cells.map((v, j) => (n === j ? ev.target.value : v)),
                                        }
                                      : x,
                                  ),
                                )
                              }
                            />
                          </td>
                        ))}
                        <td>
                          <button
                            type="button"
                            className="tool"
                            aria-label={'移除' + type + ' ' + (i + 1)}
                            onClick={async () => {
                              if (
                                !row.cells.some(Boolean) ||
                                (await ask({
                                  title: '移除此条' + type + '？',
                                  detail: '仅修改当前草稿，历史修订保留。',
                                  action: '移除',
                                }))
                              )
                                set(rows.filter((x) => x.id !== row.id))
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function EntryView({
  kind,
  value,
  children,
}: {
  kind: Kind
  value: string
  children: React.ReactNode
}) {
  const { intro, rows } = readEntries(kind, value)
  if (!rows.length) return children
  return (
    <div className="entry-editor">
      {intro && <p>{intro}</p>}
      {Object.entries(formats[kind]).map(([type, fields]) => {
        const group = rows.filter((r) => r.type === type)
        if (!group.length) return null
        return (
          <div key={type} className="entry-scroll">
            <b>
              {type} · {group.length}
            </b>
            <table>
              <thead>
                <tr>
                  <th>编号</th>
                  {fields.map((f) => (
                    <th key={f}>{f}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    {r.cells.map((v, i) => (
                      <td key={i}>{v || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
      <details>
        <summary>查看封存原文</summary>
        {children}
      </details>
    </div>
  )
}
