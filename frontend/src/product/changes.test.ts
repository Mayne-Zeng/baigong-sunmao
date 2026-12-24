import { expect, it } from 'vitest'
import { catalog } from '../../mock/catalog'
import { changes } from './changes'

const dir = { titles: [], definitions: [], assets: [], summaries: [] }
it('同修订调整引用、条件与适用模块也应标记变化', () => {
  const base = catalog().editions[0]!
  const current = structuredClone(base)
  current.pins[0]!.uses[0]!.conditionRef = 'another'
  current.code[0]!.module = 'new-module'
  current.standards[0]!.conditionRef = 'new-condition'
  const delta = changes(current, base, dir)
  expect(delta[0]?.updated[0]).toContain('关联标准')
  expect(delta[1]?.updated[0]).toContain('适用条件')
  expect(delta[2]?.updated[0]).toContain('引用范围')
  expect(delta[3]?.updated[0]).toContain('适用模块')
})
it('数组排序或重新核证不会误报为定义变化', () => {
  const base = catalog().editions[0]!
  const current = structuredClone(base)
  current.pins.reverse().forEach((pin) => pin.uses.reverse().forEach((u) => (u.assertionIds = ['new-proof'])))
  current.standards.reverse().forEach((s) => s.capabilityIds.reverse())
  for (const item of changes(current, base, dir))
    expect([...item.added, ...item.updated, ...item.removed]).toEqual([])
})
