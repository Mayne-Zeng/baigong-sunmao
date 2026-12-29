import { randomUUID as uid } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { check, need, type Workspace } from './work.ts'
import { scope, useOf } from './catalog.ts'
import { canOwnProduct, type Fields, type Person } from '../src/work/types.ts'
import { type Definition, type Edition, type Product } from '../src/product/model.ts'
import type { Candidate, ItemRef } from '../src/product/daily.ts'
import { refreshSummary } from './summary.ts'

import { editableEdition, packageView, referenceable } from './edition.ts'
import { readableAssets } from './assetHttp.ts'
import { validFile } from '../src/studio/entries.ts'
import { editAsset } from './studio.ts'

function owner(db: Workspace, a: Person, id: string) {
  check(canOwnProduct(a, db.presetEnabled), '需要当前产品负责人权限', 'ACCESS_DENIED')
  return need(db.products.find((p) => p.id === id && p.ownerRef === a.id))
}
const key = (d: Definition) => d.capabilityId ?? d.id
function equalDefinition(x: Definition, y: Definition) {
  return (
    x.name === y.name &&
    x.domain === y.domain &&
    x.statement === y.statement &&
    (x.requirement ?? '') === (y.requirement ?? '') &&
    (x.variation ?? '') === (y.variation ?? '') &&
    isDeepStrictEqual(x.sources ?? [], y.sources ?? [])
  )
}
function field(s: unknown, limit = 2000) {
  check(typeof s === 'string' && s.trim() && s.length <= limit, '请核对非空名称、业务域和业务说明长度')
  return s.trim()
}
function register(db: Workspace, a: Person, f: Fields) {
  editAsset(db, a, 'registerAsset', {
    name: field(f.name, 160),
    body: need(f.body),
    category: need(f.category),
  })
  const asset = need(db.assets[0])
  const files = JSON.parse(f.files ?? '[]') as { body: string; path: string }[]
  check(
    Array.isArray(files) &&
      new Set(files.map((row) => row.path)).size === files.length &&
      files.every((row) => validFile(row.path) && row.body.trim() && !row.body.includes('\0')),
    '请核对文件路径和正文',
  )
  if (files.length)
    need(asset.revisions[0]).files = files.map((row) => ({
      path: row.path,
      body: row.body,
      fileId: uid(),
    }))
  return asset
}
export function productHasAsset(db: Workspace, product: string, id: string) {
  return (
    db.productAssets.some((x) => x.product === product && x.asset === id) ||
    db.assets.some((x) => x.id === id && x.listedIn?.includes(product)) ||
    db.editions.some(
      (x) => x.productId === product && x.state !== 'discarded' && x.pins.some((pin) => pin.assetId === id),
    )
  )
}
export function publicItems(db: Workspace, p: Product, a: Person) {
  return readableAssets(db, a).filter(
    (item) =>
      item.listedIn?.includes(p.id) &&
      item.revisions.some((r) => r.revision === item.revision && !r.blocked) &&
      !db.ops.candidates.some(
        (c) =>
          c.asset === item.id &&
          c.revision === item.revision &&
          c.draft &&
          !db.releases.some((r) => r.draftId === c.draft),
      ),
  )
}
export function freezePublic(db: Workspace, p: Product, a: Person, e: Edition) {
  const items = publicItems(db, p, a)
  const previous = e.parentRelease
    ? db.releases.find((r) => r.releaseId === e.parentRelease)?.draftId
    : undefined
  const old = previous ? (db.publicByEdition[previous] ?? []) : []
  const active = new Set(items.map((x) => x.id))
  e.pins = e.pins.filter((pin) => pin.uses.length || !old.includes(pin.assetId) || active.has(pin.assetId))
  for (const item of items) {
    if (!e.pins.some((pin) => pin.assetId === item.id))
      e.pins.push({ assetId: item.id, revision: item.revision, uses: [] })
  }
  db.publicByEdition[e.id] = [...active]
}
export function maintain(db: Workspace, a: Person, f: Fields) {
  const p = owner(db, a, need(f.productId))
  check(!f.id && String(p.seq) === f.productSeq, '产品内容有变化，请重新核对', 'VERSION_CHANGED')
  if (f.action === 'public') {
    const asset = register(db, a, f)
    asset.listedIn = [p.id]
    asset.shared = true
    p.seq++
    return '已加入公共资产，已交付清单保持不变'
  }
  const e = editableEdition(db, a, need(f.draft), 'maintainProduct')
  check(e.productId === p.id, '草稿不属于当前产品', 'ACCESS_DENIED')
  check(String(e.seq) === f.draftSeq, '工作稿已有变化，请重新核对', 'VERSION_CHANGED')
  const review = packageView(db, e.id).review
  const at = (id: string) => need(e.capabilities.find((c) => c.capabilityId === id))
  const definition = (id: string) => need(db.definitions.find((d) => d.id === at(id).definitionRef))
  const inProduct = (id: string) => productHasAsset(db, p.id, id)
  function keep(id: string) {
    if (!db.productAssets.some((x) => x.product === p.id && x.asset === id))
      db.productAssets.push({ product: p.id, asset: id })
  }
  function saveDefinition(id: string, next: Definition) {
    const row = at(id)
    if (equalDefinition(definition(id), next)) return false
    const prior = db.definitions.find((d) => key(d) === id && equalDefinition(d, next))
    if (!prior) db.definitions.push({ ...next, id: uid(), capabilityId: id })
    row.definitionRef = prior?.id ?? need(db.definitions.at(-1)).id
    for (const pin of e.pins) for (const u of pin.uses) if (u.capabilityId === id) u.assertionIds = []
    delete review.checks[id]
    return true
  }
  function addUse(cap: string, id: string, revision: string) {
    at(cap)
    const item = referenceable(db, a, e, id, revision)
    keep(id)
    let pin = e.pins.find((x) => x.assetId === id)
    if (!pin) {
      pin = { assetId: id, revision, uses: [] }
      e.pins.push(pin)
    }
    check(pin.revision === revision, '本稿已固定其他修订，请先核对共用影响')
    if (!pin.uses.some((u) => u.capabilityId === cap)) pin.uses.push(useOf(cap, item.category, id))
  }
  function tidy() {
    e.pins = e.pins.filter((pin) => pin.uses.length || db.publicByEdition[e.id]?.includes(pin.assetId))
  }
  if (f.action === 'register-new') {
    const item = register(db, a, f)
    keep(item.id)
    p.seq++
    return '原件已加入产品资产，尚未关联功能'
  }
  if (f.action === 'register') {
    const item = referenceable(db, a, e, need(f.asset), need(f.revision))
    check(a.id === item.owner && item.revision === f.revision, '不能引入此原件', 'ACCESS_DENIED')
    keep(item.id)
    p.seq++
    return '原件已加入本产品，可以在功能中关联'
  }
  if (f.action === 'proposal' || f.action === 'proposal-edit') {
    const proposal = need(
      db.proposals.find(
        (x) =>
          x.productId === p.id &&
          x.id === f.proposal &&
          x.source &&
          review.sources.some((s) => s.sourceId === x.source && !s.withdrawn),
      ),
    )
    check(
      String(proposal.seq) === f.proposalSeq &&
        db.batches.some((b) => b.draft === e.id && !b.revoked && b.id === review.batchId),
      '资料已有变化，请重新核对',
      'VERSION_CHANGED',
    )
    if (f.action === 'proposal-edit') {
      proposal.statement = field(f.statement)
      proposal.seq++
    } else {
      const name = field(f.name, 120)
      check(!e.capabilities.some((c) => definition(c.capabilityId).name === name), '本稿已有同名功能')
      db.definitions.push({
        id: proposal.id,
        name,
        domain: p.name,
        statement: proposal.statement,
        sources: [need(review.sources.find((x) => x.sourceId === proposal.source)).name],
      })
      p.capabilityIds.push(proposal.id)
      e.capabilities.push(scope(proposal.id))
      db.proposals = db.proposals.filter((x) => x.id !== proposal.id)
      p.seq++
    }
  } else if (f.action === 'import') {
    const rows = JSON.parse(need(f.rows)) as Candidate[]
    check(Array.isArray(rows) && rows.length > 0 && rows.length <= 2000, '请选中 1 至 2000 项功能')
    const used = new Set(db.memoLinks.filter((l) => l.edition === e.id).map((l) => l.note))
    for (const row of rows) {
      const name = field(row.name, 120),
        domain = field(row.domain, 80),
        statement = field(row.statement),
        source = field(row.source, 500)
      let id =
        row.target || e.capabilities.find((c) => definition(c.capabilityId).name === name)?.capabilityId
      if (id) {
        const d = definition(id)
        saveDefinition(id, {
          ...d,
          statement: [...new Set([...d.statement.split('\n'), statement])].join('\n'),
          sources: [...new Set([...(d.sources ?? []), source])],
        })
      } else {
        id = uid()
        db.definitions.push({ id, name, statement, domain, sources: [source] })
        p.capabilityIds.push(id)
        e.capabilities.push(scope(id))
      }
      if (row.intakeId) {
        const note = need(db.notes.find((n) => n.id === row.intakeId && n.owner === a.id))
        check(note.seq === row.intakeSeq, '备忘已修改，请重新核对', 'BASIS_CHANGED')
        check(!used.has(note.id), '备忘已在本稿中使用', 'DUPLICATE')
        if (!db.memoLinks.some((l) => l.edition === e.id && l.cap === id && l.note === note.id))
          db.memoLinks.push({ note: note.id, edition: e.id, cap: id, seq: note.seq })
      }
      if (row.asset) addUse(id, row.asset.id, row.asset.revision)
    }
    p.seq++
  } else if (f.action === 'public-snapshot') {
    const item = need(publicItems(db, p, a).find((x) => x.id === f.asset))
    check(item.revision === f.revision, '公共原件已变化', 'VERSION_CHANGED')
    const pin = e.pins.find((x) => x.assetId === item.id)
    if (pin && pin.revision !== item.revision) {
      check(!pin.uses.length, '请先核对已关联功能的修订')
      check(f.priorRevision === pin.revision, '本稿引用已变更，请重新核对', 'VERSION_CHANGED')
      pin.revision = item.revision
    }
    if (!pin) e.pins.push({ assetId: item.id, revision: item.revision, uses: [] })
    const ids = (db.publicByEdition[e.id] ??= [])
    if (!ids.includes(item.id)) ids.push(item.id)
  } else {
    const id = need(f.cap)
    const def = definition(id)
    if (f.action === 'define') {
      const name = field(f.name, 120)
      check(
        !e.capabilities.some((c) => c.capabilityId !== id && definition(c.capabilityId).name === name),
        '本稿已有同名功能',
      )
      check(
        saveDefinition(id, {
          ...def,
          name,
          domain: field(f.domain, 80),
          statement: field(f.statement),
          requirement: f.requirement?.trim(),
          variation: f.variation?.trim(),
        }),
        '内容未变化',
      )
    } else if (f.action === 'retire') {
      check(
        !e.edges.some((edge) => edge.fromCap === id || edge.toCap === id),
        '请先核对该功能与其他功能的依赖',
      )
      e.capabilities = e.capabilities.filter((c) => c.capabilityId !== id)
      db.memoLinks = db.memoLinks.filter((l) => l.edition !== e.id || l.cap !== id)
      for (const pin of e.pins) {
        if (pin.uses.some((u) => u.capabilityId === id)) keep(pin.assetId)
        pin.uses = pin.uses.filter((u) => u.capabilityId !== id)
      }
      review.mandatory = review.mandatory.filter((k) => !k.startsWith(id + '.'))
      delete review.checks[id]
      tidy()
    } else if (f.action === 'create') {
      const item = register(db, a, f)
      addUse(id, item.id, item.revision)
    } else {
      const asset = need(f.asset),
        revision = need(f.revision)
      const item = referenceable(db, a, e, asset, revision)
      check(item.category === f.category && inProduct(asset), '请选择本产品当前类别中的原件')
      const pin = e.pins.find((x) => x.assetId === asset)
      if (f.action === 'revise') {
        check(
          pin &&
            pin.uses.some((u) => u.capabilityId === id) &&
            pin.revision === revision &&
            item.owner === a.id &&
            item.revision === revision &&
            !item.draft &&
            !item.working &&
            String(item.seq ?? 1) === f.assetSeq,
          '原件有更新或正在编辑，请重新核对',
          'VERSION_CHANGED',
        )
        const files = JSON.parse(f.files ?? '[]') as { body: string; path: string }[]
        check(
          Array.isArray(files) &&
            new Set(files.map((f) => f.path)).size === files.length &&
            files.every((f) => validFile(f.path) && f.body.trim() && !f.body.includes('\0')),
          '请核对目录内容',
        )
        const original = need(item.revisions.find((r) => r.revision === revision))
        const before = (original.files ?? []).map((x) => [x.path, x.body])
        check(
          f.body?.trim() &&
            (f.body !== original.body ||
              !isDeepStrictEqual(
                before,
                files.map((x) => [x.path, x.body]),
              )),
          '请修改内容后再保存',
        )
        item.draft = f.body
        item.draftFiles = files.map((x) => ({ path: x.path, body: x.body, fileId: uid() }))
        editAsset(db, a, 'revise', { id: item.id, body: need(f.body), revision })
        item.seq = (item.seq ?? 1) + 1
        pin.revision = item.revision
        for (const u of pin.uses) u.assertionIds = []
      } else if (f.action === 'link') {
        check(!pin?.uses.some((u) => u.capabilityId === id), '该功能已关联原件')
        check((pin?.revision ?? item.revision) === revision, '原件已更新，请重新选择', 'VERSION_CHANGED')
        addUse(id, asset, revision)
      } else {
        check(pin && pin.uses.some((u) => u.capabilityId === id), '本功能未关联此原件')
        if (f.action === 'unlink') {
          check(pin.revision === revision, '本稿使用的修订已变更', 'VERSION_CHANGED')
          keep(asset)
          pin.uses = pin.uses.filter((u) => u.capabilityId !== id)
          tidy()
        } else {
          check(
            f.action === 'upgrade' &&
              pin.revision === f.from &&
              item.revision === revision &&
              pin.revision !== revision,
            '请重新核对变更范围',
            'VERSION_CHANGED',
          )
          pin.revision = revision
          for (const u of pin.uses) u.assertionIds = []
        }
      }
    }
  }
  refreshSummary(
    db,
    e,
    review,
    !review.batchId && !review.sample && (!review.clauses.length || !!review.fromCatalogue),
  )
  delete review.preview
  db.previews = db.previews.filter((x) => x.draftId !== e.id)
  db.reviews[e.id] = review
  e.seq++
  return '已保存到 ' + e.version + ' 工作稿'
}

// Receipt lookup must observe the same access boundary as the original command.
export function receiptSources(db: Workspace, f: Fields): ItemRef[] {
  if (f.action === 'import')
    return (JSON.parse(need(f.rows)) as Candidate[]).flatMap((row) =>
      row.asset ? [{ id: row.asset.id, revision: row.asset.revision }] : [],
    )
  if (f.action === 'create' || f.action === 'public' || f.action === 'register-new') {
    const item = need(db.assets[0])
    return [{ id: item.id, revision: item.revision }]
  }
  return f.asset && f.revision ? [{ id: f.asset, revision: f.revision }] : []
}
export function mayReadReceipt(db: Workspace, a: Person, target: string, sources: ItemRef[] | undefined) {
  if (
    !canOwnProduct(a, db.presetEnabled) ||
    !db.products.some((p) => p.id === target && p.ownerRef === a.id) ||
    !sources
  )
    return false
  const available = new Map(readableAssets(db, a).map((x) => [x.id, x]))
  return sources.every((s) =>
    available.get(s.id)?.revisions.some((r) => r.revision === s.revision && !r.blocked),
  )
}
