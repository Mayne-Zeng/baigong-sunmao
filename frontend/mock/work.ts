import { initialRegistry, settingsOps, configure } from './settings.ts'
import { canOwnProduct, roles } from '../src/work/types.ts'
import { advance } from './conversation.ts'
import type { Reference } from './references.ts'
import { operations, operate } from './operations.ts'
import { projects, projectAction } from './projects.ts'
import { reviewEdition } from './edition.ts'
import type { Review } from '../src/studio/model.ts'
import { sensitive, resource } from '../src/work/types.ts'
import { editAsset, assistant, chat } from './studio.ts'
import type { Job } from '../src/studio/model.ts'
import { createHash, randomUUID as uid, scryptSync } from 'node:crypto'
import type { Fields, Log, Note, Person, Role, Session, Work, Outcome } from '../src/work/types.ts'
import { catalog, createProduct, emptyEdition, scope } from './catalog.ts'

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
type Membership = Pick<Person, 'id' | 'displayName' | 'kind' | 'writer' | 'role'>
export function member(
  { id, displayName, kind, writer, role }: Membership,
  password: string,
  options: { mustChange?: boolean; approver?: boolean; directory?: boolean } = {},
) {
  const salt = uid()
  return {
    id,
    source: (options.directory ? 'ldap' : 'personal') as Person['source'],
    displayName,
    kind,
    role,
    writer,
    admin: role === 'admin',
    approver: options.approver ?? false,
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
  function seed(role: Role, displayName: string, writer: boolean, approver = false) {
    return member({ id: role, displayName, role, kind: 'personal', writer }, passwords?.[role] ?? uid(), {
      mustChange: false,
      approver,
    })
  }
  return [
    seed('product', '产品负责人', true),
    // Only this demo person has the additional independent review assignment.
    seed('project', '项目负责人', true, true),
    seed('member', '普通成员', true),
    seed('admin', '工作台管理员', false),
  ]
}
export function workspace(passwords?: InitialPasswords) {
  const defaults = assistant()
  const registry = initialRegistry(defaults.primary, defaults.backup)
  return {
    ...catalog(),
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
    log: [] as Log[],
    proposals: [] as Work['proposals'],
    results: [] as {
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
  approver,
  id,
  displayName,
  enabled,
  mustChange,
  kind,
  admin,
  writer,
}: Person) {
  return { source, role, seq, approver, id, displayName, enabled, mustChange, kind, admin, writer }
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
    check(
      action === 'password' &&
        a.source === 'personal' &&
        f.newPassword &&
        f.newPassword.length >= 8 &&
        encode(f.newPassword, a.salt) !== a.digest,
      '请使用至少 8 位且不同的新密码',
    )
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
      .map(profile),
    transfers: a.writer ? db.transfers : [],
    notes: db.notes.filter(
      (n) =>
        n.owner === a.id || (a.approver && a.writer && n.state === '待准入' && independent(db, a.id, n.owner)),
    ),
    log: db.log.filter((l) => l.actor === a.id || a.admin),
    proposals: a.writer
      ? db.proposals.filter(
          (x) => !x.source || db.products.some((p) => p.id === x.productId && p.ownerRef === a.id),
        )
      : [],
  }
}
export const management = ['createAccount', 'manageAccount', 'setPolicy', 'grantRole', 'restrict']
function accounts(db: Workspace, a: Person, op: string, f: Fields) {
  check(a.admin, '需要管理权限', 'ACCESS_DENIED')
  if (op === 'setPolicy') {
    db.policyVersion++
    db.presetEnabled = f.presetEnabled === undefined ? !db.presetEnabled : f.presetEnabled === 'true'
    return '已更新预置入口'
  }
  const target = db.people.find((x) => x.id === f.id)
  if (op === 'createAccount') {
    check(
      !target &&
        f.id &&
        !f.id.toLowerCase().startsWith('ldap-') &&
        /^[A-Za-z][A-Za-z0-9_-]{1,32}$/.test(f.id) &&
        f.name &&
        f.password &&
        f.password.length >= 8,
      '账号重复或输入不符合要求',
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
  if (target.source === 'ldap')
    check(
      op === 'restrict' || (op === 'grantRole' && f.role === 'writer'),
      '企业账号由目录维护，仅可调整本地协作授权。',
      'ACCESS_DENIED',
    )
  if (op === 'grantRole' && f.role && f.role !== 'writer') {
    check(
      target.enabled && Object.hasOwn(roles, f.role) && !Object.hasOwn(roles, target.id),
      '仅可调整已启用的非内置账号角色。',
    )
    target.role = f.role as Role
    target.admin = target.role === 'admin'
  } else if (op === 'grantRole' || op === 'restrict') {
    check(target.enabled, '请先启用账号。')
    target.writer = op === 'grantRole'
    if (!target.writer) target.approver = false
  } else if (f.action === 'reset') {
    check(f.password && f.password.length >= 8, '请填写至少 8 位临时密码')
    target.digest = encode(f.password, target.salt)
    target.mustChange = true
  } else target.enabled = f.action === 'enable' || (f.action !== 'disable' && !target.enabled)
  target.seq++
  return '已更新账号与授权'
}
function intake(db: Workspace, a: Person, op: string, f: Fields) {
  if (op === 'startIntake') {
    check(f.statement, '请填写想法')
    const id = uid()
    db.notes.unshift({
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
  const decision = op === 'actIntake' && ['return', 'admit'].includes(f.action ?? '')
  const n = need(
    db.notes.find(
      (x) => x.id === f.id && (decision ? a.approver && independent(db, a.id, x.owner) : x.owner === a.id),
    ),
  )
  n.seq++
  if (op === 'editIntake') {
    n.contentRef = f.contentRef ?? uid()
    check(['个人稿', '已认领', '已退回'].includes(n.state) && f.statement)
    n.statement = f.statement
    return '已更新原话'
  }
  check(a.writer && op === 'actIntake', '没有认领权限', 'ACCESS_DENIED')
  switch (f.action) {
    case 'claim':
      check(n.state === '个人稿' && f.department)
      n.department = f.department
      n.state = '已认领'
      break
    case 'submit':
      check(['已认领', '已退回'].includes(n.state) && f.name && f.basis, '请填写产品名和重叠核对依据')
      check(!db.products.some((p) => p.name === f.name), '已有同名产品，请核实后转投', 'OVERLAP')
      check(f.mode === 'whole' || f.mode === 'core' || f.mode === 'interface', '请指定分型')
      n.mode = f.mode
      n.name = f.name
      n.state = '待准入'
      break
    case 'return':
      check(n.state === '待准入' && f.basis)
      n.state = '已退回'
      break
    case 'redirect':
      check(['已认领', '已退回'].includes(n.state) && f.basis && db.products.some((p) => p.id === f.productId))
      n.productId = f.productId
      n.state = '已转投'
      break
    case 'admit': {
      check(n.state === '待准入' && f.basis && !db.products.some((p) => p.name === n.name))
      check(
        db.people.some((x) => x.id === n.owner && !x.deleted && canOwnProduct(x, db.presetEnabled)),
        '拟任负责人暂时无法维护产品，请核实账号及协作权限或退回申请。',
      )
      const p = createProduct(uid(), n.name, n.owner)
      p.mode = need(n.mode)
      db.products.push(p)
      db.summaries.push({ id: p.id, scope: n.statement })
      n.productId = p.id
      n.state = '已准入'
      break
    }
    default:
      check(false)
  }
  n.decisionRefs.push(uid())
  n.history.push([n.state, n.department, f.basis].filter(Boolean).join(' · '))
  return n.state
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
              (x) => x.id === pin.assetId && x.revisions.some((v) => v.revision === pin.revision && v.blocked),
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
      p.ownerRef = owner.id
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
      check(
        f.version && !db.editions.some((e) => e.productId === p.id && e.version === f.version),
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
        Object.assign(e, {
          capabilities: base.capabilities,
          pins: base.pins,
          code: base.code,
          standards: base.standards,
          parentRelease: parent.releaseId,
        })
      } else e.capabilities = p.capabilityIds.map(scope)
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
      'assignReview',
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
    check(prev.fingerprint === fingerprint, '命令键与原文不符', 'KEY_CONFLICT')
    return prev.outcome
  }
  check(db.seq === seq, '有更新，已保留输入。请载入最新内容后核对再保存。', 'VERSION_CHANGED')
  const copy = structuredClone(db)
  const message = apply(copy, a, op, f)
  const outcome = { message, key }
  if (!sensitive(op)) copy.results.push({ key, actor: a.id, target, op, fingerprint, outcome })
  audit(copy, op, key, message, settingsOps.includes(op) ? f.id : undefined)
  copy.seq++
  Object.assign(db, copy)
  return outcome
}
