import { receiptText, removeSnapshot } from './receipt.ts'
import { independent } from './work.ts'
import { lookup, answerFromPin } from './retrieval.ts'
import { inheritedTools } from '../src/projects/tools.ts'
import { dependencies } from './dependencies.ts'
import { status } from '../src/operations/model.ts'
import { findings, invalidateSource } from './operations.ts'
import { randomUUID as uid } from 'node:crypto'
import type { Project, Connection, Receipt, Projects, TaskView } from '../src/projects/model.ts'
import type { Person, Fields } from '../src/work/types.ts'
import { need, check, type Workspace } from './work.ts'

function project(id: string, name: string, release: string, version: string): Project {
  return {
    id,
    linkId: uid(),
    taskRef: uid(),
    loadId: uid(),
    instanceId: uid(),
    name,
    refs: [release],
    phase: '全量',
    originalScope: uid(),
    task: 'order-01',
    target: version,
    installed: version,
    loadedRefs: [release],
    mode: '整版',
    owner: id === 'east' ? 'project' : 'product',
    materials: '',
  }
}
function connection(project: string, person: string): Connection {
  return { project, person, read: false, write: false, model: false, paused: false, epoch: 1, memory: '' }
}
export function projects() {
  return {
    snapshots: [] as { id: string; owner: string; asset?: string; revision: string; body: string }[],
    list: [project('west', '高原工作台', 'r1', 'V1.0'), project('east', '东部工作台', 'r2', 'V2.0')],
    reviewRequests: [] as {
      id: string
      recipient: string
      sender: string
      project: string
      loadId: string
      asset: string
      revision: string
    }[],
    templates: [] as Projects['templates'],
    connections: [] as Connection[],
    receipts: [
      {
        id: 'case-1',
        asset: 'order-retry-test',
        event: 'return-01',
        project: 'west',
        owner: 'product',
        task: 'order-01',
        target: 'V1.0',
        body: '查单为空时先核对原受理流水，回执未知则转人工。',
        share: true,
        withdrawn: false,
        seq: 2,
        state: '独立核证通过',
        time: '2026-12-01',
        execution: 'independent-1',
        participants: 'product',
        environment: '隔离样本',
        auditor: 'project',
        corrections: [],
      },
    ] as Receipt[],
  }
}
function borrowable(db: Workspace, id: string, revision: string) {
  const item = db.assets.find((x) => x.id === id && x.revisions.some((v) => v.revision === revision && !v.blocked))
  if (!item) return false
  if (item.category !== 'skill') return item.shared
  const review = db.ops.qualifications.find((x) => x.id === id && x.revision === revision)
  return !!review && status(review).shared
}
// Participation in the built-in scenarios is a fixture assignment, never a side effect of a role.
export function visibleProjects(db: Workspace, actor: Person) {
  const participant = db.people.find(user => user.id === actor.id)
  if (!participant?.enabled || participant.deleted || !participant.writer) return []
  const sampleOwners = new Set(db.people.filter(user => user.sampleParticipant).map(user => user.id))
  return db.projects.list.filter(project => project.owner === actor.id ||
    (participant.sampleParticipant && sampleOwners.has(project.owner)))
}

