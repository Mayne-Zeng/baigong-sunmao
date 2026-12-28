import { definitionFor } from '../src/product/model.ts'
import { refreshSummary } from './summary.ts'
import { packageView } from './edition.ts'
import { appendDescription } from '../src/studio/entries.ts'
import { receiptText } from './receipt.ts'
import { taskView, visibleProjects } from './projects.ts'
import { independent } from './work.ts'
import { randomUUID as uid } from 'node:crypto'
import type { Candidate, Ops, Inbox, Qualification, Scope } from '../src/operations/model.ts'
import { useOf } from './catalog.ts'
import { status, dimensions } from '../src/operations/model.ts'
import type { Person, Fields } from '../src/work/types.ts'
import { check, need, type Workspace, productWork } from './work.ts'
import { revise } from './studio.ts'
export function operations(): Ops {
  return { firsts: [], candidates: [], qualifications: [], costs: [], levels: [] }
}
type Finding = Inbox['items'][number]
type Asset = Workspace['assets'][number]

export function findings(db: Workspace, a: Person) {
  const items: Finding[] = []
  if (!a.writer) return items
  const visible = visibleProjects(db, a)
  for (const r of db.projects.receipts) {
    if (!r.share || r.withdrawn || r.hold || r.duplicateOf || !r.asset || !r.task) continue
    const verified = !!r.auditor && ['独立核证通过', '恢复已核证'].includes(r.state)
    if (!verified && (!r.state.startsWith('已收件') || !r.loadRef || !r.sourceRev)) continue
    const p = visible.find((x) => x.id === r.project)
    if (!p || p.mode !== '整版' || p.task !== r.task || p.target !== r.target) continue
    const releaseId = r.releaseId ?? (p.refs.length === 1 ? p.refs[0] : undefined)
    if (!releaseId || !p.refs.includes(releaseId)) continue
    const actual = db.releases.find(
      (x) => x.releaseId === releaseId && (p.refs.length > 1 || x.version === r.target),
    )
    const product = db.products.find((x) => x.id === actual?.productId)
    if (!actual || !product?.ownerRef) continue
    const author = a.id === r.owner
    const owner = a.id === product.ownerRef
    if (!author && !owner && (r.audience === 'maintainer' || !verified)) continue
    // An explicit product excerpt never grants access to the project snapshot or to the author's model.
    if (!author && !verified && !r.sharedExcerpt) continue
    const submitter = db.people.find((x) => x.id === r.owner && x.enabled && !x.deleted && x.writer)
    if (!submitter) continue
    const session = r.loadRef ? taskView(db, p.id, submitter) : undefined
    if (r.loadRef && (p.loadId !== r.loadRef || !session?.connection.read || session.connection.paused))
      continue
    const original = db.editions
      .find((e) => e.id === actual.draftId && e.state === 'published')
      ?.pins.find((x) => x.assetId === r.asset)
    if (!original || (r.sourceRev && original.revision !== r.sourceRev)) continue
    if (
      r.snapshotId &&
      !db.projects.snapshots.some((x) => x.id === r.snapshotId && x.revision === original.revision)
    )
      continue
    const asset = db.assets.find((x) => x.id === original.assetId)
    const origin = asset?.revisions.find((x) => x.revision === original.revision && !x.blocked)
    if (!asset || !origin || !receiptText(db, r).trim()) continue
    const target = db.releases.find(
      (x) =>
        x.productId === product.id &&
        x.accepting &&
        x.releaseId === product.releases.find((y) => y.state === 'current')?.id,
    )
    const goal = db.editions
      .find((e) => e.id === target?.draftId && e.state === 'published')
      ?.pins.find((x) => x.assetId === r.asset)
    const targetRevision = asset.revisions.find((x) => x.revision === goal?.revision && !x.blocked)
    const excerpt = owner ? r.sharedExcerpt : undefined
    const fragment = r.sharedExcerpt || (author ? receiptText(db, r).trim() : '')
    const lines = uniqueLines(fragment)
    const present =
      !!targetRevision &&
      lines.length > 0 &&
      lines.every((x) => targetRevision.body.split('\n').some((y) => x === y.trim()))
    const ruleConflict = asset.category === 'rule' || asset.category === 'model' || !!r.condition
    const match = !targetRevision ? 'pending' : present ? 'existing' : ruleConflict ? 'review' : 'proposed'
    items.push({
      verified,
      firstAnalysis:
        owner && (author || r.firstAnalysis?.shared) && r.firstAnalysis
          ? {
              ...r.firstAnalysis,
              suggestion:
                author && session?.connection.model && r.modelAllowed ? r.firstAnalysis.suggestion : undefined,
            }
          : undefined,
      canPrepare: owner && !!fragment,
      excerpt,
      assetId: asset.id,
      match,
      suggestion:
        author && owner && match === 'proposed' && (!session || (r.modelAllowed && session.connection.model))
          ? fragment
          : undefined,
      id: r.id,
      audience: r.audience,
      condition: r.condition,
      seq: r.seq,
      projectId: p.id,
      productId: product.id,
      receipt: r.event,
      name: [p.name, r.task, ...(p.refs.length > 1 ? [product.name] : [])].join(' · '),
      body: author ? receiptText(db, r) : '仅来源提交人可核对原文',
      actual: actual.version,
      target: target?.version ?? '待定',
      asset: asset.name,
      sourceRev: original.revision,
      targetRev: targetRevision?.revision ?? '待定',
      destination: target?.releaseId ?? '',
      share: r.share,
      assignee: r.assignee ?? product.ownerRef,
      executedText: origin.body,
      targetText: targetRevision?.body ?? '待核',
      submittedBy: r.owner,
    })
  }
  return items
}
function uniqueLines(text: string) {
  return [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ]
}
export function canManageCandidate(db: Workspace, a: Person, c: Candidate) {
  const parent = db.releases.find((r) => r.releaseId === c.target)
  return a.writer && db.products.some((p) => p.id === parent?.productId && p.ownerRef === a.id)
}
export function canSeeCandidate(db: Workspace, a: Person, c: Candidate) {
  return (
    canManageCandidate(db, a, c) ||
    (a.writer && c.audience !== 'maintainer' && c.paths.some((x) => x.owner === a.id))
  )
}
export function visibleAsset(db: Workspace, a: Person, item: Asset): Asset | undefined {
  const privateRevs = new Set(
    db.ops.candidates
      .filter(
        (c) =>
          c.asset === item.id &&
          c.draft &&
          !db.releases.some((r) => r.draftId === c.draft) &&
          !canManageCandidate(db, a, c),
      )
      .map((c) => c.revision),
  )
  if (!privateRevs.size) return item
  const revisions = item.revisions.filter((r) => !privateRevs.has(r.revision))
  const latest = revisions.findLast((r) => !r.blocked)
  if (!latest) return undefined
  return { ...item, revisions, revision: latest.revision }
}
export function transferCandidateAssets(db: Workspace, p: Workspace['products'][number], next: string) {
  for (const c of db.ops.candidates) {
    if (!c.sourceAsset || !p.drafts.some((d) => d.id === c.draft)) continue
    const asset = need(db.assets.find((x) => x.id === c.asset))
    asset.owner = next
    asset.seq = (asset.seq ?? 1) + 1
  }
}
export function inbox(db: Workspace, a: Person): Inbox {
  const items = findings(db, a)
  const projects = visibleProjects(db, a)
  const ids = new Set(projects.map((p) => p.id))
  const known = new Set(db.projects.list.map((p) => p.id))
  const included = (row: { project: string }) => ids.has(row.project)
  const external = (row: { project: string }) => !known.has(row.project)
  const scopes: Scope[] = projects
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
                (x) =>
                  x.id === pin.assetId && x.revisions.some((r) => r.revision === pin.revision && !r.blocked),
              ),
            )
          return {
            id: ref + '~' + c.capabilityId,
            name: need(definitionFor(db.definitions, edition.capabilities, c.capabilityId)).name,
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
    firsts: db.ops.firsts.filter(included),
    costs: db.ops.costs.filter(included),
    levels: db.ops.levels.filter(included),
    qualifications: db.ops.qualifications.map((q) => ({
      ...q,
      permits: q.permits.filter((p) => included(p) || external(p)),
      uses: q.uses.filter((u) => included(u) || external(u)),
    })),
    candidates: db.ops.candidates
      .filter((c) => canSeeCandidate(db, a, c))
      .map((c) => {
        const paths = c.paths.filter((x) => x.owner === a.id)
        if (canManageCandidate(db, a, c))
          return { ...c, original: '', paths, canManage: true, previous: undefined }
        // A project action does not also grant the recipient access to the product's next edition.
        return {
          id: c.id,
          state: c.state,
          execution: c.execution,
          paths,
          seq: c.seq,
          sources: [],
          target: '',
          asset: '',
          proposed: '',
          original: '',
          assignee: '',
          parts: [],
        }
      }),
    items,
    projects: projects.map(({ id, name }) => ({ id, name })),
    skills: db.assets
      .flatMap((x) => visibleAsset(db, a, x) ?? [])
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
    for (const r of db.projects.receipts.filter((x) => c.sources.includes(x.id))) {
      delete r.comparisons
      delete r.comparedBy
    }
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
        // Derived closed drafts and their adopted excerpts do not survive a withdrawn source.
        const closed = db.closedDrafts.filter((d) => d.assetId === c.asset)
        const excerpts = new Set(closed.map((d) => d.contentRef))
        db.closedDrafts = db.closedDrafts.filter((d) => !closed.includes(d))
        db.references = db.references.filter((r) => !(r.kind === 'adopted' && excerpts.has(r.id)))
        delete asset.working
        delete asset.previousRef
        delete asset.draft
        delete asset.restore
        delete asset.draftFiles
        delete asset.restoreFiles
        asset.revision = asset.revisions.findLast((x) => !x.blocked)?.revision ?? asset.revision
        for (const release of db.releases) {
          const e = db.editions.find((x) => x.id === release.draftId)
          if (
            e?.pins.some(
              (pin) =>
                pin.assetId === c.asset &&
                asset.revisions.some((x) => x.blocked && x.revision === pin.revision),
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
    const release = db.releases.find((r) => r.draftId === c.draft)
    if (release && release.accepting) {
      release.accepting = false
      release.supportEpoch++
    }
  }
}
type Compare = import('../src/shared/wire.ts').Compare
function comparison(db: Workspace, item: Finding) {
  const r = need(db.projects.receipts.find((x) => x.id === item.id))
  const target = db.releases.find((x) => x.releaseId === item.destination)
  const edition = db.editions.find((e) => e.id === target?.draftId && e.state === 'published')
  const execution = { id: r.id, label: item.actual, state: 'execution', revision: item.sourceRev }
  const goal =
    edition && item.targetRev !== '待定'
      ? {
          id: edition.id,
          label: edition.version,
          state: 'target',
          revision: item.targetRev,
          seq: edition.seq,
        }
      : undefined
  return { r, execution, goal }
}
export function compareFinding(db: Workspace, a: Person, item: Finding, input?: Compare) {
  check(item.canPrepare, '仅产品负责人可核对获准的来源', 'ACCESS_DENIED')
  const { r, execution, goal } = comparison(db, item)
  if (input?.mode === 'target') {
    const first = r.comparisons?.[0]
    check(
      r.comparedBy === a.id &&
        first?.state === 'execution' &&
        first.revision === item.sourceRev &&
        first.label === item.actual,
      '请先核对实际执行版',
      'PREDECESSOR_PENDING',
    )
    check(
      goal && goal.id === input.draftId && goal.seq === input.draftSeq,
      '目标已变化，请重新核对',
      'BASIS_CHANGED',
    )
  }
  r.comparedBy = a.id
  r.comparisons = goal && input?.mode !== 'execution' ? [execution, goal] : [execution]
  return r
}
export function requireCompared(db: Workspace, a: Person, id: string) {
  const item = need(findings(db, a).find((x) => x.id === id && x.canPrepare))
  const { r, execution, goal } = comparison(db, item)
  const [first, second] = r.comparisons ?? []
  check(
    r.comparedBy === a.id &&
      first?.state === execution.state &&
      first.revision === execution.revision &&
      first.label === execution.label &&
      goal &&
      second?.state === goal.state &&
      second.id === goal.id &&
      second.seq === goal.seq &&
      second.revision === goal.revision,
    '请按顺序重比执行版和目标版',
    'BASIS_CHANGED',
  )
  return r
}
export function validSources(db: Workspace, c: Candidate) {
  const owner = db.people.find((x) => canManageCandidate(db, x, c))
  if (!owner || !c.sources.length || ['需重比', '来源失效'].includes(c.state)) return false
  const items = findings(db, owner)
  return c.sources.every((id) => items.some((item) => item.id === id && item.canPrepare))
}
function reviewSource(db: Workspace, a: Person, item: Finding, proposed: string) {
  const r = compareFinding(db, a, item)
  // The submitter explicitly approved this redaction, not the underlying project text.
  if (r.owner === a.id && !r.sharedExcerpt) r.sharedExcerpt = proposed
}
function improve(db: Workspace, a: Person, op: string, f: Fields) {
  const items = findings(db, a)
  if (op === 'editItem') {
    const item = need(items.find((x) => x.id === f.id && (x.canPrepare || x.assignee === a.id)))
    const r = need(db.projects.receipts.find((x) => x.id === item.id))
    r.assignee = need(db.people.find((x) => x.writer && x.enabled && x.id === f.person)).id
    return '已转交核实，原文权限不变'
  }
  if (op === 'confirmShare') {
    const item = need(items.find((i) => i.id === f.id && i.canPrepare))
    check(
      f.proposed?.trim() &&
        item.targetRev !== '待定' &&
        item.match !== 'existing' &&
        f.target === item.destination &&
        !db.ops.candidates.some((c) => c.sources.includes(item.id)),
      '来源已处理或目标变化，请重比',
    )
    const lines = uniqueLines(need(f.proposed))
    const proposed = lines.join('\n')
    reviewSource(db, a, item, proposed)
    db.ops.candidates.unshift({
      parts: lines.map((text) => ({ text })),
      submitter: item.submittedBy,
      audience: item.audience ?? 'product',
      condition: item.condition ?? '',
      id: uid(),
      sources: [item.id],
      target: f.target,
      asset: item.assetId,
      execution: item.actual,
      original: '',
      proposed,
      state: '待认领',
      assignee: a.id,
      paths: [],
    })
    return '已确认脱敏候选'
  }
  const c = need(db.ops.candidates.find((x) => x.id === f.id))
  const pathAction = ['dispatch', 'respond', 'recordChoice'].includes(op)
  check(
    pathAction ? canSeeCandidate(db, a, c) : canManageCandidate(db, a, c),
    '没有处理权限',
    'ACCESS_DENIED',
  )
  const compatible = (i: Finding, target = c.target) =>
    i.canPrepare &&
    i.targetRev !== '待定' &&
    i.destination === target &&
    i.actual === c.execution &&
    i.assetId === (c.sourceAsset ?? c.asset) &&
    (i.audience ?? 'product') === (c.audience ?? 'product') &&
    (i.condition ?? '') === (c.condition ?? '')
  const sources = c.sources.map((id) => items.find((i) => i.id === id))
  const target = sources[0]?.destination
  const shifted =
    !!target && target !== c.target && !c.draft && ['待认领', '评审中', '已退回', '需重比'].includes(c.state)
  if ((shifted || c.state === '需重比' || c.state === '已退回') && op === 'claim') {
    check(
      f.proposed?.trim() &&
        f.proposed !== '开始处理' &&
        sources.length &&
        sources.every((x) => x && compatible(x, shifted ? target : c.target) && x.match !== 'existing'),
      '请重新确认剩余来源和共享范围',
    )
    if (shifted) {
      const prior = need(db.releases.find((v) => v.releaseId === c.target))
      check(
        f.target === target &&
          db.releases.some((v) => v.releaseId === target && v.productId === prior.productId && v.accepting),
        '拟更新版本已改变，请重新比对',
        'CANDIDATE_STALE',
      )
      for (const source of c.sources) requireCompared(db, a, source)
      c.target = need(target)
    }
    check(c.state !== '已退回' || f.proposed?.trim() !== c.proposed.trim(), '请先补正退回内容')
    for (const source of sources) compareFinding(db, a, need(source))
    const lines = uniqueLines(need(f.proposed))
    c.proposed = lines.join('\n')
    c.assignee = a.id
    c.proposalRef = uid()
    c.parts = lines.map((text) => ({ text }))
    c.state = '待认领'
    delete c.reason
    if (c.draft) {
      ;(c.previous ??= []).push({
        draft: c.draft,
        revision: need(c.revision),
        asset: c.asset,
        paths: c.paths,
        decisionId: c.decisionId,
      })
      c.asset = c.sourceAsset ?? c.asset
      delete c.sourceAsset
      delete c.decisionId
      delete c.draft
      delete c.revision
      c.paths = []
    }
    return '已按剩余有效依据重新确认'
  }
  if (op === 'appendSource') {
    const addition = need(items.find((i) => i.id === f.source && i.canPrepare))
    check(
      c.state === '待认领' &&
        compatible(addition) &&
        addition.match !== 'existing' &&
        sources.length &&
        sources.every((x) => x && compatible(x)) &&
        !db.ops.candidates.some((x) => x.sources.includes(addition.id)) &&
        f.confirm === 'on',
      '请核对同版、同用途和共享许可',
    )
    const extra = f.proposed?.trim() ?? addition.excerpt ?? ''
    reviewSource(db, a, addition, extra || c.proposed)
    const lines = uniqueLines(c.proposed + '\n' + extra)
    c.proposed = lines.join('\n')
    c.parts = lines.map((text) => ({ text }))
    c.proposalRef = uid()
    c.sources.push(addition.id)
    return '已合并来源'
  }
  if (op === 'checkInclusion') {
    const release = need(db.releases.find((r) => r.draftId === c.draft))
    const manifest = need(db.editions.find((e) => e.id === release.draftId))
    check(c.parts.length && validSources(db, c) && release.accepting, '来源或支持状态已变更')
    const pin = manifest.pins.find((x) => x.assetId === c.asset)
    const body = db.assets
      .find((x) => x.id === c.asset)
      ?.revisions.find((x) => !x.blocked && x.revision === pin?.revision)?.body
    for (const part of c.parts) part.included = !!body?.split('\n').includes(part.text)
    c.state = c.parts.every((x) => x.included)
      ? '已纳入'
      : c.parts.some((x) => x.included)
        ? '部分纳入'
        : '未纳入'
    return c.state
  }
  if (pathAction) {
    check(validSources(db, c), '来源已失效')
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
    !c.draft && c.sources.length > 0 && sources.every((item) => item && compatible(item)),
    '来源或目标变化，请重比',
    'CANDIDATE_STALE',
  )
  const parent = need(db.releases.find((x) => x.releaseId === c.target && x.accepting))
  const product = need(db.products.find((x) => x.id === parent.productId && x.ownerRef === a.id))
  if (op === 'claim') {
    check(c.state === '待认领')
    c.assignee = a.id
    c.state = '评审中'
    return c.state
  }
  check(c.state === '评审中' && c.assignee === a.id && f.reason?.trim(), '请先核对候选并填写处理理由')
  c.reason = f.reason
  if (op === 'returnCandidate') {
    c.state = '已退回'
    return '已退回'
  }
  check(op === 'adopt' && f.version?.trim())
  const source = need(db.assets.find((x) => x.id === c.asset))
  const owned = source.owner === a.id
  if (owned) check(!source.working && !source.draft, '原件另有工作稿', 'CANDIDATE_STALE')
  productWork(db, a, 'createEdition', {
    productId: product.id,
    parent: parent.releaseId,
    version: need(f.version),
  })
  const draft = need(db.editions.at(-1))
  const pin = need(draft.pins.find((p) => p.assetId === source.id))
  const base = need(source.revisions.find((x) => x.revision === pin.revision && !x.blocked))
  const accepted = c.parts.filter((_, i) => f['exclude' + i] !== 'on')
  check(accepted.length, '请至少保留一项改进')
  const body = appendDescription(source.category, base.body, accepted.map((x) => x.text).join('\n'))
  if (owned) {
    check(pin.revision === source.revision, '原件已有新修订，请重新比较', 'CANDIDATE_STALE')
    revise(source, body)
    need(source.revisions.at(-1)).files = structuredClone(base.files)
    source.seq = (source.seq ?? 1) + 1
    pin.revision = source.revision
  } else {
    // Only copy the fixed, released revision. The author's working copy and location credentials stay private.
    const id = uid()
    const revision = '1.0'
    db.assets.push({
      id,
      owner: a.id,
      name: source.name + ' · ' + draft.version,
      category: source.category,
      shared: false,
      revision,
      revisions: [
        {
          revision,
          body,
          dependencies: structuredClone(base.dependencies),
          files: structuredClone(base.files),
        },
      ],
    })
    c.sourceAsset = source.id
    c.asset = id
    pin.assetId = id
    pin.revision = revision
    pin.uses = pin.uses.map((u) => useOf(u.capabilityId, source.category, id))
  }
  const review = packageView(db, draft.id).review
  if (review.fromCatalogue) {
    refreshSummary(db, draft, review)
    db.reviews[draft.id] = review
  }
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
    name: need(definitionFor(db.definitions, draft.capabilities, id)).name,
    basis: direct.has(id) ? '直接引用' : '间接引用',
    owner: a.id,
    stage: '待通知',
    proof: [],
  }))
  for (const p of db.projects.list.filter((x) => x.mode === '整版')) {
    for (const ref of p.refs) {
      const baseline = db.releases.find((x) => x.releaseId === ref && x.productId === product.id)
      const original = db.editions.find((x) => x.id === baseline?.draftId)
      if (original?.pins.some((x) => x.assetId === source.id))
        c.paths.push({
          id: uid(),
          project: p.id,
          baseline: ref,
          basis: db.projects.receipts.some(
            (r) =>
              r.project === p.id &&
              (r.releaseId ? r.releaseId === ref : p.refs.length === 1) &&
              r.asset === source.id &&
              r.share &&
              !r.withdrawn &&
              r.auditor &&
              (r.audience !== 'maintainer' || p.owner === product.ownerRef || p.owner === r.owner),
          )
            ? '已核实使用'
            : p.loadedRefs?.includes(ref) && p.installed === p.target
              ? '已加载'
              : '已接收',
          name: p.name + ' · ' + baseline?.version + ' · ' + source.name,
          stage: '待通知',
          owner: p.owner,
          proof: [],
        })
    }
  }
  for (const p of db.projects.list.filter(
    (x) => x.mode === '单借' && x.loans?.some((x) => x.assetId === source.id),
  )) {
    c.paths.push({
      id: uid(),
      name: p.name + ' · ' + source.name,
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
  check(
    op === 'qualification' && status(q).shared && status(q).count >= 3 && f.period,
    '请先核对共享与项目数量',
  )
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
  // Check the target before inspecting its history, calculating an allocation or writing any evidence.
  if (['recordFirst', 'registerCost', 'reviewMaturity'].includes(op)) {
    check(visibleProjects(db, a).some((p) => p.id === f.project), '当前项目不可访问', 'ACCESS_DENIED')
  }
  if (op === 'recordFirst') {
    check(
      f.project &&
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
        f.project &&
        f.saved &&
        share > 0 &&
        share <= 100 &&
        Number.isFinite(saved) &&
        (maintenance === undefined || (Number.isFinite(maintenance) && maintenance >= 0)),
      '请核对工时与分摊',
    )
    const optional = (s?: string) => (s?.trim() ? Number(s) : undefined)
    const bill = optional(f.bill),
      waiting = optional(f.waiting),
      retry = optional(f.retry)
    const comparison = f.comparison?.trim() || undefined
    const quality = f.quality || '待核'
    check(
      [bill, waiting, retry].every((n) => n === undefined || (Number.isFinite(n) && n >= 0)) &&
        ['待核', '质量相当', '质量退化', '样本不可比'].includes(quality),
      '请核对账单、等待、重试与质量结论',
    )
    check(quality !== '质量相当' || comparison, '请填写同类任务与质量依据')
    const prior = db.ops.costs.filter((c) => c.source === f.source)
    check(
      !prior.some(
        (c) =>
          c.project === f.project ||
          c.period !== f.period ||
          c.maintenance !== maintenance ||
          c.bill !== bill ||
          c.waiting !== waiting ||
          c.retry !== retry ||
          c.saved !== saved,
      ) && prior.reduce((sum, c) => sum + c.share, 0) + share <= 100,
      '同源费用重复或累计分摊超过 100%',
    )
    db.ops.costs.push({
      source: f.source,
      project: f.project,
      period: f.period,
      saved,
      maintenance,
      share,
      bill,
      waiting,
      retry,
      comparison,
      quality,
    })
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
      f.project &&
        f.basis &&
        visibleProjects(db, a).some((p) => p.id === f.project && independent(db, a.id, p.owner)),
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
          due &&
            days >= 30 &&
            f.checked === 'on' &&
            Number.isInteger(level) &&
            level >= 0 &&
            level <= prior.level,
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
      const project = need(visibleProjects(db, a).find((p) => p.id === f.project))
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
      check(
        f.independent && f.type1 && f.type2 && f.type1 !== f.type2 && f.domain,
        '需要非原实现人员和两类任务',
      )
    check(
      f.project &&
        f.period &&
        f.basis &&
        f.checked === 'on' &&
        level === (prior ? prior.level + 1 : 0) &&
        level <= 4 &&
        visibleProjects(db, a).some((p) => p.id === f.project && p.owner !== a.id),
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
