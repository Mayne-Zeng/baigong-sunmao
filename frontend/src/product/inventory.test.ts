import { expect, it } from 'vitest'
import { productItems } from './inventory'
import type { AssetInfo } from './model'

it('产品原件按有权身份去重，公共为同一产品的子集，旧数据缺归属不能混入', () => {
  const x: AssetInfo = {
    id: 'one',
    category: 'knowledge',
    name: '同名',
    revision: '2',
    productIds: ['p'],
    shared: true,
    listedIn: ['p'],
  }
  const y = { ...x, id: 'two', listedIn: ['q'] }
  const items = productItems(
    [x, y, x, { ...x, id: 'q', productIds: ['q'] }, { ...x, id: 'unknown', productIds: undefined }],
    'p',
  )
  expect(items.all).toEqual([x, y])
  expect(items.shared).toEqual([x])
  expect(productItems([], 'p')).toEqual({ all: [], shared: [] })
})