export function projectList(db: Workspace, actor: Person): Projects {
  return {
    templates: db.projects.templates,
    list: visibleProjects(db, actor),
    releases: db.releases.map((r) => ({
      id: r.releaseId,
      name: need(db.products.find((p) => p.id === r.productId)).name + ' · ' + r.version,
      accepting: r.accepting,
    })),
    assets: db.assets
      .filter((a) => borrowable(db, a.id, a.revision))
      .map((x) => ({ id: x.id, name: x.name + ' · ' + x.revision })),
  }
}
function resolve(db: Workspace, p: Project) {
  return p.mode === '整版'
    ? p.refs.map((ref) =>
        need(db.editions.find((e) => e.id === need(db.releases.find((r) => r.releaseId === ref)).draftId)),
      )
    : []
}
export function taskView(db: Workspace, id: string, a: Person): TaskView {
  const p = need(visibleProjects(db, a).find((p) => p.id === id))
  const c = db.projects.connections.find((x) => x.person === a.id && x.project === id) ?? connection(id, a.id)
  const scopeOk =
    p.mode !== '单借' || (!!p.loans?.length && p.loans.every((x) => borrowable(db, x.assetId, x.revision)))
  const allowed = p.mode !== '单借' || borrowable(db, need(p.refs[0]), need(p.refs[1]))
  const matches =
    scopeOk &&
    allowed &&
    (!p.modules?.length || p.modules.join('~') === p.loadedModules?.join('~')) &&
    p.refs.join('~') === (p.loadedRefs ?? []).join('~') &&
    !!p.task &&
    !!p.target &&
    p.installed === p.target
  const grant = c.grantId ? db.grants.find((x) => x.actor === a.id && x.grant.id === c.grantId)?.grant : undefined
  const available =
    matches &&
    c.read &&
    (!c.grantId || (!!grant && grant.state === 'active' && Date.parse(grant.expiresAt) > Date.now()))
  const selected = db.ai.override || db.ai.primary
  const modelReady = c.model && !!selected && db.ai.denied !== selected
  const editions = resolve(db, p)
  const pins = editions
    .flatMap((e) => e.pins)
    .filter(
      (pin, i, all) => all.findIndex((x) => x.assetId === pin.assetId && x.revision === pin.revision) === i,
    )
  if (p.mode === '单借' && available) for (const ref of p.loans ?? []) pins.push({ ...ref, uses: [] })
  const items: TaskView['items'] = available
    ? pins
        .filter((pin) =>
          db.assets.some(
            (x) => x.id === pin.assetId && x.revisions.some((r) => r.revision === pin.revision && !r.blocked),
          ),
        )
        .map((pin) => ({
          category: need(db.assets.find((x) => x.id === pin.assetId)).category,
          body: need(
            need(db.assets.find((x) => x.id === pin.assetId)).revisions.find(
              (r) => r.revision === pin.revision,
            ),
          ).body,
          ...(editions.length > 1
            ? {
                releaseIds: p.refs.filter((_, index) =>
                  editions[index]?.pins.some((x) => x.assetId === pin.assetId && x.revision === pin.revision),
                ),
              }
            : {}),
          id: pin.assetId,
          revision: pin.revision,
          name: need(db.assets.find((x) => x.id === pin.assetId)).name,
        }))
    : []
  if (available && p.mode === '首建')
    items.push({ id: 'origin', revision: p.target, name: '首建制品', body: p.materials })
  const source = c.source
  const visibleSource =
    !source ||
    (source.locationRef === p.loadId &&
      items.some((x) => x.id === source.sourceId && x.revision === source.revision))
  const maintainer = (receipt: Receipt) => {
    const ref = receipt.releaseId ?? (p.refs.length === 1 ? p.refs[0] : undefined)
    return (
      p.mode === '整版' &&
      !!ref &&
      p.refs.includes(ref) &&
      db.products.some(
        (product) => product.ownerRef === a.id && product.releases.some((release) => release.id === ref),
      )
    )
  }
  return {
    project: p,
    pendingReviews: available
      ? db.projects.reviewRequests
          .filter((r) => r.project === id && r.recipient === a.id && r.loadId === p.loadId)
          .flatMap((r) =>
            items
              .filter((x) => x.id === r.asset && r.revision === x.revision)
              .map((x) => ({ id: r.id, name: x.name, revision: x.revision, sender: r.sender })),
          )
      : [],
    connection: available
      ? modelReady && visibleSource
        ? c
        : {
            ...c,
            model: modelReady,
            source: undefined,
            adviceId: undefined,
            advice: undefined,
            citation: undefined,
            accepted: undefined,
          }
      : {
          ...c,
          read: false,
          model: false,
          write: false,
          adviceId: undefined,
          source: undefined,
          accepted: undefined,
          advice: undefined,
          citation: undefined,
          memory: '',
        },
    matches,
    receipts: db.projects.receipts
      .filter(
        (x) =>
          x.project === id &&
          (x.owner === a.id ||
            (x.share &&
              (x.audience !== 'maintainer' ||
                maintainer(x) ||
                (available && (p.owner === a.id || x.auditor === a.id))))),
      )
      .map((x) => {
        const detail = available && (x.owner === a.id || x.auditor === a.id || p.owner === a.id)
        return {
          ...x,
          firstAnalysis: undefined,
          sharedExcerpt: undefined,
          comparisons: undefined,
          comparedBy: undefined,
          fingerprint: undefined,
          snapshotId: undefined,
          scopeDigest: undefined,
          body:
            x.owner === a.id && available && !c.paused && (!x.loadRef || x.loadRef === p.loadId)
              ? receiptText(db, x)
              : '',
          ...(!detail
            ? {
                confirmedExample: undefined,
                inclusionId: undefined,
                authorityRef: undefined,
                participants: undefined,
                environment: undefined,
                execution: undefined,
                history: undefined,
                corrections: [],
                condition: undefined,
              }
            : {}),
        }
      }),
    items,
  }
}
function register(db: Workspace, a: Person, f: Fields) {
  check(a.businessRoles?.includes('project'), '仅项目负责人可创建项目。', 'ACCESS_DENIED')
  const code = f.code?.trim()
  const department = f.department?.trim()
  const recipient = f.recipient?.trim()
  const name = f.name?.trim()
  const phase = f.phase?.trim()
  check(name && phase, '请核对项目名称与分期')
  if (code)
    check(
      !db.projects.list.some((p) => p.code?.toLowerCase() === code.toLowerCase()),
      '项目编号已存在',
      'DUPLICATE',
    )
  if (db.projects.list.some((p) => p.name === name))
    check(code && department && recipient, '请核对同名项目', 'DUPLICATE')
  const p: Project = {
    linkId: uid(),
    taskRef: uid(),
    loadId: uid(),
    instanceId: uid(),
    id: uid(),
    name,
    code,
    department,
    recipient,
    engineering: f.engineering?.trim(),
    mode: '整版',
    refs: [],
    phase,
    task: '',
    installed: '',
    target: '',
    owner: a.id,
    materials: '',
  }
  if (f.mode === '首建') {
    check(f.origin, '首建必须登记来源和制品')
    p.mode = '首建'
    p.target = f.origin
    p.refs = [uid()]
    p.materials = a.id + ' · ' + new Date().toISOString()
  } else if (f.mode === '单借') {
    const item = db.assets.find((x) => x.id === f.main && borrowable(db, x.id, x.revision))
    check(item && f.basis, '单借需要正式可用的主件和独立使用依据', 'LOAN_BLOCKED')
    p.mode = '单借'
    p.target = item.name + ' · ' + item.revision
    const graph = dependencies(db.assets, [{ assetId: item.id, revision: item.revision }])
    check(
      !graph.issues.length && [...graph.paths].every(([key, v]) => borrowable(db, key, v.revision)),
      '主件运行依赖必须有权、同版且可用',
      'LOAN_BLOCKED',
    )
    p.loans = [...graph.paths].map(([assetId, v]) => ({ assetId, revision: v.revision }))
    p.refs = p.loans.flatMap((x) => [x.assetId, x.revision])
    p.materials = f.basis
  } else {
    check(f.mode === '整版' && (f.release || f.template), '请指定整版')
    p.refs = f.template
      ? need(db.projects.templates.find((x) => x.id === f.template)).refs.slice()
      : [need(f.release), ...(f.extra ? [f.extra] : [])]
    const releases = p.refs.map((id) => need(db.releases.find((r) => r.releaseId === id && r.accepting)))
    check(
      new Set(releases.map((x) => x.productId)).size === releases.length,
      '组合冲突，同一产品不能绑定两版',
      'DEPENDENCY_CONFLICT',
    )
    const editions = resolve(db, p)
    const graph = dependencies(
      db.assets,
      editions.flatMap((e) => e.pins),
    )
    check(!graph.issues.length, graph.issues.join(' / '), 'DEPENDENCY_CONFLICT')
    p.modules = editions.flatMap((e) =>
      e.code.map((c) => [e.productId, c.repositoryRef, c.module, c.commitRef].join('/')),
    )
    const pins = new Map<string, string>()
    for (const e of resolve(db, p))
      for (const pin of e.pins) {
        check(
          !pins.has(pin.assetId) || pins.get(pin.assetId) === pin.revision,
          '组合中同资产固定了不同修订',
          'DEPENDENCY_CONFLICT',
        )
        pins.set(pin.assetId, pin.revision)
      }
    p.target = releases.map((x) => x.version).join(' + ')
  }
  db.projects.list.push(p)
  return '已登记项目，等待原任务绑定'
}
function clear(c: Connection) {
  delete c.adviceId
  delete c.source
  delete c.advice
  delete c.citation
  delete c.accepted
  c.epoch++
}
export function projectAction(db: Workspace, a: Person, op: string, f: Fields) {
  if (op === 'createTemplate') {
    const p = need(db.projects.list.find((x) => x.id === f.id && x.mode === '整版' && x.owner === a.id))
    check(f.name && !db.projects.templates.some((x) => x.name === f.name), '请核对模板名称')
    db.projects.templates.push({ id: uid(), name: f.name, refs: p.refs.slice() })
    return '已保存固定版本组合模板'
  }
  if (op === 'registerProject') return register(db, a, f)
  const { project: p, matches } = taskView(db, need(f.id), a)
  const state = db.projects
  let c = state.connections.find((x) => x.person === a.id && x.project === p.id)
  if (!c) {
    c = connection(p.id, a.id)
    state.connections.push(c)
  }
  const own = p.owner === a.id
  if (op === 'bindTask') {
    if (p.mode === '单借')
      check(p.loans?.length && p.loans.every((x) => borrowable(db, x.assetId, x.revision)), '借件或依赖已失效')
    if (p.mode === '单借')
      check(borrowable(db, need(p.refs[0]), need(p.refs[1])), '借用主件已失效', 'LOAN_BLOCKED')
    check(own && !p.task && f.task && p.target, '任务已绑定或缺少主件')
    check(
      !state.list.some((x) => x.task === f.task && x.id !== p.id && x.owner === a.id),
      '任务定位不唯一',
      'AMBIGUOUS',
    )
    p.task = f.task
    return '已固定任务范围'
  }
  if (op === 'recordLoad') {
    check(own && p.task && f.version)
    p.installed = f.version
    p.loadedModules = (f.modules ?? '').split('~')
    p.loadedRefs = p.mode === '首建' && p.target === f.version ? p.refs.slice() : (f.refs ?? '').split('~')
    for (const user of state.connections.filter((x) => x.project === p.id)) {
      clear(user)
      user.write = false
      user.read = false
      user.model = false
    }
    return taskView(db, p.id, a).matches ? '实装一致，请重新授权' : '实装与绑定不符，已暂停取用'
  }
  if (op === 'pause') {
    check(c.read)
    c.write = false
    c.paused = true
    return '本人此实例已暂停回传'
  }
  if (op === 'endMcp') {
    clear(c)
    c.read = false
    c.write = false
    c.model = false
    c.paused = false
    return '已撤销本人连接'
  }
  if (op === 'grantMcp') {
    check(matches && f.consent === 'on', '请先核对实装与本人授权')
    clear(c)
    c.read = true
    c.write = f.write === 'on'
    c.model = f.model === 'on'
    c.paused = false
    return '已核实个人连接'
  }
  const receipt = state.receipts.find((x) => x.project === p.id && x.id === f.receipt)
  if (op === 'withdraw') {
    check(receipt && receipt.owner === a.id && !receipt.withdrawn)
    const siblings = state.receipts.filter(
      (x) => !x.withdrawn && x.duplicateOf === receipt.id && x.owner === a.id && x.project === p.id,
    )
    if (siblings.length) {
      const next = need(siblings[0])
      delete next.duplicateOf
      next.share = receipt.share
      next.state = '已收件'
      for (const x of siblings.slice(1)) x.duplicateOf = next.id
    }
    invalidateSource(db, receipt.id)
    removeSnapshot(db, receipt)
    receipt.withdrawn = true
    receipt.body = ''
    delete receipt.sharedExcerpt
    delete receipt.comparisons
    delete receipt.comparedBy
    delete receipt.firstAnalysis
    delete receipt.confirmedExample
    delete receipt.inclusionId
    receipt.state = '已撤回'
    receipt.share = false
    receipt.seq++
    return '已撤回本份来源'
  }
  check(c.read && matches && taskView(db, p.id, a).connection.read, '需要本人连接并核实实装', 'ACCESS_DENIED')
  switch (op) {
    case 'advise': {
      check(c.model && f.question, '尚未获得模型使用许可', 'MODEL_DENIED')
      const tools = p.configuration?.tools ?? inheritedTools
      check(
        tools.includes('project_context') &&
          tools.includes('read_project_item') &&
          (f.search === 'on'
            ? tools.some((t) => ['search_project', 'list_project_assets'].includes(t))
            : tools.includes(f.focus ? 'list_project_assets' : 'search_project')),
        '工具范围已收窄，请核对项目配置',
        'SCOPE_EXPANSION',
      )
      const model = db.ai.override || db.ai.primary
      check(model && model !== db.ai.denied, '模型不可用，请走人工核对', 'MODEL_DENIED')
      const { items } = taskView(db, p.id, a)
      const original = lookup(items, f.question, f.focus)
      check(original, '本任务没有匹配依据，请指定原件或转人工核实。')
      clear(c)
      c.citation = original.name + ' · ' + original.revision
      c.advice = answerFromPin(f.question, original.body)
      return '已按原任务绑定版本读取'
    }
    case 'decideAdvice':
      check(c.advice && taskView(db, p.id, a).connection.advice, '模型许可已失效', 'MODEL_DENIED')
      c.accepted = f.action === 'accept'
      if (!c.accepted) clear(c)
      return c.accepted ? '已带入回传草稿，尚未发送' : '已拒绝建议'
    case 'remember':
      check(f.text)
      c.memory = f.text
      return '仅保存在本人此项目，不进入项目工具'
    case 'forget':
      c.memory = ''
      return '已清除本人记忆'
    case 'submit_confirmed_result': {
      check(c.write && !c.paused, '未授权回传或已暂停', 'ACCESS_DENIED')
      check(f.confirm === 'on' && f.body && f.event && f.target === p.target, '请核对版本、事件与回传范围')
      const releaseId =
        p.mode === '整版' ? f.releaseId || (p.refs.length === 1 ? p.refs[0] : undefined) : undefined
      if (p.mode === '整版') {
        check(releaseId && p.refs.includes(releaseId), '请指定回传的产品版本')
        const release = need(db.releases.find((r) => r.releaseId === releaseId))
        check(
          !f.asset ||
            db.editions.some(
              (e) => e.id === release.draftId && e.pins.some((pin) => pin.assetId === f.asset),
            ),
          '原件不属于所选产品版本',
        )
      }
      const excerpt = f.excerpt?.trim() || undefined
      check(!excerpt || f.share === 'on', '请先确认片段共享许可')
      check(!f.audience || ['maintainer', 'product'].includes(f.audience))
      const prior = state.receipts.find((x) => x.project === p.id && x.event === f.event)
      if (prior) {
        check(
          prior.owner === a.id &&
            !prior.withdrawn &&
            prior.asset === f.asset &&
            prior.releaseId === releaseId &&
            prior.condition === (f.condition ?? '') &&
            prior.sharedExcerpt === excerpt &&
            prior.audience === (f.audience ?? 'product') &&
            prior.body === f.body &&
            prior.share === (f.share === 'on'),
          '同号来源不一致',
          'EVENT_CONFLICT',
        )
        return '已收件，沿用原回执'
      }
      const origin = taskView(db, p.id, a).items.find((x) => x.id === f.asset)
      check(!f.asset || origin, '引用不在执行版')
      state.receipts.unshift({
        id: uid(),
        asset: f.asset,
        releaseId,
        sourceRev: origin?.revision,
        loadRef: p.loadId,
        modelAllowed: c.model,
        condition: f.condition ?? '',
        sharedExcerpt: excerpt,
        audience: f.audience === 'maintainer' ? 'maintainer' : 'product',
        project: p.id,
        owner: a.id,
        task: p.task,
        target: p.target,
        event: f.event,
        body: f.body,
        share: f.share === 'on',
        seq: 1,
        withdrawn: false,
        state: '已收件',
        time: new Date().toISOString(),
        corrections: [],
      })
      const row = need(state.receipts[0])
      const first = row.share && row.asset && findings(db, a).find((item) => item.id === row.id)
      if (first && first.match)
        row.firstAnalysis = {
          shared: !!row.sharedExcerpt,
          time: row.time,
          actual: first.actual,
          source: first.sourceRev,
          target: first.target,
          revision: first.targetRev,
          match: first.match,
          suggestion: first.suggestion,
        }
      clear(c)
      return '已收件，未核证项目执行'
    }
    case 'verifyExternal':
    case 'checkRecovery':
      check(
        receipt &&
          receipt.share &&
          !receipt.withdrawn &&
          independent(db, a.id, receipt.owner, p.owner) &&
          f.evidence &&
          f.version === receipt.target &&
          f.complete === 'on',
        '不能自验，须有完整检查且与原执行版本一致',
        'EVIDENCE_INSUFFICIENT',
      )
      check(!receipt.auditor, '已有核证，请走更正')
      check(
        f.task === p.task &&
          f.refs === p.refs.join('~') &&
          f.environment &&
          f.participants &&
          independent(db, a.id, ...f.participants.split(',').map((x) => x.trim())) &&
          f.participants.split(',').includes(receipt.owner),
        '原执行、装配人员或环境待核',
      )
      check(!state.receipts.some((x) => x.execution === f.evidence && x !== receipt), '原执行已用于其他记录')
      if (op === 'checkRecovery' || f.recovery === 'on') check(f.reproduced === 'on' && f.failure, '恢复证据不足')
      ;(receipt.history ??= []).push(
        [a.id, f.evidence, f.task, f.refs, f.environment, f.participants, f.failure].filter(Boolean).join(' · '),
      )
      if (f.counterexample) {
        const match = db.ops.candidates.find(
          (row) =>
            row.asset === receipt.asset &&
            row.draft &&
            ['已纳入', '部分纳入'].includes(row.state) &&
            row.parts.some((part) => part.included && part.text === f.counterexample) &&
            row.sources.length > 0 &&
            row.sources.every((k) =>
              db.projects.receipts.some((x) => x.id === k && x.project !== p.id && !x.withdrawn),
            ) &&
            db.releases.some(
              (release) =>
                release.draftId === row.draft &&
                release.releaseId === receipt.releaseId &&
                row.revision === receipt.sourceRev &&
                p.refs.includes(release.releaseId) &&
                release.accepting &&
                db.editions.some(
                  (e) =>
                    e.id === release.draftId &&
                    e.pins.some((x) => x.assetId === row.asset && x.revision === row.revision),
                ),
            ),
        )
        check(
          match && receipt.loadRef === p.loadId && f.exampleProof && f.exampleProof !== f.evidence,
          '没有对应已纳入反例或缺少独立执行依据',
          'EVIDENCE_INSUFFICIENT',
        )
        receipt.confirmedExample = f.exampleProof
        receipt.inclusionId = match.id
      }
      receipt.auditor = a.id
      const participants = f.participants
        .split(',')
        .map((x) => x.trim())
        .sort()
        .join(',')
      check(
        !receipt.execution ||
          (receipt.execution === f.evidence &&
            receipt.environment === f.environment &&
            receipt.participants === participants),
        '更正仅可复核原执行、原环境和原参与人',
      )
      receipt.environment = f.environment
      receipt.participants = participants
      receipt.execution = f.evidence
      receipt.state = op === 'checkRecovery' || f.recovery === 'on' ? '恢复已核证' : '独立核证通过'
      receipt.seq++
      return receipt.state
    case 'correctEvidence':
      check(receipt && !receipt.withdrawn && a.id === receipt.auditor && f.reason, '需要原核证人和更正依据')
      if (receipt.corrections.includes(f.reason)) return '更正已处理'
      check(Number(f.previous) === receipt.seq, '前序未齐或更正分叉，请核对原执行', 'PREDECESSOR_PENDING')
      invalidateSource(db, receipt.id)
      receipt.corrections.push(f.reason)
      ;(receipt.history ??= []).push(a.id + ' · 更正 · ' + f.reason)
      delete receipt.auditor
      delete receipt.confirmedExample
      delete receipt.inclusionId
      receipt.state = '核证已更正，待重核'
      receipt.seq++
      return receipt.state
    default:
      check(false)
  }
}
