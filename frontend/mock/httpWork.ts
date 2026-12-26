import { roles } from '../src/work/types.ts'
import { canReadEdition, visibleProduct, visibleProducts } from './productInfo.ts'
import { replayAllowed } from './work.ts'
import { canManageCandidate, findings } from './operations.ts'
import { scopeRead, scopeWrite } from './scopeHttp.ts'
import { improvementRead, improvementWrite } from './improvements.ts'
import { reportRead, reportWrite } from './qualification.ts'
import { autoProgress, conversationRead, conversationWrite } from './conversation.ts'
import { readComposition, writeComposition } from './composition.ts'
import { taskView } from './projects.ts'
import { linkRead, linkWrite, projectInfo } from './links.ts'
import { assetRead, assetWrite } from './assetHttp.ts'
import { importRead, importWrite } from './imports.ts'
import { instanceRead, instanceWrite } from './instances.ts'
import { createHash, randomUUID } from 'node:crypto'
import { apply, audit, authenticate, check, need, session, work, type Workspace } from './work.ts'
import type { Person, Note, Fields } from '../src/work/types.ts'
import type * as Wire from '../src/shared/wire.ts'
import { validateResponse, type Call } from './protocol.ts'
import { resolveReference, registerReference } from './references.ts'
import { currentPreview, packageView } from './edition.ts'

