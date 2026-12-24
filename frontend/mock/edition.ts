import { independent } from './work.ts'
import { dependencies } from './dependencies.ts'
import { randomUUID as uid } from 'node:crypto'
import { categories, kinds, topics, releaseRequirements, type Edition } from '../src/product/model.ts'
import type { Review, PackageView, Clause } from '../src/studio/model.ts'
import type { Fields, Person } from '../src/work/types.ts'
import { scope, useOf } from './catalog.ts'
import { need, check, type Workspace } from './work.ts'

export function initialReview(author: string): Review {
  return { author, history: [], checks: {}, clauses: [], sources: [], mandatory: [] }
}
function inherited(db: Workspace, e: Edition) {
  const p = need(db.products.find((x) => x.id === e.productId))
  const r = initialReview(need(p.ownerRef))
  if (e.state === 'published') {
    r.typeBasis = e.manifestRef
    r.decision = e.manifestRef
    r.clauses = topics.map((name, i) => ({
      name,
      text: need(
        [
          '在工作台内查询和办理已开通业务。',
          '一份客户或订单记录维护一个身份。',
          '读写沿用受理编号和同版字典。',
          '各项能力按用途固定资产修订。',
          '重复提交前先核对原回执。',
          '按本版代码提交与整版清单交付。',
        ][i],
      ),
      source: e.manifestRef,
      revision: need(e.standards[i]).revision,
      approved: true,
    }))
    return r
  }
  if (e.parentRelease) {
    const parent = need(db.releases.find((x) => x.releaseId === e.parentRelease))
    const original =
      db.reviews[parent.draftId] ?? inherited(db, need(db.editions.find((x) => x.id === parent.draftId)))
    r.history = structuredClone(original?.history ?? [])
    r.membership = original?.membership
    r.mandatory = original?.mandatory.slice() ?? []
    r.checks = structuredClone(original?.checks ?? {})
    r.typeBasis = original.typeBasis
    r.standardBasis = original?.standardBasis
    r.clauses = original
      ? structuredClone(original.clauses)
      : topics.map((name, i) => ({
          name,
          text: name + ' · 沿用 ' + parent.version + ' 已发布标准',
          source: parent.manifestRef,
          revision: need(e.standards[i]).revision,
          approved: true,
        }))
    r.decision = parent.manifestRef
  }
  return r
}
export function blockers(db: Workspace, e: Edition, r: Review) {
  const graph = dependencies(db.assets, e.pins)
  const issues = graph.issues
  const mode = need(db.products.find((p) => p.id === e.productId)).mode
  for (const clause of r.clauses)
    if (
      clause.reference &&
      !db.assets.some(
        (x) =>
          x.id === clause.reference?.sourceId &&
          x.revisions.some(
            (v) => v.revision === clause.reference?.revision && !v.blocked && v.body === clause.text,
          ),
      )
    )
      issues.push(clause.name + ' 的固定依据已失效')
  if (!r.typeBasis) issues.push('分型需核实 · ' + releaseRequirements[mode])
  for (const [id, dep] of graph.paths)
    if (!e.pins.some((p) => p.assetId === id && p.revision === dep.revision))
      issues.push('缺运行依赖　' + dep.path)
  if (db.ops.candidates.some((c) => c.draft === e.id && ['需重比', '来源失效'].includes(c.state)))
    issues.push('采纳来源已失效，须重新评审')
  if (
    e.pins.some(
      (pin) =>
        db.assets.find((x) => x.id === pin.assetId)?.revisions.find((x) => x.revision === pin.revision)?.blocked,
    )
  )
    issues.push('固定修订已停止供给')
  if (!e.capabilities.length) issues.push('尚未纳入能力')
  if (r.batchId && r.clauses.some((c) => !c.text.trim() || c.needsReview)) issues.push('条款缺失或待重新核对')
  if (!r.decision || r.clauses.length !== topics.length || r.clauses.some((x) => !x.approved))
    issues.push('核准六项标准和有效出处')
  if (!e.code.length) issues.push('缺固定代码提交')
  for (const c of e.capabilities) {
    const label = need(db.definitions.find((d) => d.id === c.definitionRef)).name
    for (const k of categories) {
      const pins = e.pins.filter(
        (p) =>
          p.uses.some((u) => u.capabilityId === c.capabilityId) &&
          db.assets.some(
            (x) => x.id === p.assetId && x.category === k && x.revisions.some((v) => v.revision === p.revision),
          ),
      )
      if (!pins.length) {
        if (
          !['agent', 'tool'].includes(k) ||
          r.mandatory.includes(k) ||
          r.mandatory.includes(c.capabilityId + '.' + k)
        )
          issues.push(label + ' 缺' + kinds[k])
        else if (!r.checks[c.capabilityId]?.reason) issues.push(label + ' · ' + kinds[k] + ' 待核实不适用依据')
      } else if (pins.some((p) => p.uses.some((u) => u.capabilityId === c.capabilityId && !u.assertionIds.length)))
        issues.push(label + ' · ' + kinds[k] + ' 待复测')
    }
  }
  return issues
}
export function packageView(db: Workspace, id: string): PackageView {
  const edition = need(db.editions.find((e) => e.id === id))
  const p = need(db.products.find((x) => x.id === edition.productId))
  const review = db.reviews[edition.id] ?? inherited(db, edition)
  return {
    edition,
    review,
    owner: need(p.ownerRef),
    mode: p.mode,
    definitions: db.definitions.filter((d) => p.capabilityIds.includes(d.id)),
    blockers: blockers(db, edition, review),
    impact: edition.pins.flatMap((pin) =>
      pin.uses.flatMap((u) =>
        [...dependencies(db.assets, [pin]).paths.values()].map(
          (d) => need(db.definitions.find((x) => x.id === u.capabilityId)).name + ' → ' + d.path,
        ),
      ),
    ),
    published: db.releases.find((x) => x.draftId === id)?.releaseId,
  }
}
export function invalidateUses(e: Edition) {
  for (const pin of e.pins) for (const u of pin.uses) u.assertionIds = []
}
function materialize(db: Workspace, e: Edition, r: Review) {
  const p = need(db.products.find((x) => x.id === e.productId))
  for (const source of db.definitions.filter((d) => d.domain === '群组管理' && d.id.startsWith('group-'))) {
    let id = p.capabilityIds.find((id) => db.definitions.some((d) => d.id === id && d.name === source.name))
    if (!id) {
      id = uid()
      db.definitions.push({ ...source, id })
      p.capabilityIds.push(id)
    }
    if (!e.capabilities.some((c) => c.capabilityId === id)) e.capabilities.push(scope(id))
    for (const pin of need(db.editions.find((x) => x.id === 'edition-2')).pins.filter((x) =>
      x.uses.some((u) => u.capabilityId === source.id),
    )) {
      const a = need(db.assets.find((x) => x.id === pin.assetId))
      if (['agent', 'tool'].includes(a.category)) continue
      let current = e.pins.find((x) => x.assetId === a.id)
      if (!current) {
        current = { assetId: a.id, revision: pin.revision, uses: [] }
        e.pins.push(current)
      }
      if (!current.uses.some((u) => u.capabilityId === id)) current.uses.push(useOf(id, a.category, a.id))
    }
  }
  const texts = [
    '查询成员名单，变更前检查容量。',
    '一主三副，主号计入四人上限。',
    '主号唯一，副号数量不超过 3。',
    '查询与变更引用同一份群组数据字典。',
    '满员后拒绝新增，原名单不变。',
    '整版交付群组能力和固定仓库，恢复时回到原版。',
  ]
  r.clauses = topics.map((name, i) => ({
    name,
    text: need(texts[i]),
    revision: 'rev-' + uid(),
    source: need(r.decision),
    approved: false,
  }))
}
function revoke(r: Review, e: Edition) {
  delete r.standardBasis
  delete r.decision
  for (const clause of r.clauses) clause.approved = false
  e.standards = []
  invalidateUses(e)
}
function assertIndependent(db: Workspace, a: Person, r: Review, owner: string) {
  check(
    a.writer && independent(db, a.id, owner, r.author, r.resolvedBy),
    '请由非编制人员独立核验',
    'EVIDENCE_INSUFFICIENT',
  )
}
export function reviewEdition(db: Workspace, a: Person, op: string, f: Fields) {
  const { edition: e, owner, review: r } = packageView(db, need(f.id))
  check(e.state === 'editing', '已发布清单不可变')
  db.reviews[e.id] = r
  if (['submitAssertion', 'confirmStandard'].includes(op)) assertIndependent(db, a, r, owner)
  else check(a.id === owner || (op === 'resolveIssue' && a.id === r.delegate), '需要维护权限', 'ACCESS_DENIED')
  if (op === 'preview') {
    r.preview = db.seq + 1
    return '已按当前稿生成预览'
  }
  if (op === 'publish') {
    check(
      f.approval && r.preview === db.seq && f.preview === String(r.preview),
      '预览已过期，请重新预览',
      'PREVIEW_STALE',
    )
    check(!blockers(db, e, r).length, '尚有未完成的发布检查', 'RELEASE_BLOCKED')
    const p = need(db.products.find((x) => x.id === e.productId))
    const releaseId = uid()
    r.approval = a.id + ' · ' + f.approval
    const parent = db.releases.find((x) => x.releaseId === e.parentRelease)
    const inheritedScope = parent ? (db.publicByEdition[parent.draftId] ?? []) : []
    db.publicByEdition[e.id] = e.pins
      .filter(
        (pin) =>
          inheritedScope.includes(pin.assetId) ||
          db.assets.some(
            (item) => item.id === pin.assetId && (item.listedIn?.includes(e.productId) ?? item.shared),
          ),
      )
      .map((pin) => pin.assetId)
    e.state = 'published'
    e.manifestRef = uid()
    e.standards = r.clauses.map((s, i) => ({
      standardId: 'standard-' + i,
      revision: s.revision,
      conditionRef: 'general',
      scenarioRef: 'all',
      capabilityIds: e.capabilities.map((c) => c.capabilityId),
    }))
    for (const c of e.capabilities)
      c.checks = categories.map((category) => {
        const evidenceRefs = e.pins.flatMap((p) =>
          p.uses
            .filter((u) => u.capabilityId === c.capabilityId && u.purpose === category)
            .flatMap((u) => u.assertionIds),
        )
        return evidenceRefs.length
          ? { category, kind: 'required', evidenceRefs }
          : {
              category,
              kind: 'na',
              reason: need(r.checks[c.capabilityId]).reason,
              scopeRef: c.capabilityId,
              reviewRef: need(r.checks[c.capabilityId]).actor,
            }
      })
    db.releases.push({
      productId: p.id,
      releaseId,
      draftId: e.id,
      version: e.version,
      manifestRef: e.manifestRef,
      supportEpoch: 1,
      accepting: true,
    })
    p.drafts = p.drafts.filter((d) => d.id !== e.id)
    p.releases.forEach((x) => (x.state = 'history'))
    p.releases.unshift({ id: releaseId, label: e.version, state: 'current' })
    return '已发布 ' + e.version + '，项目仍用原绑定'
  }
  e.seq++
  delete r.preview
  switch (op) {
    case 'assignReview':
      check(r.batchId && r.sources.some((x) => !x.withdrawn) && f.delegate !== owner)
      r.delegate = need(db.people.find((x) => x.enabled && x.writer && x.id === f.delegate)).id
      return '已授权核准人查看本批资料'
    case 'importMaterials':
      check(!e.parentRelease && !r.clauses.length && !r.sources.length, '已导入或不是首稿', 'DUPLICATE')
      r.sources = [
        '需求第 2 段|群组最多四人，主号是否计入待确认。',
        '字典第 4 行|主号 1 名，副号至多 3 名。',
        '验收用例第 3 行|第四名副号加入时拒绝并保留原名单。',
      ].map((line) => {
        const [name, body] = line.split('|')
        return { name: need(name), body: need(body), allowed: f.permission === 'on', withdrawn: false }
      })
      r.sample = true
      return '已归集两项能力的一处争议'
    case 'supplement':
      check(
        f.name && f.body && r.sample && !r.sources.some((s) => s.body === f.body && !s.withdrawn),
        '请核对出处或重复资料',
      )
      r.sources.push({ name: f.name, body: f.body, allowed: false, withdrawn: false })
      revoke(r, e)
      return '已补传，保留原稿待复核'
    case 'sourcePermission': {
      check(r.sample)
      const source = need(r.sources[Number(f.index)])
      check(!source.withdrawn)
      source.allowed = !source.allowed
      return source.allowed ? '本份允许使用模型' : '已收回模型授权，仅允许人工核对'
    }
    case 'withdrawImport': {
      check(r.sample)
      const source = need(r.sources[Number(f.index)])
      source.withdrawn = true
      source.body = ''
      source.allowed = false
      revoke(r, e)
      return '来源已撤回，暂停依赖项'
    }
    case 'resolveIssue':
      check(r.sample)
      if (f.delegate) {
        r.delegate = need(db.people.find((p) => p.id === f.delegate && p.writer && p.enabled)).id
        return '已转交原争议'
      }
      check(
        r.sample &&
          r.sources.some((s) => !s.withdrawn && s.body.includes('群组最多四人')) &&
          r.sources.some((s) => !s.withdrawn && s.body.includes('第四名副号加入时拒绝并保留原名单')) &&
          r.sources.some((s) => !s.withdrawn && s.body.includes('副号至多 3 名')) &&
          f.basis,
        '证据不完整，请补传',
      )
      check(f.choice === '一主三副', '所选口径与字典冲突，请核实原件')
      r.membership = { primary: 1, secondary: 3, includesPrimary: true }
      r.resolvedBy = a.id
      r.decision = f.choice + ' · ' + f.basis
      if (!r.clauses.length) materialize(db, e, r)
      else
        r.clauses.forEach((s) => {
          s.approved = false
          s.source = need(r.decision)
        })
      invalidateUses(e)
      return '已裁定，查询和变更需分别复核'
    case 'editStandard': {
      const c: Clause = need(r.clauses[Number(f.index)])
      check(f.text && f.basis, '需填写依据')
      if (r.membership && [1, 2, 4].includes(Number(f.index)))
        check(f.text === c.text, '与结构化人数口径冲突，请返回来源裁定')
      c.needsReview = false
      c.text = f.text
      c.source = f.basis
      c.revision = 'rev-' + uid()
      c.approved = false
      r.author = a.id
      invalidateUses(e)
      return '已更新标准，相关用途待复测'
    }
    case 'confirmStandard':
      check(!r.conflicts?.some((item) => item.actor === a.id), '请由非裁定人审核')
      check(
        r.clauses.every((x) => x.text.trim() && !x.needsReview),
        '请补齐条款并复核来源',
      )
      check(r.decision && r.clauses.length === 6 && f.basis, '需核对有效出处与裁定')
      check(f.typeBasis, '请填写分型交付依据')
      r.typeBasis =
        releaseRequirements[need(db.products.find((x) => x.id === e.productId)).mode]
          .map((name, i) => {
            check(f['confirmed' + i] === 'on', '请逐项核对分型交付件 · ' + name)
            return name
          })
          .join('、') +
        ' · ' +
        f.typeBasis
      r.standardBasis = a.id + ' · ' + f.basis
      for (const c of r.clauses) c.approved = true
      return '已核准六项标准'
    case 'editEdition':
      check(
        f.cap &&
          db.products.some((p) => p.id === e.productId && p.capabilityIds.includes(need(f.cap))) &&
          !e.capabilities.some((c) => c.capabilityId === f.cap),
      )
      e.capabilities.push(scope(f.cap))
      return '已纳入能力'
    case 'pin': {
      const item = need(
        db.assets.find(
          (x) => x.id === f.asset && x.revisions.some((y) => !y.blocked && y.revision === f.revision),
        ),
      )
      const previous = e.pins.find((x) => x.assetId === item.id)
      const caps = e.capabilities.filter((c) => f[c.capabilityId] === 'on')
      check(caps.length || previous, '请选择引用能力')
      for (const u of previous?.uses ?? []) delete r.checks[u.capabilityId]
      e.pins = e.pins.filter((p) => p.assetId !== item.id)
      if (caps.length)
        e.pins.push({
          assetId: item.id,
          revision: need(f.revision),
          uses: caps.map((c) => useOf(c.capabilityId, item.category, item.id)),
        })
      return '已替换整版用途，变更引用需复核'
    }
    case 'dependency':
      check(f.kind === 'agent' || f.kind === 'tool')
      if (f.cap) {
        check(e.capabilities.some((c) => c.capabilityId === f.cap))
        f.kind = f.cap + '.' + f.kind
      }
      r.mandatory = r.mandatory.includes(f.kind)
        ? r.mandatory.filter((x) => x !== f.kind)
        : [...r.mandatory, f.kind]
      return '已重核按需依赖'
    case 'syncCode':
      check(
        f.module && /^[A-Za-z0-9._-]+$/.test(f.module) && f.commit && /^[a-f0-9]{7,40}$/.test(f.commit),
        '同步失败，请核对仓库与提交标识',
      )
      e.code = e.code.filter((c) => c.module !== f.module)
      e.code.push({
        module: f.module,
        label: f.module + '.git',
        repositoryRef: uid(),
        commitRef: f.commit,
        adaptationRef: 'general',
      })
      invalidateUses(e)
      return '已模拟同步固定代码，需重新复测'
    case 'submitAssertion': {
      check(
        f.evidence && e.code.length && r.clauses.length === 6 && r.clauses.every((c) => c.approved),
        '先核准标准、固定代码并填写独立用例依据',
      )
      const c = need(e.capabilities.find((x) => x.capabilityId === f.cap))
      const uses = e.pins.flatMap((p) => p.uses.filter((u) => u.capabilityId === c.capabilityId))
      check(
        uses.length &&
          !e.pins.some((p) =>
            p.uses.some((u) => u.capabilityId !== f.cap && u.assertionIds.includes(need(f.evidence))),
          ),
        '不同能力需分别提供用例依据',
      )
      check(f.result === 'pass' || f.result === 'fail', '需注明复测结论')
      const selected = uses.filter((u) => f[u.useId] === 'on')
      check(selected.length, '请选择已核验的具体用途')
      const proof = need(f.evidence)
      check(f.expected && f.observed, '需填写预期和实际结果')
      for (const u of selected) {
        const pin = need(e.pins.find((p) => p.uses.includes(u)))
        check(
          independent(db, a.id, need(db.assets.find((x) => x.id === pin.assetId)).owner),
          '原件作者不能核验本用途',
          'EVIDENCE_INSUFFICIENT',
        )
        r.history.push({
          actor: a.id,
          proof,
          use: u.useId,
          revision: pin.revision,
          expected: f.expected,
          observed: f.observed,
          result: f.result,
        })
        u.assertionIds = f.result === 'pass' ? [proof] : []
      }
      r.checks[c.capabilityId] = { actor: a.id, proof, reason: f.reason ?? '', outcome: f.result }
      return '已记录该能力的用途依据'
    }
    default:
      check(false)
  }
}
