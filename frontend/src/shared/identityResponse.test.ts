import { it, expect } from 'vitest'
import { validIdentityWrite } from './identityResponse'

it('成功状态也必须匹配当前账号及原操作，不能凭空对象或另一次回执报告成功', () => {
  const id = crypto.randomUUID(),
    traceId = crypto.randomUUID()
  const result = { id, traceId, state: 'active', seq: 2 }
  const path = 'people/' + id + '/roles'
  expect(validIdentityWrite(path, result)).toBe(true)
  for (const raw of [
    {},
    null,
    { code: 'TEMPORARY' },
    { ...result, id: crypto.randomUUID() },
    { ...result, seq: 0 },
  ])
    expect(validIdentityWrite(path, raw)).toBe(false)
  const request = JSON.stringify({ operationId: 'grantRole', scope: id, key: 'test' })
  const committed = { operationId: 'grantRole', state: 'committed', traceId, result }
  expect(validIdentityWrite('commands/lookup', committed, request)).toBe(true)
  for (const raw of [
    { ...committed, result: undefined },
    { ...committed, traceId: undefined },
    { ...committed, traceId: crypto.randomUUID() },
    { ...committed, operationId: 'setPolicy', state: 'rejected' },
  ])
    expect(validIdentityWrite('commands/lookup', raw, request)).toBe(false)
  expect(validIdentityWrite('login-policy', {})).toBe(false)
  expect(validIdentityWrite('login-policy', { presetEnabled: false, seq: 2 })).toBe(true)
  expect(validIdentityWrite('session/password', { state: 'anonymous', csrfToken: 'test' })).toBe(false)
})

it('产品回执只接受原动作、范围、目标和追踪号一致的结果', () => {
  const scope = crypto.randomUUID()
  const traceId = crypto.randomUUID()
  const operationId = 'maintainProduct'
  const query = JSON.stringify({ operationId, scope, key: crypto.randomUUID() })
  const result = { id: scope, state: 'saved', operationId, scope, seq: 2, traceId }
  const receipt = { operationId, state: 'committed', result, traceId }
  const path = 'editions/' + scope + '/capabilities'
  expect(validIdentityWrite(path, result)).toBe(true)
  expect(validIdentityWrite('commands/lookup', receipt, query)).toBe(true)
  for (const field of ['scope', 'operationId', 'id', 'state', 'seq', 'traceId']) {
    const invalid = { ...result, [field]: 'unexpected' }
    expect(validIdentityWrite(path, invalid)).toBe(false)
    expect(validIdentityWrite('commands/lookup', { ...receipt, result: invalid }, query)).toBe(false)
  }
})
