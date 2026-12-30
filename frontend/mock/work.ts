import {canonicalVersion,checkVersion} from '../src/shared/version.ts'
import { freezePublic, maintain, receiptSources, mayReadReceipt } from './draftAssets.ts'
import { initialRegistry, settingsOps, configure } from './settings.ts'
import {
  canOwnProduct,
  responsibilities,
  roles,
  type BusinessRole,
  type SystemRole,
} from '../src/work/types.ts'
import { advance } from './conversation.ts'
import type { Reference } from './references.ts'
import { operations, operate } from './operations.ts'
import { projects, projectAction } from './projects.ts'
import { reviewEdition } from './edition.ts'
import type { Review } from '../src/studio/model.ts'
import { sensitive, resource, identityPassword } from '../src/work/types.ts'
import { editAsset, assistant, chat } from './studio.ts'
import type { Job } from '../src/studio/model.ts'
import { createHash, randomUUID as uid, scryptSync } from 'node:crypto'
import type { Fields, Log, Note, Person, Role, Session, Work, Outcome } from '../src/work/types.ts'
export { canReadEdition } from './productInfo.ts'
import { definitionFor } from '../src/product/model.ts'
import { canReadEdition, saveProduct, transferProduct } from './productInfo.ts'
import { catalog, emptyEdition, scope } from './catalog.ts'

