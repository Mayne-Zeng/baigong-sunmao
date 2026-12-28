import { receiptOf } from './receipt.ts'
import { isReadingChoice } from '../src/shared/preferences.ts'
import { randomUUID as uid } from 'node:crypto'
import type { Workspace } from './work.ts'
import { need, check } from './work.ts'
import type { Project, Connection } from '../src/projects/model.ts'
import type { Person } from '../src/work/types.ts'
import type * as W from '../src/shared/wire.ts'
import type { Call } from './protocol.ts'
import { resolveReference } from './references.ts'
import { inheritedTools } from '../src/projects/tools.ts'
import { projectAction, taskView, visibleProjects } from './projects.ts'

export function instance(db: Workspace, p: Project): W.Instance {
  const model = db.ai.override || db.ai.primary
  const selection = db.ai.override ? 'explicit' : 'inherit'
  const effective: W.EffectiveModel = !model
    ? { state: 'unconfigured', selection }
    : db.ai.denied === model
      ? { state: 'denied', selection }
      : {
          state: 'ready',
          selection,
          mainModelRef: db.ai.overrideId || db.ai.mainId,
          ...(db.ai.backup ? { backupModelRef: db.ai.backupId } : {}),
        }
  return {
    id: p.instanceId,
    projectId: p.id,
    seq: p.configuration?.seq ?? 1,
    configRef: p.configuration?.ref ?? p.instanceId,
    tools: p.configuration?.tools ?? inheritedTools,
    instructionRef: p.configuration?.instructionRef,
    effective,
  }
}
export function findProject(db: Workspace, a: Person, id: string) {
  return need(visibleProjects(db, a).find((p) => p.instanceId === id))
}
function active(db: Workspace, a: Person, id: string) {
  const p = findProject(db, a, id)
  const t = taskView(db, p.id, a)
  check(t.connection.read && t.matches, '请先核实项目授权', 'ACCESS_DENIED')
  return need(db.projects.connections.find((x) => x.person === a.id && x.project === p.id))
}
function setting(c: Connection, instanceId: string): W.ReturnSetting {
  return { instanceId, seq: c.epoch, paused: c.paused, returnAllowed: c.write && !c.paused }
}
function memory(db: Workspace, a: Person, id: string) {
  const c = need(db.projects.connections.find((x) => x.memoryId === id && x.person === a.id && x.memory))
  const p = need(visibleProjects(db, a).find((p) => p.id === c.project))
  active(db, a, p.instanceId)
  return { id, instanceId: p.instanceId, content: c.memory, kind: 'project' as const, seq: need(c.memorySeq) }
}
export function instanceRead(db: Workspace, a: Person, call: Call) {
  const { op, params } = call
  for (const x of db.grants)
    if (x.grant.state === 'active' && Date.parse(x.grant.expiresAt) <= Date.now()) x.grant.state = 'expired'
  if (op === 'instance') return instance(db, findProject(db, a, need(params.instanceId)))
  if (op === 'setting') return setting(active(db, a, need(params.instanceId)), need(params.instanceId))
  if (op === 'grantStatus')
    return need(db.grants.find((x) => x.actor === a.id && x.grant.id === params.grantId)).grant
  if (op === 'grants')
    return {
      items: db.grants
        .filter((x) => x.actor === a.id)
        .map(({ grant }) => ({ id: grant.id, label: grant.instanceId, state: grant.state })),
    }
  if (op === 'memory') {
    const pref = db.preferences.find((x) => x.actor === a.id && x.id === params.memoryId)
    if (pref) return { kind: 'preference', id: pref.id, content: pref.content, seq: pref.seq } satisfies W.Memory
    return memory(db, a, need(params.memoryId))
  }
  if (op === 'memories')
    return {
      items: [
        ...db.preferences
          .filter((x) => x.actor === a.id)
          .map((x) => ({ id: x.id, label: '本人通用偏好', state: 'preference', seq: x.seq })),
        ...db.projects.connections
          .filter(
            (x) =>
              x.person === a.id && x.read && x.memory && x.memoryId && taskView(db, x.project, a).connection.read,
          )
          .map((x) => ({ id: x.memoryId, label: '项目记忆', state: 'active', seq: x.memorySeq })),
      ],
    }
  if (op === 'receipt' || op === 'receipts') {
    const rows = taskView(db, need(params.projectId), a).receipts
    if (op === 'receipts')
      return {
        items: rows.map((r) => ({
          id: r.id,
          label: r.event,
          state: r.withdrawn ? 'withdrawn' : (r.hold ?? 'received'),
          seq: r.seq,
        })),
      }
    const r = need(rows.find((r) => r.event === params.eventId))
    // Check visibility first. Only the internal record carries the frozen authorization scope.
    const source = need(
      db.projects.receipts.find(
        (x) => x.id === r.id && x.project === r.project && x.owner === r.owner && x.event === r.event,
      ),
    )
    return receiptOf(db, source)
  }
}
export function instanceWrite(db: Workspace, a: Person, call: Call, traceId: string) {
  const { params, op, body, version } = call
  const verify = (seq: number) => check(seq === version, '旧版本', 'VERSION_CHANGED')
  if (op === 'configure') {
    const p = findProject(db, a, need(params.instanceId))
    check(p.owner === a.id, '请由项目维护人操作', 'ACCESS_DENIED')
    const prev = instance(db, p)
    verify(prev.seq)
    const f = body as W.Override
    if (f.action === 'narrow') {
      check(
        new Set(f.tools).size === f.tools.length && f.tools.every((tool) => inheritedTools.includes(tool)),
        '权限范围不能扩大',
        'SCOPE_EXPANSION',
      )
      const instruction = f.instructionRef
        ? resolveReference(db, a, 'instruction', p.instanceId, f.instructionRef)
        : undefined
      p.configuration = {
        seq: prev.seq + 1,
        ref: uid(),
        tools: f.tools,
        instruction,
        instructionRef: f.instructionRef,
      }
    } else p.configuration = { seq: prev.seq + 1, ref: uid() }
    // Updating access must also end the previous project context.
    for (const c of db.projects.connections.filter((x) => x.project === p.id)) {
      c.epoch++
      c.read = false
      c.model = false
      c.write = false
      delete c.advice
      delete c.citation
      delete c.accepted
      delete c.grantId
    }
    for (const row of db.grants.filter((x) => x.grant.instanceId === p.instanceId)) row.grant.state = 'revoked'
    return instance(db, p)
  }
  if (op === 'grantMcp') {
    const f = body as W.TokenRequest
    const p = findProject(db, a, f.instanceId)
    const permission = resolveReference(db, a, 'permission', p.instanceId, f.approvalRef)
    check(
      ['read', 'read,model', 'read,write', 'read,model,write'].includes(permission),
      '需要核实授权范围',
      'SCOPE_EXPANSION',
    )
    projectAction(db, a, op, {
      id: p.id,
      consent: 'on',
      model: permission.includes('model') ? 'on' : '',
      write: permission.includes('write') ? 'on' : '',
    })
    const grantId = uid(),
      expiresAt = new Date(Date.now() + 3600000).toISOString()
    for (const old of db.grants.filter((x) => x.actor === a.id && x.grant.instanceId === p.instanceId))
      old.grant.state = 'revoked'
    db.grants.push({
      actor: a.id,
      grant: { id: grantId, instanceId: p.instanceId, method: f.method, state: 'active', expiresAt },
    })
    const c = need(db.projects.connections.find((x) => x.person === a.id && x.project === p.id))
    c.grantId = grantId
    return { grantId, handoffRef: uid(), expiresAt }
  }
  if (op === 'endMcp') {
    const item = need(db.grants.find((x) => x.actor === a.id && x.grant.id === params.grantId))
    const p = findProject(db, a, item.grant.instanceId)
    check(item.grant.state === 'active')
    projectAction(db, a, op, { id: p.id })
    item.grant.state = 'revoked'
    return { id: item.grant.id, state: 'revoked', seq: 1, traceId }
  }
  if (op === 'pause') {
    const id = need(params.instanceId)
    const c = active(db, a, id)
    verify(c.epoch)
    check((body as W.Pause).paused, '恢复前须重新授权', 'ACCESS_DENIED')
    projectAction(db, a, op, { id: c.project })
    c.epoch++
    return setting(c, id)
  }
  if (op === 'remember' || op === 'editMemory') {
    const f = body as W.MemoryInput
    if (f.kind === 'preference') {
      check(isReadingChoice(f.content), '通用偏好仅接受个人查阅选项', 'MEMORY_SCOPE')
      resolveReference(db, a, 'preference', a.id, f.instructionRef)
      const current = db.preferences.find((p) => p.actor === a.id)
      if (op === 'editMemory') {
        check(current && current.id === params.memoryId, '记忆范围已变化', 'MEMORY_SCOPE')
        verify(current.seq)
        current.seq++
        current.content = f.content
      } else {
        check(!current, '请编辑本人已有偏好', 'MEMORY_SCOPE')
        db.preferences.push({ actor: a.id, seq: 1, content: f.content, id: uid() })
      }
      const saved = need(db.preferences.find((x) => x.actor === a.id))
      return { kind: 'preference', seq: saved.seq, id: saved.id, content: saved.content } satisfies W.Memory
    }
    const c = active(db, a, f.instanceId)
    if (op === 'editMemory') {
      check(c.memoryId === params.memoryId)
      verify(need(c.memorySeq))
    } else check(!c.memoryId, '请修改已有记忆', 'MEMORY_SCOPE')
    resolveReference(db, a, 'remember', f.instanceId, f.instructionRef)
    projectAction(db, a, 'remember', { id: c.project, text: f.content })
    c.memoryId ??= uid()
    c.memorySeq = (c.memorySeq ?? 0) + 1
    return memory(db, a, c.memoryId)
  }
  if (op === 'forget') {
    const pref = db.preferences.find((x) => x.actor === a.id && x.id === params.memoryId)
    const item = pref ?? memory(db, a, need(params.memoryId))
    verify(item.seq)
    if ('instanceId' in item) {
      const c = active(db, a, item.instanceId)
      projectAction(db, a, op, { id: c.project })
      delete c.memoryId
      delete c.memorySeq
    } else db.preferences = db.preferences.filter((x) => x !== pref)
    for (const x of db.receipts)
      if (['remember', 'editMemory'].includes(x.operationId) && (x.result as W.Memory | null)?.id === item.id)
        x.result = null
    return { id: item.id, state: 'deleted', seq: item.seq + 1, traceId }
  }
  if (op === 'withdraw') {
    const p = need(params.projectId)
    const r = need(
      db.projects.receipts.find((r) => r.owner === a.id && r.event === params.eventId && r.project === p),
    )
    resolveReference(db, a, 'withdraw', r.id, (body as W.Revoke).confirmationRef)
    projectAction(db, a, op, { id: p, receipt: r.id })
    return { receiptId: r.id, eventId: r.event, status: 'withdrawn' }
  }
  check(false, '操作不可用', 'NOT_FOUND')
}
