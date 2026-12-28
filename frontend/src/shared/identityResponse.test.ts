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
