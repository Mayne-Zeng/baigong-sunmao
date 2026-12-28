import { definitionFor } from '../src/product/model.ts'
import { essential } from '../src/product/daily.ts'
import { refreshSummary, summaryGap } from './summary.ts'
import { changes, draftSnapshot } from '../src/product/changes.ts'
import { isDeepStrictEqual } from 'node:util'
import { canOwnProduct } from '../src/work/types.ts'
import { validId } from '../src/location.ts'
import { detail } from './assetHttp.ts'
import { visibleAsset, validSources } from './operations.ts'
import { captureProductInfo } from './productInfo.ts'
import { dependencies } from './dependencies.ts'
import { randomUUID as uid } from 'node:crypto'
import {
  categories,
  kinds,
  topics,
  releaseRequirements,
  type Edition,
  type Pin,
  type Use,
} from '../src/product/model.ts'
import type { Review, PackageView, Clause, CheckArea } from '../src/studio/model.ts'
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
    r.standardBasis = e.manifestRef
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
    r.fromCatalogue = original?.fromCatalogue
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
function standardIssues(db: Workspace, e: Edition, r: Review, legacy = false) {
  const issues: string[] = []
  if (legacy) {
    const gap = summaryGap(db, e, r)
    if (gap) issues.push(gap)
    if (!r.decision?.trim()) issues.push('请核对标准出处与争议裁定')
  }
  if (r.conflicts?.some((x) => !x.resolution) || (r.sample && !r.decision))
    issues.push('请处理来源资料中的业务分歧')
  if (r.batchId && !db.batches.some((b) => b.id === r.batchId && b.draft === e.id && !b.revoked))
    issues.push('原批次已撤回，请重新导入资料')
  if (legacy && r.clauses.length !== topics.length) issues.push('请补齐六项标准')
  for (const [i, clause] of r.clauses.entries()) {
    if (!legacy && ((!clause.text.trim() && !clause.approved && !clause.reference) || clause.parts)) continue
    if (
      clause.name !== topics[i] ||
      !clause.text.trim() ||
      !clause.source.trim() ||
      !clause.revision.trim() ||
      clause.needsReview
    )
      issues.push((legacy ? '请核对标准原文与出处 · ' : '请核对项目资料与出处 · ') + clause.name)
    const ref = clause.reference
    if (!ref) continue
    const asset = db.assets.find((x) => x.id === ref.sourceId)
    const revision = asset?.revisions.find((x) => x.revision === ref.revision && !x.blocked)
    if (
      !asset ||
      !revision ||
      revision.body !== clause.text ||
      detail(asset, revision).files[0]?.id !== ref.locationRef
    )
      issues.push(clause.name + ' 的固定依据已失效，请重新引用')
  }
  return issues
}
export function checkConfirmation(db: Workspace, e: Edition, r: Review, f: Fields) {
  const [issue] = standardIssues(db, e, r, true)
  check(!issue, issue)
  check(f.basis?.trim(), '请填写标准确认依据')
  check(f.typeBasis?.trim(), '请填写分型交付依据')
  const { mode } = need(db.products.find((x) => x.id === e.productId))
  const items = need(releaseRequirements[mode])
  items.forEach((name, i) => check(f['confirmed' + i] === 'on', '请逐项核对分型交付件 · ' + name))
  return items.join('、') + ' · ' + f.typeBasis
}
function fixedCode(e: Edition) {
  return (
    e.code.length &&
    new Set(e.code.map((x) => x.module)).size === e.code.length &&
    e.code.every(
      (x) =>
        x.module.trim() &&
        x.repositoryRef.trim() &&
        x.adaptationRef.trim() &&
        /^[a-f0-9]{7,40}$/.test(x.commitRef),
    )
  )
}
function passed(r: Review, pin: Pin, u: Use, parent?: Edition) {
  if (!u.assertionIds.length || !u.assertionIds.every(validId)) return false
  const last = r.history.findLast((h) => h.use === u.useId && h.revision === pin.revision)
  if (last)
    return (
      last.result === 'pass' &&
      last.actor.trim() &&
      last.observed.trim() &&
      last.expected.trim() &&
      u.assertionIds.length === 1 &&
      u.assertionIds[0] === last.proof
    )
  // Seeded releases predate per-use histories. Only the same fixed use can retain that evidence.
  return parent?.pins.some(
    (p) =>
      p.assetId === pin.assetId &&
      p.revision === pin.revision &&
      p.uses.some((prev) => isDeepStrictEqual(prev, u)),
  )
}

