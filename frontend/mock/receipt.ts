import { randomUUID } from 'node:crypto'
import type { Receipt } from '../src/projects/model.ts'
import type { Receipt as Response, ReceiptItem } from '../src/shared/wire.ts'
import type { Workspace } from './work.ts'

export function receiptOf(db: Workspace, r: Receipt): Response {
  const base = { eventId: r.event, receiptId: r.id }
  if (r.withdrawn) return { ...base, status: 'withdrawn' }
  if (r.hold) return { ...base, status: r.hold }
  const grouped = r.duplicateOf
    ? db.projects.receipts.find(
        (row) =>
          row.id === r.duplicateOf &&
          row.project === r.project &&
          row.owner === r.owner &&
          !row.withdrawn &&
          !!r.scopeDigest &&
          row.scopeDigest === r.scopeDigest &&
          row.modelAllowed === r.modelAllowed,
      )
    : r
  const progress: ReceiptItem[] = []
  if (grouped?.share && !grouped.withdrawn && !grouped.hold) {
    const c = db.ops.candidates.find((x) => x.sources.includes(grouped.id))
    const state: ReceiptItem['state'] = !c
      ? grouped.auditor ? 'evidence' : 'pending'
      : c.state === '已纳入'
        ? 'included'
        : c.state === '部分纳入'
          ? 'partial'
          : c.state === '未纳入'
            ? 'excluded'
            : c.state === '需重比'
              ? 'recheck'
              : c.draft
                ? 'adopted'
                : 'candidate'
    const releaseId = c?.draft ? db.releases.find((x) => x.draftId === c.draft)?.releaseId : undefined
    progress.push({ findingId: grouped.id, state, ...(releaseId ? { releaseId } : {}) })
  }
  return { ...base, status: 'received', progress }
}

// A stored snapshot is never exposed as an unscoped reader. Each event still owns its own authorization.
export function attachSnapshot(db: Workspace, row: Receipt, revision: string) {
  const old = db.projects.snapshots.find(
    (x) => x.owner === row.owner && x.asset === row.asset && x.revision === revision && x.body === row.body,
  )
  const value = old ?? { id: randomUUID(), owner: row.owner, asset: row.asset, revision, body: row.body }
  if (!old) db.projects.snapshots.push(value)
  row.snapshotId = value.id
  row.body = ''
}
export function receiptText(db: Workspace, row: Receipt) {
  if (row.withdrawn || row.hold) return ''
  return row.snapshotId
    ? (db.projects.snapshots.find((x) => x.id === row.snapshotId && x.owner === row.owner && x.asset === row.asset)
        ?.body ?? '')
    : row.body
}
export function removeSnapshot(db: Workspace, row: Receipt) {
  const id = row.snapshotId
  delete row.snapshotId
  if (id && !db.projects.receipts.some((x) => x.snapshotId === id && !x.withdrawn))
    db.projects.snapshots = db.projects.snapshots.filter((x) => x.id !== id)
}
