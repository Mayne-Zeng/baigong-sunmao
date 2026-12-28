import { randomUUID as uid } from 'node:crypto'
import { check, need, type Workspace } from './work.ts'
import { resolveReference } from './references.ts'
import { projectAction, taskView, visibleProjects } from './projects.ts'
import type { Fields, Person } from '../src/work/types.ts'
import type { Project } from '../src/projects/model.ts'
import type * as W from '../src/shared/wire.ts'
import type { Call } from './protocol.ts'

export function scopes(db: Workspace, p: Project, proposedRelease?: string): W.BoundScope[] {
  if (p.mode === '首建') return [{ id: p.id, kind: 'initial', originalScopeRef: need(p.refs[0]) }]
  if (p.mode === '单借')
    return [{ id: p.id, kind: 'loan', manifestRef: p.id, assetId: need(p.refs[0]), revision: need(p.refs[1]) }]
  return p.refs.map((releaseId) => {
    const release = need(db.releases.find((x) => x.releaseId === releaseId))
    const e = need(db.editions.find((x) => x.id === release.draftId))
    return {
      kind: 'package',
      id: releaseId,
      releaseId,
      baselineRev: release.version,
      phase: p.id,
      capabilities:
        p.lockedPhases?.[releaseId] ??
        e.capabilities.map((x): W.PhaseItem => {
          const receipt =
            proposedRelease === releaseId
              ? p.acceptances?.find((r) => r.releaseId === releaseId && r.verified && r.approval)
              : undefined
          const line = receipt?.rows?.find((r) => r.asset === x.capabilityId)
          const basis = {
            capabilityId: x.capabilityId,
            decisionRef: receipt?.approval ? receipt.id : (p.originalScope ?? e.manifestRef),
          }
          return line?.action === 'carry'
            ? {
                ...basis,
                disposition: 'carry',
                priorEvidenceRef: need(line.priorRef),
                compatibilityRef: need(line.compatibilityRef),
              }
            : { ...basis, disposition: line?.action ?? (p.originalScope ? 'build' : 'later') }
        }),
    }
  })
}
export function projectInfo(db: Workspace, p: Project): W.Project {
  return {
    id: p.id,
    name: p.name,
    phases: [{ id: p.id, label: p.phase, state: 'recorded' }],
    scopes: scopes(db, p).map((s) => ({
      id: s.id,
      label: p.target,
      state: p.mode === '整版' && !p.originalScope && !p.confirmedScopes?.includes(s.id) ? 'pending' : 'bound',
    })),
  }
}
export function link(db: Workspace, p: Project): W.Link {
  check(p.task)
  const targets: W.Target[] =
    p.mode === '首建'
      ? [{ kind: 'artifact', id: p.id, artifactRef: need(p.refs[0]), expectedRev: p.target }]
      : (p.mode === '单借'
          ? (p.loans ?? [])
          : p.refs.flatMap((id) => {
              const r = need(db.releases.find((x) => x.releaseId === id))
              return need(db.editions.find((x) => x.id === r.draftId)).pins
            })
        )
          .filter((pin, index, pins) => pins.findIndex((x) => x.assetId === pin.assetId) === index)
          .map((x) => ({ kind: 'asset', id: x.assetId, assetId: x.assetId, expectedRev: x.revision }))
  return {
    id: p.linkId,
    scope: need(scopes(db, p)[0]),
    taskRef: p.taskRef,
    engineeringRef: p.id,
    module: p.module ?? p.name,
    targets,
    loadedRefs: p.installed ? [p.loadId] : [],
  }
}
export function linkRead(db: Workspace, a: Person, c: Call) {
  const { params, op } = c
  if (op === 'advice') {
    const conn = need(db.projects.connections.find((x) => x.person === a.id && x.adviceId === params.adviceId))
    const view = taskView(db, conn.project, a)
    check(
      view.connection.read &&
        view.connection.model &&
        view.connection.advice &&
        view.connection.source &&
        view.connection.adviceId === params.adviceId,
      '建议已失效',
      'ACCESS_DENIED',
    )
    return {
      id: conn.adviceId,
      step: conn.accepted ? 'accepted' : 'suggested',
      evidenceRef: conn.adviceId,
      citations: [conn.source],
    }
  }
  const p = need(
    visibleProjects(db, a).find((x) =>
      params.instanceId ? x.instanceId === params.instanceId : x.id === params.projectId,
    ),
  )
  if (op === 'readScope') {
    check(
      p.mode !== '整版' || p.originalScope || p.confirmedScopes?.includes(need(params.scopeId)),
      '待核定本期范围',
      'ACCESS_DENIED',
    )
    return need(scopes(db, p).find((s) => s.id === params.scopeId))
  }
  if (op === 'listLinks' || op === 'resolveTask') {
    const f = c.body as W.Resolve | undefined
    const matches =
      p.task && (!f || (f.taskRef === p.taskRef && f.engineeringRef === p.id && f.module === (p.module ?? p.name)))
    return { items: matches ? [{ id: p.linkId, label: p.task, state: 'bound' }] : [] }
  }
  check(p.linkId === params.linkId && p.task)
  if (op === 'taskLink') return link(db, p)
  check(op === 'loadStatus' && p.installed)
  const old = p.loadHistory?.find((x) => x.id === params.loadId)
  if (old && p.loadId !== params.loadId) return { id: old.id, state: old.state, evidenceRef: old.proof }
  check(p.loadId === params.loadId)
  return {
    id: p.loadId,
    state: taskView(db, p.id, a).matches ? 'verified' : 'insufficient',
    evidenceRef: old?.proof ?? p.loadId,
  }
}
export function linkWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { params, body, op } = c
  const ref = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  if (op === 'registerProject') {
    const f = body as W.ProjectRegistration
    const fields = JSON.parse(ref('project-scope', 'new', f.scopeRef)) as Fields
    check(
      Object.values(fields).every((v) => typeof v === 'string') &&
        ref('project-owner', f.scopeRef, f.authorityRef) === a.id,
    )
    projectAction(db, a, op, fields)
    return projectInfo(db, need(db.projects.list.at(-1)))
  }
  if (op === 'createTemplate') {
    const f = body as W.Template
    const name = ref('template-name', f.manifestRef, f.conditionsRef)
    const p = need(db.projects.list.find((p) => p.id === f.manifestRef && p.owner === a.id))
    check(ref('template-selection', p.id, f.reviewRef) === p.refs.join('~'))
    projectAction(db, a, op, { id: p.id, name })
    return { id: need(db.projects.templates.at(-1)).id, label: name, state: 'saved' }
  }
  if (op === 'decideAdvice') {
    const f = body as W.AdviceDecision
    const conn = need(db.projects.connections.find((x) => x.person === a.id && x.adviceId === params.adviceId))
    const id = need(conn.adviceId)
    const source = need(conn.source)
    const task = taskView(db, conn.project, a)
    check(
      !conn.accepted &&
        f.originalRef === source.locationRef &&
        task.connection.model &&
        task.items.some((x) => x.id === source.sourceId && x.revision === source.revision),
      '建议依据变化',
      'BASIS_CHANGED',
    )
    if (f.decision === 'handoff') {
      const recipient = ref('advice-recipient', id, f.evidenceRef)
      check(recipient !== a.id && db.people.some((x) => x.id === recipient && x.writer && x.enabled))
      db.projects.reviewRequests.push({
        id,
        recipient,
        sender: a.id,
        project: conn.project,
        loadId: task.project.loadId,
        asset: source.sourceId,
        revision: source.revision,
      })
    } else if (f.decision === 'edit') {
      conn.advice = ref('advice-edit', id, f.evidenceRef)
    } else check(f.evidenceRef === id, '建议依据变化', 'BASIS_CHANGED')
    const accepted = f.decision === 'accept' || f.decision === 'edit'
    projectAction(db, a, op, { id: conn.project, action: accepted ? 'accept' : 'reject' })
    return {
      id,
      seq: conn.epoch,
      state:
        f.decision === 'handoff'
          ? 'handoff'
          : f.decision === 'edit'
            ? 'edited'
            : accepted
              ? 'accepted'
              : 'rejected',
      traceId,
    }
  }
  const p = need(
    visibleProjects(db, a).find((x) =>
      params.instanceId ? x.instanceId === params.instanceId : x.id === params.projectId,
    ),
  )
  const id = p.id
  if (op === 'bindTask') {
    check(
      p.mode !== '整版' || p.refs.every((x) => p.confirmedScopes?.includes(x)),
      '请先确认接收和本期范围',
      'BASIS_CHANGED',
    )
    const f = body as W.BindingInput
    const task = ref('task', id, f.taskRef)
    check(
      f.engineeringRef === id &&
        f.scopeId === scopes(db, p)[0]?.id &&
        ref('bind', id, f.approvalRef) === f.taskRef,
    )
    projectAction(db, a, op, { id, task })
    p.taskRef = f.taskRef
    p.module = f.module
    return link(db, p)
  }
  check(p.linkId === params.linkId && p.task)
  if (op === 'recordLoad') {
    const f = body as W.LoadProof
    check(link(db, p).targets.some((x) => x.id === f.targetId))
    const data = JSON.parse(ref('load', p.linkId, f.authorityRef))
    check(data && typeof data.version === 'string' && Object.values(data).every((v) => typeof v === 'string'))
    projectAction(db, a, op, { ...data, id })
    p.loadId = uid()
    ;(p.loadHistory ??= []).unshift({
      id: p.loadId,
      version: p.installed,
      state: taskView(db, id, a).matches ? 'verified' : 'insufficient',
      refs: p.loadedRefs ?? [],
      modules: p.loadedModules ?? [],
      by: a.id,
      at: new Date().toISOString(),
      proof: f.authorityRef,
    })
    for (const row of db.grants.filter((x) => x.grant.instanceId === p.instanceId)) row.grant.state = 'revoked'
    return {
      id: p.loadId,
      state: taskView(db, id, a).matches ? 'verified' : 'insufficient',
      evidenceRef: f.authorityRef,
    }
  }
  check(op === 'advise')
  const f = body as W.AdviceInput
  const t = taskView(db, id, a)
  check(f.conversationId === t.connection.grantId && t.connection.model, '未获授权', 'MODEL_DENIED')
  const focus = f.sources[0]?.sourceId
  const item = need(t.items.find((i) => i.id === focus))
  check(
    f.sources.length === 1 && item.revision === f.sources[0]?.revision && f.sources[0]?.locationRef === p.loadId,
  )
  projectAction(db, a, op, { id, question: f.question, focus: item.id, search: 'on' })
  const conn = need(db.projects.connections.find((x) => x.project === p.id && x.person === a.id))
  conn.adviceId = uid()
  conn.source = need(f.sources[0])
  return { requestId: conn.adviceId, state: 'accepted', traceId }
}
