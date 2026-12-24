import { expect, it } from 'vitest'
import { catalog } from '../../mock/catalog'
import { matchesManifest, matchesProduct } from './model'
it('校验所属与一份资产一个修订', () => {
  const { products, releases, editions } = catalog()
  const [p] = products,
    [r] = releases,
    [e] = editions
  expect(matchesProduct(p!, r!, r!)).toBe(true)
  expect(matchesProduct(p!, r!, { ...r!, releaseId: 'r2' })).toBe(false)
  expect(matchesManifest(r!, e!)).toBe(true)
  expect(matchesManifest(r!, { ...e!, pins: [...e!.pins, e!.pins[0]!] })).toBe(false)
  expect(matchesManifest(r!, { ...e!, state: 'editing' })).toBe(false)
})
it('固定修订缺失、重复能力和重复用途不能展示', () => {
  for (const damage of ['revision', 'cap', 'use']) {
    const {
      editions: [e],
      releases: [r],
    } = catalog()
    const p = e!.pins[0]!
    if (damage === 'revision') p.revision = ''
    if (damage === 'cap') e!.capabilities.push(e!.capabilities[0]!)
    if (damage === 'use') p.uses.push(p.uses[0]!)
    expect(matchesManifest(r!, e!)).toBe(false)
  }
})
