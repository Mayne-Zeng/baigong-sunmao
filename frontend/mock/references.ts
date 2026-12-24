import { createHash } from 'node:crypto'
import type { Person, Fields } from '../src/work/types.ts'
import { check, need, type Workspace } from './work.ts'

export type Reference = { id: string; actor: string; kind: string; text: string; subject: string }
export function registerReference(db: Workspace, actor: Person, f: Fields) {
  const { kind, subject } = f
  const text = kind === 'confirmation' && f.text ? createHash('sha256').update(f.text).digest('hex') : f.text
  check(kind && subject && text && text.trim() && text.length <= 100000, '缺少原文或用途')
  const existing = db.references.find(
    (x) => x.kind === kind && x.actor === actor.id && x.subject === subject && x.text === text,
  )
  if (existing) return { ref: existing.id }
  const id = crypto.randomUUID()
  db.references.push({ id, actor: actor.id, kind, subject, text })
  return { ref: id }
}
export function resolveReference(db: Workspace, actor: Person, kind: string, subject: string, id: string) {
  return need(
    db.references.find((r) => r.id === id && r.actor === actor.id && r.kind === kind && r.subject === subject),
  ).text
}
