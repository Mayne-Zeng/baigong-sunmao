import { receiptOf, receiptText, attachSnapshot } from './receipt.ts'
import { createHash } from 'node:crypto'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { randomUUID as uid } from 'node:crypto'
import spec from './mcp.json' with { type: 'json' }
import { check, need, audit, type Workspace } from './work.ts'
import { taskView, projectAction } from './projects.ts'
import { findProject, instance } from './instances.ts'
import { resolveReference } from './references.ts'
import { scopes } from './links.ts'
import { rank } from './retrieval.ts'
import type { Person } from '../src/work/types.ts'
import type * as T from '../src/shared/toolWire.ts'

const ajv = new Ajv2020({ strict: false, ownProperties: true })
type Name = keyof typeof spec
const validators = new Map(
  Object.entries(spec).map(([k, v]) => [
    k,
    { input: ajv.compile(v.inputSchema), output: ajv.compile(v.outputSchema) },
  ]),
)
function approved(db: Workspace, a: Person, grantId: string) {
  const row = need(
    db.grants.find(
      (g) =>
        g.actor === a.id &&
        g.grant.id === grantId &&
        g.grant.state === 'active' &&
        Date.parse(g.grant.expiresAt) > Date.now(),
    ),
  )
  const p = findProject(db, a, row.grant.instanceId)
  const view = taskView(db, p.id, a)
  check(
    a.writer && view.connection.read && view.matches && view.connection.grantId === grantId,
    '请重新核权',
    'ACCESS_DENIED',
  )
  return { p, view, row, config: instance(db, p) }
}
export function host(db: Workspace, a: Person, id: string) {
  const { row, p } = approved(db, a, id)
  // This in-memory host exchange is scoped to one actor, grant and loaded task.
  row.host ??= { endpointKey: uid(), access: uid(), proof: uid(), context: uid() }
  return {
    endpointKey: row.host.endpointKey,
    access: row.host.access,
    hostTaskProof: row.host.proof,
    task: p.taskRef,
    engineeringRef: p.id,
    module: p.module ?? p.name,
    linkId: p.linkId,
    loadRef: p.loadId,
  }
}
function perform(db: Workspace, a: Person, grantId: string, name: Name, input: unknown) {
  const { p, view, config, row } = approved(db, a, grantId)
  const h = need(row.host)
  const c = view.connection
  if (spec[name].modelCallable)
    check(
      config.effective.state === 'ready' && config.tools.includes(name) && c.model,
      '未授权模型工具',
      'ACCESS_DENIED',
    )
  if (name === 'project_context') {
    const f = input as T.project_context['input']
    check(f.hostTaskProof === h.proof && !f.selectionRef && !f.selectedLinkId)
    return {
      state: 'ready',
      contextRef: h.context,
      configRef: config.configRef,
      taskRef: p.taskRef,
      scopes: scopes(db, p),
      tools: config.tools,
    }
  }
  if (name === 'submit_confirmed_result') {
    const f = input as T.submit_confirmed_result['input']
    check(
      !c.paused &&
        c.write &&
        f.task === p.taskRef &&
        f.engineeringRef === p.id &&
        f.module === (p.module ?? p.name) &&
        f.returnGrantRef === grantId &&
        f.modelAllowed === c.model &&
        f.purpose === 'delivery',
      '未授权回传',
      'ACCESS_DENIED',
    )
    const { confirmationRef, ...approvedInput } = f
    check(
      resolveReference(db, a, 'confirmation', grantId, confirmationRef) ===
        createHash('sha256').update(JSON.stringify(approvedInput)).digest('hex'),
    )
    const prev = db.projects.receipts.find((r) => r.project === p.id && r.event === f.eventId)
    const fingerprint = createHash('sha256').update(JSON.stringify(approvedInput)).digest('hex')
    if (prev) {
      check(prev.owner === a.id, '事件不可读取', 'ACCESS_DENIED')
      if (prev.withdrawn) return receiptOf(db, prev)
      check(prev.fingerprint === fingerprint, '同号内容不一致', 'EVENT_CONFLICT')
      return receiptOf(db, prev)
    }
    const hold = (status: 'unbound' | 'late' | 'load_pending' | 'mismatch' | 'order_pending') => {
      const names = {
        unbound: '未绑定，待定位',
        late: '迟到，仅记录历史',
        load_pending: '原实装待核',
        mismatch: '版本不符，已隔离',
        order_pending: '顺序待核',
      }
      const receipt = {
        id: uid(),
        project: p.id,
        task: p.task,
        target: p.target,
        owner: a.id,
        event: f.eventId,
        body: '',
        fingerprint,
        share: false,
        withdrawn: false,
        seq: 1,
        state: names[status],
        hold: status,
        time: new Date().toISOString(),
        corrections: [],
      }
      db.projects.receipts.unshift(receipt)
      return receiptOf(db, receipt)
    }
    if (f.kind === 'unresolved' || f.linkId !== p.linkId) return hold('unbound')
    if (f.loadRef !== p.loadId) {
      const old = p.loadHistory?.find((x) => x.id === f.loadRef)
      return hold(!old ? 'load_pending' : old.state === 'verified' ? 'late' : 'mismatch')
    }
    const asset = f.kind === 'initial' ? 'origin' : f.assetKey
    const pin = view.items.find(
      (x) => x.id === asset && x.revision === f.loadedRevision && x.revision === f.sourceRev,
    )
    if (!pin) return hold('mismatch')
    const destination =
      f.kind === 'package' && p.mode === '整版'
        ? db.releases.find(
            (r) =>
              r.productId === f.pid &&
              r.version === f.productVersion &&
              p.refs.includes(r.releaseId) &&
              db.editions.some(
                (e) =>
                  e.id === r.draftId &&
                  e.pins.some((x) => x.assetId === pin.id && x.revision === pin.revision),
              ),
          )
        : undefined
    const matches =
      f.kind === 'initial'
        ? p.mode === '首建' && f.artifactRef === p.refs[0]
        : f.kind === 'loan'
          ? p.mode === '单借' && f.loanRef === p.id
          : !!destination
    if (!matches) return hold('mismatch')
    const segment =
      f.segmentRef === pin.id || (f.kind === 'initial' && f.segmentRef === p.id)
        ? { audience: 'product', condition: '' }
        : JSON.parse(resolveReference(db, a, 'segment', grantId, f.segmentRef))
    if (segment.target !== undefined) check(segment.target === (f.kind === 'initial' ? p.id : pin.id))
    check(['product', 'maintainer'].includes(segment.audience) && typeof segment.condition === 'string')
    check(segment.excerpt === undefined || (f.shareAllowed && typeof segment.excerpt === 'string'))
    if (
      segment.previous &&
      !db.projects.receipts.some(
        (x) =>
          x.project === p.id &&
          x.owner === a.id &&
          x.event === segment.previous &&
          x.releaseId === destination?.releaseId &&
          !x.withdrawn &&
          !x.hold &&
          x.task === p.task &&
          x.loadRef === p.loadId,
      )
    )
      return hold('order_pending')
    const scopeDigest = createHash('sha256')
      .update(
        JSON.stringify([
          a.id,
          p.id,
          p.taskRef,
          p.loadId,
          f.kind,
          f.module,
          f.purpose,
          f.modelAllowed,
          f.shareAllowed,
          segment.kind ?? 'other',
          segment.audience,
          segment.condition,
          segment.excerpt?.trim() || null,
          pin.id,
          pin.revision,
          f.kind === 'package' ? f.pid : null,
          f.kind === 'package' ? f.productVersion : null,
        ]),
      )
      .digest('hex')
    const same = db.projects.receipts.find(
      (x) =>
        x.owner === a.id &&
        x.project === p.id &&
        !x.withdrawn &&
        x.scopeDigest === scopeDigest &&
        x.modelAllowed === f.modelAllowed &&
        !x.duplicateOf &&
        !x.hold &&
        x.loadRef === p.loadId &&
        x.asset === pin.id &&
        receiptText(db, x) === f.content &&
        x.share === f.shareAllowed &&
        x.audience === segment.audience &&
        x.condition === segment.condition,
    )
    projectAction(db, a, name, {
      id: p.id,
      body: f.content,
      releaseId: destination?.releaseId ?? '',
      target: p.target,
      confirm: 'on',
      event: f.eventId,
      asset: pin.id,
      share: f.shareAllowed ? 'on' : '',
      audience: segment.audience,
      condition: segment.condition,
      excerpt: segment.excerpt ?? '',
    })
    const r = need(
      db.projects.receipts.find((r) => r.project === p.id && r.event === f.eventId && r.owner === a.id),
    )
    attachSnapshot(db, r, pin.revision)
    r.loadRef = p.loadId
    r.audience = segment.audience
    r.fingerprint = fingerprint
    r.scopeDigest = scopeDigest
    r.modelAllowed = f.modelAllowed
    if (same) {
      r.duplicateOf = same.id
      r.share = false
      r.state = '同源回执，沿用原进度'
    }
    return receiptOf(db, r)
  }
  if (name === 'get_result_receipt' || name === 'revoke_result') {
    const f = input as T.revoke_result['input']
    const r = need(
      db.projects.receipts.find((r) => r.project === p.id && r.owner === a.id && r.event === f.eventId),
    )
    if (name === 'revoke_result' && !r.withdrawn) {
      check(resolveReference(db, a, 'withdraw', r.id, f.confirmationRef) === '确认撤回本份来源')
      projectAction(db, a, 'withdraw', { id: p.id, receipt: r.id })
    }
    return receiptOf(db, r)
  }
  const f = input as T.list_project_assets['input'] & T.search_project['input'] & T.read_project_item['input']
  check(f.contextRef === h.context && config.tools.includes('project_context'), '任务上下文无效', 'ACCESS_DENIED')
  const kind = (id: string) => {
    const type = db.assets.find((x) => x.id === id)?.category
    return type === 'knowledge' || type === 'test' ? type : 'asset'
  }
  const items = view.items.filter((x, i, v) => v.findIndex((y) => x.id === y.id) === i)
  if (name === 'read_project_item') {
    const item = need(items.find((x) => x.id === f.id))
    const offset = f.offset ?? 0
    check(offset < item.body.length)
    const end = offset + 10000
    return {
      id: item.id,
      revision: item.revision,
      locatorRef: p.loadId,
      excerpt: item.body.slice(offset, end),
      ...(item.body.length > end ? { next: end } : {}),
    }
  }
  let choices = items
  if (name === 'search_project') choices = rank(items, f.question)
  else if (name === 'related_project_items') {
    check(items.some((x) => x.id === f.id))
    const pins = db.editions
      .filter((e) => db.releases.some((r) => p.refs.includes(r.releaseId) && r.draftId === e.id))
      .flatMap((e) => e.pins)
    const caps = new Set(
      pins.filter((pin) => pin.assetId === f.id).flatMap((pin) => pin.uses.map((u) => u.capabilityId)),
    )
    choices = items.filter(
      (x) =>
        x.id !== f.id &&
        pins.some((pin) => pin.assetId === x.id && pin.uses.some((u) => caps.has(u.capabilityId))),
    )
  } else if (f.group) choices = items.filter((x) => kind(x.id) === f.group)
  const start = f.cursor ? choices.findIndex((x) => x.id === f.cursor) : 0
  check(start >= 0)
  const end = start + (f.limit ?? 50)
  return {
    complete: end >= choices.length,
    ...(choices[end] ? { next: choices[end].id } : {}),
    items: choices
      .slice(start, end)
      .map((x) => ({ id: x.id, label: x.name, group: kind(x.id), revision: x.revision, locatorRef: p.loadId })),
  }
}
type Rpc = { id: string | number; jsonrpc: string; method: string; params?: { name: Name; arguments: unknown } }
export function rpc(db: Workspace, a: Person, key: string, authorization: string | undefined, body: unknown) {
  const row = need(
    db.grants.find(
      (g) => g.actor === a.id && g.host?.endpointKey === key && authorization === 'Bearer ' + g.host.access,
    ),
  )
  const grantId = row.grant.id
  const { config, view } = approved(db, a, grantId)
  const msg = body as Rpc
  check(
    msg?.jsonrpc === '2.0' &&
      (typeof msg.id === 'string' || typeof msg.id === 'number' || msg.method === 'notifications/initialized'),
  )
  const envelope = { jsonrpc: '2.0', id: msg.id }
  if (msg.method === 'initialize')
    return {
      ...envelope,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'sunmao-local', version: '1.0' },
      },
    }
  if (msg.method === 'notifications/initialized') return
  if (msg.method === 'tools/list')
    return {
      ...envelope,
      result: {
        tools: Object.entries(spec)
          .filter(
            ([k, v]) =>
              config.effective.state === 'ready' &&
              view.connection.model &&
              v.modelCallable &&
              config.tools.includes(k),
          )
          .map(([name, { inputSchema, outputSchema }]) => ({ name, inputSchema, outputSchema })),
      },
    }
  if (msg.method !== 'tools/call') return { ...envelope, error: { code: -32601, message: '方法不可用' } }
  const name = msg.params?.name
  const input = msg.params?.arguments
  const v = name && validators.get(name)
  if (!v || !name || !v.input(input))
    return { ...envelope, error: { code: -32602, message: '工具输入不符合契约' } }
  const writes = name === 'submit_confirmed_result' || name === 'revoke_result'
  const copy = writes ? structuredClone(db) : db
  const result = perform(copy, a, grantId, name, input)
  check(v.output(result), '工具输出不符合契约', 'TEMPORARY')
  if (writes) {
    copy.seq++
    audit(copy, name, '', '操作成功')
    Object.assign(db, copy)
  }
  if (process.env.SUNMAO_CONTRACT_LOG === '1') console.log('mcp-contract', name, 200)
  return {
    ...envelope,
    result: { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] },
  }
}