function publicScope(db: Workspace, e: Edition) {
  const source = db.releases.find((x) => x.releaseId === e.parentRelease && x.productId === e.productId)
  const inherited = db.publicByEdition[e.id] ?? (source ? db.publicByEdition[source.draftId] : [])
  if (!inherited) return undefined
  return e.pins.filter((pin) => inherited.includes(pin.assetId)).map((pin) => pin.assetId)
}

export function dependencyChanged(db: Workspace, e: Edition, r: Review) {
  const parent = db.releases.find((x) => x.releaseId === e.parentRelease && x.productId === e.productId)
  return (
    !!parent &&
    !isDeepStrictEqual([...r.mandatory].sort(), [...(db.reviews[parent.draftId]?.mandatory ?? [])].sort())
  )
}
export function currentPreview(db: Workspace, e: Edition) {
  const latest = db.previews.findLast((p) => p.draftId === e.id)
  return latest &&
    e.state === 'editing' &&
    db.reviews[e.id]?.preview &&
    latest.seq === e.seq &&
    latest.manifestRef === e.manifestRef &&
    Date.parse(latest.expiresAt) > Date.now()
    ? latest
    : undefined
}

export function blockers(db: Workspace, e: Edition, r: Review, areas: CheckArea[] = []) {
  const graph = dependencies(db.assets, e.pins)
  const issues = [...graph.issues]
  const mark = (area: CheckArea) => {
    while (areas.length < issues.length) areas.push(area)
  }
  mark('assets')
  const product = need(db.products.find((p) => p.id === e.productId))
  const info = db.summaries.find((s) => s.id === product.id)
  const owner = db.people.find((x) => x.id === product.ownerRef && !x.deleted)
  const missing = [
    !product.name.trim() && '产品名称',
    !info?.scope.trim() && '业务范围',
    !info?.department?.trim() && '归属部门',
    !info?.team?.trim() && '维护团队',
    !Object.hasOwn(releaseRequirements, product.mode) && '产品分型',
    (!owner || !canOwnProduct(owner, db.presetEnabled)) && '有效负责人',
  ].filter(Boolean)
  if (missing.length) issues.push('请补齐产品基本信息 · ' + missing.join('、'))
  mark('info')
  const standards = standardIssues(db, e, r)
  issues.push(...standards)
  mark('standards')
  for (const [id, dep] of graph.paths)
    if (!e.pins.some((p) => p.assetId === id && p.revision === dep.revision))
      issues.push('缺运行依赖　' + dep.path)
  mark('assets')
  if (e.state === 'editing' && db.ops.candidates.some((c) => c.draft === e.id && !validSources(db, c)))
    issues.push('采纳来源已失效，须重新评审')
  mark('review')
  if (!fixedCode(e)) issues.push('请同步有效的固定代码提交')
  mark('code')
  if (!e.capabilities.length) issues.push('尚未纳入能力')
  mark('capabilities')
  const capIds = new Set(e.capabilities.map((c) => c.capabilityId))
  const parent = db.releases.find((x) => x.releaseId === e.parentRelease && x.productId === product.id)
  const inherited =
    e.state === 'published' ? e : db.editions.find((x) => x.id === parent?.draftId && x.state === 'published')
  if (inherited && e.state === 'editing' && !dependencyChanged(db, e, r)) {
    const current = draftSnapshot({ edition: e, review: r })
    const diff = changes(current, inherited, { definitions: db.definitions, assets: db.assets, titles: [] })
    const samePublic = isDeepStrictEqual(
      publicScope(db, e)?.slice().sort(),
      db.publicByEdition[inherited.id]?.slice().sort(),
    )
    if (samePublic && !diff.some((d) => d.added.length || d.removed.length || d.updated.length))
      issues.push('与来源版没有业务变化，请先调整功能、资产、依赖或代码。')
  }
  if (inherited && e.state === 'editing' && !publicScope(db, e)) issues.push('请核对来源版本的公共资产范围')
  if (e.parentRelease && !inherited) issues.push('请核对来源版本')
  mark('compare')
  if (
    capIds.size !== e.capabilities.length ||
    e.edges.some((edge) => !capIds.has(edge.fromCap) || !capIds.has(edge.toCap))
  )
    issues.push('请核对重复能力或失效的能力关联')
  mark('capabilities')
  const seen = new Set<string>()
  for (const pin of e.pins) {
    const asset = db.assets.find((x) => x.id === pin.assetId)
    if (!asset || !asset.revisions.some((x) => x.revision === pin.revision && !x.blocked))
      issues.push('固定修订已停止供给，请重新选择原件')
    if (
      !asset ||
      seen.has(pin.assetId) ||
      (!pin.uses.length &&
        !(e.state === 'published' ? db.publicByEdition[e.id] : publicScope(db, e))?.includes(pin.assetId)) ||
      new Set(pin.uses.map((u) => u.useId)).size !== pin.uses.length ||
      pin.uses.some(
        (u) =>
          !capIds.has(u.capabilityId) ||
          !isDeepStrictEqual({ ...u, assertionIds: [] }, useOf(u.capabilityId, asset.category, pin.assetId)),
      )
    )
      issues.push('请核对资产用途与能力的引用关系')
    seen.add(pin.assetId)
  }
  mark('assets')
  for (const c of e.capabilities) {
    const def = db.definitions.find(
      (d) => d.id === c.definitionRef && (d.capabilityId ?? d.id) === c.capabilityId,
    )
    if (
      !def?.name.trim() ||
      !def.statement.trim() ||
      !product.capabilityIds.includes(c.capabilityId) ||
      !c.conditionRef.trim() ||
      new Set(c.checks.map((x) => x.category)).size !== c.checks.length ||
      !essential.every((k) => c.checks.some((x) => x.category === k))
    ) {
      issues.push('请核对能力定义、归属与基础资料')
      mark('capabilities')
      continue
    }
    const label = def.name
    for (const k of categories) {
      const pins = e.pins.filter(
        (p) =>
          p.uses.some((u) => u.capabilityId === c.capabilityId) &&
          db.assets.some(
            (x) =>
              x.id === p.assetId && x.category === k && x.revisions.some((v) => v.revision === p.revision),
          ),
      )
      if (!pins.length) {
        if (
          essential.includes(k) ||
          r.mandatory.includes(k) ||
          r.mandatory.includes(c.capabilityId + '.' + k)
        ) {
          issues.push(label + ' 缺' + kinds[k])
          mark('capabilities')
        }
      } else if (
        pins.some((p) => p.uses.some((u) => u.capabilityId === c.capabilityId && !passed(r, p, u, inherited)))
      )
        issues.push(label + ' · ' + kinds[k] + ' 待复测')
      mark('tests')
    }
  }
  return issues
}
export function packageView(db: Workspace, id: string): PackageView {
  const edition = need(db.editions.find((e) => e.id === id))
  const p = need(db.products.find((x) => x.id === edition.productId))
  const review = db.reviews[edition.id] ?? inherited(db, edition)
  const checkAreas: CheckArea[] = []
  return {
    checkAreas,
    edition,
    publicAssets: edition.state === 'published' ? db.publicByEdition[id] : publicScope(db, edition),
    dependencyChanged: dependencyChanged(db, edition, review),
    review,
    owner: need(p.ownerRef),
    mode: p.mode,
    definitions: db.definitions.filter((d) => edition.capabilities.some((c) => c.definitionRef === d.id)),
    blockers: blockers(db, edition, review, checkAreas),
    impact: edition.pins.flatMap((pin) =>
      pin.uses.flatMap((u) =>
        [...dependencies(db.assets, [pin]).paths.values()].map(
          (d) =>
            (definitionFor(db.definitions, edition.capabilities, u.capabilityId)?.name ?? '待核对能力') +
            ' → ' +
            d.path,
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
export function editableEdition(db: Workspace, a: Person, id: string, op: string) {
  const e = need(db.editions.find((x) => x.id === id))
  const owner = db.products.find((p) => p.id === e.productId)?.ownerRef
  const review = db.reviews[id]
  const dispute = op === 'resolveIssue' && review?.sample && review.delegate === a.id
  check(
    a.enabled && a.writer && (a.id === owner || dispute),
    '需要产品负责人或指定的复核权限',
    'ACCESS_DENIED',
  )
  check(e.state === 'editing', '已发布清单不可变')
  return e
}
export function referenceable(
  db: Workspace,
  a: Person,
  e: Pick<Edition, 'id' | 'productId'>,
  id: string,
  revision: string,
) {
  const item = need(visibleAsset(db, a, need(db.assets.find((x) => x.id === id))))
  check(
    item.revisions.some((v) => v.revision === revision && !v.blocked),
    '固定修订不可用',
    'ACCESS_DENIED',
  )
  // A pending adoption belongs only to its target, even if one owner maintains both products.
  check(
    !db.ops.candidates.some(
      (c) =>
        c.asset === id &&
        c.revision === revision &&
        c.draft &&
        c.draft !== e.id &&
        !db.releases.some((r) => r.draftId === c.draft),
    ),
    '在途回流修订仅用于目标工作稿',
    'ACCESS_DENIED',
  )
  return item
}
function originalClause(db: Workspace, e: Edition, index: number) {
  const release = db.releases.find((x) => x.releaseId === e.parentRelease && x.productId === e.productId)
  if (!release) return undefined
  const base = need(db.editions.find((x) => x.id === release.draftId))
  return (db.reviews[base.id] ?? inherited(db, base)).clauses[index]
}
export function reviewEdition(db: Workspace, a: Person, op: string, f: Fields) {
  const e = editableEdition(db, a, need(f.id), op)
  const { owner, review: r } = packageView(db, e.id)
  db.reviews[e.id] = r
  if (op === 'preview') {
    r.preview = db.seq + 1
    return '已按当前稿生成预览'
  }
  if (op === 'publish') {
    check(
      f.approval?.trim() && r.preview !== undefined && f.preview === String(r.preview),
      '预览已过期，请重新预览',
      'PREVIEW_STALE',
    )
    check(!blockers(db, e, r).length, '尚有未完成的发布检查', 'RELEASE_BLOCKED')
    const p = need(db.products.find((x) => x.id === e.productId))
    const releaseId = uid()
    r.approval = a.id + ' · 负责人确认发布'
    captureProductInfo(db, p, e)
    p.seq++
    db.publicByEdition[e.id] = need(publicScope(db, e))
    e.state = 'published'
    e.manifestRef = uid()
    const snapshot = draftSnapshot({ edition: e, review: r })
    e.standards = snapshot.standards
    e.capabilities = snapshot.capabilities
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
      r.initial = {
        time: new Date().toISOString(),
        product: need(db.products.find((p) => p.id === e.productId)).name,
        version: e.version,
        sources: r.sources.map((s) => s.name),
        capabilities: ['群组成员查询', '群组成员变更'],
        sections: [
          { title: '功能范围', text: '查询群组现有成员，变更前先核对可用名额。', source: '需求第 2 段' },
          {
            title: '共用模型',
            text: '两项功能共用群组数据字典，主号 1 名，副号最多 3 名。',
            source: '字典第 4 行',
          },
          {
            title: '查询用例草稿',
            text: '查询已有一主三副的群组，核对成员名单和总人数。',
            source: '字典第 4 行',
          },
          {
            title: '变更用例草稿',
            text: '满员时再加一名副号，应拒绝并保留原名单。',
            source: '验收用例第 3 行',
          },
        ],
        gaps: ['四人上限是否包含主号', '待核对固定代码和两项用途的自测结果'],
      }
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
      delete r.initial
      source.body = ''
      source.allowed = false
      revoke(r, e)
      return '来源已撤回，暂停依赖项'
    }
    case 'resolveIssue':
      check(r.sample)
      if (f.delegate) {
        check(a.id === owner, '仅产品负责人有转交权限', 'ACCESS_DENIED')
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
      check(f.text && f.text.trim() && f.basis && f.basis.trim(), '需填写条款和依据')
      if (r.membership && [1, 2, 4].includes(Number(f.index)))
        check(f.text === c.text, '与结构化人数口径冲突，请返回来源裁定')
      const original = originalClause(db, e, Number(f.index))
      const reference = f.reference ? (JSON.parse(f.reference) as Clause['reference']) : undefined
      const matches = (other?: Clause) =>
        !!other &&
        other.text === f.text &&
        other.source === f.basis &&
        isDeepStrictEqual(other.reference, reference)
      if (matches(c) && !c.needsReview) return '条款和依据未变化'
      delete c.parts
      c.needsReview = false
      c.text = f.text
      c.source = f.basis
      c.reference = reference
      c.revision = original && matches(original) ? original.revision : 'rev-' + uid()
      c.approved = false
      r.author = a.id
      invalidateUses(e)
      return '已更新标准，相关用途待复测'
    }
    case 'confirmStandard':
      r.typeBasis = checkConfirmation(db, e, r, f)
      r.standardBasis = a.id + ' · ' + f.basis
      for (const c of r.clauses) c.approved = true
      return '已确认六项标准'
    case 'editEdition':
      check(
        f.cap &&
          db.products.some((p) => p.id === e.productId && p.capabilityIds.includes(need(f.cap))) &&
          !e.capabilities.some((c) => c.capabilityId === f.cap),
      )
      e.capabilities.push(scope(f.cap))
      refreshSummary(db, e, r)
      return '已纳入能力'
    case 'pin': {
      const item = referenceable(db, a, e, need(f.asset), need(f.revision))
      const previous = e.pins.find((x) => x.assetId === item.id)
      const caps = e.capabilities.filter((c) => f[c.capabilityId] === 'on')
      check(caps.length || previous, '请选择引用能力')
      const kept = new Map(
        previous && previous.revision === f.revision
          ? previous.uses.filter((u) => f[u.capabilityId] === 'on').map((u) => [u.capabilityId, u])
          : [],
      )
      for (const row of [...(previous?.uses ?? []), ...caps])
        if (!kept.has(row.capabilityId)) delete r.checks[row.capabilityId]
      e.pins = e.pins.filter((p) => p.assetId !== item.id)
      if (caps.length || db.publicByEdition[e.id]?.includes(item.id))
        e.pins.push({
          assetId: item.id,
          revision: need(f.revision),
          uses: caps.map((c) => kept.get(c.capabilityId) ?? useOf(c.capabilityId, item.category, item.id)),
        })
      refreshSummary(db, e, r)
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
    case 'syncCode': {
      check(
        f.module && /^[A-Za-z0-9._-]+$/.test(f.module) && f.commit && /^[a-f0-9]{7,40}$/.test(f.commit),
        '同步失败，请核对仓库与提交标识',
      )
      const prior = e.code.find((c) => c.module === f.module)
      if (prior?.commitRef === f.commit) return '代码提交未变化'
      // A module keeps its repository identity across sync requests.
      if (prior) prior.commitRef = f.commit
      else
        e.code.push({
          module: f.module,
          label: f.module + '.git',
          repositoryRef: f.repositoryRef ?? uid(),
          commitRef: f.commit,
          adaptationRef: 'general',
        })
      invalidateUses(e)
      refreshSummary(db, e, r)
      return '已模拟同步固定代码，需重新复测'
    }
    case 'submitAssertion': {
      check(
        f.evidence && validId(f.evidence) && fixedCode(e) && !standardIssues(db, e, r).length,
        '请先核对资料和固定代码，并填写有效用例编号',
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
      check(f.expected && f.expected.trim() && f.observed && f.observed.trim(), '需填写预期和实际结果')
      for (const u of selected) {
        const pin = need(e.pins.find((p) => p.uses.includes(u)))
        check(
          db.assets.some(
            (x) =>
              x.id === pin.assetId &&
              x.category === u.purpose &&
              x.revisions.some((v) => v.revision === pin.revision && !v.blocked),
          ),
          '固定修订已失效，请重新选择原件',
          'BASIS_CHANGED',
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
