import type { Kind } from '@/product/model'
import { formats, readEntries } from './entries'
import type { FileEntry, Revision } from './model'
import { fileImpact } from './library/impact'
import type { Difference } from './typed/Diff'
import type { Level } from '@/shared/version'

export type SourceContent = Pick<Revision, 'body' | 'files'>
export function sameFiles(a: FileEntry[] = [], b: FileEntry[] = []) {
  if (a.length !== b.length) return false
  const old = new Map(a.map((f) => [f.path, f.body]))
  return old.size === a.length && b.every((f) => old.get(f.path) === f.body)
}

// Product rows carry a stable identifier in the original. The display name can change.
function entries(kind: Kind, body: string) {
  const { rows, ...rest } = readEntries(kind, body)
  return { ...rest, rows: new Map(rows.map((entry, index) => [entry.id, { ...entry, index }])) }
}
export function originalChanges(kind: Kind, before: SourceContent, after: SourceContent) {
  const a = entries(kind, before.body)
  const b = entries(kind, after.body)
  const structured = !a.invalid && !b.invalid && (a.rows.size > 0 || b.rows.size > 0)
  const rows: Difference[] = []
  if (structured) {
    for (const id of new Set([...a.rows.keys(), ...b.rows.keys()])) {
      const left = a.rows.get(id)
      const right = b.rows.get(id)
      const type = right?.type ?? left!.type
      const fields = formats[kind][type]!
      const at = (row: typeof left, i: number) => row?.cells[i] ?? ''
      const changes = fields.flatMap((field, i) => {
        const oldValue = at(left, i),
          newValue = at(right, i)
        return oldValue === newValue ? [] : [{ field, oldValue, newValue }]
      })
      if (left && right) {
        if (left.type !== right.type)
          changes.unshift({ field: '条目类型', oldValue: left.type, newValue: right.type })
        if (left.index !== right.index)
          changes.unshift({
            field: '位置',
            oldValue: String(left.index + 1),
            newValue: String(right.index + 1),
          })
      }
      if (changes.length)
        rows.push({
          name: type + ' · ' + (right?.cells[0] || left?.cells[0] || id),
          action: !left ? '新增' : !right ? '移除' : '修改',
          changes,
        })
    }
  }
  const old = new Map(before.files?.map((f) => [f.path, f.body]))
  const next = new Map(after.files?.map((f) => [f.path, f.body]))
  const files = [...new Set([...old.keys(), ...next.keys()])].flatMap((path) =>
    old.get(path) === next.get(path)
      ? []
      : [
          {
            path,
            action: !old.has(path) ? '新增' : !next.has(path) ? '移除' : '修改',
            before: old.get(path) ?? '',
            after: next.get(path) ?? '',
          },
        ],
  )
  const source = structured ? a.intro : before.body
  const target = structured ? b.intro : after.body
  const fileChange = fileImpact([...old.keys()], [...next.keys()])
  let suggestion: { level: Level; message: string } | undefined
  if (fileChange?.level === 'major') suggestion = fileChange
  else if (rows.some((row) => row.action === '移除')) suggestion = { level: 'major', message: '移除了条目' }
  else if (fileChange) suggestion = fileChange
  else if (rows.some((row) => row.action === '新增')) suggestion = { level: 'feature', message: '增加了条目' }
  else if (rows.length || files.length || before.body !== after.body)
    suggestion = {
      level: 'patch',
      message: rows.length ? '修订了条目内容或顺序' : files.length ? '更新了文件内容' : '修订了原件内容',
    }
  return { source, target, rows, files, suggestion }
}
