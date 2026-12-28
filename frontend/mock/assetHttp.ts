import { createHash, randomUUID as uid } from 'node:crypto'
import type * as W from '../src/shared/wire.ts'
import type { Original, Revision } from '../src/studio/model.ts'
import type { Person } from '../src/work/types.ts'
import type { Call } from './protocol.ts'
import { check, need, type Workspace } from './work.ts'
import { readFile } from './imports.ts'
import { editAsset } from './studio.ts'
import { visibleAsset } from './operations.ts'
import { resolveReference } from './references.ts'

export type Staged = W.ManifestPlan & { id: string; actor: string }
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
function files(item: Original, r: Revision) {
  const entry = { path: 'index.md', body: r.body, fileId: 'entry-' + hash(item.id + '|' + r.revision) }
  return [entry, ...(r.files ?? [])]
}
export function readableAssets(db: Workspace, a: Person) {
  return db.assets.flatMap((x) => visibleAsset(db, a, x) ?? [])
}
export function sealedFile(db: Workspace, a: Person, id: string) {
  for (const item of readableAssets(db, a))
    for (const r of item.revisions) {
      if (r.blocked) continue
      const file = files(item, r).find((f) => f.fileId === id)
      if (file) return { id, digest: hash(file.body), bytes: Buffer.from(file.body) }
    }
}
function describe(item: Original, a: Person): W.Asset {
  const { id, name, category, working } = item
  return {
    id,
    name,
    category,
    seq: item.seq ?? 1,
    revisions: item.revisions
      .filter((r) => !r.blocked)
      .map((r) => ({
        id: 'rev-' + hash(id + '|' + r.revision),
        label: r.revision,
        state: 'sealed',
        revision: r.revision,
      })),
    drafts:
      working && a.id === item.owner
        ? [{ id: working.id, seq: working.seq, label: name, state: working.state }]
        : [],
  }
}
export function detail(item: Original, r: Revision): W.Revision {
  const rows = files(item, r)
  return {
    assetId: item.id,
    revision: r.revision,
    sealed: true,
    digest: hash(JSON.stringify(rows.map((x) => [x.path, x.body]))),
    files: rows.map((x) => ({ id: x.fileId, label: x.path, state: 'sealed' })),
    dependencies: (r.dependencies ?? []).map((d) => ({
      assetId: d.assetId,
      revision: d.revision,
      purpose: d.kind === '验证必需' ? 'verification' : d.kind === '说明引用' ? 'history' : 'runtime',
      conditionRef: 'pinned',
      locatorRef: d.assetId,
    })),
  }
}
function currentDraft(db: Workspace, a: Person, draftId: string) {
  return need(db.assets.find((x) => x.owner === a.id && x.working?.id === draftId))
}
export function assetRead(db: Workspace, a: Person, c: Call) {
  const { op, params: p } = c
  check(!p.contextRef)
  if (op === 'assets' || op === 'searchAssets') {
    const body = c.body as W.Search | undefined
    check(!p.filterRef && (!body || body.scopeRef === 'workspace'))
    const rows = readableAssets(db, a).filter(
      (x) =>
        x.revisions.some((r) => !r.blocked) &&
        (!body || x.name.toLowerCase().includes(body.term.toLowerCase())),
    )
    const cursor = body?.cursor ?? p.cursor
    const i = cursor ? rows.findIndex((x) => x.id === cursor) : 0
    check(i >= 0)
    const end = i + Number(body?.limit ?? p.limit ?? 50)
    return {
      items: rows.slice(i, end).map((x) => ({
        id: x.id,
        label: x.name,
        state: x.category,
        seq: x.seq ?? 1,
        revision: x.revisions.findLast((r) => !r.blocked)?.revision,
      })),
      next: rows[end]?.id,
    }
  }
  if (op === 'assetDraft')
    return (
      db.closedDrafts.find(
        (x) =>
          x.id === p.draftId &&
          db.assets.some(
            (r) =>
              r.id === x.assetId &&
              r.owner === a.id &&
              r.revisions.some((v) => v.revision === x.baseRev && !v.blocked),
          ),
      ) ?? need(currentDraft(db, a, need(p.draftId)).working)
    )
  if (op === 'lookupExternal') {
    const { reference } = c.body as W.AssetLookup
    const item = need(readableAssets(db, a).find((x) => x.id === reference.sourceId))
    const r = need(
      item.revisions.find(
        (x) => x.revision === reference.revision && !x.blocked && x.locationId === reference.locationRef,
      ),
    )
    return { id: item.id, available: !r.offline, reference }
  }
  const item = need(readableAssets(db, a).find((x) => x.id === p.assetId))
  if (op === 'asset') return describe(item, a)
  const r = need(item.revisions.find((x) => !x.blocked && x.revision === p.revision))
  if (op === 'revision') return detail(item, r)
  const ids = files(item, r).map((f) => f.fileId)
  const entryRef = need(ids[0])
  return {
    entryRef,
    original: { sourceId: item.id, revision: r.revision, locationRef: entryRef },
    fileRefs: ids,
  }
}
function contents(db: Workspace, a: Person, plan: W.ManifestPlan) {
  const paths = new Set<string>()
  const items = plan.files.map((f) => {
    const path = f.relativeName
    check(
      path.length <= 180 &&
        !paths.has(path) &&
        path.split('/').every((x) => x !== '.' && x !== '..' && /^[A-Za-z0-9._一-龥-]+$/.test(x)),
      '相对路径无效',
      'FILE_REJECTED',
    )
    paths.add(path)
    const file = readFile(db, a, f.fileRef)
    check(
      file.digest === f.digest && !db.batches.some((b) => b.sources.some((s) => s.sourceId === file.id)),
      '文件不一致',
      'FILE_REJECTED',
    )
    const body = new TextDecoder('utf8', { fatal: true }).decode(file.bytes)
    check(!body.includes('\0') && body.trim(), '文件内容不可用', 'FILE_REJECTED')
    return { body, path, fileId: 'sealed-' + hash(file.id + '|' + path) }
  })
  check(plan.entry === 'index.md' && paths.has(plan.entry))
  return {
    body: need(items.find((x) => x.path === plan.entry)).body,
    files: items.filter((x) => x.path !== plan.entry),
  }
}
function content(db: Workspace, a: Person, id: string) {
  return contents(db, a, need(db.staged.find((x) => x.actor === a.id && x.id === id)))
}
function sameFiles(x: { body: string; path: string }[] | undefined, y: { body: string; path: string }[]) {
  const values = (files: typeof y) => JSON.stringify(files.map((f) => [f.path, f.body]))
  return values(x ?? []) === values(y)
}
export function assetWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { op, params: p, body } = c
  if (op === 'prepareManifest') {
    const plan = body as W.ManifestPlan
    contents(db, a, plan)
    const id = uid()
    db.staged.push({ id, actor: a.id, ...plan })
    return { manifestRef: id, files: plan.files }
  }
  if (op === 'registerAsset') {
    const f = body as W.AssetCreate
    check(f.sourceNamespace === 'local')
    const origin = content(db, a, f.sourceKey)
    const metadata = JSON.parse(resolveReference(db, a, 'ownership', f.sourceKey, f.ownershipRef))
    check(
      metadata.owner === a.id && typeof metadata.dependency === 'string' && typeof metadata.kind === 'string',
    )
    if (metadata.dependency)
      check(
        readableAssets(db, a).some(
          (x) =>
            x.id === metadata.dependency &&
            x.revision === metadata.revision &&
            x.revisions.some((y) => y.revision === x.revision && !y.blocked),
        ),
        '依赖已变化',
        'SOURCE_CONFLICT',
      )
    editAsset(db, a, op, {
      name: f.name,
      category: f.category,
      body: origin.body,
      dependency: metadata.dependency,
      kind: metadata.kind,
    })
    const item = need(db.assets[0])
    need(item.revisions[0]).files = origin.files
    return describe(item, a)
  }
  const item =
    op === 'editAssetDraft'
      ? currentDraft(db, a, need(p.draftId))
      : need(
          db.assets.find(
            (x) =>
              x.id === (op === 'listPublic' ? (body as W.PublicListing).assetId : p.assetId) &&
              (x.owner === a.id ||
                (op === 'listPublic' &&
                  !(body as W.PublicListing).listed &&
                  x.listedIn?.includes(need(p.productId)))),
          ),
        )
  const id = item.id
  check(visibleAsset(db, a, item)?.revision === item.revision, '最新修订仍在工作稿中', 'ACCESS_DENIED')
  const w = item.working
  if (op === 'listPublic') {
    const f = body as W.PublicListing
    const product = need(db.products.find((x) => x.id === p.productId && x.ownerRef === a.id))
    check(c.version === product.seq, '产品已变更', 'VERSION_CHANGED')
    check(resolveReference(db, a, 'listing', product.id, f.decisionRef) === id)
    item.listedIn = (item.listedIn ?? []).filter((x) => x !== product.id)
    if (f.listed) item.listedIn.push(product.id)
    item.shared = item.listedIn.length > 0
    product.seq++
    return product
  }
  check(c.version === (op === 'editAssetDraft' ? w?.seq : (item.seq ?? 1)), '版本已更新', 'VERSION_CHANGED')
  const current = need(item.revisions.find((x) => x.revision === item.revision && !x.blocked))
  if (op === 'newAssetDraft' || op === 'editAssetDraft') {
    const input = body as W.DraftChange | W.DraftStart
    if ('action' in input && input.action === 'restore') {
      check(w && w.points.some((x) => x.id === input.pointId) && item.previousRef)
      editAsset(db, a, 'restore', { id, revision: current.revision })
      w.contentRef = item.previousRef
      w.points = []
      w.seq++
      delete item.previousRef
      return w
    }
    const next = content(db, a, input.contentRef)
    const baseRev = 'baseRev' in input ? input.baseRev : current.revision
    check(!baseRev || item.revisions.some((x) => x.revision === baseRev && !x.blocked))
    if (op === 'newAssetDraft') check(!w, '已有工作稿', 'VERSION_CHANGED')
    const draft: W.AssetDraft = w ?? {
      id: uid(),
      seq: 0,
      assetId: id,
      baseRev,
      state: 'editing',
      points: [],
      contentRef: '',
    }
    item.restore = item.draft ?? current.body
    item.restoreFiles = item.draftFiles ?? current.files ?? []
    item.previousRef = draft.contentRef || need(files(item, current)[0]).fileId
    draft.points = [{ id: uid(), label: '上次保存前', state: 'saved' }]
    draft.contentRef = input.contentRef
    draft.seq++
    item.working = draft
    item.draft = next.body
    item.draftFiles = next.files
    if (!w) item.seq = (item.seq ?? 1) + 1
    return draft
  }
  if (op === 'addLocation') {
    const f = body as W.LocationInput
    check(f.provider === 'reference')
    const text = resolveReference(db, a, 'verification', id, f.verificationRef)
    const ref = resolveReference(db, a, 'location', id, f.objectRef)
    editAsset(db, a, op, { id, revision: f.revision, body: text, ref })
    current.locationId = f.objectRef
    item.seq = (item.seq ?? 1) + 1
    return describe(item, a)
  }
  check(op === 'revise')
  const f = body as W.RevisionInput
  check(w && w.id === f.draftId && w.seq === f.draftSeq, '草稿已更新', 'VERSION_CHANGED')
  const next = content(db, a, f.manifestRef)
  check(item.draft === next.body && sameFiles(item.draftFiles, next.files), '原文不匹配', 'SOURCE_CONFLICT')
  const deps = detail(item, current).dependencies
  check(
    f.dependencies.length === deps.length &&
      deps.every((d, i) =>
        Object.entries(d).every(([k, v]) => f.dependencies[i]?.[k as keyof W.Dependency] === v),
      ),
  )
  check(current.body !== next.body || !sameFiles(current.files, next.files))
  editAsset(db, a, 'revise', { id, revision: item.revision, body: next.body })
  db.closedDrafts.push({ ...w, state: 'closed', seq: w.seq + 1, points: [] })
  delete item.working
  delete item.previousRef
  item.seq = (item.seq ?? 1) + 1
  return {
    assetId: id,
    revision: item.revision,
    seq: item.seq,
    traceId,
    digest: detail(item, need(item.revisions.at(-1))).digest,
  }
}