export function check(ok: unknown, message = '当前状态不允许此操作', code = 'INVALID_INPUT'): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { code })
}
export function need<T>(item: T | undefined): T {
  check(item, '内容不可用或没有权限', 'ACCESS_DENIED')
  return item
}
function encode(secret: string, salt: string) {
  return scryptSync(secret, salt, 32).toString('hex')
}
type Membership = Pick<Person, 'id' | 'displayName' | 'kind' | 'writer'> & { role: Role }
export function member(
  { id, displayName, kind, writer, role }: Membership,
  password: string,
  options: { mustChange?: boolean; directory?: boolean } = {},
) {
  const salt = uid()
  return {
    id,
    source: (options.directory ? 'ldap' : 'personal') as Person['source'],
    displayName,
    kind,
    role: (role === 'admin' ? 'admin' : 'member') as SystemRole,
    businessRoles: (role === 'product' || role === 'project' ? [role] : []) as BusinessRole[],
    writer,
    sampleParticipant: writer,
    admin: role === 'admin',
    enabled: true,
    deleted: undefined as { at: string; by: string; reason: string } | undefined,
    seq: 1,
    mustChange: kind === 'preset' || (options.mustChange ?? true),
    salt,
    digest: options.directory ? '' : encode(password, salt),
    principal: id,
  }
}
export type InitialPasswords = Record<Role, string>
function initialPeople(passwords?: InitialPasswords) {
  function seed(role: Role, displayName: string, writer: boolean, businessRoles: BusinessRole[] = []) {
    const user = member(
      { id: role, displayName, role, kind: 'personal', writer },
      passwords?.[role] ?? uid(),
      {
        mustChange: false,
      },
    )
    user.businessRoles = businessRoles
    return user
  }
  return [
    // The two sample leads also take project creation and product handover in the continuous journeys.
    seed('product', '产品负责人', true, ['product', 'project']),
    seed('project', '项目负责人', true, ['project', 'product']),
    seed('member', '普通成员', true),
    seed('admin', '工作台管理员', false),
  ]
}
export function workspace(passwords?: InitialPasswords) {
  const defaults = assistant()
  const registry = initialRegistry(defaults.primary, defaults.backup)
  return {
    ...catalog(),
    productAssets: [] as { product: string; asset: string }[],
    deliveryFiles: [] as import('../src/projects/model.ts').ProjectFile[],
    closedDrafts: [] as import('../src/shared/wire.ts').AssetDraft[],
    scopeReviews: [] as import('./scopeHttp.ts').ScopeReview[],
    operationJobs: [] as import('./improvements.ts').OperationJob[],
    syncs: [] as import('./composition.ts').Sync[],
    staged: [] as import('./assetHttp.ts').Staged[],
    files: [] as import('./imports.ts').StoredFile[],
    batches: [] as import('./imports.ts').Batch[],
    origins: [{ id: 'origin-rules', productId: 'p-2', seq: 1 }],
    references: [] as Reference[],
    preferences: [] as { actor: string; id: string; content: string; seq: number }[],
    policyVersion: 1,
    receipts: [] as {
      actor: string
      operationId: string
      scope: string
      key: string
      fingerprint: string
      result: unknown
      traceId: string
    }[],
    previews: [] as import('../src/shared/wire.ts').Preview[],
    ops: operations(),
    projects: projects(),
    reviews: {} as Record<string, Review>,
    archive: [] as import('./conversation.ts').Archive[],
    talk: [] as import('./conversation.ts').Dialog[],
    config: { name: '工作台', announcement: '', sessionMinutes: 60 },
    ...registry,
    ai: {
      ...defaults,
      configSeq: 1,
      overrideId: '',
      defaultSeq: 1,
      configRef: uid(),
      mainId: registry.models[0]!.id,
      backupId: registry.models[1]!.id,
      chats: [] as (Job & { owner: string })[],
    },
    grants: [] as {
      host?: { endpointKey: string; access: string; proof: string; context: string }
      actor: string
      grant: import('../src/shared/wire.ts').GrantView
    }[],
    seq: 1,
    csrfToken: uid(),
    actorId: '',
    expires: 0,
    presetEnabled: false,
    people: initialPeople(passwords),
    transfers: [] as string[],
    notes: [] as Note[],
    memoLinks: [] as { note: string; edition: string; cap: string; seq: number }[],
    log: [] as Log[],
    proposals: [] as Work['proposals'],
    results: [] as {
      sources?: import('../src/product/daily.ts').ItemRef[]
      key: string
      actor: string
      op: string
      target: string
      fingerprint: string
      outcome: Outcome
    }[],
  }
}
export type Workspace = ReturnType<typeof workspace>
export function principal(db: Workspace, id: string) {
  return need(db.people.find((x) => x.id === id)).principal
}
export function independent(db: Workspace, id: string, ...people: (string | undefined)[]) {
  const actor = principal(db, id)
  return people.every((other) => !other || principal(db, other) !== actor)
}
function profile({
  source,
  role,
  seq,
  businessRoles,
  id,
  displayName,
  enabled,
  mustChange,
  kind,
  admin,
  writer,
}: Person) {
  return { source, role, seq, businessRoles, id, displayName, enabled, mustChange, kind, admin, writer }
}
export function signOut(db: Workspace) {
  db.actorId = ''
  db.csrfToken = uid()
  db.expires = 0
}
export function session(db: Workspace): Session {
  const actor = db.people.find(
    (x) => x.id === db.actorId && x.enabled && (x.kind !== 'preset' || db.presetEnabled),
  )
  if (db.actorId && (!actor || db.expires < Date.now())) signOut(db)
  const state = !db.actorId ? 'anonymous' : actor?.mustChange ? 'change_only' : 'authenticated'
  return {
    csrfToken: db.csrfToken,
    state,
    presetEnabled: db.presetEnabled,
    actor: state === 'authenticated' && actor ? profile(actor) : undefined,
  }
}
export function authenticate(db: Workspace, action: string, f: Fields) {
  if (action === 'logout') {
    signOut(db)
    return
  }
  if (action === 'login') {
    const a = db.people.find((x) => x.id === f.loginName)
    check(
      !db.actorId &&
        a?.enabled &&
        a.source === 'personal' &&
        (a.kind === 'personal' || db.presetEnabled) &&
        encode(f.password ?? '', a.salt) === a.digest,
      '账号或密码无效，或入口已关闭',
    )
    db.actorId = a.id
  } else {
    const a = need(db.people.find((x) => x.id === db.actorId))
    check(action === 'password' && a.source === 'personal', '账号不可用', 'ACCESS_DENIED')
    check(
      f.newPassword && f.newPassword.length >= 8 && !identityPassword(f.newPassword),
      '密码不符合要求',
      'PASSWORD_INVALID',
    )
    check(encode(f.newPassword, a.salt) !== a.digest, '新密码不能与当前密码相同', 'PASSWORD_REUSED')
    a.digest = encode(f.newPassword, a.salt)
    a.mustChange = false
  }
  db.csrfToken = uid()
  db.expires = Date.now() + db.config.sessionMinutes * 60000
}
export function work(db: Workspace, a: Person): Work {
  return {
    seq: db.seq,
    config: db.config,
    policyVersion: db.policyVersion,
    people: db.people
      .filter((p) => !p.deleted && (a.admin || p.id === a.id || (a.writer && p.writer && p.enabled)))
      .map((p) => ({
        ...profile(p),
        samePerson: p.principal === principal(db, a.id),
        personName: a.admin
          ? db.people.find((other) => !other.deleted && other.principal === p.principal)?.displayName
          : p.displayName,
      })),
    transfers: a.writer ? db.transfers : [],
    notes: db.notes.filter((n) => n.owner === a.id).map((note) => ({
      ...note,
      links: db.memoLinks.filter((l) => l.note === note.id).flatMap((l) => {
        const e = db.editions.find((row) => row.id === l.edition)
        if (!e || !canReadEdition(db, a, e)) return []
        const definition = definitionFor(db.definitions, e.capabilities, l.cap)
        const editing = e.state !== 'published'
        const editionId = editing ? e.id : db.releases.find((r) => r.draftId === e.id && r.productId === e.productId)?.releaseId
        if (!definition || !editionId) return []
        return [{ productId: e.productId, editionId, capabilityId: l.cap, name: definition.name, intakeSeq: l.seq, editing }]
      }),
    })),
    log: db.log.filter((l) => l.actor === a.id || a.admin),
    proposals: a.writer
      ? db.proposals.filter((x) => db.products.some((p) => p.id === x.productId && p.ownerRef === a.id))
      : [],
  }
}
export const management = ['createAccount', 'manageAccount', 'setPolicy', 'grantRole', 'restrict']
function accounts(db: Workspace, a: Person, op: string, f: Fields) {
  check(a.admin, '需要管理权限', 'ACCESS_DENIED')
  if (op === 'setPolicy') {
    check(
      f.presetEnabled === undefined || (f.presetEnabled === 'true') !== db.presetEnabled,
      '入口状态未变化',
      'POLICY_UNCHANGED',
    )
    db.policyVersion++
    db.presetEnabled = f.presetEnabled === undefined ? !db.presetEnabled : f.presetEnabled === 'true'
    return '已更新预置入口'
  }
  const target = db.people.find((x) => x.id === f.id)
  if (op === 'createAccount') {
    check(!target, '账号重复', 'DUPLICATE')
    check(
      f.id && !f.id.toLowerCase().startsWith('ldap-') && /^[A-Za-z][A-Za-z0-9_-]{1,32}$/.test(f.id),
      '登录名格式不正确',
      'LOGIN_NAME_INVALID',
    )
    check(f.name && f.name.trim() && f.name.trim().length <= 48, '显示名称有误', 'DISPLAY_NAME_INVALID')
    check(
      f.password && f.password.length >= 8 && !identityPassword(f.password),
      '临时密码不符合要求',
      'PASSWORD_INVALID',
    )
    db.people.push(
      member(
        {
          id: f.id,
          displayName: f.name,
          kind: f.kind === 'preset' ? 'preset' : 'personal',
          role: 'member',
          writer: false,
        },
        f.password,
      ),
    )
    return '已创建，首次登录须改密'
  }
  check(target && !target.deleted && a.id !== target.id && f.basis?.trim(), '请核对账号并填写审批依据')
  check(
    db.people.find((p) => p.id === a.id)?.principal !== target.principal,
    '不能更改同一人员的权限。',
    'ACCESS_DENIED',
  )
  check(target.source === 'personal', '企业账号由目录维护。', 'ACCESS_DENIED')
  if (op === 'grantRole' || op === 'restrict') {
    check(target.enabled && target.source === 'personal', '目录账号不能通过此操作修改。', 'ACCESS_DENIED')
    if (op === 'grantRole') {
      check(f.role && Object.hasOwn(roles, f.role), '角色已停用')
      if (f.role === 'admin' || f.role === 'member') {
        check(f.role !== 'admin' || target.kind === 'personal', '预置账号不能设为管理员。')
        target.role = f.role
        target.admin = f.role === 'admin'
      } else {
        const role = responsibilities.find((r) => r === f.role)
        check(role && !target.businessRoles.includes(role), '角色已存在')
        target.businessRoles.push(role)
        target.writer = true
      }
    } else {
      target.businessRoles = []
      target.writer = false
    }
  } else if (f.action === 'reset') {
    check(
      f.password && f.password.length >= 8 && !identityPassword(f.password),
      '临时密码不符合要求',
      'PASSWORD_INVALID',
    )
    target.digest = encode(f.password, target.salt)
    target.mustChange = true
  } else {
    check(f.action !== (target.enabled ? 'enable' : 'disable'), '账号状态未变化', 'ACCOUNT_STATE_UNCHANGED')
    target.enabled = f.action === 'enable' || (f.action !== 'disable' && !target.enabled)
  }
  target.seq++
  return '已更新账号与授权'
}
function intake(db: Workspace, a: Person, op: string, f: Fields) {
  if (op === 'startIntake') {
    check(f.statement && f.statement.trim(), '请填写想法')
    const id = uid()
    const now = new Date().toISOString()
    db.notes.unshift({
      createdAt: now,
      updatedAt: now,
      id,
      seq: 1,
      contentRef: f.contentRef ?? uid(),
      decisionRefs: [],
      owner: a.id,
      statement: f.statement,
      name: '',
      department: '',
      state: '个人稿',
      history: [],
    })
    return '已保存个人稿'
  }
  check(op === 'editIntake', '个人稿仅用于记录想法，请在产品管理中新建产品')
  const n = need(db.notes.find((x) => x.id === f.id && x.owner === a.id))
  check(n.state === '个人稿' && f.statement?.trim(), '请填写想法')
  n.seq++
  n.contentRef = f.contentRef ?? uid()
  n.statement = need(f.statement)
  n.updatedAt = new Date().toISOString()
  return '已更新原话'
}
export function productWork(db: Workspace, a: Person, op: string, f: Fields) {
  const p = need(db.products.find((p) => p.id === f.productId && p.ownerRef === a.id))
  p.seq++
  switch (op) {
    case 'support': {
      const release = need(db.releases.find((x) => x.productId === p.id && x.releaseId === f.id))
      const e = need(db.editions.find((x) => x.id === release.draftId))
      check(
        f.basis &&
          !e.pins.some((pin) =>
            db.assets.some(
              (x) =>
                x.id === pin.assetId && x.revisions.some((v) => v.revision === pin.revision && v.blocked),
            ),
          ),
        '需维护依据，停供修订不可恢复',
      )
      release.accepting = !release.accepting
      release.supportEpoch++
      return release.accepting ? '已恢复新采用' : '已停止新采用，项目原绑定保留'
    }
    case 'handover': {
      const owner = need(
        db.people.find(
          (x) => x.id === f.owner && x.id !== a.id && !x.deleted && canOwnProduct(x, db.presetEnabled),
        ),
      )
      check(f.basis, '请填写交接依据')
      db.transfers.unshift([p.name, a.id + ' → ' + owner.id, f.basis].join(' · '))
      transferProduct(db, p, owner.id)
      return '已移交维护责任'
    }
    case 'startCapability':
      check(f.statement)
      db.proposals.push({ seq: 1, productId: p.id, id: uid(), statement: f.statement })
      return '已保存能力草稿'
    case 'editCapability':
    case 'confirmCapability': {
      const c = need(db.proposals.find((x) => x.productId === p.id && x.id === f.id))
      if (op === 'editCapability') {
        check(f.statement)
        c.seq++
        c.statement = f.statement
        return '已更新能力草稿'
      }
      check(
        f.name && !db.definitions.some((d) => d.name === f.name && p.capabilityIds.includes(d.id)),
        '请核对能力名称',
      )
      p.capabilityIds.push(c.id)
      db.definitions.push({ id: c.id, name: f.name, domain: p.name, statement: c.statement })
      db.proposals = db.proposals.filter((x) => x !== c)
      return '已确认能力'
    }
    case 'createEdition': {
      const versionError=checkVersion(f.version??'')
      check(!versionError,versionError)
      check(
        f.version && !db.editions.some((e) => e.productId === p.id && canonicalVersion(e.version)===canonicalVersion(f.version!)),
        '版本已存在',
        'DUPLICATE',
      )
      const parent = f.parent
        ? need(db.releases.find((r) => r.productId === p.id && r.releaseId === f.parent && r.accepting))
        : undefined
      check(parent || (!p.releases.length && !p.drafts.length), '不可重复建立首稿')
      const e = emptyEdition(p.id, f.version)
      if (parent) {
        const base = structuredClone(need(db.editions.find((x) => x.id === parent.draftId)))
        db.memoLinks.push(...db.memoLinks.filter((l) => l.edition === base.id).map((l) => ({ ...l, edition: e.id })))
        Object.assign(e, {
          capabilities: base.capabilities,
          pins: base.pins,
          code: base.code,
          edges: base.edges,
          standards: base.standards,
          parentRelease: parent.releaseId,
        })
      } else e.capabilities = p.capabilityIds.map(scope)
      freezePublic(db, p, a, e)
      db.editions.push(e)
      p.drafts.unshift({ id: e.id, label: e.version, state: 'editing' })
      return '已建立版本工作稿'
    }
    default:
      check(false, '未知操作')
  }
}
export function apply(db: Workspace, a: Person, op: string, f: Fields): string {
  if (settingsOps.includes(op)) return configure(db, a, op, f)
  if (management.includes(op)) return accounts(db, a, op, f)
  if (op === 'saveAgent') return chat(db, a, op, f)
  if (['startIntake', 'editIntake', 'actIntake'].includes(op)) return intake(db, a, op, f)
  check(a.writer, '没有访问权限', 'ACCESS_DENIED')
  if (op === 'maintainProduct') return maintain(db, a, f)
  if (op === 'createProduct' || op === 'editProduct') return saveProduct(db, a, f, op === 'createProduct')
  if (
    [
      'registerAsset',
      'stageFile',
      'editAssetDraft',
      'newAssetDraft',
      'restore',
      'revise',
      'addLocation',
      'lookupExternal',
      'listPublic',
    ].includes(op)
  )
    return editAsset(db, a, op, f)
  if (['partial', 'run', 'cancelFailed'].includes(op)) return advance(db, a, op, f)
  if (['followUp', 'partial', 'cancelFailed', 'ask', 'stop', 'rerun', 'run'].includes(op))
    return chat(db, a, op, f)
  if (
    [
      'importMaterials',
      'supplement',
      'sourcePermission',
      'withdrawImport',
      'resolveIssue',
      'editStandard',
      'confirmStandard',
      'editEdition',
      'pin',
      'dependency',
      'syncCode',
      'submitAssertion',
      'preview',
      'publish',
    ].includes(op)
  )
    return reviewEdition(db, a, op, f)
  if (
    [
      'createTemplate',
      'registerProject',
      'bindTask',
      'recordLoad',
      'grantMcp',
      'endMcp',
      'pause',
      'advise',
      'decideAdvice',
      'remember',
      'forget',
      'submit_confirmed_result',
      'withdraw',
      'verifyExternal',
      'checkRecovery',
      'correctEvidence',
    ].includes(op)
  )
    return projectAction(db, a, op, f)
  if (
    [
      'recordFirst',
      'registerCost',
      'reviewMaturity',
      'assess',
      'permitTrial',
      'recordUsage',
      'publishAsset',
      'updateQualification',
      'qualification',
      'correctUsage',
      'editItem',
      'confirmShare',
      'appendSource',
      'checkInclusion',
      'dispatch',
      'respond',
      'recordChoice',
      'claim',
      'returnCandidate',
      'adopt',
    ].includes(op)
  )
    return operate(db, a, op, f)
  return productWork(db, a, op, f)
}
export function audit(db: Workspace, op: string, key: string, result: string, target?: string) {
  db.log.unshift({ target, key, actor: db.actorId, op, result, when: new Date().toISOString() })
}
// A replayed local command must still be allowed for its target after a handover.
export function replayAllowed(
  db: Workspace,
  a: Person,
  op: string,
  target: string,
  sources?: import('../src/product/daily.ts').ItemRef[],
) {
  if (op === 'maintainProduct') return mayReadReceipt(db, a, target, sources)
  if (['createProduct', 'editProduct', 'listPublic'].includes(op))
    return db.products.some((p) => p.id === target && p.ownerRef === a.id)
  if (op === 'support')
    return db.releases.some(
      (r) => r.releaseId === target && db.products.some((p) => p.id === r.productId && p.ownerRef === a.id),
    )
  return true
}
export function execute(db: Workspace, a: Person, op: string, f: Fields, key: string, seq: number) {
  check((key || sensitive(op)) && op && Object.values(f).every((v) => typeof v === 'string'))
  const target = resource(op, f)
  const fingerprint = sensitive(op)
    ? ''
    : createHash('sha256')
        .update(JSON.stringify([op, seq, Object.entries(f).sort()]))
        .digest('hex')
  const prev = db.results.find((x) => x.actor === a.id && x.key === key && x.op === op && x.target === target)
  if (prev) {
    check(
      settingsOps.includes(op)
        ? a.admin
        : a.writer ||
            ((management.includes(op) || op === 'saveAgent') && a.admin) ||
            ['startIntake', 'editIntake'].includes(op),
      '访问已受限',
      'ACCESS_DENIED',
    )
    check(replayAllowed(db, a, op, target, prev.sources), '产品已移交或来源权限已变化', 'ACCESS_DENIED')
    check(prev.fingerprint === fingerprint, '命令键与原文不符', 'KEY_CONFLICT')
    return prev.outcome
  }
  check(db.seq === seq, '有更新，已保留输入。请载入最新内容后核对再保存。', 'VERSION_CHANGED')
  const copy = structuredClone(db)
  const message = apply(copy, a, op, f)
  const outcome = { message, key }
  if (!sensitive(op))
    copy.results.push({
      key,
      actor: a.id,
      target,
      op,
      fingerprint,
      outcome,
      sources: op === 'maintainProduct' ? receiptSources(copy, f) : undefined,
    })
  audit(copy, op, key, message, settingsOps.includes(op) ? f.id : undefined)
  copy.seq++
  Object.assign(db, copy)
  return outcome
}
