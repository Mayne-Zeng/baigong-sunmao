import { presets, providerCodeIssue } from '../src/settings/modelOptions.ts'
import { saveModel, historical, used as assigned } from './modelRegistry.ts'
export { modelLimits } from './modelRegistry.ts'
import { randomUUID } from 'node:crypto'
import { check, need, member, type Workspace } from './work.ts'
import { responsibilities, roles, type Fields, type Person } from '../src/work/types.ts'
import {
  directorySample,
  durations,
  endpointIssue,
  credentialIssue,
  type ModelEntry,
  type Provider,
} from '../src/settings/model.ts'

export const settingsOps = [
  'syncDirectory',
  'editModel',
  'removeModel',
  'editAccount',
  'deleteAccount',
  'setRoles',
  'workspaceConfig',
  'saveProvider',
  'removeProvider',
  'providerStatus',
  'modelStatus',
]

export function initialRegistry(primary: string, backup: string) {
  const providers: Provider[] = [
    {
      id: 'local',
      code: 'local',
      kind: 'local',
      name: '本机模拟',
      endpoint: '',
      credentialRef: '',
      enabled: true,
    },
  ]
  const models: ModelEntry[] = [
    { id: randomUUID(), providerId: 'local', modelKey: 'local-primary', name: primary, enabled: true },
    { id: randomUUID(), providerId: 'local', modelKey: 'local-backup', name: backup, enabled: true },
  ]
  return { providers, models }
}
export function usable(db: Workspace, model: ModelEntry) {
  return model.enabled && db.providers.some((p) => p.id === model.providerId && p.enabled)
}
export function configure(db: Workspace, actor: Person, op: string, f: Fields) {
  check(actor.admin, '需要管理权限', 'ACCESS_DENIED')
  if (op === 'syncDirectory') {
    check(f.confirm === 'on', '请先核对目录样本。')
    let created = 0
    for (const user of directorySample) {
      const found = db.people.find((x) => x.id === user.id)
      if (found) {
        check(found.source === 'ldap', '登录名与个人账号冲突。')
        continue
      }
      db.people.push(
        member({ id: user.id, displayName: user.name, role: 'member', kind: 'personal', writer: false }, '', {
          directory: true,
          mustChange: false,
        }),
      )
      created++
    }
    return created ? '已同步 ' + created + ' 个企业账号' : '企业账号已是最新状态'
  }
  if (op === 'workspaceConfig') {
    check(
      f.name?.trim() && f.name.trim().length <= 24,
      '工作台名称须为 1 至 24 个字符。',
      'WORKSPACE_NAME_INVALID',
    )
    check((f.announcement ?? '').length <= 120, '公告最多 120 个字符。', 'ANNOUNCEMENT_TOO_LONG')
    check(durations.includes(Number(f.sessionMinutes)), '请选择有效的会话时长。', 'SESSION_DURATION_INVALID')
    db.config = {
      name: f.name!.trim(),
      announcement: f.announcement?.trim() ?? '',
      sessionMinutes: Number(f.sessionMinutes),
    }
    return '工作台配置已保存'
  }
  if (op === 'saveProvider') {
    const credentialRef = f.credentialRef?.trim() ?? ''
    check(!credentialRef || !credentialIssue(credentialRef), '凭据只允许填写环境变量名。')
    const name = f.name?.trim()
    const endpoint = f.endpoint?.trim()
    check(name && name.length <= 48 && endpoint && !endpointIssue(endpoint), '请检查供应商名称和服务地址。')
    check(!db.providers.some((p) => p.name === name && p.id !== f.id), '供应商名称已存在，请换一个名称。')
    const address = new URL(endpoint).href.replace(/\/$/, '')
    if (f.id) {
      const provider = need(db.providers.find((p) => p.id === f.id && p.id !== 'local'))
      check(
        address === provider.endpoint ||
          !db.models.some((m) => m.providerId === provider.id && assigned(db, m)),
        '该供应商有正在使用的模型，切换后才能修改地址。',
      )
      Object.assign(provider, { name, endpoint: address, credentialRef })
      return '供应商信息已更新'
    }
    const code = f.providerCode?.trim()
    check(code && !providerCodeIssue(code), '请填写有效的 Provider ID。')
    check(!db.providers.some((p) => p.code === code), 'Provider ID 已被使用，请更换。')
    const kind = f.kind === 'custom' ? 'custom' : need(presets.find((p) => p.key === f.kind)).key
    const id = randomUUID()
    const rows: unknown = JSON.parse(f.models ?? '[]')
    check(Array.isArray(rows), '请检查模型列表。')
    db.providers.push({ id, code, kind, name, endpoint: address, credentialRef, enabled: true })
    // execute() applies this batch on its working copy. Never publish a partial registry.
    for (const row of rows) saveModel(db, id, need(row))
    return rows.length ? '已添加供应商和 ' + rows.length + ' 个模型' : '已添加供应商'
  }
  if (op === 'removeProvider' || op === 'providerStatus') {
    const provider = need(db.providers.find((p) => p.id === f.id && p.id !== 'local'))
    const models = db.models.filter((m) => m.providerId === provider.id)
    if (op === 'removeProvider') {
      check(!models.length, '供应商已有模型记录，可停用并保留历史。')
      db.providers = db.providers.filter((p) => p !== provider)
      return '已移除供应商'
    }
    check(
      !provider.enabled || !models.some((m) => assigned(db, m)),
      '该供应商有正在使用的模型，请先切换模型。',
    )
    provider.enabled = !provider.enabled
    return provider.enabled ? '已启用供应商' : '已停用供应商'
  }
  if (op === 'editModel') {
    const model = need(db.models.find((m) => m.id === f.id))
    saveModel(
      db,
      model.providerId,
      { ...f, name: f.name ?? model.name, modelKey: f.modelKey ?? model.modelKey },
      model,
    )
    return '模型参数已更新'
  }
  if (op === 'removeModel') {
    const model = need(db.models.find((m) => m.id === f.id))
    check(!assigned(db, model), '模型仍被策略引用，请先修改策略。')
    check(!historical(db, model), '模型已有使用记录，请停用并保留历史。')
    db.models = db.models.filter((m) => m.id !== model.id)
    return '模型已移除'
  }
  if (op === 'modelStatus') {
    const model = need(db.models.find((m) => m.id === f.id))
    check(!assigned(db, model), '请先在模型配置中改用其他模型。')
    check(
      db.providers.some((p) => p.id === model.providerId && p.enabled),
      '请先启用供应商。',
    )
    model.enabled = !model.enabled
    return model.enabled ? '已启用模型' : '已停用模型'
  }
  const target = need(db.people.find((p) => p.id === f.id && !p.deleted))
  check(
    target.source === 'personal' || op === 'setRoles',
    '企业账号由目录维护，不能在工作台修改。',
    'ACCESS_DENIED',
  )
  check(target.seq === Number(f.accountSeq), '账号资料已有更新，请重新打开后核对。', 'VERSION_CHANGED')
  if (op === 'editAccount') {
    check(
      f.name?.trim() && f.name.trim().length <= 48,
      '显示名称须为 1 至 48 个字符。',
      'DISPLAY_NAME_INVALID',
    )
    target.displayName = f.name!.trim()
    target.seq++
    return '账号资料已更新'
  }
  check(target.id !== actor.id && !!f.basis?.trim(), '不能修改本人权限，请核对操作依据。')
  check(
    db.people.find((p) => p.id === actor.id)?.principal !== target.principal,
    '不能更改同一人员的权限。',
    'ACCESS_DENIED',
  )
  if (op === 'setRoles') {
    check(f.system === 'admin' || f.system === 'member', '账号或角色不可用。')
    check(
      (target.source === 'personal' && target.kind === 'personal') || f.system === 'member',
      '企业目录和预置账号不能设为管理员。',
      'ACCESS_DENIED',
    )
    check(
      responsibilities.every((k) => f[k] === 'true' || f[k] === 'false'),
      '请完整选择业务角色。',
    )
    const selected = responsibilities.filter((k) => f[k] === 'true')
    check(
      target.enabled ||
        ((target.admin || f.system === 'member') &&
          selected.every((role) => target.businessRoles.includes(role))),
      '停用账号仅可收回角色。',
      'ACCESS_DENIED',
    )
    check(
      target.role !== f.system ||
        responsibilities.some((role) => selected.includes(role) !== target.businessRoles.includes(role)),
      '角色未变化',
      'ROLE_UNCHANGED',
    )
    if ((target.admin && f.system !== 'admin') || target.businessRoles.some((k) => !selected.includes(k)))
      check(f.confirmed === 'yes', '请确认收回权限。', 'ROLE_CONFIRMATION_REQUIRED')
    target.role = f.system
    target.admin = f.system === 'admin'
    target.businessRoles = selected
    target.writer = target.sampleParticipant || selected.length > 0
    target.seq++
    return '角色已更新'
  }
  if (op === 'deleteAccount') {
    check(!Object.hasOwn(roles, target.id), '内置账号不能删除。')
    check(f.confirm === 'on', '请确认删除账号。', 'ACCOUNT_REMOVAL_BLOCKED')
    check(
      !db.products.some((p) => p.ownerRef === target.id) &&
        !db.projects.list.some((p) => p.owner === target.id) &&
        !db.assets.some((a) => a.owner === target.id),
      '该账号仍有维护责任，请先完成移交。',
    )
    target.deleted = { at: new Date().toISOString(), by: actor.id, reason: f.basis! }
    target.enabled = false
    target.admin = target.writer = false
    target.businessRoles = []
    target.seq++
    return '账号已删除，历史记录已保留'
  }
  throw new Error('当前设置操作不可用。')
}
