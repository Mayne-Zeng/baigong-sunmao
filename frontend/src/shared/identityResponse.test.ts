import { it, expect } from 'vitest'
import { matchesAssetReceipt, validIdentityWrite } from './identityResponse'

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

it('文件和清单回执须对应各自的预置步骤，封存查回必须固定修订', () => {
  const id = crypto.randomUUID()
  const base = { id, state: 'saved', traceId: crypto.randomUUID(), seq: 1, digest: '1'.repeat(64) }
  const stage = { ...base, scope: 'collection.stageFile', operationId: 'stageFile', fileRef: id, scan: 'verified', size: 32 }
  expect(validIdentityWrite('files?productId=test', stage, new Uint8Array(32))).toBe(true)
  expect(validIdentityWrite('files?productId=test', stage, new Uint8Array(4))).toBe(false)
  const registered = { ...base, operationId: 'registerAsset', scope: 'collection.registerAsset', revision: '1' }
  const registration = { state: 'committed', traceId: base.traceId, operationId: 'registerAsset', result: registered }
  const original = { operationId: 'registerAsset', scope: registered.scope, key: id }
  expect(validIdentityWrite('commands/lookup', registration, JSON.stringify(original))).toBe(true)
  expect(validIdentityWrite('commands/lookup', registration, JSON.stringify({ ...original, key: crypto.randomUUID() }))).toBe(false)
  const copy = { ...base, operationId: 'addLocation', scope: id, revision: '2' }
  const sent = { revision: '2', digest: base.digest }
  expect(validIdentityWrite('assets/' + id + '/locations', copy, JSON.stringify(sent))).toBe(true)
  expect(matchesAssetReceipt(sent, { ...copy, revision: '1' })).toBe(false)
  expect(matchesAssetReceipt(sent, { ...copy, digest: '2'.repeat(64) })).toBe(false)
  for (const change of [{ fileRef: crypto.randomUUID() }, { scan: 'pending' }, { digest: '' }, { size: 0 }])
    expect(validIdentityWrite('files?productId=test', { ...stage, ...change }, new Uint8Array(32))).toBe(false)
  expect(validIdentityWrite('asset-manifests', stage)).toBe(false)
  const manifest = { ...base, scope: 'collection.prepareManifest', operationId: 'prepareManifest', manifestRef: id }
  expect(validIdentityWrite('asset-manifests', manifest)).toBe(true)
  const result = { ...base, operationId: 'revise', scope: id, revision: '2' }
  const query = JSON.stringify({ scope: id, operationId: 'revise', key: crypto.randomUUID() })
  const receipt = { state: 'committed', traceId: base.traceId, operationId: 'revise', result }
  expect(validIdentityWrite('commands/lookup', receipt, query)).toBe(true)
  for (const change of [{ revision: undefined }, { revision: 'latest' }, { scope: crypto.randomUUID() }]) {
    expect(validIdentityWrite('commands/lookup', { ...receipt, result: { ...result, ...change } }, query)).toBe(false)
  }
})
