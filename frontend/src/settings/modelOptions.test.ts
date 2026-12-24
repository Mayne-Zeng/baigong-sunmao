// @vitest-environment node
import { it, expect } from 'vitest'
import { modelLimits } from '../../mock/modelRegistry'
import { execute, workspace } from '../../mock/work'
import { displayTokens, providerCodeIssue, referenceFor, tokens } from './modelOptions'
import type { Fields } from '@/work/types'

function fixture() {
  const db = workspace()
  const act = (op: string, fields: Fields, actor = 'admin') =>
    execute(db, db.people.find((person) => person.id === actor)!, op, fields, crypto.randomUUID(), db.seq)
  const provider = {
    name: '评测服务',
    providerCode: 'eval-1',
    kind: 'custom',
    endpoint: 'https://models.example.org/v1',
    credentialRef: 'EVAL_1_API_KEY',
  }
  return { db, act, provider }
}
it('模型长度可按整数或 K、M 录入，保存后回显同等数值', () => {
  for (const [value, count] of [
    ['1M', 1048576],
    ['128k', 131072],
    ['4097', 4097],
    ['2 m', 2097152],
  ] as const) {
    expect(tokens(value)).toBe(count)
    expect(tokens(displayTokens(count))).toBe(count)
  }
  for (const value of ['1T', '0', '-1', 'Infinity', '1.25M', '1e5', '1000000000000000000'])
    expect(tokens(value)).toBeUndefined()
  expect(() => modelLimits({ contextWindow: '64K', maxOutput: '1M' })).toThrow('不能超过')
})
it('标识派生环境变量名并阻止冲突或使用保留名称', () => {
  const { db, act, provider } = fixture()
  expect(referenceFor(provider.providerCode)).toBe('EVAL_1_API_KEY')
  for (const code of ['local', 'ABC', '2demo', 'test/one', 'x y']) expect(providerCodeIssue(code)).toBeTruthy()
  act('saveProvider', provider)
  expect(() => act('saveProvider', { ...provider, name: '另一供应商' })).toThrow('Provider ID')
  expect(db.providers).toHaveLength(2)
})
it('首批模型及供应商一起提交，重复或错误映射不得只保存部分', () => {
  const { db, act, provider } = fixture()
  const first = { modelKey: 'model-a', name: '模型甲', reasoning: [{ level: 'low', value: 'fast' }] }
  const second = { modelKey: 'model-b', name: '模型乙' }
  for (const invalid of [
    { ...second, modelKey: first.modelKey },
    { ...second, reasoning: [...first.reasoning, ...first.reasoning] },
    { ...second, reasoning: [{ level: 'high', value: ' ' }] },
  ]) {
    expect(() => act('saveProvider', { ...provider, models: JSON.stringify([first, invalid]) })).toThrow()
    expect(db.providers).toHaveLength(1)
    expect(db.models).toHaveLength(2)
  }
  act('saveProvider', { ...provider, models: JSON.stringify([first, second]) })
  expect(db.models.at(-2)?.reasoning).toEqual(first.reasoning)
  expect(db.models.at(-1)?.providerId).toBe(db.providers.at(-1)?.id)
})
it('仅管理员可移除未使用模型，策略和历史引用保留', () => {
  const { db, act, provider } = fixture()
  expect(() => act('removeModel', { id: db.ai.mainId })).toThrow('策略')
  act('saveProvider', { ...provider, models: JSON.stringify([{ modelKey: 'model', name: '模型' }]) })
  const id = db.models.at(-1)!.id
  expect(() => act('removeModel', { id }, 'member')).toThrow('管理权限')
  act('editModel', {
    id,
    contextWindow: '1M',
    maxOutput: '128K',
    images: 'on',
    tools: 'on',
    reasoning: '[{"level":"high","value":"deep"}]',
  })
  expect(db.models.at(-1)).toMatchObject({
    images: true,
    tools: true,
    maxOutput: 131072,
    reasoning: [{ level: 'high', value: 'deep' }],
  })
  db.archive.push({ model: '模型' } as (typeof db.archive)[number])
  expect(() => act('removeModel', { id })).toThrow('历史')
  db.archive.pop()
  act('removeModel', { id })
  expect(db.models).toHaveLength(2)
})
