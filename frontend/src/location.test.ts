import { describe, expect, it } from 'vitest'
import { validId, validRelease } from './location'

describe('固定套餐定位', () => {
  it('两个标识都要合法，不能把缺省当作最新版本', () => {
    expect(validRelease({ productId: 'A-b_11', releaseId: 'r.3' })).toBe(true)
    expect(validRelease({ productId: '', releaseId: 'r3' })).toBe(false)
    expect(validRelease({ productId: 'P', releaseId: '' })).toBe(false)
    expect(validId('a'.repeat(160))).toBe(true)
  })
  it.each(['.', '-v', 'a b', 'a/b', 'a%2Fb', 'a'.repeat(161)])('拒绝越界标识 %s', id => {
    expect(validId(id)).toBe(false)
  })
})
