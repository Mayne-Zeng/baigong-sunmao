import { taskView, visibleProjects } from './projects.ts'
import { canSeeCandidate } from './operations.ts'
import { detail } from './assetHttp.ts'
import { randomUUID as uid } from 'node:crypto'
import type * as W from '../src/shared/wire.ts'
import type { Fields, Person } from '../src/work/types.ts'
import { status } from '../src/operations/model.ts'
import type { Call } from './protocol.ts'
import { need, check, type Workspace } from './work.ts'
import { resolveReference } from './references.ts'
import { operate } from './operations.ts'

function qualification(
  db: Workspace,
  id: string,
  revision: string,
  purpose: W.Qualification['purpose'] = 'share',
  person?: string,
): W.Qualification {
  const asset = need(
    db.assets.find(
      (x) =>
        x.id === id && x.category === 'skill' && x.revisions.some((r) => r.revision === revision && !r.blocked),
    ),
  )
  const q = db.ops.qualifications.find((x) => x.id === id && x.revision === revision)
  const score = q && status(q)
  const granted =
    purpose === 'recommend'
      ? score?.recommended
      : purpose === 'trial'
        ? q?.permits.some((x) => x.person === person && Date.parse(x.expires) > Date.now())
        : score?.shared
  return {
    assetId: id,
    revision,
    purpose,
    state: q?.paused ? 'suspended' : granted ? 'granted' : 'pending',
    epoch: q?.epoch ?? 1,
    proofRef: q?.assessment?.id ?? asset.id,
  }
}
export function reportRead(db: Workspace, a: Person, c: Call) {
  const { op, params: p } = c
  if (op === 'qualification') {
    check(p.scopeRef === p.assetId)
    return qualification(db, need(p.assetId), need(p.revision), p.purpose as W.Qualification['purpose'], a.id)
  }
  if (op === 'assessment') {
    const x = need(db.ops.qualifications.find((q) => q.assessment?.id === p.assessmentId)?.assessment)
    const [correctness, stability, reuse, value, maintenance] = x.values
    return {
      state: 'evaluated',
      score: x.score,
      mandatory: true,
      dimensions: { correctness, stability, reuse, value, maintenance },
      evidenceRef: x.id,
    }
  }
  if (op === 'maturity') {
    need(visibleProjects(db, a).find(project => project.id === p.projectId))
    const rows = db.ops.levels.filter((x) => x.project === p.projectId)
    const x = need(rows.at(-1))
    return { periodId: x.period, level: x.level, peak: Math.max(...rows.map((x) => x.level)), reviewRef: x.id }
  }
  const f = c.body as W.MetricsQuery
  const { scopeRef, periodId } = f
  const scopeProjects = visibleProjects(db, a).filter((p) => scopeRef === 'workspace' || p.id === scopeRef)
  check(scopeRef === 'workspace' || scopeProjects.length > 0, '当前项目不可访问', 'ACCESS_DENIED')
  if (f.metric === 'reuse') {
    const details: W.Row[] = []
    const seen = new Set<string>()
    for (const project of scopeProjects) {
      const view = taskView(db, project.id, a)
      if (!view.matches || !view.connection.read || view.connection.paused) continue
      for (const r of view.receipts) {
        if (
          !r.auditor ||
          r.withdrawn ||
          !r.execution ||
          !r.confirmedExample ||
          !r.inclusionId ||
          r.loadRef !== project.loadId ||
          r.time.slice(0, 7) !== periodId
        )
          continue
        if (r.owner !== a.id && r.auditor !== a.id && project.owner !== a.id) continue
        const source = db.ops.candidates.find(
          (x) => x.id === r.inclusionId && canSeeCandidate(db, a, x) && ['已纳入', '部分纳入'].includes(x.state),
        )
        if (
          !source ||
          !source.revision ||
          !source.sources.length ||
          !source.sources.every((key) =>
            db.projects.receipts.some(
              (x) => x.project !== project.id && x.id === key && !x.withdrawn && x.share && x.auditor,
            ),
          )
        )
          continue
        const release = db.releases.find(
          (x) => x.draftId === source.draft && x.accepting && project.refs.includes(x.releaseId),
        )
        if (!release || !view.items.some((x) => x.id === source.asset && x.revision === source.revision)) continue
        const unique = project.id + '~' + source.id + '~' + r.execution
        if (seen.has(unique)) continue
        seen.add(unique)
        details.push({
          id: r.id,
          state: 'verified',
          revision: source.revision,
          label: [project.name, project.task, release.version, r.event, r.execution, r.confirmedExample].join(
            ' · ',
          ),
        })
      }
    }
    if (op === 'trace') return { periodId, scopeRef, details, complete: true }
    return { periodId, state: 'verified', count: details.length, evidenceRef: details[0]?.id ?? a.id }
  }
  const permitted = new Set(scopeProjects.map((project) => project.id))
  const included = (row: { project: string; period: string }) =>
    permitted.has(row.project) && row.period === periodId
  const rows = db.ops.firsts.filter(included)
  const costs = db.ops.costs.filter(included)
  const scope = scopeRef === 'workspace' ? 'all' : scopeRef
  const evidenceRef = a.id
  const pending = rows.some((x) => x.result === '待验')
  if (op === 'trace') {
    if (f.metric === 'first_pass')
      return {
        periodId,
        scopeRef,
        complete: !pending,
        details: rows.map((x, i) => ({
          id: scope + '-' + i,
          label: x.task + ' · ' + x.proof,
          state:
            x.result === '通过'
              ? 'passed'
              : x.result === '待验'
                ? 'pending'
                : x.result === '撤回'
                  ? 'withdrawn'
                  : 'failed',
        })),
      }
    if (f.metric === 'labor')
      return {
        periodId,
        scopeRef,
        complete: costs.every((x) => x.maintenance !== undefined),
        details: costs.map((x, i) => ({
          id: scope + '-' + i,
          label: x.source,
          state: x.maintenance === undefined ? 'unknown' : 'recorded',
        })),
      }
    return { periodId, scopeRef, complete: false, details: [] }
  }
  if (f.metric === 'first_pass')
    return rows.length
      ? {
          periodId,
          evidenceRef,
          state: pending ? 'provisional' : 'verified',
          denominator: rows.length,
          numerator: rows.filter((x) => x.result === '通过').length,
        }
      : { periodId, evidenceRef, state: 'not_applicable' }
  if (f.metric === 'labor' && costs.length && costs.every((x) => x.maintenance !== undefined))
    return {
      periodId,
      evidenceRef,
      state: 'verified',
      value: costs.reduce((n, x) => n + ((x.saved - x.maintenance!) * x.share) / 100, 0),
      unit: 'hour',
    }
  return { periodId, evidenceRef, state: 'incomplete' }
}
export function reportWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { params: p, body, op } = c
  const text = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  const fields = (kind: string, subject: string, id: string) => {
    const f = JSON.parse(text(kind, subject, id)) as Fields
    check(f && Object.values(f).every((x) => typeof x === 'string'))
    return f
  }
  const success = (id: string, seq: number) => ({ id, seq, state: 'recorded', traceId })
  if (op === 'registerCost') {
    const f = body as W.Cost
    const input = fields('allocation', f.sourceRef, f.allocationRef)
    const source = text('cost', f.periodId, f.sourceRef)
    operate(db, a, op, { ...input, source, period: f.periodId })
    return success(f.allocationRef, 1)
  }
  if (op === 'reviewMaturity') {
    const f = body as W.ReviewPoint
    const project = need(p.projectId)
    check(f.scopeRef === project)
    operate(db, a, op, { ...fields('maturity', project, f.evidenceRef), project, period: f.periodId })
    need(db.ops.levels.at(-1)).id = f.evidenceRef
    return reportRead(db, a, { ...c, op: 'maturity' })
  }
  const f = body as W.Trial | W.Usage | W.AssessmentStart | W.PublishAsset | W.SupportChange
  const id = need(p.assetId ?? (body as W.Usage).assetId)
  const revision = f.revision
  const current = qualification(db, id, revision)
  const epoch = current.epoch + 1
  const subject = id + '~' + revision
  let input: Fields = {}
  if ('cardRev' in f) {
    check(f.cardRev === '1' && f.conversationId === id)
    input = fields('evaluation', subject, f.evidenceRef)
  } else if ('grantRef' in f) {
    const asset = need(db.assets.find((x) => x.id === id))
    check(f.packageDigest === detail(asset, need(asset.revisions.find((r) => r.revision === revision))).digest)
    check(db.people.some((x) => x.writer && x.enabled && x.id === f.userRef && x.id !== a.id))
    input = { scope: text('trial', subject, f.grantRef), project: f.linkId, expires: f.validUntil }
  } else if ('channel' in f) {
    const project = need(p.projectId)
    check(f.channel === 'package' || f.channel === 'trial')
    if (f.channel === 'trial')
      check(
        db.ops.qualifications
          .find((q) => q.id === id && q.revision === revision)
          ?.permits.some(
            (t) =>
              t.id === f.permitId &&
              t.person === a.id &&
              t.project === project &&
              Date.parse(t.expires) > Date.now(),
          ),
        '试用许可无效',
        'TRIAL_INELIGIBLE',
      )
    input = {
      project,
      task: text('task-acceptance', project, f.targetId),
      proof: text('usage', subject, f.executionRef),
      accepted: text('accepted', f.executionRef, f.eligibilityRef),
      phase: f.channel === 'trial' ? '具名试用' : '正式采用',
    }
  } else {
    check(current.epoch === c.version, '共享状态已变化', 'VERSION_CHANGED')
    check(f.scopeRef === id)
    if ('approvalRef' in f) {
      check(current.proofRef === f.reviewRef)
      input = { basis: text('sharing', subject, f.approvalRef) }
    } else {
      check(f.purpose === 'share' && f.decision === (current.state === 'suspended' ? 'resume' : 'suspend'))
      input = { basis: text('sharing', subject, f.decisionRef) }
    }
  }
  operate(db, a, op, { ...input, id, revision })
  const q = need(db.ops.qualifications.find((x) => x.id === id && x.revision === revision))
  q.epoch = epoch
  if ('cardRev' in f) {
    const requestId = uid()
    need(q.assessment).id = requestId
    return { requestId, traceId, state: 'accepted' }
  }
  if ('grantRef' in f) {
    const permitId = uid()
    Object.assign(need(q.permits.at(-1)), { id: permitId, person: f.userRef })
    return success(permitId, epoch)
  }
  if ('channel' in f) return success(f.executionRef, epoch)
  return qualification(db, id, revision)
}
