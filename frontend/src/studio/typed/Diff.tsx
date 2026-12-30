import { useState } from 'react'
import { Feedback } from '@/components/ui/feedback'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { fieldsOf } from './catalog'
import { emptyRow, keyFields, readRows, rowKey, type Row } from './content'
import { sourceView } from './Source'
import { apiOperations, isApiSource } from './formats'

type Versions = { type: string; before: string; after: string }
type Change = { field: string; oldValue: string; newValue: string }
export type Difference = { name: string; action: string; changes: Change[] }

export function compareRows(type: string, before: Row[], after: Row[], ordered = true): Difference[] {
  const positions = new Map<string, number[]>()
  const remaining = new Set<number>()
  const fields = fieldsOf(type)
  before.forEach((row, i) => {
    if (emptyRow(row)) return
    const key = rowKey(type, row)
    remaining.add(i)
    if (!positions.has(key)) positions.set(key, [])
    positions.get(key)!.push(i)
  })
  const differences: Difference[] = []
  const add = (row: Row, i: number, old: Row | undefined, next: Row | undefined, moved?: number) => {
    const changes = fields.flatMap((field) => {
      const oldValue = old?.[field] ?? '',
        newValue = next?.[field] ?? ''
      return oldValue === newValue ? [] : [{ field, oldValue, newValue }]
    })
    if (moved !== undefined)
      changes.unshift({ field: '位置', oldValue: String(moved + 1), newValue: String(i + 1) })
    if (!changes.length) return
    const name =
      keyFields(type)
        .map((f) => row[f])
        .filter(Boolean)
        .join(' · ') || '第 ' + (i + 1) + ' 条'
    differences.push({ name, action: !old ? '新增' : !next ? '移除' : '修改', changes })
  }
  after.forEach((row, i) => {
    if (emptyRow(row)) return
    const prior = positions.get(rowKey(type, row))?.shift()
    if (prior !== undefined) remaining.delete(prior)
    add(
      row,
      i,
      prior !== undefined ? before[prior] : undefined,
      row,
      ordered && prior !== i ? prior : undefined,
    )
  })
  for (const i of remaining) add(before[i]!, i, before[i], undefined)
  return differences
}

export function StructuredDiff({ changes }: { changes: Difference[] }) {
  const [choice, change] = useState(firstPage)
  const page = paginate(changes, choice, 10)
  if (!changes.length) return <small>条目内容相同</small>
  return (
    <div className="typed-root">
      <b>
        {['新增', '修改', '移除']
          .map((name) => name + ' ' + changes.filter((c) => c.action === name).length)
          .join(' · ')}
      </b>
      <div className="typed-scroll">
        <table>
          <thead>
            <tr>
              <th>条目</th>
              <th>字段</th>
              <th>原值</th>
              <th>新值</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map(({ name, action, changes }, i) =>
              changes.map(({ field, oldValue, newValue }, j) => (
                <tr key={i + '-' + j}>
                  {j === 0 && (
                    <td rowSpan={changes.length}>
                      {action} · {name}
                    </td>
                  )}
                  <td>{field}</td>
                  <td>{oldValue ? <del>{oldValue}</del> : '—'}</td>
                  <td>{newValue ? <ins>{newValue}</ins> : '—'}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {page.info.pages > 1 && <Pagination info={page.info} change={change} />}
    </div>
  )
}

// 保留实际行号和原行尾。大文件只截取公共前后缀，不构造无界的二维矩阵。
export function lineChanges(before: string, after: string) {
  // A terminating newline is an empty final line. Appending a paragraph must
  // not mark the preceding unchanged text as a deletion and an insertion.
  const a = before ? before.split('\n') : [],
    b = after ? after.split('\n') : []
  let start = 0,
    left = a.length,
    right = b.length
  while (start < left && start < right && a[start] === b[start]) start++
  while (left > start && right > start && a[left - 1] === b[right - 1]) {
    left--
    right--
  }
  const old = a.slice(start, left),
    next = b.slice(start, right)
  if ((old.length + 1) * (next.length + 1) > 400000) return null
  const lengths = Array.from({ length: old.length + 1 }, () => new Uint32Array(next.length + 1))
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--) {
      lengths[i]![j] =
        old[i] === next[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
    }
  const lines: { add: boolean; number: number; text: string }[] = []
  let i = 0,
    j = 0
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && old[i] === next[j]) {
      i++
      j++
      continue
    }
    if (i < old.length && (j >= next.length || lengths[i + 1]![j]! >= lengths[i]![j + 1]!)) {
      lines.push({ add: false, number: start + i + 1, text: old[i++]! })
    } else lines.push({ add: true, number: start + j + 1, text: next[j++]! })
  }
  return lines
}

function changedOperations(before: string, after: string) {
  if (!isApiSource(before) || !isApiSource(after)) return
  try {
    const index = (source: string) =>
      new Map(apiOperations(source).map((op) => [op.method + ' ' + op.path, JSON.stringify(op)]))
    const old = index(before),
      next = index(after)
    const affected = [...new Set([...old.keys(), ...next.keys()])].filter(
      (key) => old.get(key) !== next.get(key),
    )
    if (affected.length) return <small>直接变更的接口 · {affected.join('、')}</small>
  } catch {
    return
  }
}

export function TypedDiff({ type, before, after }: Versions) {
  if (before === after) return <small>正文相同</small>
  if (fieldsOf(type).length) {
    const old = before ? readRows(type, before) : [],
      next = after ? readRows(type, after) : []
    if (!old || !next) return <Feedback>表格结构无法解析，请核对版本后再比较。</Feedback>
    return <StructuredDiff changes={compareRows(type, old, next)} />
  }
  const lines = before.length + after.length > 250000 ? null : lineChanges(before, after)
  return (
    <div className="typed-root">
      {type === '03.05' && changedOperations(before, after)}
      {type === '03.02' && (
        <div className="typed-pair">
          {[before, after].map((source, i) => (
            <section key={i}>
              <b>{i ? '修改后' : '修改前'}</b>
              {sourceView(type, source)}
            </section>
          ))}
        </div>
      )}
      {lines && lines.length <= 1500 ? (
        <div className="typed-line-diff">
          {lines.map(({ add, text, number }, i) => (
            <div key={i}>
              <small>
                {add ? '+' : '−'} {number}
              </small>
              {add ? <ins>{text || '空行'}</ins> : <del>{text || '空行'}</del>}
            </div>
          ))}
        </div>
      ) : (
        <small>变更范围较大，请直接对照两版原文。</small>
      )}
      <details open={!lines || lines.length > 1500}>
        <summary>两版全文</summary>
        <div className="typed-pair">
          <pre>{before}</pre>
          <pre>{after}</pre>
        </div>
      </details>
    </div>
  )
}
