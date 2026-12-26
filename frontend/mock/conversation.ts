import { usable } from './settings.ts'
import { visibleProducts } from './productInfo.ts'
import { saveModel } from './modelRegistry.ts'
import { taskView } from './projects.ts'
import { randomUUID as uid } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import type { Person, Fields } from '../src/work/types.ts'
import type * as W from '../src/shared/wire.ts'
import { check, need, session, type Workspace } from './work.ts'
import { chat } from './studio.ts'
import { resolveReference } from './references.ts'
import { validateResponse, type Call } from './protocol.ts'

export type Archive = { owner: string; model: string; job: W.Progress; run: W.Run }
export type Dialog = {
  id: string
  seq: number
  owner: string
  productId: string
  entries: W.Entry[]
  origins: Record<string, { model: string; runId: string }>
  fail?: boolean
  manual?: boolean
}
function dialog(db: Workspace, a: Person, id: string) {
  return need(db.talk.find((d) => d.owner === a.id && d.id === id))
}
function owned(db: Workspace, a: Person, id: string) {
  const j = need(db.ai.chats.find((x) => x.id === id && x.owner === a.id))
  check(j.model !== db.ai.denied, '模型权限已变化', 'ACCESS_DENIED')
  return j
}
function permittedCitation(db: Workspace, assetId: string, revision: string) {
  return db.assets.some((x) => x.id === assetId && x.revisions.some((r) => r.revision === revision && !r.blocked))
}
function visibleEntries(db: Workspace, d: Dialog) {
  return d.entries.filter((entry) => {
    const origin = d.origins[entry.eventId]
    return (
      origin &&
      origin.model !== db.ai.denied &&
      entry.citations.every((x) => permittedCitation(db, x.sourceId, x.revision))
    )
  })
}
export function chatView(db: Workspace, a: Person) {
  const shown = (entry: { model: string; citations: { assetId: string; revision: string }[] }) =>
    entry.model !== db.ai.denied && entry.citations.every((c) => permittedCitation(db, c.assetId, c.revision))
  const chats = db.ai.chats
    .filter((x) => x.owner === a.id && shown(x))
    .map((x) => {
      const turns = x.turns.filter(shown)
      return { ...x, turns, compressed: turns.length === x.turns.length ? x.compressed : undefined }
    })
  return { ...db.ai, chats }
}
function snapshot(db: Workspace, d: Dialog): W.ChatSnapshot {
  const j = db.ai.chats.find((x) => x.id === d.id)
  return {
    conversationId: d.id,
    seq: d.seq,
    cursor: String(d.seq),
    entries: visibleEntries(db, d),
    activeRunId: j && !['已停止', '已完成'].includes(j.state) ? j.runId : undefined,
    compression: j?.compressed && visibleEntries(db, d).length === d.entries.length ? 'ready' : 'idle',
    pending: [],
  }
}
function progress(db: Workspace, a: Person, id: string): W.Progress {
  const j = owned(db, a, id)
  const current = { requestId: need(j.requestId), runId: j.runId, seq: j.version ?? 1 }
  if (j.state === '已完成')
    return {
      ...current,
      state: 'finished',
      target: { kind: 'answer', conversationId: j.id, entryId: need(dialog(db, a, id).entries.at(-1)).eventId },
    }
  const names = {
    已受理: 'accepted',
    运行中: 'running',
    等待补写: 'waiting',
    停止待确认: 'stopping',
    已停止: 'stopped',
  } as const
  return { ...current, state: names[j.state] }
}
function event(db: Workspace, a: Person, d: Dialog, question = false) {
  const j = owned(db, a, d.id)
  d.seq++
  j.change = d.seq
  j.version = (j.version ?? 0) + 1
  const reply = j.state === '已完成' || (j.state === '运行中' && !!j.answer)
  const eventId = uid()
  d.origins[eventId] = { model: j.model, runId: need(j.runId) }
  d.entries.push({
    eventId,
    seq: d.seq,
    kind: question || reply ? 'message' : 'progress',
    text: question ? j.question : reply ? j.answer : j.state,
    citations:
      !question && reply
        ? j.citations.map((x) => ({ sourceId: x.assetId, revision: x.revision, locationRef: x.assetId }))
        : [],
  })
}
export function simulate(db: Workspace, a: Person, f: Fields) {
  const d = dialog(db, a, need(f.id))
  check(!d.entries.length)
  d.fail = f.fail === 'on'
  d.manual = f.manual === 'on'
}
export function advance(db: Workspace, a: Person, op: string, f: Fields) {
  const message = chat(db, a, op, f)
  const d = db.talk.find((x) => x.id === f.id && x.owner === a.id)
  if (d && op !== 'cancelFailed') event(db, a, d)
  return message
}
function defaults(db: Workspace): W.DefaultModel {
  const ai = db.ai
  return ai.primary
    ? { state: 'configured', mainModelRef: ai.mainId, seq: ai.defaultSeq }
    : { state: 'unconfigured', seq: ai.defaultSeq }
}
function agent(db: Workspace): W.AgentView {
  const ai = db.ai
  const model = ai.override || ai.primary
  const selection = ai.override ? 'explicit' : 'inherit'
  const effective: W.EffectiveModel = !model
    ? { selection, state: 'unconfigured' }
    : ai.denied === model
      ? { selection, state: 'denied' }
      : {
          selection,
          state: 'ready',
          mainModelRef: ai.overrideId || ai.mainId,
          ...(ai.backup ? { backupModelRef: ai.backupId } : {}),
        }
  return { id: 'workbench', configRef: ai.configRef, seq: ai.configSeq, effective }
}
export function conversationRead(db: Workspace, a: Person, c: Call) {
  const { op, params: p } = c
  if (op === 'defaultModel') return defaults(db)
  if (op === 'agent') {
    check(p.agentId === 'workbench')
    return agent(db)
  }
  if (op === 'usage') {
    check(!p.personId || p.personId === a.id || a.admin, '用量仅本人可查', 'ACCESS_DENIED')
    const items: W.UsageLine[] = []
    if (p.periodId || p.projectId || p.taskRef || (p.agentId && p.agentId !== 'workbench'))
      return { complete: false, items }
    for (const j of db.ai.chats.filter((x) => x.owner === (p.personId ?? a.id))) {
      const modelRef = j.modelRef ?? (j.model === db.ai.backup ? db.ai.backupId : db.ai.overrideId || db.ai.mainId)
      const row = items.find((x) => x.modelRef === modelRef)
      if (row) row.callCount += j.attempt
      else items.push({ personId: j.owner, modelRef, agentId: 'workbench', callCount: j.attempt })
    }
    return { items, complete: true }
  }
  if (op === 'snapshot') {
    const d = dialog(db, a, need(p.conversationId))
    if (d.entries.length) owned(db, a, d.id)
    return snapshot(db, d)
  }
  if (op === 'job') {
    const job = db.operationJobs.find((x) => x.id === p.requestId && x.actor === a.id)
    if (job) return { requestId: job.id, seq: 1, state: 'finished', target: job.target }
    const assessment = db.ops.qualifications.find(
      (x) => x.assessment?.id === p.requestId && x.assessment?.reviewer === a.id,
    )
    if (assessment)
      return {
        requestId: p.requestId,
        seq: 1,
        state: 'finished',
        target: { kind: 'assess', assessmentId: p.requestId },
      }
    const sync = db.syncs.find((x) => x.requestId === p.requestId)
    if (sync)
      return { requestId: p.requestId, state: 'finished', seq: 1, target: { kind: 'sync', syncId: sync.id } }
    const batch = db.batches.find((x) => x.requestId === p.requestId && x.owner === a.id && !x.revoked)
    if (batch)
      return {
        requestId: p.requestId,
        state: 'finished',
        seq: batch.seq,
        target: { kind: 'bootstrap', batchId: batch.id },
      }
    const conn = db.projects.connections.find(
      (x) =>
        x.adviceId === p.requestId &&
        taskView(db, x.project, a).connection.adviceId === p.requestId &&
        x.person === a.id &&
        x.read &&
        x.model &&
        db.grants.some(
          (g) =>
            g.grant.id === x.grantId && g.grant.state === 'active' && Date.parse(g.grant.expiresAt) > Date.now(),
        ),
    )
    if (conn)
      return {
        requestId: p.requestId,
        state: 'finished',
        seq: conn.epoch,
        target: { kind: 'advice', adviceId: conn.adviceId },
      }
  }
  const current = db.ai.chats.find(
    (x) => x.owner === a.id && (op === 'job' ? x.requestId === p.requestId : x.runId === p.runId),
  )
  if (!current) {
    const old = need(
      db.archive.findLast(
        (x) =>
          x.owner === a.id &&
          x.model !== db.ai.denied &&
          (op === 'job' ? x.job.requestId === p.requestId : x.run.id === p.runId),
      ),
    )
    return op === 'job' ? old.job : old.run
  }
  const j = current
  const status = progress(db, a, j.id)
  if (op === 'job') return status
  return {
    id: j.runId,
    requestId: j.requestId,
    state: status.state,
    seq: status.seq,
    steps: [{ id: j.id, state: status.state, label: j.state }],
    modelCalls: [{ id: j.runId, state: status.state, label: j.model }],
  }
}
export function conversationWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  const { op, params: p, body } = c
  const ai = db.ai
  const ref = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  const verify = (seq: number) => check(c.version === seq, '记录已变化', 'VERSION_CHANGED')
  if (op === 'addModel' || op === 'setDefaultModel' || op === 'saveAgent') {
    check(a.admin, '仅管理员可配置', 'ACCESS_DENIED')
    if (op === 'addModel') {
      const f = body as W.ModelConfig
      const connection = ref('connection', 'workbench', f.connectionRef)
      check(ref('model-policy', 'workbench', f.policyRef) === 'local')
      const registered = connection !== f.name
      const details = registered ? JSON.parse(connection) : { providerId: 'local', modelKey: f.name }
      const existing = !registered && db.models.find((m) => m.name === f.name)
      const model = existing || saveModel(db, details.providerId, { ...details, name: f.name })
      check(usable(db, model), '模型或供应商已停用。')
      return { id: model.id, configRef: model.id, seq: 1 }
    }
    if (op === 'setDefaultModel') {
      verify(ai.defaultSeq)
      const f = body as W.DefaultSelection
      check(ref('default-model', 'workbench', f.decisionRef) === f.mainModelRef)
      const next = need(db.models.find((x) => x.id === f.mainModelRef && usable(db, x)))
      check(next.name !== ai.backup, '模型选择冲突')
      const changed = !ai.primary || ai.mainId !== f.mainModelRef
      ai.primary = next.name
      ai.mainId = f.mainModelRef
      if (changed && !ai.override) {
        ai.configSeq++
        ai.configRef = uid()
        for (const conn of db.projects.connections) {
          delete conn.adviceId
          delete conn.advice
          delete conn.source
          delete conn.citation
          delete conn.accepted
        }
      }
      ai.defaultSeq++
      return defaults(db)
    }
    check(p.agentId === 'workbench')
    verify(ai.configSeq)
    const f = body as W.AgentConfig
    const instruction = JSON.parse(ref('instructions', 'workbench', f.instructionsRef))
    check(ref('tools', 'workbench', f.toolPolicyRef) === 'product-read' && typeof instruction.denied === 'string')
    const backup = f.backupModelRef
      ? need(db.models.find((x) => x.id === f.backupModelRef && usable(db, x))).name
      : ''
    const override =
      f.selection === 'explicit' ? need(db.models.find((x) => x.id === f.mainModelRef && usable(db, x))).name : ''
    chat(db, a, op, {
      primary: ai.primary,
      disable: instruction.disable ? 'on' : '',
      denied: instruction.denied,
      backup,
      override,
    })
    ai.configSeq++
    ai.configRef = uid()
    for (const conn of db.projects.connections) {
      delete conn.adviceId
      delete conn.advice
      delete conn.source
      delete conn.citation
      delete conn.accepted
    }
    if (instruction.disable) ai.defaultSeq++
    if (f.backupModelRef) ai.backupId = f.backupModelRef
    ai.overrideId = f.selection === 'explicit' ? f.mainModelRef : ''
    return agent(db)
  }
  if (op === 'startChat') {
    const f = body as W.ChatStart
    check(f.kind === 'product' && visibleProducts(db, a).some((p) => p.id === f.productId))
    const d = { id: uid(), owner: a.id, seq: 1, entries: [], origins: {}, productId: f.productId }
    db.talk.push(d)
    return snapshot(db, d)
  }
  const previous = db.ai.chats.find(
    (x) => x.owner === a.id && (op === 'ask' ? x.id === p.conversationId : x.requestId === p.requestId),
  )
  const d = dialog(db, a, need(p.conversationId ?? previous?.id))
  if (previous && (op === 'rerun' || op === 'ask')) {
    const job = progress(db, a, d.id)
    const run = conversationRead(db, a, { ...c, op: 'run', params: { runId: need(previous.runId) } }) as W.Run
    db.archive.push({ owner: a.id, model: previous.model, job, run })
  }
  if (op === 'ask') {
    const f = body as W.ChatMessage
    verify(d.seq)
    check(!f.sourceRefs.length)
    if (previous)
      chat(db, a, 'followUp', {
        id: d.id,
        attempt: String(previous.attempt),
        permission: 'on',
        question: f.question,
      })
    else {
      chat(db, a, op, { permission: 'on', question: f.question, fail: d.fail ? 'on' : '' })
      Object.assign(need(ai.chats[0]), { id: d.id, productId: d.productId, manual: d.manual })
    }
  } else {
    const j = need(previous)
    if (op === 'stop') {
      const f = body as W.Stop
      check(f.runId === j.runId)
      chat(db, a, op, { id: d.id, attempt: String(j.attempt) })
      event(db, a, d)
      return progress(db, a, d.id)
    }
    check(op === 'rerun')
    verify(need(j.version))
    chat(db, a, op, { id: d.id, attempt: String(j.attempt) })
  }
  const j = owned(db, a, d.id)
  if (op !== 'rerun') {
    j.requestId = uid()
    j.version = 0
  }
  if (op !== 'rerun' || !j.modelRef) j.modelRef = j.model === ai.backup ? ai.backupId : ai.overrideId || ai.mainId
  j.runId = uid()
  event(db, a, d, true)
  return { requestId: j.requestId, runId: j.runId, state: 'accepted', traceId }
}

