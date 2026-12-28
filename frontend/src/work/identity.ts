import { Failure, request } from '@/shared/api'
import type { AccountAction, AccountCreate, PolicyChange, Restriction, Role } from '@/shared/wire'
import type { Fields, Work } from './types'

// Only authorized, version-bound decisions issued by the server can be used as references.
export async function identityWrite(op: string, f: Fields, w: Work, headers: Record<string, string>) {
  const person = w.people.find((p) => p.id === f.id)
  const path = 'people/' + encodeURIComponent(f.id ?? '')
  const scope = 'workspace'
  const write = (
    path: string,
    body: object,
    message: string,
    scope = 'collection.' + op,
    version?: number,
    operationId = op,
  ) => ({ path, body, message, scope, version, operationId })
  const decision = async (purpose: string, target: string, seq: number, reason = f.basis) =>
    (
      await request<{ ref: string }>('identity/decisions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ target, seq, purpose, reason, scope }),
      })
    ).ref
  if (op === 'createAccount') {
    return write(
      'people',
      {
        loginName: f.id!,
        displayName: f.name!,
        kind: f.kind === 'preset' ? 'preset' : 'personal',
        ownerRef: f.owner!,
        initialPassword: f.password!,
      } satisfies AccountCreate,
      '已创建，首次登录须改密',
    )
  }
  if (op === 'setPolicy') {
    const presetEnabled = f.enabled === 'true'
    const decisionRef = await decision(
      presetEnabled ? 'open' : 'close',
      'policy',
      w.policyVersion,
      presetEnabled ? '开启预置入口' : '关闭预置入口',
    )
    return write(
      'login-policy',
      { presetEnabled, decisionRef } satisfies PolicyChange,
      '已更新预置入口',
      'collection.setPolicy',
      w.policyVersion,
    )
  }
  if (op === 'workspaceConfig') {
    return write(
      'identity/workspace',
      {
        name: f.name,
        announcement: f.announcement ?? '',
        sessionMinutes: Number(f.sessionMinutes),
      },
      '工作台配置已更新',
      'workspace',
      w.seq,
    )
  }
  if (!person || person.seq !== Number(f.accountSeq))
    throw new Failure('VERSION_CHANGED', '账号已有更新，请重新打开后核对。')
  const { id, seq } = person
  if (op === 'editAccount') return write(path + '/edit', { displayName: f.name }, '账号已更新', id, seq)
  if (op === 'deleteAccount') {
    const approvalRef = await decision('remove', id, seq)
    return write(path + '/remove', { approvalRef, confirmed: f.confirm === 'on' }, '账号已注销', id, seq)
  }
  if (op === 'manageAccount') {
    const action = f.action === 'reset' ? 'reset' : person.enabled ? 'disable' : 'enable'
    const approvalRef = await decision(action, id, seq)
    const body: AccountAction =
      action === 'reset'
        ? { action, approvalRef, ownerRef: person.ownerRef!, initialPassword: f.password! }
        : { action, approvalRef }
    return write(path + '/actions', body, '已更新账号', id, seq)
  }
  if (op === 'restrict' || (op === 'setReviewer' && person.reviewerBasis)) {
    if (f.confirmed !== 'yes') throw new Failure('INVALID_INPUT', '请先确认收回的权限。')
    const basisId = op === 'restrict' ? person.writerBasis! : person.reviewerBasis!
    const reasonRef = await decision('revoke-' + basisId, id, seq)
    return write(
      'restrictions',
      { basisId, reasonRef, confirmed: true } satisfies Restriction,
      '职责已收回',
      'collection.restrict',
      undefined,
      'restrict',
    )
  }
  if (op === 'grantRole' || op === 'setReviewer') {
    const roleKey = op === 'setReviewer' ? 'reviewer' : f.role || 'writer'
    const basisId = await decision(roleKey, id, seq)
    return write(
      path + '/roles',
      { roleKey, scopeRef: scope, basisId } satisfies Role,
      '已更新职责',
      id,
      seq,
      'grantRole',
    )
  }
  throw new Failure('NOT_FOUND', '当前服务暂未开放该操作。')
}
