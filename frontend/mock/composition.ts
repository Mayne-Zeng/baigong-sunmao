import { independent } from './work.ts'
import { detail } from './assetHttp.ts'
import { randomUUID as uid } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type * as W from '../src/shared/wire.ts'
import type { Fields, Person } from '../src/work/types.ts'
import { topics } from '../src/product/model.ts'
import { standardTopics, standardDraft } from '../src/product/topics.ts'
import { check, need, type Workspace } from './work.ts'
import { packageView, reviewEdition } from './edition.ts'
import { scope, useOf } from './catalog.ts'
import type { Call } from './protocol.ts'
import { resolveReference } from './references.ts'

export type Sync = W.SyncStatus & { draft: string; repositoryRef: string; requestId: string }
function standardView(db: Workspace, a: Person, draft: string) {
  const e = need(db.editions.find((x) => topics.some((_, i) => standardDraft(x.id, i) === draft)))
  const i = topics.findIndex((_, i) => standardDraft(e.id, i) === draft)
  const view = packageView(db, e.id)
  const r = view.review
  const clause = need(r.clauses[i])
  check(
    !r.batchId || view.owner === a.id || r.delegate === a.id || clause.approved,
    '需要资料授权',
    'ACCESS_DENIED',
  )
  const sources: W.Source[] =
    r.batchId && view.owner !== a.id && r.delegate !== a.id
      ? []
      : r.sources
          .filter((x) => x.topic === i && !x.withdrawn && x.sourceId)
          .map((x) => ({
            sourceId: need(x.sourceId),
            revision: need(x.revision),
            locationRef: need(x.locationRef),
          }))
  if (clause.reference) sources.push(clause.reference)
  const row: W.Standard = {
    id: draft,
    seq: clause.seq ?? 1,
    state: clause.approved ? 'confirmed' : 'editing',
    contentRef: clause.revision,
    topic: need(standardTopics[i]),
    sources,
    standardId: 'standard-' + i,
    revision: clause.revision,
  }
  return { view, clause, i, row }
}
export function readComposition(db: Workspace, a: Person, call: Call) {
  const { params, op } = call
  if (op === 'standard') return standardView(db, a, need(params.draftId)).row
  if (op === 'syncStatus') {
    const { id, state, commitRef, checkedAt } = need(db.syncs.find((x) => x.id === params.syncId))
    return { id, state, commitRef, checkedAt }
  }
  if (op === 'viewCode') {
    const f = call.body as W.NewCommit
    check(f.kind === 'release')
    const release = need(db.releases.find((x) => x.releaseId === f.releaseId))
    const e = need(db.editions.find((x) => x.id === release.draftId && x.state === 'published'))
    const pin = need(
      e.code.find(
        (x) => x.repositoryRef === f.repositoryRef && x.commitRef === f.commitRef && x.module === f.module,
      ),
    )
    check(pin.adaptationRef === f.locatorRef)
    return {
      source: { sourceId: pin.repositoryRef, revision: pin.commitRef, locationRef: pin.adaptationRef },
      excerpt: ('// ' + pin.commitRef + '\nexport const moduleName = ' + JSON.stringify(pin.module)).slice(
        f.offset ?? 0,
      ),
    }
  }
  const preview = need(db.previews.find((x) => x.previewId === params.previewId))
  const e = need(
    db.editions.find(
      (x) => x.id === preview.draftId && x.seq === preview.seq && x.manifestRef === preview.manifestRef,
    ),
  )
  return {
    preview,
    snapshot: e,
    proposed: [],
    retestRefs: e.pins.flatMap((p) => p.uses.filter((u) => !u.assertionIds.length).map((u) => u.useId)),
    unchangedAssetIds: [],
  }
}
export function writeComposition(db: Workspace, a: Person, c: Call, traceId: string) {
  const { op, params, body } = c
  const version = (seq: number) => check(c.version === seq, '有更新', 'VERSION_CHANGED')
  const ref = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  if (op === 'draftStandard') {
    const f = body as W.StandardInput
    const id = need(f.targetDraft)
    const v = packageView(db, id)
    const p = need(
      db.products.find((p) => p.id === params.productId && p.id === v.edition.productId && p.ownerRef === a.id),
    )
    version(p.seq)
    check(v.edition.seq === f.targetSeq, '有更新', 'VERSION_CHANGED')
    check(
      v.edition.state === 'editing' &&
        !v.review.batchId &&
        !v.review.sources.length &&
        !v.review.clauses.length &&
        !f.sourceRefs.length,
    )
    const index = standardTopics.indexOf(f.topic)
    v.review.clauses = topics.map((name, i) => ({
      name,
      text: i === index ? f.text : '',
      source: i === index ? '维护人录入' : '待填写',
      revision: uid(),
      approved: false,
    }))
    v.review.decision = '人工编制'
    db.reviews[id] = v.review
    p.seq++
    v.edition.seq++
    return standardView(db, a, standardDraft(id, index)).row
  }
  if (op === 'editStandard' || op === 'confirmStandard') {
    const draftId = need(params.draftId)
    const { view, clause, i, row } = standardView(db, a, draftId)
    const { review: r, edition: e, owner } = view
    version(row.seq)
    check(e.state === 'editing')
    if (op === 'editStandard') {
      const f = body as W.StandardInput
      check(
        f.topic === row.topic && f.targetDraft === e.id && f.targetSeq === e.seq,
        '版本已变更',
        'VERSION_CHANGED',
      )
      const source = need(f.sourceRefs.at(-1))
      check(isDeepStrictEqual(f.sourceRefs.slice(0, -1), row.sources))
      const external = source.sourceId !== draftId
      let basis: string
      if (external) {
        const asset = need(db.assets.find((x) => x.id === source.sourceId))
        const original = need(asset.revisions.find((x) => x.revision === source.revision && !x.blocked))
        check(
          !r.membership && f.text === original.body && source.locationRef === detail(asset, original).files[0]?.id,
          '固定原件不一致',
          'BASIS_CHANGED',
        )
        basis = asset.name + ' · ' + original.revision
      } else {
        check(source.revision === row.revision)
        basis = ref('standard-source', draftId, source.locationRef)
      }
      reviewEdition(db, a, op, { id: e.id, index: String(i), text: f.text, basis })
      clause.reference = external ? source : undefined
      clause.seq = row.seq + 1
      return standardView(db, a, draftId).row
    }
    const f = body as W.ConfirmStandard
    check(
      !clause.approved &&
        (f.kind === 'managed'
          ? !clause.reference && f.contentRef === row.contentRef
          : clause.reference?.sourceId === f.assetId &&
            clause.reference.revision === f.revision &&
            clause.reference.locationRef === f.locatorRef),
      '核准内容已变化',
      'VERSION_CHANGED',
    )
    for (const x of r.clauses)
      if (x.reference) {
        const asset = need(db.assets.find((item) => item.id === x.reference?.sourceId))
        check(
          independent(db, a.id, asset.owner) &&
            asset.revisions.some((v) => v.revision === x.reference?.revision && !v.blocked && v.body === x.text),
          '原件失效或不能自验',
          'ACCESS_DENIED',
        )
      }
    const decision = JSON.parse(ref('standard-approval', e.id, f.decisionRef)) as Fields
    check(
      independent(db, a.id, owner, r.author, r.resolvedBy, ...(r.conflicts ?? []).map((k) => k.actor)) &&
        r.decision &&
        r.clauses.length === 6 &&
        r.clauses.every((x) => x.text.trim() && !x.needsReview) &&
        decision.basis &&
        decision.typeBasis,
    )
    check(r.clauses.map((x) => x.revision).join('~') === decision.revisions, '修订有变更', 'VERSION_CHANGED')
    if (r.clauses.every((x) => x === clause || x.approved)) reviewEdition(db, a, op, { ...decision, id: e.id })
    else {
      clause.approved = true
      e.seq++
      delete r.preview
      db.reviews[e.id] = r
    }
    clause.seq = row.seq + 1
    return { draftId, productId: e.productId, standardId: row.standardId, revision: row.revision, seq: clause.seq }
  }
  if (op === 'syncCode') {
    const f = body as W.GitSync
    const { id, seq } = JSON.parse(ref('sync-scope', f.repositoryRef, f.scopeRef))
    const module = ref('repository', 'module', f.repositoryRef)
    const { edition: e } = packageView(db, id)
    check(e.seq === seq, '有更新', 'VERSION_CHANGED')
    reviewEdition(db, a, op, { id, module, commit: f.commitRef })
    need(e.code.at(-1)).repositoryRef = f.repositoryRef
    const syncId = uid(),
      requestId = uid()
    db.syncs.push({
      id: syncId,
      requestId,
      draft: id,
      repositoryRef: f.repositoryRef,
      state: 'verified',
      commitRef: f.commitRef,
      checkedAt: new Date().toISOString(),
    })
    return { requestId, syncId, family: 'sync', state: 'accepted', traceId }
  }
  const id = need(params.draftId)
  const { edition: e } = packageView(db, id)
  version(e.seq)
  if (op === 'editEdition') {
    const f = body as W.EditionChange
    const cap = need(f.capabilities.at(-1)).capabilityId
    check(
      isDeepStrictEqual(f, {
        capabilities: [...e.capabilities, scope(cap)],
        standards: e.standards,
        edges: e.edges,
        code: e.code,
      }),
    )
    reviewEdition(db, a, op, { id, cap })
  } else if (op === 'pin') {
    const f = body as W.PinChange
    const asset = need(db.assets.find((x) => x.id === f.assetId))
    if (f.action === 'remove') {
      check(ref('remove', id, f.confirmationRef) === asset.id)
      reviewEdition(db, a, op, { id, asset: asset.id, revision: asset.revision })
    } else {
      const caps = f.uses.map((u) => u.capabilityId)
      check(
        caps.length &&
          new Set(caps).size === caps.length &&
          caps.every((cap) => e.capabilities.some((x) => x.capabilityId === cap)),
      )
      check(
        isDeepStrictEqual(
          f.uses,
          caps.map((cap) => useOf(cap, asset.category, asset.id)),
        ),
      )
      reviewEdition(db, a, op, {
        id,
        asset: asset.id,
        revision: f.revision,
        ...Object.fromEntries(caps.map((k) => [k, 'on'])),
      })
    }
  } else {
    check(op === 'submitAssertion')
    const f = body as W.AssertionInput
    const u = need(e.pins.flatMap((x) => x.uses).find((u) => u.useId === f.useId))
    const actual = JSON.parse(ref('actual', id, f.actualProofRef))
    const cap = ref('scenario', id, f.scenarioRef)
    check(cap === u.capabilityId && typeof actual.observed === 'string' && typeof actual.reason === 'string')
    reviewEdition(db, a, op, {
      id,
      cap,
      evidence: f.assertionId,
      expected: ref('expected', id, f.expectedRef),
      observed: actual.observed,
      result: actual.result,
      reason: actual.reason,
      [u.useId]: 'on',
    })
  }
  return e
}
