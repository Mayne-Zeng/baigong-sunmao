import { randomUUID } from 'node:crypto'
import type { Edition, Product } from '../src/product/model.ts'
import { canOwnProduct, type Fields, type Person } from '../src/work/types.ts'
import { validId } from '../src/location.ts'
import { createProduct } from './catalog.ts'
import { transferCandidateAssets } from './operations.ts'
import { check, need, productWork, type Workspace } from './work.ts'

export function canReadEdition(db: Workspace, actor: Person, e: Edition) {
  if (!actor.writer || e.state === 'discarded') return false
  const p = db.products.find((x) => x.id === e.productId)
  const r = db.reviews[e.id]
  // Only a helper on an active batch reads the draft; a sample-path transfer stays limited to its issue.
  const delegate =
    r?.delegate === actor.id && r.batchId && db.batches.some((b) => b.id === r.batchId && !b.revoked)
  return !!p && (e.state === 'published' || p.ownerRef === actor.id || !!delegate)
}

export function visibleProduct(db: Workspace, actor: Person, p: Product): Product | undefined {
  if (!actor.writer) return
  if (p.ownerRef === actor.id) return p
  const drafts = p.drafts.filter((d) =>
    db.editions.some((e) => e.id === d.id && canReadEdition(db, actor, e)),
  )
  if (!p.releases.length && !drafts.length) return
  const ids = new Set(
    db.editions
      .filter((e) => e.productId === p.id && canReadEdition(db, actor, e))
      .flatMap((e) => e.capabilities.map((c) => c.capabilityId)),
  )
  return { ...p, drafts, capabilityIds: p.capabilityIds.filter((id) => ids.has(id)) }
}

export function visibleProducts(db: Workspace, a: Person) {
  return db.products.flatMap((p) => visibleProduct(db, a, p) ?? [])
}

export function captureProductInfo(db: Workspace, p: Product, e: Edition) {
  const metadata = db.summaries.find((x) => x.id === p.id)
  db.releaseInfo[e.id] ??= {
    name: p.name,
    mode: p.mode,
    scope: metadata?.scope,
    department: metadata?.department,
    team: metadata?.team,
    lead: metadata?.lead,
    owner: db.people.find((x) => x.id === p.ownerRef)?.displayName,
  }
}

// Freeze legacy sample metadata before the first edit. A preview never survives a change of identity or owner.
export function invalidateProductDrafts(db: Workspace, p: Product) {
  for (const e of db.editions.filter((x) => x.productId === p.id)) {
    if (e.state === 'published') captureProductInfo(db, p, e)
    if (e.state !== 'editing') continue
    e.seq++
    const review = db.reviews[e.id]
    if (review) delete review.preview
    db.previews = db.previews.filter((x) => x.draftId !== e.id)
  }
}

export function transferProduct(db: Workspace, p: Product, next: string) {
  invalidateProductDrafts(db, p)
  transferCandidateAssets(db, p, next)
  const drafts = new Set(db.editions.filter((e) => e.productId === p.id).map((e) => e.id))
  for (const batch of db.batches) if (drafts.has(batch.draft)) batch.owner = next
  for (const candidate of db.ops.candidates) {
    if (!p.releases.some((r) => r.id === candidate.target)) continue
    if (candidate.assignee === p.ownerRef) candidate.assignee = next
    for (const path of candidate.paths) {
      if (!path.project && path.owner === p.ownerRef && path.stage !== '已结案') path.owner = next
    }
  }
  p.ownerRef = next
}

export function saveProduct(db: Workspace, a: Person, f: Fields, create: boolean) {
  check(canOwnProduct(a, db.presetEnabled), '当前账号不能维护产品', 'ACCESS_DENIED')
  const id = f.productId
  check(id && validId(id) && id !== 'new' && !f.id && !f.owner && !f.ownerRef, '产品标识或负责人不允许修改')
  const existing = db.products.find((p) => p.id === id)
  if (create) check(!existing, '产品标识已占用', 'DUPLICATE')
  else {
    check(existing?.ownerRef === a.id, '仅产品负责人可编辑', 'ACCESS_DENIED')
    check(existing.seq === Number(f.seq), '产品信息已更新，请重新载入后核对', 'VERSION_CHANGED')
  }
  const name = f.name?.trim(),
    scope = f.scope?.trim()
  check(name && scope, '请填写产品名称和业务范围')
  check(name.length <= 100 && scope.length <= 2000, '产品名称最多 100 字，业务范围最多 2000 字')
  check(!db.products.some((p) => p.id !== id && p.name === name), '已有同名产品，请更换名称', 'DUPLICATE')
  const mode = f.mode ?? existing?.mode ?? 'whole'
  check(mode === 'whole' || mode === 'interface' || mode === 'core', '请核对产品分型')
  const p = existing ?? createProduct(id, name, a.id)
  check(p.mode === mode || !p.releases.length, '首次发布后不能修改分型')
  const metadata = db.summaries.find((x) => x.id === id)
  const department = (f.department ?? metadata?.department ?? '').trim()
  const team = (f.team ?? metadata?.team ?? '').trim()
  const lead = (f.lead ?? metadata?.lead ?? '').trim()
  check(
    [department, team, lead].every((x) => x.length <= 100),
    '部门、团队和牵头人各不能超过 100 字',
  )
  check(!p.releases.length || (department && team), '已发布产品需保留归属部门和维护团队')
  const info = { id, scope, department, team, lead }
  if (create) {
    const version = (f.version ?? 'V1.0').trim()
    check(/^V\d+\.\d+$/.test(version), '初始版本号形如 V1.0')
    p.mode = mode
    db.products.unshift(p)
    db.summaries.push(info)
    // A stable source for first-batch imports, not a fabricated admission or project adoption.
    db.origins.push({ id: randomUUID(), productId: id, seq: 1 })
    // Every product starts with its first working draft, so the owner lands directly in the version workspace.
    productWork(db, a, 'createEdition', { productId: id, version })
    return '已创建产品并建立 ' + version + ' 工作稿'
  }
  if (mode !== p.mode) {
    for (const draft of p.drafts) {
      const review = db.reviews[draft.id]
      if (!review) continue
      delete review.typeBasis
      delete review.standardBasis
      for (const clause of review.clauses) clause.approved = false
    }
  }
  invalidateProductDrafts(db, p)
  Object.assign(need(metadata), info)
  p.name = name
  p.mode = mode
  p.seq++
  return '已更新产品基本信息'
}