// Emit one bounded batch. A disconnected browser resumes from the last accepted cursor.
export function stream(db: Workspace, c: Call, res: ServerResponse, actor: Person, last?: string) {
  const d = dialog(db, actor, need(c.params.conversationId))
  const id = d.id
  owned(db, actor, id)
  const cursor = Number(last ?? c.params.cursor)
  check(Number.isSafeInteger(cursor) && cursor >= 1 && cursor <= d.seq, '请重新读取快照', 'CURSOR_RESET')
  const token = db.csrfToken
  const write = (data: W.StreamData) => {
    validateResponse(c, data)
    res.write('id: ' + (data.kind === 'entry' ? data.cursor : d.seq) + '\ndata: ' + JSON.stringify(data) + '\n\n')
    if (process.env.SUNMAO_CONTRACT_LOG === '1') console.log('contract stream 200')
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' })
  const deliver = () => {
    try {
      const a = session(db).actor
      if (!a?.writer || actor.id !== a.id || token !== db.csrfToken) throw Error()
      const current = dialog(db, a, id)
      owned(db, a, id)
      const visible = visibleEntries(db, current).filter((x) => x.seq > cursor)
      if (visible.length !== current.entries.filter((x) => x.seq > cursor).length) throw Error()
      for (const entry of visible) write({ kind: 'entry', entry, cursor: String(entry.seq), conversationId: id })
    } catch {
      write({ kind: 'reset', cause: 'scope', conversationId: id })
    }
    res.end()
  }
  if (d.seq > cursor) deliver()
  else {
    const timer = setInterval(() => {
      const current = db.talk.find((x) => x.id === id)
      if (
        !current ||
        current.seq !== cursor ||
        db.ai.chats.some((x) => x.id === id && x.model === db.ai.denied) ||
        token !== db.csrfToken ||
        session(db).actor?.id !== actor.id ||
        db.ai.chats.some((x) => x.id === id && ['已停止', '已完成'].includes(x.state))
      )
        deliver()
    }, 120)
    res.once('close', () => clearInterval(timer))
  }
}
export function autoProgress(db: Workspace, a: Person, body: unknown) {
  const { requestId, runId } = body as W.Job
  const token = db.csrfToken
  const tick = () => {
    const j = db.ai.chats.find((x) => x.requestId === requestId && x.runId === runId && x.owner === a.id)
    const now = session(db).actor
    if (
      !j ||
      j.manual ||
      token !== db.csrfToken ||
      !now?.writer ||
      a.id !== now.id ||
      j.model === db.ai.denied ||
      !['已受理', '运行中', '等待补写'].includes(j.state)
    )
      return
    const fields = { id: j.id, attempt: String(j.attempt), cursor: String(j.cursor) }
    advance(db, now, j.state === '运行中' && !j.cursor ? 'partial' : 'run', fields)
    if (j.state !== '已完成') setTimeout(tick, 450)
  }
  setTimeout(tick, 450)
}
