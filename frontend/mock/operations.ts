import { receiptText } from './receipt.ts'
import { taskView } from './projects.ts'
import { independent } from './work.ts'
import { randomUUID as uid } from 'node:crypto'
import type { Ops, Inbox, Qualification, Scope } from '../src/operations/model.ts'
import { status, dimensions } from '../src/operations/model.ts'
import type { Person, Fields } from '../src/work/types.ts'
import { check, need, type Workspace, productWork } from './work.ts'
import { revise } from './studio.ts'
export function operations(): Ops {
  return { firsts: [], candidates: [], qualifications: [], costs: [], levels: [] }
}
export function findings(db: Workspace, a: Person) {
  const items: Inbox['items'] = []
  for (const r of db.projects.receipts) {
    if (!r.share || r.withdrawn || !r.auditor || !['独立核证通过', '恢复已核证'].includes(r.state)) continue
    const p = need(db.projects.list.find((x) => x.id === r.project))
    if (p.mode !== '整版' || p.refs.length !== 1) continue
    const sessionView = r.loadRef ? taskView(db, p.id, a) : undefined
    const active =
      !r.loadRef || (!!sessionView?.connection.read && !sessionView.connection.paused && p.loadId === r.loadRef)
    if (!active && r.owner === a.id) continue
    const actual = need(db.releases.find((x) => x.releaseId === p.refs[0]))
    const product = need(db.products.find((x) => x.id === actual.productId))
    if (r.audience === 'maintainer' && a.id !== product.ownerRef && a.id !== r.owner) continue
    const target = db.releases.find(
      (x) => x.accepting && x.releaseId === product.releases.find((y) => y.state === 'current')?.id,
    )
    const original = db.editions.find((e) => e.id === actual.draftId)?.pins.find((x) => x.assetId === r.asset)
    const goal = db.editions.find((e) => e.id === target?.draftId)?.pins.find((x) => x.assetId === r.asset)
    if (!original) continue
    const asset = need(db.assets.find((x) => x.id === original.assetId))
    const origin = asset.revisions.find((x) => x.revision === original.revision && !x.blocked)
    if (!origin) continue
    const targetRevision = asset.revisions.find((x) => x.revision === goal?.revision && !x.blocked)
    const fragment = receiptText(db, r).trim()
    const lines = fragment
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
    const present =
      !!targetRevision &&
      lines.length > 0 &&
      lines.every((x) => targetRevision.body.split('\n').some((y) => x === y.trim()))
    const ruleConflict = asset.category === 'rule' || asset.category === 'model' || !!r.condition
    const match = !targetRevision ? 'pending' : present ? 'existing' : ruleConflict ? 'review' : 'proposed'
    items.push({
      match,
      suggestion:
        r.owner === a.id &&
        active &&
        match === 'proposed' &&
        (!r.loadRef || (r.modelAllowed && sessionView?.connection.model))
          ? fragment
          : undefined,
      id: r.id,
      audience: r.audience,
      condition: r.condition,
      seq: r.seq,
      projectId: p.id,
      productId: product.id,
      receipt: r.event,
      name: p.name + ' · ' + r.task,
      body: active && r.owner === a.id ? receiptText(db, r) : '仅来源提交人可核对原文',
      actual: actual.version,
      target: target?.version ?? '待定',
      asset: asset.name,
      sourceRev: original.revision,
      targetRev: targetRevision?.revision ?? '待定',
      destination: target?.releaseId ?? '',
      share: r.share,
      assignee: r.assignee ?? r.owner,
      executedText: asset.revisions.find((x) => x.revision === original.revision && !x.blocked)?.body ?? '待核',
      targetText: asset.revisions.find((x) => x.revision === goal?.revision && !x.blocked)?.body ?? '待核',
      submittedBy: r.owner,
    })
  }
  return items
}
export function canSeeCandidate(db: Workspace, a: Person, c: import('../src/operations/model.ts').Candidate) {
  const release = db.releases.find((r) => r.releaseId === c.target)
  return (
    a.writer &&
    (c.audience !== 'maintainer' ||
      c.submitter === a.id ||
      db.products.some((p) => p.id === release?.productId && p.ownerRef === a.id))
  )
}
export function inbox(db: Workspace, a: Person): Inbox {
  const items = findings(db, a)
  const scopes: Scope[] = db.projects.list
    .filter((p) => p.mode === '整版')
    .map((p) => ({
      id: p.id,
      name: p.name + ' · ' + p.target,
      known:
        p.refs.length > 0 &&
        p.refs.every(
          (ref) =>
            p.confirmedScopes?.includes(ref) &&
            p.acceptances?.some((r) => r.releaseId === ref && r.verified && r.approval && r.rows?.length),
        ),
      rows: p.refs.flatMap((ref) => {
        const release = need(db.releases.find((r) => r.releaseId === ref))
        const edition = need(db.editions.find((e) => e.id === release.draftId))
        const receipt = p.acceptances?.find(
          (r) => r.releaseId === ref && r.verified && p.confirmedScopes?.includes(ref),
        )
        return edition.capabilities.map((c) => {
          const decision = receipt?.rows?.find((r) => r.asset === c.capabilityId)
          const supplied = edition.pins
            .filter((pin) => pin.uses.some((u) => u.capabilityId === c.capabilityId))
            .every((pin) =>
              db.assets.some(
                (x) => x.id === pin.assetId && x.revisions.some((r) => r.revision === pin.revision && !r.blocked),
              ),
            )
          return {
            id: ref + '~' + c.capabilityId,
            name: need(db.definitions.find((x) => x.id === c.capabilityId)).name,
            manifest: supplied ? edition.manifestRef : undefined,
            approval: decision?.action === 'build' ? receipt?.approval : undefined,
            acceptance: decision?.action === 'build' && supplied ? decision.test : undefined,
          }
        })
      }),
    }))
  // Isolated acceptance fixture: one approved record per capability. No writes to the project registry.
  scopes.push({
    id: 'scope-case',
    name: '分期核算样本 · 合成批次',
    known: true,
    rows: Array.from({ length: 100 }, (_, i) => ({
      id: String(i + 1),
      name: '能力 ' + (i + 1),
      manifest: 'manifest-scope',
      approval: i < 60 ? 'approval-01' : undefined,
      acceptance: i < 51 ? 'case-' + (i + 1) : undefined,
    })),
  })
  return {
    scopes,
    ...db.ops,
    candidates: db.ops.candidates
      .filter((c) => canSeeCandidate(db, a, c))
      .map((c) => ({ ...c, original: '', paths: c.paths.filter((x) => x.owner === a.id) })),
    items,
    projects: db.projects.list.map(({ id, name }) => ({ id, name })),
    skills: db.assets
      .filter((x) => x.category === 'skill')
      .flatMap(({ id, name, revision, owner, revisions }) =>
        revisions
          .filter(
            (v) =>
              !v.blocked &&
              (v.revision === revision ||
                db.ops.qualifications.some((q) => q.id === id && q.revision === v.revision)),
          )
          .map((v) => ({ id, name, revision: v.revision, owner })),
      ),
  }
}
export function invalidateSource(db: Workspace, receipt: string) {
  for (const c of db.ops.candidates.filter((x) => x.sources.includes(receipt))) {
    c.seq = (c.seq ?? 1) + 1
    c.sources = c.sources.filter((id) => id !== receipt)
    c.state = c.sources.length ? '需重比' : '来源失效'
    c.original = ''
    if (c.revision) {
      const asset = need(db.assets.find((x) => x.id === c.asset))
      const index = asset.revisions.findIndex((x) => x.revision === c.revision)
      if (index >= 0) {
        for (const version of asset.revisions.slice(index)) {
          version.blocked = true
          version.body = ''
          delete version.files
        }
        asset.seq = (asset.seq ?? 1) + 1
        delete asset.working
        delete asset.previousRef
        delete asset.draft
        delete asset.restore
        delete asset.draftFiles
        delete asset.restoreFiles
        asset.revision = need(asset.revisions.findLast((x) => !x.blocked)).revision
        for (const release of db.releases) {
          const e = db.editions.find((x) => x.id === release.draftId)
          if (
            e?.pins.some(
              (pin) =>
                pin.assetId === c.asset && asset.revisions.some((x) => x.blocked && x.revision === pin.revision),
            )
          ) {
            release.accepting = false
            release.supportEpoch++
          }
        }
      }
    }
    c.parts = []
    c.proposed = ''
    delete c.reason
    if (!c.sources.length) {
      c.original = ''
      c.proposed = ''
    }
    const release = db.releases.find((r) => r.draftId === c.draft)
    if (release && release.accepting) {
      release.accepting = false
      release.supportEpoch++
    }
  }
}
function improve(db: Workspace, a: Person, op: string, f: Fields) {
  const { items } = inbox(db, a)
  if (op === 'editItem') {
    const r = need(
      db.projects.receipts.find(
        (x) => x.id === f.id && x.share && !x.withdrawn && (x.owner === a.id || x.assignee === a.id),
      ),
    )
    r.assignee = need(db.people.find((x) => x.writer && x.enabled && x.id === f.person)).id
    return '已转交核实，原文权限不变'
  }
  if (op === 'confirmShare') {
    const item = need(items.find((i) => i.id === f.id && i.submittedBy === a.id))
    const r = need(db.projects.receipts.find((x) => x.id === item.id))
    check(
      f.proposed &&
        item.targetRev !== '待定' &&
        item.match !== 'existing' &&
        f.target === item.destination &&
        !db.ops.candidates.some((c) => c.sources.includes(item.id)),
      '来源已处理或目标变化，请重比',
    )
    const parts = [
      ...new Set(
        f.proposed
          .split('\n')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ].map((text) => ({ text }))
    db.ops.candidates.unshift({
      parts,
      submitter: a.id,
      audience: r.audience ?? 'product',
      condition: r.condition ?? '',
      id: uid(),
      sources: [item.id],
      target: f.target,
      asset: need(r.asset),
      execution: item.actual,
      original: item.body,
      proposed: f.proposed,
      state: '待认领',
      assignee: '',
      paths: [],
    })
    return '已确认脱敏候选'
  }
  const c = need(db.ops.candidates.find((x) => x.id === f.id))
  if ((c.state === '需重比' || (c.state === '已退回' && f.proposed)) && op === 'claim') {
    check(c.state !== '已退回' || f.proposed?.trim() !== c.proposed.trim(), '请先补正退回内容')
    check(
      f.proposed && c.sources.every((id) => items.some((x) => x.id === id && x.submittedBy === a.id)),
      '请由剩余来源人重新确认共享范围',
    )
    c.proposed = f.proposed
    c.assignee = ''
    c.proposalRef = uid()
    c.parts = f.proposed.split('\n').map((text) => ({ text }))
    c.state = '待认领'
    if (c.draft) {
      delete c.draft
      delete c.revision
      c.paths = []
    }
    return '已按剩余有效依据重新确认'
  }
  if (op === 'appendSource') {
    const addition = need(items.find((i) => i.id === f.source && i.submittedBy === a.id))
    check(
      c.state === '待认领' &&
        addition.destination === c.target &&
        addition.actual === c.execution &&
        (addition.audience ?? 'product') === (c.audience ?? 'product') &&
        (addition.condition ?? '') === (c.condition ?? '') &&
        db.projects.receipts.some((x) => x.id === addition.id && x.asset === c.asset) &&
        addition.asset === db.assets.find((x) => x.id === c.asset)?.name &&
        !db.ops.candidates.some((x) => x.sources.includes(addition.id)) &&
        f.confirm === 'on',
      '请核对同版、同用途和共享许可',
    )
    c.sources.push(addition.id)
    return '已合并独立来源'
  }
  if (op === 'checkInclusion') {
    const release = need(db.releases.find((r) => r.draftId === c.draft))
    const manifest = need(db.editions.find((e) => e.id === release.draftId))
    check(
      c.sources.length && c.sources.every((id) => items.some((i) => i.id === id)) && release.accepting,
      '来源或支持状态已变更',
    )
    const pin = manifest.pins.find((x) => x.assetId === c.asset)
    const body = db.assets
      .find((x) => x.id === c.asset)
      ?.revisions.find((x) => !x.blocked && x.revision === pin?.revision)?.body
    for (const part of c.parts) part.included = !!body?.split('\n').includes(part.text)
    c.state = c.parts.every((x) => x.included) ? '已纳入' : c.parts.some((x) => x.included) ? '部分纳入' : '未纳入'
    return c.state
  }
  if (['dispatch', 'respond', 'recordChoice'].includes(op)) {
    check(
      c.sources.length && c.state !== '需重比' && c.sources.every((id) => items.some((i) => i.id === id)),
      '来源已失效',
    )
    const p = need(c.paths.find((x) => x.id === f.path))
    check(f.basis && p.owner === a.id, '需要责任人和处置依据')
    if (op === 'dispatch') {
      check(p.stage === '待通知')
      p.stage = '待送达'
    }
    if (op === 'respond') {
      const steps = ['待送达', '待回复', '待复测', '已结案']
      const idx = steps.indexOf(p.stage)
      check(idx >= 0 && f.stage === p.stage && idx < 3, '送达、回复和复测不得跳步')
      p.stage = need(steps[idx + 1])
    }
    if (op === 'recordChoice') {
      check(p.stage === '已结案' && f.choice)
      p.choice = f.choice
    }
    check(!p.proof.includes(f.basis), '请提供本步骤独立依据')
    p.proof.push(f.basis)
    return p.choice ?? p.stage
  }
  check(
    !c.draft &&
      c.sources.length > 0 &&
      c.sources.every((id) => items.some((i) => i.id === id && i.destination === c.target)),
    '来源或目标变化，请重比',
    'CANDIDATE_STALE',
  )
  const parent = need(db.releases.find((x) => x.releaseId === c.target && x.accepting))
  const product = need(db.products.find((x) => x.id === parent.productId && x.ownerRef === a.id))
  if (op === 'claim') {
    check(['待认领', '已退回', '需重比'].includes(c.state))
    c.assignee = a.id
    c.state = '评审中'
    return c.state
  }
  check(c.state === '评审中' && c.assignee === a.id && f.reason, '需先认领并填写评审理由')
  c.reason = f.reason
  if (op === 'returnCandidate') {
    c.state = '已退回'
    return '已退回'
  }
  check(op === 'adopt' && f.version)
  const asset = need(db.assets.find((x) => x.id === c.asset && x.owner === a.id))
  productWork(db, a, 'createEdition', { productId: product.id, parent: parent.releaseId, version: f.version })
  const draft = need(db.editions.at(-1))
  const pin = need(draft.pins.find((p) => p.assetId === c.asset))
  check(pin.revision === asset.revision, '原件已有新修订，请重新比较', 'CANDIDATE_STALE')
  const accepted = c.parts.filter((_, i) => f['exclude' + i] !== 'on')
  check(accepted.length, '请至少保留一项改进')
  revise(
    asset,
    need(asset.revisions.find((x) => x.revision === pin.revision && !x.blocked)).body +
      '\n' +
      accepted.map((x) => x.text).join('\n'),
  )
  pin.revision = asset.revision
  c.draft = draft.id
  c.revision = pin.revision
  c.state = '待复测'
  const direct = new Set(pin.uses.map((u) => u.capabilityId))
  const affected = new Set(direct)
  let count = 0
  while (count !== affected.size) {
    count = affected.size
    for (const other of draft.pins)
      if (other.uses.some((u) => affected.has(u.capabilityId)))
        for (const use of other.uses) affected.add(use.capabilityId)
  }
  for (const other of draft.pins)
    for (const use of other.uses) if (affected.has(use.capabilityId)) use.assertionIds = []
  c.paths = [...affected].map((id) => ({
    id: uid(),
    name: need(db.definitions.find((d) => d.id === id)).name,
    basis: direct.has(id) ? '直接引用' : '间接引用',
    owner: a.id,
    stage: '待通知',
    proof: [],
  }))
  for (const p of db.projects.list.filter((x) => x.mode === '整版')) {
    for (const ref of p.refs) {
      const baseline = db.releases.find((x) => x.releaseId === ref && x.productId === product.id)
      const original = db.editions.find((x) => x.id === baseline?.draftId)
      if (original?.pins.some((x) => x.assetId === asset.id))
        c.paths.push({
          id: uid(),
          project: p.id,
          baseline: ref,
          basis: db.projects.receipts.some(
            (r) =>
              r.project === p.id &&
              r.asset === asset.id &&
              r.share &&
              !r.withdrawn &&
              r.auditor &&
              (r.audience !== 'maintainer' || p.owner === product.ownerRef || p.owner === r.owner),
          )
            ? '已核实使用'
            : p.loadedRefs?.includes(ref) && p.installed === p.target
              ? '已加载'
              : '已接收',
          name: p.name + ' · ' + baseline?.version + ' · ' + asset.name,
          stage: '待通知',
          owner: p.owner,
          proof: [],
        })
    }
  }
  for (const p of db.projects.list.filter(
    (x) => x.mode === '单借' && x.loans?.some((x) => x.assetId === asset.id),
  )) {
    c.paths.push({
      id: uid(),
      name: p.name + ' · ' + asset.name,
      basis: '单项借用',
      project: p.id,
      owner: p.owner,
      proof: [],
      stage: '待通知',
    })
  }
  return '已采纳到新稿，原发布版保持不变'
}
function sharing(db: Workspace, a: Person, op: string, f: Fields) {
  const item = need(
    db.assets.find(
      (x) =>
        x.id === f.id &&
        x.category === 'skill' &&
        x.revisions.some((v) => v.revision === f.revision && !v.blocked),
    ),
  )
  let q = db.ops.qualifications.find((x) => x.id === item.id && x.revision === f.revision)
  check(f.revision === item.revision || (op === 'correctUsage' && q), '仅可更正历史修订的验收')
  if (!q) {
    const record: Qualification = {
      id: item.id,
      revision: item.revision,
      permits: [],
      uses: [],
      periods: [],
      paused: false,
    }
    db.ops.qualifications.push(record)
    q = record
  }
  const owner = item.owner === a.id
  check(!q.paused || ['updateQualification', 'correctUsage'].includes(op), '已暂停供给')
  if (op === 'assess') {
    const values = dimensions.map((_, i) => Number(f['v' + i]))
    check(
      independent(db, a.id, item.owner) &&
        f.basis &&
        f.required === 'on' &&
        values.every((v) => Number.isInteger(v) && v >= 0 && v <= 4),
      '非作者复核，缺必过项与证据不出分',
    )
    const weights = [40, 20, 15, 15, 10]
    q.assessment = {
      reviewer: a.id,
      basis: f.basis,
      values,
      score: values.reduce((sum, n, i) => sum + (n * need(weights[i])) / 4, 0),
    }
    q.periods = []
    delete q.approval
    return '已登记同版评价'
  }
  if (op === 'permitTrial') {
    check(
      owner && f.scope && f.expires && Date.parse(f.expires) > Date.now() && f.project && q.assessment,
      '需同版评价、具名对象和有效期间',
    )
    q.permits.push({ project: f.project, expires: f.expires, scope: f.scope })
    return '已许可试用，尚未计入复用'
  }
  if (op === 'recordUsage') {
    check(
      independent(db, a.id, item.owner) &&
        f.task &&
        f.project &&
        f.proof &&
        f.accepted === 'on' &&
        ['正式采用', '具名试用'].includes(f.phase ?? '') &&
        !q.uses.some((x) => x.proof === f.proof || (x.task === f.task && x.project === f.project)),
      '只认独立验收通过的不同正式任务',
    )
    if (f.phase === '具名试用')
      check(
        q.permits.some((x) => x.project === f.project && Date.parse(x.expires) > Date.now()),
        '试用许可无效',
      )
    else check(status(q).shared, '尚未正式共享')
    q.uses.push({
      author: a.id,
      active: true,
      at: new Date().toISOString(),
      project: f.project,
      task: f.task,
      proof: f.proof,
      phase: need(f.phase),
    })
    return '已登记独立验收'
  }
  if (op === 'correctUsage') {
    const u = need(q.uses.find((x) => x.project === f.project && x.task === f.task && x.author === a.id))
    q.epoch = (q.epoch ?? 1) + 1
    u.active = false
    if (status(q).count < 3) q.periods = []
    return '已按原项目重算'
  }
  check(owner && f.basis, '需权属人确认和依据')
  if (op === 'publishAsset') {
    check(status(q).eligible, '尚缺同版验收或分数不达标')
    q.approval = f.basis
    q.approvedAt = new Date().toISOString()
    q.periods = []
    return '已正式共享'
  }
  if (op === 'updateQualification') {
    q.paused = !q.paused
    return q.paused ? '已暂停' : '已恢复核对'
  }
  check(op === 'qualification' && status(q).shared && status(q).count >= 3 && f.period, '请先核对共享与项目数量')
  const date = Date.parse(f.period)
  check(
    date + 30 * 86400000 <= Date.now() &&
      date >= Date.parse(need(q.approvedAt)) &&
      new Set(q.uses.filter((x) => x.active && Date.parse(x.at) < date + 30 * 86400000).map((x) => x.project))
        .size >= 3 &&
      (!q.periods.length || date === Date.parse(need(q.periods.at(-1))) + 30 * 86400000),
    '需连续两个已结束的 30 天周期',
  )
  q.epoch = (q.epoch ?? 1) + 1
  q.periods.push(f.period)
  return '已核实观察期'
}
export function operate(db: Workspace, a: Person, op: string, f: Fields) {
  if (op === 'recordFirst') {
    check(
      f.project &&
        db.projects.list.some((x) => x.id === f.project) &&
        f.task &&
        f.period &&
        f.proof &&
        ['待验', '通过', '未通过', '撤回'].includes(f.result ?? ''),
      '填写原批次与验收依据',
    )
    const prior = db.ops.firsts.find((x) => x.project === f.project && x.task === f.task)
    if (prior) {
      check(prior.period === f.period && prior.proof !== f.proof, '请在原期间更正并提供新依据')
      prior.changes.push(prior.result + ' · ' + prior.proof)
      prior.result = need(f.result)
      prior.proof = f.proof
    } else
      db.ops.firsts.push({
        project: f.project,
        task: f.task,
        period: f.period,
        proof: f.proof,
        result: need(f.result),
        changes: [],
      })
    return '已更新原批次'
  }
  if (op === 'registerCost') {
    const saved = Number(f.saved),
      maintenance = f.maintenance ? Number(f.maintenance) : undefined,
      share = Number(f.share)
    check(
      f.source &&
        f.period &&
        db.projects.list.some((p) => p.id === f.project) &&
        f.project &&
        f.saved &&
        share > 0 &&
        share <= 100 &&
        Number.isFinite(saved) &&
        (maintenance === undefined || (Number.isFinite(maintenance) && maintenance >= 0)),
      '请核对工时与分摊',
    )
    const prior = db.ops.costs.filter((c) => c.source === f.source)
    check(
      !prior.some(
        (c) =>
          c.project === f.project || c.period !== f.period || c.maintenance !== maintenance || c.saved !== saved,
      ) && prior.reduce((sum, c) => sum + c.share, 0) + share <= 100,
      '同源费用重复或累计分摊超过 100%',
    )
    db.ops.costs.push({ source: f.source, project: f.project, period: f.period, saved, maintenance, share })
    return '已记录分摊'
  }
  if (op === 'reviewMaturity') {
    const level = Number(f.level)
    const history = db.ops.levels.filter((x) => x.project === f.project)
    const prior = history.at(-1)
    check(
      f.period &&
        Number.isFinite(Date.parse(f.period)) &&
        history.every((h) => h.basis !== f.basis && Date.parse(f.period!) > Date.parse(h.period)),
      '使用新的观察期和独立依据',
    )
    check(
      f.project && f.basis && db.projects.list.some((p) => p.id === f.project && independent(db, a.id, p.owner)),
      '需要独立复核与依据',
    )
    if (f.action === 'observe' || f.action === 'adjust') {
      check(prior && prior.id === f.previousId, '观察期记录已更新', 'VERSION_CHANGED')
      const days = (Date.parse(f.period) - Date.parse(prior.period)) / 86400000
      const due = prior.details.review === 'due'
      if (f.action === 'observe') {
        check(!due && days >= 30 && ['met', 'below'].includes(f.outcome ?? ''), '请核实观察期')
        const missed = f.outcome === 'below'
        const consecutive = missed && prior.details.review === 'watch' && days === 30
        const review = consecutive ? 'due' : missed ? 'watch' : 'met'
        db.ops.levels.push({
          project: f.project,
          period: f.period,
          level: prior.level,
          basis: f.basis,
          reviewer: a.id,
          details: { ...f, review },
        })
      } else {
        check(
          due && days >= 30 && f.checked === 'on' && Number.isInteger(level) && level >= 0 && level <= prior.level,
          '需连续两个观察期不满足再独立复核',
        )
        db.ops.levels.push({
          project: f.project,
          period: f.period,
          level,
          basis: f.basis,
          reviewer: a.id,
          details: { ...f, review: 'adjusted' },
        })
      }
      return '已登记后续复核'
    }
    check(prior?.details.review !== 'due' && prior?.details.review !== 'watch', '请先核清前一期记录')
    if (level >= 1) check(f.environment && f.plugin && f.example, '缺环境、插件实装或代表性检查')
    if (level >= 2) check(Number(f.tasks) >= 3 && Number(f.weeks) >= 2, '至少三项正式任务且分布于两周')
    if (level >= 3) {
      check(
        prior &&
          prior.level >= 2 &&
          f.previous === prior.basis &&
          Date.parse(f.period) - Date.parse(prior.period) >= 30 * 86400000,
        '需核验上一期资格和不重叠的 30 天观察期',
      )
    }
    if (level === 4) {
      const project = need(db.projects.list.find((p) => p.id === f.project))
      check(
        f.independent &&
          independent(db, f.independent, project.owner, a.id) &&
          f.proof1 &&
          f.proof2 &&
          f.proof1 !== f.proof2 &&
          [f.proof1, f.proof2].every((proof) =>
            db.ops.firsts.some(
              (first) => first.proof === proof && first.project === project.id && first.result === '通过',
            ),
          ),
        '须核对非原实现人及两份独立任务验收',
      )
    }
    if (level >= 3)
      check(f.previous && Number(f.pairs) >= 5 && f.quality && f.reuse, '缺双周期、可比任务或外部复用依据')
    if (level === 4)
      check(f.independent && f.type1 && f.type2 && f.type1 !== f.type2 && f.domain, '需要非原实现人员和两类任务')
    check(
      f.project &&
        f.period &&
        f.basis &&
        f.checked === 'on' &&
        level === (prior ? prior.level + 1 : 0) &&
        level <= 4 &&
        db.projects.list.some((p) => p.id === f.project && p.owner !== a.id),
      '需要独立复核、完整依据并逐级评定',
    )
    db.ops.levels.push({
      project: f.project,
      period: f.period,
      level,
      basis: f.basis,
      details: { ...f, review: 'promoted' },
      reviewer: a.id,
    })
    return '已登记成熟度复核'
  }
  if (
    [
      'assess',
      'permitTrial',
      'recordUsage',
      'publishAsset',
      'updateQualification',
      'qualification',
      'correctUsage',
    ].includes(op)
  )
    return sharing(db, a, op, f)
  return improve(db, a, op, f)
}
