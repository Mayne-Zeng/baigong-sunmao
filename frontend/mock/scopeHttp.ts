import { definitionFor } from '../src/product/model.ts'
import { canSeeCandidate } from './operations.ts'
import { randomUUID as uid } from 'node:crypto'
import type { Call } from './protocol.ts'
import { need, check, type Workspace } from './work.ts'
import { registerReference, resolveReference } from './references.ts'
import { scopes } from './links.ts'
import { instance } from './instances.ts'
import { dependencies } from './dependencies.ts'
import type * as W from '../src/shared/wire.ts'
import type { Person } from '../src/work/types.ts'

function deliverable(db: Workspace, id: string) {
  const release = db.releases.find((x) => x.releaseId === id)
  const e = db.editions.find(
    (x) => x.id === release?.draftId && x.state === 'published' && x.manifestRef === release.manifestRef,
  )
  return (
    !!e &&
    e.capabilities.length > 0 &&
    e.pins.length > 0 &&
    !dependencies(db.assets, e.pins).issues.length &&
    e.pins.every((pin) =>
      db.assets.some(
        (x) => x.id === pin.assetId && x.revisions.some((r) => r.revision === pin.revision && !r.blocked),
      ),
    )
  )
}
export type ScopeReview = {
  reviewId: string
  project: string
  releases: string[]
  state: 'pass' | 'blocked'
  blockers: W.Blocker[]
  paths: W.Source[][]
}
export function scopeRead(db: Workspace, a: Person, c: Call) {
  if (c.op === 'conflictDetail') {
    const review = need(
      db.scopeReviews.find(
        (r) =>
          r.reviewId === c.params.detailRef &&
          r.state === 'blocked' &&
          db.projects.list.some((p) => p.id === r.project && p.owner === a.id),
      ),
    )
    if (review.paths.length === 2) return { visibility: 'both', paths: review.paths }
    return { visibility: 'limited', available: review.paths.flat() }
  }
  const f = c.body as W.ImpactQuery
  const asset = need(
    db.assets.find(
      (x) => x.id === f.origin.sourceId && x.revisions.some((r) => r.revision === f.origin.revision && !r.blocked),
    ),
  )
  const row = db.ops.candidates.find(
    (x) => x.id === f.proposedRef && x.asset === asset.id && x.revision === f.origin.revision,
  )
  if (row) {
    check(
      canSeeCandidate(db, a, row) && !['需重比', '来源失效'].includes(row.state),
      '不可查阅该候选',
      'ACCESS_DENIED',
    )
    return {
      items: row.paths
        .filter((x) => x.owner === a.id)
        .map((x) => ({ id: x.id, label: x.name, state: x.decision ?? 'affected', seq: x.seq ?? 1 })),
    }
  }
  const e = need(
    db.editions.find(
      (x) =>
        x.id === f.proposedRef &&
        x.pins.some((pin) => pin.assetId === asset.id && pin.revision === f.origin.revision),
    ),
  )
  return {
    items: e.pins
      .filter((pin) => dependencies(db.assets, [pin]).paths.get(asset.id)?.revision === f.origin.revision)
      .flatMap((pin) =>
        pin.uses.map((u) => ({
          id: u.useId,
          label: need(definitionFor(db.definitions, e.capabilities, u.capabilityId)).name,
          state: 'review',
          revision: pin.revision,
        })),
      ),
  }
}
export function scopeWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { body, op, params } = c
  if (op === 'analyzeImpact') {
    const f = body as W.ImpactStart
    const row = need(
      db.ops.candidates.find(
        (x) =>
          x.id === f.proposedRef &&
          x.revision === f.origin.revision &&
          x.asset === f.origin.sourceId &&
          x.draft === f.conversationId,
      ),
    )
    check(row.assignee === a.id && row.paths.length && !['来源失效', '需重比'].includes(row.state))
    scopeRead(db, a, c)
    const model = db.ai.override || db.ai.primary
    if (model && model !== db.ai.denied) {
      for (const path of row.paths.filter((x) => x.owner === a.id)) {
        path.suggestion =
          path.basis === '已接收'
            ? '先核实是否实际装载，不能据接收记录认定使用。'
            : path.basis === '间接引用'
              ? '核对共用定义和适用条件，未确认前保留复测要求。'
              : path.basis === '单项借用'
                ? '按借用清单检查主件与运行依赖，不改变产品采用记录。'
                : '沿原修订复核用例和反例，保留复测依据。'
      }
    }
    const requestId = uid()
    db.operationJobs.push({ id: requestId, actor: a.id, target: { kind: 'impact', changeId: row.id } })
    return { requestId, state: 'accepted', traceId }
  }
  const p = need(db.projects.list.find((x) => x.id === params.projectId && x.owner === a.id))
  const ref = (kind: string, id: string) => resolveReference(db, a, kind, p.id, id)
  if (op === 'connect') {
    const f = body as W.ProjectConnect
    p.endpoint = ref('endpoint', f.endpointRef)
    p.mapping = ref('mapping', f.mappingRef)
    for (const g of db.grants.filter((g) => g.grant.instanceId === p.instanceId)) g.grant.state = 'revoked'
    for (const x of db.projects.connections.filter((x) => x.project === p.id)) {
      x.read = false
      x.model = false
      x.write = false
      x.epoch++
    }
    p.configuration = { ...p.configuration, seq: (p.configuration?.seq ?? 1) + 1, ref: uid() }
    return instance(db, p)
  }
  if (op === 'reviewCombination') {
    const f = body as W.Combination
    const issues: W.Blocker[] = [],
      paths: W.Source[][] = []
    const releases = f.releaseIds.map((id) => need(db.releases.find((x) => x.releaseId === id)))
    const editions = releases.map((r) => need(db.editions.find((x) => x.id === r.draftId)))
    const all = [...editions.flatMap((x) => x.pins), ...f.borrowed]
    check(
      all.length &&
        (!f.templateRef ||
          db.projects.templates.some(
            (t) => t.id === f.templateRef && t.refs.join('~') === f.releaseIds.join('~'),
          )),
    )
    if (releases.some((x) => !x.accepting && !p.refs.includes(x.releaseId)))
      issues.push({ code: 'unsupported', reason: '存在已停止接收的版本' })
    if (new Set(releases.map((x) => x.productId)).size !== releases.length)
      issues.push({ code: 'duplicate', reason: '同一产品不能组合多个版本' })
    for (const dep of f.borrowed)
      if (!p.loans?.some((x) => x.assetId === dep.assetId && x.revision === dep.revision))
        issues.push({ code: 'loan', reason: '借用范围未核实' })
    const graph = dependencies(db.assets, all)
    for (const reason of graph.issues) issues.push({ code: 'dependency', reason })
    const mismatch = all.find((pin) => all.some((x) => pin.assetId === x.assetId && pin.revision !== x.revision))
    if (mismatch) {
      for (const pin of [
        mismatch,
        need(all.find((x) => x.assetId === mismatch.assetId && x.revision !== mismatch.revision)),
      ]) {
        paths.push([
          {
            sourceId: pin.assetId,
            revision: pin.revision,
            locationRef: editions.find((e) => e.pins.some((x) => x === pin))?.manifestRef ?? p.id,
          },
        ])
      }
    }
    const reviewId = uid()
    const state = issues.length ? 'blocked' : 'pass'
    db.scopeReviews.push({ reviewId, project: p.id, releases: f.releaseIds, state, blockers: issues, paths })
    p.combination = { reviewId, state, releases: f.releaseIds, issues: issues.map((x) => x.reason) }
    return { reviewId, state, blockers: issues, proofRef: reviewId }
  }
  if (op === 'recordIntake') {
    const f = body as W.IntakeProof
    check(p.mode === '整版' && p.refs.includes(f.releaseId))
    const data = JSON.parse(ref('intake-proof', f.externalRef))
    check(typeof data.number === 'string' && data.number.trim() && typeof data.version === 'string')
    check(!p.confirmedScopes?.includes(f.releaseId), '已确认的范围不能覆盖', 'BASIS_CHANGED')
    const verified =
      deliverable(db, f.releaseId) &&
      db.releases.some((r) => r.releaseId === f.releaseId && r.version === data.version)
    const previous = p.acceptances?.find((x) => x.releaseId === f.releaseId && x.verified)
    check(
      !previous || (!previous.rows && data.rows && data.number === previous.evidence && verified),
      '该接收记录已核实，需使用同一签收依据补录范围',
    )
    if (data.rows) {
      const release = need(db.releases.find((x) => x.releaseId === f.releaseId))
      const e = need(db.editions.find((x) => x.id === release.draftId && x.state === 'published'))
      const rows = data.rows as import('../src/projects/model.ts').PhaseRecord[]
      check(
        typeof data.approval === 'string' &&
          data.approval.trim() &&
          Array.isArray(rows) &&
          rows.length === e.capabilities.length &&
          e.capabilities.every((c) => rows.some((x) => x.asset === c.capabilityId)),
      )
      const proofs = new Set<string>()
      for (const row of rows) {
        check(
          Object.values(row).every((x) => typeof x === 'string') &&
            ['build', 'carry', 'later', 'disabled'].includes(row.action),
        )
        if (row.action === 'carry') {
          check(row.prior?.trim() && row.compatibility?.trim())
          row.priorRef = registerReference(db, a, {
            kind: 'prior-acceptance',
            subject: row.asset,
            text: row.prior!,
          }).ref
          row.compatibilityRef = registerReference(db, a, {
            kind: 'compatibility',
            subject: row.asset,
            text: row.compatibility!,
          }).ref
        }
        if (row.test) {
          check(row.action === 'build' && row.test.trim() && !proofs.has(row.test))
          proofs.add(row.test)
        }
      }
    }
    const evidence = data.number
    const id = previous?.id ?? uid()
    p.acceptances = [
      ...(p.acceptances ?? []).filter((x) => x.releaseId !== f.releaseId),
      {
        id,
        releaseId: f.releaseId,
        evidence,
        version: data.version,
        verified,
        rows: verified ? data.rows : undefined,
        approval: verified ? data.approval : undefined,
      },
    ]
    return { id, state: verified ? 'verified' : 'insufficient', evidenceRef: f.externalRef }
  }
  check(op === 'bindScope')
  const f = body as W.ScopeInput
  const binding = need(
    scopes(db, p, f.kind === 'package' ? f.releaseId : undefined).find(
      (s) => s.kind === f.kind && (f.kind !== 'package' || (s.kind === 'package' && s.releaseId === f.releaseId)),
    ),
  )
  if (f.kind === 'package') {
    const review = need(
      db.scopeReviews.find(
        (x) =>
          x.project === p.id &&
          x.reviewId === f.reviewId &&
          x.state === 'pass' &&
          x.releases.join('~') === p.refs.join('~'),
      ),
    )
    check(
      deliverable(db, f.releaseId) &&
        !p.confirmedScopes?.includes(f.releaseId) &&
        review.releases.includes(f.releaseId) &&
        f.phase === p.id &&
        p.acceptances?.some(
          (x) => x.releaseId === f.releaseId && x.id === f.intakeId && x.verified && x.approval && x.rows?.length,
        ),
    )
    const release = need(db.releases.find((x) => x.releaseId === f.releaseId && x.manifestRef === f.baselineRef))
    check(release.accepting || p.refs.includes(release.releaseId))
    check(binding.kind === 'package')
    ;(p.lockedPhases ??= {})[f.releaseId] = structuredClone(binding.capabilities)
    for (const row of db.grants.filter((g) => g.grant.instanceId === p.instanceId)) row.grant.state = 'revoked'
    for (const x of db.projects.connections.filter((x) => x.project === p.id)) {
      x.read = false
      x.write = false
      x.model = false
      x.epoch++
    }
  } else if (f.kind === 'loan')
    check(
      f.manifestRef === p.id &&
        f.assetId === p.refs[0] &&
        f.revision === p.refs[1] &&
        f.taskRef === p.taskRef &&
        ref('loan', f.permitRef) === p.materials &&
        ref('loan-check', f.checksRef) === p.refs.join('~'),
    )
  else check(f.originalScopeRef === p.refs[0])
  p.confirmedScopes = [...new Set([...(p.confirmedScopes ?? []), binding.id])]
  return binding
}