function signed(db: Workspace): Wire.Session {
  const s = session(db)
  if (s.actor) return { state: 'authenticated', personId: s.actor.id, csrfToken: s.csrfToken }
  if (s.state === 'change_only')
    return { state: s.state, entryEpoch: db.policyVersion, csrfToken: s.csrfToken }
  return { state: 'anonymous', csrfToken: s.csrfToken, presetEnabled: s.presetEnabled }
}
function intake(n: Note): Wire.Intake {
  const { id, seq, contentRef, decisionRefs } = n
  return { id, seq, state: 'private', contentRef, decisionRefs }
}
function account(p: Person): Wire.Account {
  return { id: p.id, seq: p.seq, displayName: p.displayName, enabled: p.enabled, mustChange: p.mustChange }
}
function capability(p: Workspace['proposals'][number]): Wire.Capability {
  return {
    id: p.id,
    productId: p.productId,
    seq: p.seq,
    statement: p.statement,
    state: 'editing',
    issues: [],
  }
}
function policy(db: Workspace) {
  return { seq: db.policyVersion, presetEnabled: db.presetEnabled }
}
function version(call: Call, seq: number) {
  check(call.version === seq, '内容已修改', 'VERSION_CHANGED')
}
function canReplay(db: Workspace, a: Person, op: string, scope: string, result: unknown) {
  const intakeId = (result as { id?: string })?.id
  if (['startIntake', 'editIntake', 'actIntake'].includes(op))
    return work(db, a).notes.some((n) => n.id === intakeId)
  if (['setPolicy', 'grantRole', 'restrict', 'setDefaultModel', 'addModel', 'saveAgent'].includes(op))
    return a.admin
  if (!a.writer) return false
  if (!result) return false
  if (['remember', 'editMemory'].includes(op) && (result as Wire.Memory).kind === 'preference')
    return db.preferences.some(
      (x) => x.actor === a.id && x.id === intakeId && x.seq === (result as Wire.Memory).seq,
    )
  if (['remember', 'editMemory'].includes(op))
    return db.projects.connections.some(
      (x) =>
        x.person === a.id &&
        x.memoryId === intakeId &&
        x.memorySeq === (result as Wire.Memory).seq &&
        taskView(db, x.project, a).connection.read,
    )
  if (op === 'resolveIssue' || op === 'importMaterials' || op === 'supplement') {
    const review = Object.values(db.reviews).find((r) =>
      op === 'resolveIssue'
        ? r.conflicts?.some((c) => c.id === scope)
        : r.batchId === (result as { batchId: string }).batchId,
    )
    const batch = db.batches.find((b) => b.id === review?.batchId && !b.revoked)
    return (
      !!batch &&
      (packageView(db, batch.draft).owner === a.id ||
        review?.delegate === a.id ||
        (op === 'resolveIssue' &&
          review?.conflicts?.some((x) => x.id === scope && x.recipient === a.id) === true))
    )
  }
  if (op === 'stageFile')
    return db.files.some((f) => f.actor === a.id && !f.revoked && f.id === (result as Wire.FileToken).fileRef)
  if (['advise', 'decideAdvice', 'pause'].includes(op))
    return db.projects.connections.some(
      (x) =>
        x.person === a.id &&
        (op === 'pause'
          ? db.projects.list.some((p) => p.id === x.project && p.instanceId === scope)
          : taskView(db, x.project, a).connection.adviceId ===
            (op === 'advise' ? (result as Wire.Job).requestId : scope)) &&
        taskView(db, x.project, a).connection.read,
    )
  if (op === 'compare') return findings(db, a).some((i) => i.projectId + '~' + i.receipt === scope)
  if (['confirmShare', 'claim', 'appendSource', 'adopt', 'returnCandidate', 'checkInclusion'].includes(op)) {
    const c = db.ops.candidates.find((x) => x.id === scope)
    return !!c && canManageCandidate(db, a, c) && !['需重比', '来源失效'].includes(c.state)
  }
  if (op === 'confirmCapability')
    return db.products.some(
      (p) => p.id === (result as { productId: string }).productId && p.ownerRef === a.id,
    )
  // Standard commands are scoped to standard-{index}-{edition}; replay follows the edition's current readers.
  const standard = ['editStandard', 'confirmStandard'].includes(op) && /^standard-\d+-(.+)$/.exec(scope)?.[1]
  if (standard) return canReadEdition(db, a, need(db.editions.find((e) => e.id === standard)))
  if (op === 'listPublic' || op === 'support') return replayAllowed(db, a, op, scope)
  const draft = db.editions.find((e) => e.id === scope)
  if (draft) return canReadEdition(db, a, draft)
  if (op === 'editCapability')
    return (
      work(db, a).proposals.some((x) => x.id === scope) &&
      db.products.some((x) => x.id === (result as Wire.Capability).productId && x.ownerRef === a.id)
    )
  if (['startCapability', 'createEdition', 'handover'].includes(op))
    return db.products.some((p) => p.id === scope && p.ownerRef === a.id)
  return true
}
function previous(db: Workspace, a: Person, operationId: string, scope: string, key: string) {
  const receipt = db.receipts.find(
    (x) => x.actor === a.id && x.operationId === operationId && x.scope === scope && x.key === key,
  )
  if (receipt) check(canReplay(db, a, operationId, scope, receipt.result), '授权已变化', 'ACCESS_DENIED')
  return receipt
}
function canonical(input: unknown): string {
  if (Buffer.isBuffer(input)) return input.toString('base64')
  if (Array.isArray(input)) return '[' + input.map(canonical).join(',') + ']'
  if (input && typeof input === 'object')
    return (
      '{' +
      Object.keys(input)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical((input as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    )
  return JSON.stringify(input)
}
export function handle(db: Workspace, call: Call) {
  const { op, body, scope, key, params } = call
  const s = session(db)
  if (op === 'session') return signed(db)
  if (op === 'login' || op === 'logout' || op === 'changePassword') {
    const f = (body ?? {}) as Fields
    if (op === 'login') {
      const account = db.people.find((x) => x.id === f.loginName)
      check(account && account.kind === f.method, '账号或密码无效', 'ACCESS_DENIED')
    } else check(s.state !== 'anonymous', '请先登录', 'SESSION_REQUIRED')
    try {
      authenticate(db, op === 'changePassword' ? 'password' : op, f)
    } catch (error) {
      if (op === 'login') check(false, '账号或密码无效', 'ACCESS_DENIED')
      throw error
    }
    return signed(db)
  }
  const a = s.actor
  check(a, '请先登录', 'SESSION_REQUIRED')
  if (op === 'commandResult') {
    const query = body as Wire.CommandQuery
    const saved = previous(db, a, query.operationId, query.scope, query.key)
    return saved
      ? { state: 'committed', operationId: saved.operationId, traceId: saved.traceId, result: saved.result }
      : { state: 'unknown', operationId: query.operationId, traceId: randomUUID() }
  }
  if (op === 'readIntake' && a.writer && db.origins.some((x) => x.id === params.intakeId)) {
    const row = need(db.origins.find((x) => x.id === params.intakeId))
    check(
      db.products.some((p) => p.id === row.productId && p.ownerRef === a.id),
      '需要维护权限',
      'ACCESS_DENIED',
    )
    return { ...row, contentRef: row.id, state: 'admitted', decisionRefs: [] }
  }
  if (op === 'readIntake') return intake(need(work(db, a).notes.find((n) => n.id === params.intakeId)))
  if (op === 'policy') {
    check(a.admin, '需要管理员', 'ACCESS_DENIED')
    return policy(db)
  }
  if (op === 'account') return account(need(work(db, a).people.find((x) => x.id === params.personId)))
  if (op === 'audit') {
    const log = need(work(db, a).log.find((l) => l.key === params.auditId && l.actor === a.id))
    return { id: params.auditId, label: log.op, state: 'recorded' }
  }
  if (op === 'products' || op === 'projects') {
    const rows: Wire.Row[] = !a.writer
      ? []
      : op === 'products'
        ? visibleProducts(db, a).map((p) => ({
            id: p.id,
            label: p.name,
            state: p.releases.length ? 'published' : 'editing',
            seq: p.seq,
          }))
        : db.projects.list.map((p) => ({ id: p.id, label: p.name, state: p.task ? 'bound' : 'unbound' }))
    const start = params.cursor ? rows.findIndex((r) => r.id === params.cursor) : 0
    check(start >= 0 && !params.filterRef, '未知筛选或游标')
    const end = start + Number(params.limit ?? 50)
    return { items: rows.slice(start, end), next: rows[end]?.id }
  }
  if (
    ![
      'startIntake',
      'editIntake',
      'actIntake',
      'createAccount',
      'manageAccount',
      'setPolicy',
      'grantRole',
      'restrict',
    ].includes(op)
  )
    check(
      a.writer ||
        (a.admin &&
          ['agent', 'defaultModel', 'usage', 'addModel', 'saveAgent', 'setDefaultModel'].includes(op)),
      '没有访问权限',
      'ACCESS_DENIED',
    )
  switch (op) {
    case 'product':
      return need(visibleProduct(db, a, need(db.products.find((x) => x.id === params.productId))))
    case 'project': {
      const p = need(db.projects.list.find((x) => x.id === params.projectId))
      return projectInfo(db, p)
    }
    case 'readCapability':
      return capability(need(work(db, a).proposals.find((p) => p.id === params.draftId)))
    case 'edition':
      check(!params.contextRef)
      const e = need(db.editions.find((x) => x.id === params.draftId))
      if (canReadEdition(db, a, e)) return e
      // A single-issue recipient or a sample helper gets identity fields only, never the package contents.
      const r = db.reviews[e.id]
      const batch = db.batches.find((b) => b.id === r?.batchId)
      const issue = !batch?.revoked && r?.conflicts?.some((x) => x.recipient === a.id)
      const sample = !batch && r?.delegate === a.id
      check(e.state === 'editing' && a.writer && (issue || sample), '没有访问权限', 'ACCESS_DENIED')
      return {
        id: e.id,
        productId: e.productId,
        seq: e.seq,
        manifestRef: e.manifestRef,
        state: e.state,
        version: e.version,
        capabilities: [],
        standards: [],
        pins: [],
        code: [],
        edges: [],
      }
    case 'release':
      return need(db.releases.find((r) => r.releaseId === params.releaseId))
    case 'manifest': {
      check(!params.contextRef)
      const release = need(db.releases.find((r) => r.releaseId === params.releaseId))
      return need(
        db.editions.find(
          (e) =>
            e.id === release.draftId &&
            e.productId === release.productId &&
            e.state === 'published' &&
            e.manifestRef === release.manifestRef,
        ),
      )
    }
    case 'readPreview': {
      const preview = need(db.previews.find((p) => p.previewId === params.previewId))
      const e = need(db.editions.find((x) => x.id === preview.draftId && canReadEdition(db, a, x)))
      check(currentPreview(db, e) === preview, '请重新预览', 'PREVIEW_STALE')
      return preview
    }
  }
  if (['conflictDetail', 'inspectImpact'].includes(op)) return scopeRead(db, a, call)
  if (
    [
      'execution',
      'workInbox',
      'findings',
      'item',
      'finding',
      'candidates',
      'candidate',
      'impactList',
      'impactItem',
      'notice',
    ].includes(op)
  )
    return improvementRead(db, a, call)
  if (['qualification', 'assessment', 'maturity', 'metrics', 'trace'].includes(op))
    return reportRead(db, a, call)
  if (['agent', 'defaultModel', 'usage', 'job', 'run', 'snapshot'].includes(op))
    return conversationRead(db, a, call)
  if (['viewCode', 'syncStatus', 'previewDetail', 'standard'].includes(op))
    return readComposition(db, a, call)
  if (['resolveTask', 'listLinks', 'taskLink', 'loadStatus', 'advice', 'readScope'].includes(op))
    return linkRead(db, a, call)
  if (
    ['assets', 'searchAssets', 'asset', 'assetDraft', 'revision', 'readOriginal', 'lookupExternal'].includes(
      op,
    )
  )
    return assetRead(db, a, call)
  if (['readFile', 'fileContent', 'importStatus', 'importResult', 'issue'].includes(op))
    return importRead(db, a, call)
  if (call.route.mode === 'R') return need(instanceRead(db, a, call))
  const fingerprint = scope
    ? createHash('sha256')
        .update(canonical({ op, scope, body, version: call.version }))
        .digest('hex')
    : ''
  if (scope) {
    const old = previous(db, a, op, scope, key)
    if (old) {
      check(old.fingerprint === fingerprint, '命令内容冲突', 'KEY_CONFLICT')
      return old.result
    }
  }
  const copy = structuredClone(db)
  const traceId = randomUUID()
  const result = validateResponse(call, mutate(copy, a, call, traceId))
  if (scope) copy.receipts.push({ actor: a.id, operationId: op, scope, key, fingerprint, result, traceId })
  const subject =
    op === 'createAccount'
      ? (body as Wire.AccountCreate).loginName
      : op === 'restrict'
        ? (body as Wire.Restriction).basisId
        : params.personId
  audit(copy, op, key, '操作成功', subject)
  copy.seq++
  Object.assign(db, copy)
  if (op === 'ask' || op === 'rerun') autoProgress(db, a, result)
  return result
}

function mutate(db: Workspace, a: Person, call: Call, traceId: string): unknown {
  const { op, body, params } = call
  const ref = (kind: string, subject: string, id: string) => resolveReference(db, a, kind, subject, id)
  const execute = (f: Fields) => apply(db, a, op, f)
  switch (op) {
    case 'startIntake': {
      const form = body as Wire.IntakeStart
      check(form.kind === 'note', '请在产品管理中新建产品')
      const statement = form.statement
      const contentRef = registerReference(db, a, { kind: 'content', subject: 'new', text: statement }).ref
      execute({ statement, contentRef })
      const n = need(db.notes[0])
      return intake(n)
    }
    case 'actIntake':
      throw Object.assign(new Error('请在产品管理中新建产品'), { code: 'INVALID_INPUT' })
    case 'editIntake': {
      const n = need(work(db, a).notes.find((n) => n.id === params.intakeId))
      version(call, n.seq)
      const { contentRef } = body as Wire.IntakeEdit
      execute({ id: n.id, statement: ref('content', n.id, contentRef), contentRef })
      return intake(n)
    }
    case 'createAccount': {
      const form = body as Wire.AccountCreate
      check(a.admin, '需要管理员', 'ACCESS_DENIED')
      const linked =
        form.ownerRef === a.id
          ? undefined
          : need(
              db.people.find(
                (x) =>
                  x.id === ref('account-person', form.loginName, form.ownerRef) &&
                  !x.deleted &&
                  x.source === 'personal',
              ),
            )
      execute({ id: form.loginName, name: form.displayName, kind: form.kind, password: form.initialPassword })
      const created = need(db.people.at(-1))
      if (linked) created.principal = linked.principal
      return account(created)
    }
    case 'manageAccount':
    case 'grantRole':
    case 'restrict': {
      check(a.admin, '需要管理员', 'ACCESS_DENIED')
      const id = need(op === 'restrict' ? (body as Wire.Restriction).basisId : params.personId)
      const target = need(db.people.find((p) => p.id === id && !p.deleted))
      if (op !== 'restrict') version(call, target.seq)
      if (op === 'manageAccount') {
        const form = body as Wire.AccountAction
        execute({
          id,
          action: form.action,
          basis: ref('basis', id, form.approvalRef),
          password: form.action === 'reset' ? form.initialPassword : '',
        })
        return account(target)
      }
      if (op === 'grantRole') {
        const form = body as Wire.Role
        check(
          form.scopeRef === 'workspace' && (form.roleKey === 'writer' || Object.hasOwn(roles, form.roleKey)),
          '角色或授权范围无效',
        )
        execute({ id, role: form.roleKey, basis: ref('basis', id, form.basisId) })
      } else execute({ id, basis: ref('basis', id, (body as Wire.Restriction).reasonRef) })
      return { id, seq: target.seq, state: op === 'grantRole' ? 'granted' : 'restricted', traceId }
    }
    case 'setPolicy': {
      const form = body as Wire.PolicyChange
      version(call, db.policyVersion)
      execute({ presetEnabled: String(form.presetEnabled), basis: ref('basis', 'policy', form.decisionRef) })
      return policy(db)
    }
    case 'handover':
    case 'startCapability':
    case 'createEdition': {
      const p = need(db.products.find((x) => x.id === params.productId && x.ownerRef === a.id))
      version(call, p.seq)
      const productId = p.id
      if (op === 'handover') {
        const form = body as Wire.Handover
        execute({ productId, owner: form.newOwnerRef, basis: ref('basis', productId, form.handoverRef) })
        return p
      }
      if (op === 'startCapability') {
        const form = body as Wire.CapabilityInput
        check(!form.capId || p.capabilityIds.includes(form.capId), '能力不属于当前产品')
        check(!form.baseRelease || p.releases.some((r) => r.id === form.baseRelease), '来源版不属于当前产品')
        execute({ productId, statement: form.statement })
        return capability(need(db.proposals.at(-1)))
      }
      const input = body as Wire.EditionInput
      execute({
        productId,
        version: input.version,
        parent: input.kind === 'inherit' ? input.parentRelease : '',
      })
      return need(db.editions.at(-1))
    }
    case 'editCapability':
    case 'confirmCapability': {
      const proposal = need(db.proposals.find((x) => x.id === params.draftId))
      const { id, productId } = proposal
      version(call, proposal.seq)
      if (op === 'editCapability') {
        execute({ id, productId, statement: (body as Wire.CapabilityInput).statement })
        return capability(proposal)
      }
      execute({ id, productId, name: ref('name', id, (body as Wire.Approval).approvalRef) })
      return { draftId: id, productId, capabilityId: id, definitionRef: id, seq: proposal.seq + 1 }
    }
    case 'preview':
    case 'publish': {
      const { edition: e, blockers, owner } = packageView(db, need(params.draftId))
      check(owner === a.id, '仅产品负责人可发布', 'ACCESS_DENIED')
      version(call, e.seq)
      const f = body as Wire.ReleaseInput
      check(e.manifestRef === f.manifestRef, '清单不符', 'BASIS_CHANGED')
      if (op === 'preview') {
        execute({ id: e.id })
        const summary = {
          draftId: e.id,
          seq: e.seq,
          previewId: randomUUID(),
          manifestRef: e.manifestRef,
          expiresAt: new Date(Date.now() + 600000).toISOString(),
        }
        const preview: Wire.Preview = blockers.length
          ? { ...summary, eligible: false, blockers: blockers.map((reason) => ({ code: 'missing', reason })) }
          : { ...summary, eligible: true }
        db.previews.push(preview)
        return preview
      }
      const pre = db.previews.find((p) => p.previewId === f.previewId && p.draftId === e.id)
      check(pre && currentPreview(db, e) === pre, '预览已过期', 'PREVIEW_STALE')
      check(pre.eligible && !blockers.length, '缺少发布依据', 'RELEASE_BLOCKED')
      execute({
        id: e.id,
        preview: String(db.reviews[e.id]?.preview),
        approval: ref('basis', e.id, f.approvalRef),
      })
      return need(db.releases.find((r) => r.draftId === e.id))
    }
    case 'support': {
      const r = need(db.releases.find((r) => r.releaseId === params.releaseId))
      version(call, r.supportEpoch)
      const f = body as Wire.Support
      if (f.accepting !== r.accepting)
        execute({ id: r.releaseId, productId: r.productId, basis: ref('basis', r.releaseId, f.decisionRef) })
      return r
    }
    case 'analyzeImpact':
    case 'reviewCombination':
    case 'recordIntake':
    case 'bindScope':
    case 'connect':
      return scopeWrite(db, a, call, traceId)
    case 'verifyExternal':
    case 'checkRecovery':
    case 'correctEvidence':
    case 'verifyPause':
    case 'compare':
    case 'editItem':
    case 'confirmShare':
    case 'claim':
    case 'appendSource':
    case 'adopt':
    case 'returnCandidate':
    case 'checkInclusion':
    case 'dispatch':
    case 'respond':
    case 'recordChoice':
    case 'disposition':
      return improvementWrite(db, a, call, traceId)
    case 'permitTrial':
    case 'recordUsage':
    case 'assess':
    case 'publishAsset':
    case 'updateQualification':
    case 'registerCost':
    case 'reviewMaturity':
      return reportWrite(db, a, call, traceId)
    case 'ask':
    case 'startChat':
    case 'stop':
    case 'rerun':
    case 'setDefaultModel':
    case 'saveAgent':
    case 'addModel':
      return conversationWrite(db, a, call, traceId)
    case 'draftStandard':
    case 'editStandard':
    case 'confirmStandard':
    case 'editEdition':
    case 'pin':
    case 'syncCode':
    case 'submitAssertion':
      return writeComposition(db, a, call, traceId)
    case 'registerProject':
    case 'bindTask':
    case 'createTemplate':
    case 'recordLoad':
    case 'advise':
    case 'decideAdvice':
      return linkWrite(db, a, call, traceId)
    case 'registerAsset':
    case 'prepareManifest':
    case 'newAssetDraft':
    case 'editAssetDraft':
    case 'revise':
    case 'addLocation':
    case 'listPublic':
      return assetWrite(db, a, call, traceId)
    case 'stageFile':
    case 'importMaterials':
    case 'supplement':
    case 'withdrawImport':
    case 'resolveIssue':
      return importWrite(db, a, call, traceId)
    default:
      return instanceWrite(db, a, call, traceId)
  }
}
