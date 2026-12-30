import { fieldsOf } from '../typed/catalog'
import { readRows, rowKey } from '../typed/content'
import type { Form, Entry } from './service'
import type { Level } from '@/shared/version'

type Impact = { level: Level; message: string }
const priority = { patch: 1, feature: 2, major: 3 }
export function fileImpact(before: string[], after: string[]): Impact | undefined {
  if (before.some((path) => !after.includes(path))) return { level: 'major', message: '移除了原有文件' }
  if (after.some((path) => !before.includes(path))) return { level: 'feature', message: '增加了文件' }
}

export function entryImpact(type: string, a: Entry, b: Entry): Impact | undefined {
  if (a.kind !== b.kind) return { level: 'major', message: '改变了内容格式' }
  if (a.source !== b.source || a.member !== b.member) return { level: 'patch', message: '替换了文件' }
  if (a.body === b.body) return
  const fields = fieldsOf(type)
  if (a.kind === 'typed' && fields.length) {
    const old = readRows(type, a.body),
      rows = readRows(type, b.body)
    if (old && rows) {
      if (rows.length < old.length) return { level: 'major', message: '移除了条目' }
      // Only identities with domain keys can distinguish replacement from editing.
      if (
        [
          '01.02',
          '01.03',
          '02.01',
          '02.02',
          '02.03',
          '02.04',
          '03.03',
          '03.04',
          '03.07',
          '05.08',
          '06.02',
          '06.03',
          '08.01',
          '08.04',
          '09.03',
          '09.05',
        ].includes(type)
      ) {
        const keys = new Map<string, number>()
        for (const row of rows) {
          const key = rowKey(type, row)
          keys.set(key, (keys.get(key) ?? 0) + 1)
        }
        for (const row of old) {
          const k = rowKey(type, row)
          if (!keys.get(k)) return { level: 'major', message: '移除或更改了条目标识' }
          keys.set(k, keys.get(k)! - 1)
        }
      }
      if (rows.length > old.length) return { level: 'feature', message: '增加了条目' }
      if (rows.every((row, i) => fields.every((key) => (row[key] ?? '') === (old[i]?.[key] ?? '')))) return
      return { level: 'patch', message: '修订了条目内容或顺序' }
    }
  }
  return { level: 'patch', message: '修订了正文' }
}

export function impact(type: string, before: Form, after: Form): Impact | undefined {
  const a = before.content,
    b = after.content
  if (a.entry !== b.entry) return { level: 'major', message: '改变了默认入口' }
  const find = (value: Form, link: Form['links'][number]) =>
    value.links.find((x) => x.asset === link.asset && x.purpose === link.purpose)
  if (before.links.some((x) => !find(after, x))) return { level: 'major', message: '移除引用或改变了用途' }
  const changes: (Impact | undefined)[] = [
    fileImpact(
      a.files.map((f) => f.path),
      b.files.map((f) => f.path),
    ),
  ]
  if (after.links.some((x) => find(before, x)?.version !== x.version))
    changes.push({ level: 'feature', message: '新增引用或调整了引用版本' })
  for (const f of a.files) {
    const next = b.files.find((x) => x.path === f.path)
    if (next) changes.push(entryImpact(type, f, next))
  }
  if (JSON.stringify(a.imports) !== JSON.stringify(b.imports))
    changes.push({ level: 'patch', message: '更新了导入来源' })
  if (before.name !== after.name || before.description !== after.description)
    changes.push({ level: 'patch', message: '更新了资产信息' })
  return changes.filter((x): x is Impact => !!x).sort((a, b) => priority[b.level] - priority[a.level])[0]
}
