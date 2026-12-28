import { afterEach, expect, it, vi } from 'vitest'
import { request } from './api'
import { auditResult, fieldIssue, responseFailure } from './problems'

afterEach(() => vi.unstubAllGlobals())

it('改密只按已登记的原因定位，旧的输入错误不推断为口令复用', () => {
  const traceId = crypto.randomUUID()
  const body = { code: 'PASSWORD_REUSED', action: 'edit', message: 'raw diagnostic', traceId }
  const failure = responseFailure(422, body, 'session/password', true, 'identity')
  expect(failure).toMatchObject({ code: 'PASSWORD_REUSED', action: 'edit', traceId })
  expect(fieldIssue('changePassword', failure)).toEqual({
    field: 'newPassword',
    message: '新密码不能与当前密码相同，请换一个。',
  })
  expect(fieldIssue('createAccount', failure)).toBeUndefined()
  const old = responseFailure(400, { ...body, code: 'INVALID_INPUT' }, 'session/password', true, 'identity')
  expect(fieldIssue('changePassword', old)).toBeUndefined()
  expect(old.message).not.toMatch(/当前密码|raw diagnostic/)
  expect(auditResult(failure.code)).toBe('新旧密码相同')
  expect(auditResult('UNKNOWN_FUTURE_CODE')).toBe('操作未完成')
  expect(auditResult('成功')).toBe('成功')
})

it('登录与对象拒绝不泄漏细节，未知动作不执行', () => {
  const body = { code: 'ENTRY_CLOSED', action: 'login', message: 'raw diagnostic' }
  expect(responseFailure(403, body, 'session/login', true, 'identity').message).toBe(
    '账号或密码无效，或入口已关闭',
  )
  const missing = responseFailure(404, {}, 'people/x', false, 'identity')
  expect(responseFailure(403, { code: 'ACCESS_DENIED' }, 'people/x', false, 'identity').message).toBe(
    missing.message,
  )
  const other = responseFailure(
    422,
    { ...body, action: 'open', code: 'PASSWORD_REUSED' },
    'session/password',
    true,
    'identity',
  )
  expect(other.action).toBe('stop')
  expect(other.message).not.toContain('raw diagnostic')
})

it('未知服务故障与坏响应保留写入不确定性，读取故障只提示稍后重试', async () => {
  for (const raw of [
    JSON.stringify({ code: 'OTHER', message: 'raw diagnostic' }),
    '<html>not JSON',
    'null',
  ]) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(raw, { status: 500 })),
    )
    await expect(request('test', { method: 'POST' })).rejects.toMatchObject({
      code: 'RESULT_UNKNOWN',
      action: 'lookup',
    })
    await expect(request('test')).rejects.toMatchObject({ code: 'TEMPORARY', action: 'wait' })
  }
})

it('改密签发失败保留关闭入口语义，其他接口继续隐藏无权对象', () => {
  const body = {
    code: 'ENTRY_CLOSED',
    action: 'login',
    message: '不可展示的内部信息',
    traceId: crypto.randomUUID(),
  }
  expect(responseFailure(403, body, 'session/password', true, 'identity')).toMatchObject({
    code: 'ENTRY_CLOSED',
    action: 'login',
  })
  expect(responseFailure(403, body, 'people/other', false, 'identity').code).toBe('NOT_FOUND')
})

it('回执查询遇到陌生错误或限流，不能判定原命令已经被拒绝', () => {
  for (const status of [400, 408, 429]) {
    const failure = responseFailure(
      status,
      { code: 'REJECTED', message: 'unknown' },
      'commands/lookup',
      true,
      'identity',
    )
    expect(failure.code).not.toBe('REJECTED')
    expect(failure.action).toBe(status === 408 ? 'lookup' : 'stop')
  }
})

it('旧版演示入口继续识别版本更新，使用安全提示', () => {
  const failure = responseFailure(
    412,
    { code: 'VERSION_CHANGED', message: 'raw diagnostic' },
    'actions/test',
    true,
    'sample',
  )
  expect(failure.action).toBe('compare')
  expect(failure.message).toMatch(/有更新/)
})
