import { randomUUID as uid } from 'node:crypto'
import type * as W from '../src/shared/wire.ts'
import type { Fields, Person } from '../src/work/types.ts'
import type { Candidate, Path } from '../src/operations/model.ts'
import type { Call } from './protocol.ts'
import { check, need, type Workspace } from './work.ts'
import { projectAction, taskView } from './projects.ts'
import { canSeeCandidate, findings, operate } from './operations.ts'
import { registerReference, resolveReference } from './references.ts'

export type OperationJob = { id: string; actor: string; target: W.JobTarget }
function candidate(db: Workspace, c: Candidate): W.Candidate {
  const release = need(db.releases.find((x) => x.releaseId === c.target))
  const base = need(db.editions.find((x) => x.id === release.draftId))
  const draft = c.draft ? need(db.editions.find((x) => x.id === c.draft)) : base
  const state =
    c.state === '已退回'
      ? 'returned'
      : c.state === '评审中'
        ? 'review'
        : c.state === '待认领'
          ? 'proposed'
          : ['来源失效', '需重比'].includes(c.state)
            ? 'invalid'
            : 'adopted'
  return {
    id: c.id,
    seq: c.seq ?? 1,
    draftId: draft.id,
    draftSeq: draft.seq,
    assetId: c.asset,
    baseRev: need(base.pins.find((x) => x.assetId === c.asset)).revision,
    proposalRef: c.proposalRef ?? c.id,
    reviewScope: release.productId,
    state,
    contributions: c.sources.map((id) => ({ id, label: id, state: 'confirmed' })),
  }
}
function impact(c: Candidate, p: Path): W.Impact {
  return {
    id: p.id,
    seq: p.seq ?? 1,
    changeId: c.id,
    pathId: p.id,
    path: [{ sourceId: c.asset, revision: need(c.revision), locationRef: p.id }],
    state: p.decision ?? 'affected',
    complete: p.stage === '已结案',
  }
}
function notice(p: Path): W.Notice {
  const state =
    p.stage === '待送达'
      ? 'undelivered'
      : p.stage === '待回复'
        ? 'delivered'
        : p.stage === '待复测'
          ? 'acknowledged'
          : p.stage === '已复测'
            ? 'retested'
            : 'closed'
  return { id: need(p.noticeId), seq: p.noticeSeq ?? 1, state }
}
function list(rows: W.Row[], p: Fields): W.Page {
  const start = p.cursor ? rows.findIndex((x) => x.id === p.cursor) : 0
  check(start >= 0 && !p.filterRef)
  const next = start + Number(p.limit ?? 50)
  return { items: rows.slice(start, next), next: rows[next]?.id }
}
export function improvementRead(db: Workspace, a: Person, c: Call) {
  const { op, params: p } = c
  const rows = findings(db, a)
  if (op === 'execution') {
    const r = need(
      taskView(db, need(p.projectId), a).receipts.find(
        (x) => x.id === p.executionId && x.authorityRef === p.authorityRef,
      ),
    )
    return {
      id: r.id,
      contextRef: r.project,
      state: r.withdrawn ? 'withdrawn' : r.auditor ? 'verified' : 'pending',
      history: (r.history ?? []).map((label, i) => ({ id: 'record-' + i, label, state: 'recorded' })),
    }
  }
  if (op === 'workInbox' || op === 'findings') {
    const items = rows.filter(
      (x) => op === 'workInbox' || (x.receipt === p.eventId && x.projectId === p.projectId),
    )
    return list(
      items.map((x) => ({ id: x.id, label: x.name, state: 'review', seq: x.seq })),
      p,
    )
  }
  if (op === 'item' || op === 'finding') {
    const item = need(rows.find((x) => x.id === (p.itemId ?? p.findingId)))
    const r = need(db.projects.receipts.find((x) => x.id === item.id))
    if (op === 'item')
      return {
        id: item.id,
        seq: r.seq,
        state: 'review',
        items: [{ id: item.assignee, label: item.name, state: 'assigned' }],
      }
    return {
      id: item.id,
      receiptId: r.id,
      disposition: item.match === 'existing' ? 'evidence' : item.match === 'review' ? 'review' : 'difference',
      executionBasisRef: r.id,
      comparisons: r.comparisons ?? [],
    }
  }
  if (op === 'candidates')
    return list(
      db.ops.candidates
        .filter((x) => canSeeCandidate(db, a, x))
        .map((x) => ({ id: x.id, seq: x.seq ?? 1, label: x.asset, state: candidate(db, x).state })),
      p,
    )
  const row = need(
    db.ops.candidates.find(
      (x) =>
        x.id === (p.candidateId ?? p.changeId) ||
        x.paths.some((y) => (p.itemId ? y.id === p.itemId : p.deliveryId && y.noticeId === p.deliveryId)),
    ),
  )
  check(canSeeCandidate(db, a, row), '不可查阅该候选', 'ACCESS_DENIED')
  if (op === 'candidate') return candidate(db, row)
  check(!['需重比', '来源失效'].includes(row.state))
  if (op === 'impactList')
    return list(
      row.paths
        .filter((x) => x.owner === a.id)
        .map((path) => ({
          id: path.id,
          label: path.name,
          state: impact(row, path).state,
          seq: path.seq ?? 1,
        })),
      p,
    )
  const path = need(row.paths.find((x) => (p.itemId ? x.id === p.itemId : x.noticeId === p.deliveryId)))
  check(path.owner === a.id, '不可查阅该路径', 'ACCESS_DENIED')
  return op === 'notice' ? notice(path) : impact(row, path)
}
export function improvementWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { params: p, body, op } = c
  const ref = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  const fields = (kind: string, subject: string, id: string) => {
    const f = JSON.parse(ref(kind, subject, id)) as Fields
    check(f && Object.values(f).every((x) => typeof x === 'string'))
    return f
  }
  const version = (seq: number) => check(c.version === seq, '已更新', 'VERSION_CHANGED')
  const result = (id: string, seq: number, state = 'recorded') => ({ id, seq, state, traceId })
  const accepted = (target: W.JobTarget) => {
    const id = uid()
    db.operationJobs.push({ id, target, actor: a.id })
    return { requestId: id, state: 'accepted', traceId }
  }
  if (['verifyExternal', 'correctEvidence', 'checkRecovery', 'verifyPause'].includes(op)) {
    const id = need(p.projectId)
    const task = taskView(db, id, a)
    check(task.connection.read, '请核对原任务授权', 'ACCESS_DENIED')
    if (op === 'verifyPause') {
      const f = body as W.Incident
      const r = need(
        task.receipts.find((x) => x.event === p.eventId && x.id === f.originalActionRef && x.owner === a.id),
      )
      ref('incident', r.id, f.evidenceRef)
      projectAction(db, a, 'pause', { id })
      return { id: r.id, state: 'verified', evidenceRef: f.evidenceRef }
    }
    const f = body as W.EvidenceInput
    const data = fields('execution', id, f.authorityRef)
    check(
      task.receipts.some((x) => x.id === data.receipt && !x.withdrawn),
      '没有核证权限',
      'ACCESS_DENIED',
    )
    const r = need(db.projects.receipts.find((x) => x.project === id && x.id === data.receipt && !x.withdrawn))
    if (op === 'checkRecovery') check(task.project.linkId === p.linkId && data.recovery === 'on')
    else check(r.event === f.eventId && f.executionRef === r.id)
    if (op === 'correctEvidence') check(f.corrects === r.id)
    projectAction(db, a, op, { ...data, id, receipt: r.id })
    r.authorityRef = f.authorityRef
    if (op === 'checkRecovery') return { id: r.id, state: 'verified', evidenceRef: f.authorityRef }
    return {
      ...accepted({ kind: 'external', executionId: r.id, authorityRef: f.authorityRef }),
      family: 'evidence',
      authorityRef: f.authorityRef,
      eventId: r.event,
    }
  }
  if (op === 'compare') {
    const f = body as W.Compare
    const item = need(findings(db, a).find((x) => x.projectId === p.projectId && x.receipt === p.eventId))
    const r = need(db.projects.receipts.find((x) => x.id === item.id))
    const e =
      f.mode === 'target'
        ? need(
            db.editions.find((e) => e.id === f.draftId && e.seq === f.draftSeq && e.productId === item.productId),
          )
        : undefined
    const row = {
      id: e?.id ?? r.id,
      label: e?.version ?? item.actual,
      state: f.mode,
      revision: e?.pins.find((x) => x.assetId === r.asset)?.revision ?? item.sourceRev,
    }
    r.comparisons = [...(r.comparisons ?? []).filter((x) => x.id !== row.id), row]
    return accepted({ kind: 'compare', findingIds: [r.id] })
  }
  if (op === 'editItem') {
    const f = body as W.ItemEdit
    const id = need(p.itemId)
    const r = need(db.projects.receipts.find((x) => x.id === id))
    version(r.seq)
    check(f.action === 'handoff')
    operate(db, a, op, { id, person: ref('handoff', id, f.evidenceRef) })
    return result(id, ++r.seq)
  }
  if (op === 'confirmShare') {
    const f = body as W.Review
    const id = need(p.candidateId)
    const r = need(db.projects.receipts.find((x) => x.id === id && x.owner === a.id))
    version(r.seq)
    check(r.comparisons?.some((x) => x.state === 'execution'))
    operate(db, a, op, {
      id,
      proposed: ref('proposal', id, f.proposalRef),
      target: ref('share-target', f.proposalRef, f.confirmationRef),
    })
    const row = need(db.ops.candidates[0])
    row.id = id
    row.seq = 1
    row.proposalRef = f.proposalRef
    r.seq++
    return candidate(db, row)
  }
  const row = need(
    db.ops.candidates.find(
      (x) =>
        x.id === p.candidateId ||
        x.id === p.findingId ||
        x.paths.some(
          (y) =>
            y.id === p.itemId ||
            (p.deliveryId && y.noticeId === p.deliveryId) ||
            (p.projectId && y.id === (body as W.Upgrade).fromScope),
        ),
    ),
  )
  const id = row.id
  check(canSeeCandidate(db, a, row), '不可处理该候选', 'ACCESS_DENIED')
  const before = candidate(db, row)
  if (op === 'checkInclusion') {
    const f = body as W.InclusionCheck
    check(
      row.decisionId === f.decisionId &&
        db.releases.some((x) => x.releaseId === f.releaseId && x.draftId === row.draft),
    )
    operate(db, a, op, { id })
    const outcome = row.state === '已纳入' ? 'included' : row.state === '部分纳入' ? 'partial' : 'excluded'
    check(
      f.outcome === outcome && ('revision' in f ? f.revision === row.revision : true),
      '实际纳入情况变化',
      'BASIS_CHANGED',
    )
    row.seq = before.seq + 1
    return result(id, row.seq, outcome)
  }
  if (['dispatch', 'respond', 'recordChoice', 'disposition'].includes(op)) {
    const path = need(
      row.paths.find(
        (x) =>
          x.id === p.itemId ||
          (p.deliveryId && x.noticeId === p.deliveryId) ||
          (p.projectId && x.id === (body as W.Upgrade).fromScope),
      ),
    )
    check(path.owner === a.id && before.state === 'adopted')
    if (op === 'recordChoice') {
      const f = body as W.Upgrade
      check(path.project === p.projectId)
      const basis = ref('choice', path.id, f.externalRef)
      const choice = f.action === 'defer' ? '暂缓' : f.action === 'upgrade' ? '批准升级' : '恢复'
      const baseline = need(path.baseline)
      const oldRelease = need(db.releases.find((r) => r.releaseId === baseline))
      let from = oldRelease.version,
        to = oldRelease.version,
        proof = ''
      if (f.action !== 'defer') {
        const current = need(db.releases.find((r) => r.draftId === row.draft && r.accepting))
        const after = fields('after-upgrade', path.id, f.afterRef)
        check(
          f.toScope === row.draft &&
            after.proof &&
            after.proof !== basis &&
            after.retest &&
            after.retest !== basis &&
            after.retest !== after.proof,
        )
        const prior = path.history?.findLast((x) => x.choice !== '暂缓')
        if (f.action === 'restore') {
          check(prior?.choice === '批准升级' && prior.basis !== basis)
          from = current.version
        } else {
          check(prior?.choice !== '批准升级')
          to = current.version
        }
        check(after.before === from && after.after === to, '升级前后版本不符', 'EVIDENCE_INSUFFICIENT')
        proof = after.proof + ' · ' + after.retest
      }
      operate(db, a, op, { id, path: path.id, basis, choice })
      ;(path.history ??= []).push({ choice, basis, before: from, after: to, proof })
      return { id: path.id, state: 'verified', evidenceRef: f.externalRef }
    }
    version(op === 'respond' ? (path.noticeSeq ?? 1) : (path.seq ?? 1))
    path.seq = (path.seq ?? 1) + 1
    if (op === 'disposition') {
      const f = body as W.ImpactAction
      if (path.stage === '已结案' && f.decision === 'pending') {
        path.stage = '待通知'
        delete path.choice
        delete path.noticeId
        delete path.deliveryProof
        delete path.responseRef
        delete path.noticeSeq
      }
      check(path.stage === '待通知')
      path.decision = f.decision
      path.proof.push(f.decision === 'affected' ? ref('impact', path.id, f.evidenceRef) : f.reason)
      return impact(row, path)
    }
    if (op === 'dispatch') {
      const f = body as W.DeliveryInput
      const basis = ref('notification', path.id, f.recipientRef)
      check(!path.decision || path.decision === 'affected')
      operate(db, a, op, { id, path: path.id, basis })
      path.noticeId = uid()
      path.noticeSeq = 1
    } else {
      const f = body as W.Reply
      if (f.action === 'close') {
        check(
          path.stage === '已复测' && f.deliveryProof === path.deliveryProof && f.responseRef === path.responseRef,
        )
        const proof = ref('closure', path.id, f.closureRef)
        check(
          !path.proof.includes(proof) &&
            row.sources.length &&
            row.sources.every((source) => findings(db, a).some((x) => x.id === source)),
        )
        path.proof.push(proof)
        path.stage = '已结案'
      } else {
        check(
          f.action ===
            ({ 待送达: 'delivered', 待回复: 'acknowledged', 待复测: 'retested' } as Record<string, string>)[
              path.stage
            ],
        )
        operate(db, a, op, {
          id,
          path: path.id,
          basis: ref('response', path.id, f.evidenceRef),
          stage: path.stage,
        })
        if (f.action === 'delivered') path.deliveryProof = f.evidenceRef
        if (f.action === 'acknowledged') path.responseRef = f.evidenceRef
        if (f.action === 'retested') path.stage = '已复测'
      }
      path.noticeSeq = (path.noticeSeq ?? 1) + 1
    }
    return notice(path)
  }
  version(before.seq)
  if (op === 'appendSource') {
    const f = body as W.AddSource
    const source = f.comparisonId
    const x = fields('merge', id, f.mergeConfirmation)
    check(
      x.source === source &&
        x.confirm === 'on' &&
        ref('sharing-source', id, f.sharingRef) === source &&
        ref('extract-source', id, f.extractRef) === source &&
        ref('redaction-source', id, f.redactionRef) === source &&
        ref('project-confirmation', id, f.projectConfirmation) === source,
    )
    operate(db, a, op, { id, source, confirm: x.confirm })
  } else if (op === 'claim') {
    const f = body as W.Review
    check(f.proposalRef === before.proposalRef)
    const proposed = ref('claim', id, f.confirmationRef)
    check(row.state === '待认领' || proposed !== '认领评审', '需要重新核实共享内容')
    operate(db, a, op, { id, proposed })
  } else if (op === 'returnCandidate') {
    const f = body as W.ReturnInput
    check(f.proposalRef === before.proposalRef)
    operate(db, a, op, { id, reason: f.reason })
    row.seq = before.seq + 1
    return result(id, row.seq, 'returned')
  } else {
    check(op === 'adopt')
    const f = body as W.AdoptInput
    const asset = need(db.assets.find((x) => x.id === row.asset))
    check(!asset.working && !asset.draft, '原件另有工作稿', 'CANDIDATE_STALE')
    check(
      f.proposalRef === before.proposalRef &&
        f.draftId === before.draftId &&
        f.draftSeq === before.draftSeq &&
        f.baseRev === before.baseRev &&
        f.assetSeq === (asset.seq ?? 1) &&
        f.findingIds.join('~') === row.sources.join('~'),
      '目标稿已变化',
      'CANDIDATE_STALE',
    )
    const decision = fields('adopt', id, f.confirmationRef)
    operate(db, a, op, { ...decision, id })
    asset.seq = (asset.seq ?? 1) + 1
    row.seq = before.seq + 1
    row.decisionId = uid()
    const draft = need(db.editions.find((x) => x.id === row.draft))
    const previewId = uid(),
      assetDraftId = uid()
    const contentRef = registerReference(db, a, {
      kind: 'adopted',
      subject: assetDraftId,
      text: need(asset.revisions.at(-1)).body,
    }).ref
    db.closedDrafts.push({
      id: assetDraftId,
      assetId: asset.id,
      baseRev: asset.revision,
      seq: 1,
      contentRef,
      state: 'closed',
      points: [],
    })
    db.previews.push({
      draftId: draft.id,
      previewId,
      seq: draft.seq,
      manifestRef: draft.manifestRef,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      eligible: false,
      blockers: [{ code: 'retest', reason: '新稿待独立复测' }],
    })
    return {
      decisionId: row.decisionId,
      changeId: id,
      draftId: draft.id,
      draftSeq: draft.seq,
      assetDraftId,
      previewId,
      retestRef: row.decisionId,
      eligible: false,
    }
  }
  row.seq = before.seq + 1
  return candidate(db, row)
}
