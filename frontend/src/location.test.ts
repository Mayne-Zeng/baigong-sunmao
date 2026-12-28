import { describe, expect, it } from 'vitest'
import { validId, validRelease, versionTarget } from './location'

describe('固定套餐定位', () => {
  it('两个标识都要合法，不能把缺省当作最新版本', () => {
    expect(validRelease({ productId: 'A-b_11', releaseId: 'r.3' })).toBe(true)
    expect(validRelease({ productId: '', releaseId: 'r3' })).toBe(false)
    expect(validRelease({ productId: 'P', releaseId: '' })).toBe(false)
    expect(validId('a'.repeat(160))).toBe(true)
  })
  it.each(['.', '-v', 'a b', 'a/b', 'a%2Fb', 'a'.repeat(161)])('拒绝越界标识 %s', (id) => {
    expect(validId(id)).toBe(false)
  })
})

describe('版本链接', () => {
  const origin = 'https://work.test'
  const release = '/products/p-1/releases/r2'
  it('已发布和工作稿分别走既有路由', () => {
    expect(versionTarget(origin + release, origin)).toEqual({
      to: '/products/$productId/releases/$releaseId',
      params: { productId: 'p-1', releaseId: 'r2' },
    })
    expect(versionTarget('/editions/d-1', origin)).toEqual({
      to: '/editions/$draftId',
      params: { draftId: 'd-1' },
    })
  })
  it.each([
    origin + '.example' + release,
    '//work.test' + release,
    release + '?p=2',
    release + '#other',
    release + '/more',
    release + '%2Fother',
    '/editions/..',
    '/products/p-1',
  ])('拒绝非完整本站版本地址 %s', (value) => {
    expect(versionTarget(value, origin)).toBeUndefined()
  })
})
