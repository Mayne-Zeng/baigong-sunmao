import catalog from './problemCatalog.json'

const { errors, reserved } = catalog
function definition(code: string, demo = false) {
  if (Object.hasOwn(errors, code)) return errors[code as keyof typeof errors]
  if (demo && Object.hasOwn(reserved, code)) return reserved[code as keyof typeof reserved]
}

export class Failure extends Error {
  readonly action: string
  constructor(
    readonly code: string,
    message: string,
    readonly traceId?: string,
  ) {
    super(message)
    this.action = definition(code, true)?.action ?? 'stop'
  }
}

export function auditResult(result: string) {
  return (
    (Object.hasOwn(errors, result) && errors[result as keyof typeof errors].label) ||
    (/^[A-Z][A-Z_0-9]*$/.test(result) ? '操作未完成' : result)
  )
}

// Field names are local to a specific form. Never trust a remote selector or parse a message.
const targets: Record<string, Record<string, string>> = {
  changePassword: { PASSWORD_REUSED: 'newPassword', PASSWORD_INVALID: 'newPassword' },
  createAccount: { LOGIN_NAME_INVALID: 'id', DISPLAY_NAME_INVALID: 'name', PASSWORD_INVALID: 'password' },
  manageAccount: { PASSWORD_INVALID: 'password' },
  editAccount: { DISPLAY_NAME_INVALID: 'name' },
  workspaceConfig: { WORKSPACE_NAME_INVALID: 'name', ANNOUNCEMENT_TOO_LONG: 'announcement' },
}
export type FieldIssue = { field: string; message: string }
export function fieldIssue(operation: string, failure?: Failure): FieldIssue | undefined {
  if (!failure || failure.action !== 'edit') return
  const field = targets[operation]?.[failure.code]
  if (field) return { field, message: failure.message }
}

export function transportFailure(write: boolean, traceId?: string) {
  return write
    ? new Failure('RESULT_UNKNOWN', '操作结果尚未确认，请核对原操作。', traceId)
    : new Failure('TEMPORARY', '连接中断，请检查网络后重试。', traceId)
}

export function responseFailure(
  status: number,
  body: unknown,
  path: string,
  write: boolean,
  source: 'identity' | 'mock' | 'sample',
): Failure {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const code = typeof raw.code === 'string' ? raw.code : ''
  const trace =
    typeof raw.traceId === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw.traceId)
      ? raw.traceId
      : undefined
  if (path === 'session/login' && status < 500)
    return new Failure('ACCESS_DENIED', '账号或密码无效，或入口已关闭', trace)
  if (status === 401) return new Failure('SESSION_REQUIRED', '会话不可用，请重新登录。', trace)
  // Issuing a replacement session can fail after a successful password change.
  if (path === 'session/password' && status === 403 && code === 'ENTRY_CLOSED')
    return new Failure(code, errors.ENTRY_CLOSED.message, trace)
  if (status === 404 || (status === 403 && code !== 'CSRF_INVALID'))
    return new Failure('NOT_FOUND', '无法访问指定内容，请核对地址或访问权限。', trace)
  const rule = definition(code, source !== 'identity')
  if (source === 'sample' && status === 412 && code === 'VERSION_CHANGED')
    return new Failure(code, '有更新，已保留输入。请载入最新内容后核对再保存。', trace)
  // Only the isolated demo can supply additional, not-yet-integrated scenario messages.
  if (
    source === 'sample' &&
    status < 500 &&
    typeof raw.message === 'string' &&
    !raw.action &&
    code !== 'VERSION_CHANGED' &&
    rule
  )
    return new Failure(code, raw.message, trace)
  if (
    rule &&
    rule.status === status &&
    raw.action === rule.action &&
    trace &&
    typeof raw.message === 'string'
  ) {
    if (code === 'DUPLICATE' && path === 'people')
      return new Failure(code, '登录名已被使用，请换一个。', trace)
    if (code === 'VERSION_CHANGED')
      return new Failure(code, '有更新，已保留输入。请载入最新内容后核对再保存。', trace)
    if (code === 'INVALID_INPUT') return new Failure(code, '输入格式有误，请检查后再提交。', trace)
    return new Failure(code, rule.message, trace)
  }
  if (status >= 500 || status === 408)
    return write ? transportFailure(true, trace) : new Failure('TEMPORARY', '读取失败，请稍后重试。', trace)
  return new Failure('UNRECOGNIZED_RESPONSE', '操作未完成，请核对当前状态。', trace)
}
