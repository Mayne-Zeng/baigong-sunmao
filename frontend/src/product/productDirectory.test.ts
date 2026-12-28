import { expect, it } from 'vitest'
import type { Directory, AssetInfo } from './model'
import { productDirectory } from './productDirectory'

it('旧目录仅按同产品可见引用补足原件，保留最新修订、显式范围和原始缓存', () => {
  function asset(id: string, fields: Partial<AssetInfo> = {}): AssetInfo {
    return { id, name: id, category: 'skill', revision: '2', shared: false, ...fields }
  }
  const dir: Directory = {
    definitions: [],
    titles: [],
    summaries: [],
    assets: [
      asset('visible'),
      asset('previous'),
      asset('common', { listedIn: ['p'] }),
      asset('another', { listedIn: ['q'] }),
      asset('empty', { productIds: [] }),
      asset('scoped', { productIds: ['q'] }),
      asset('unrelated'),
    ],
  }
  const edition = {
    productId: 'p',
    pins: ['visible', 'empty', 'scoped', 'unreadable'].map((assetId) => ({
      assetId,
      revision: '1',
      uses: [],
    })),
  }
  const releases = [
    {
      id: 'r',
      label: 'V1',
      state: 'current',
      publicAssets: [],
      capabilities: [],
      repositories: [],
      ready: 1,
      pins: ['previous', 'visible'].map((id) => ({ id, revision: '1' })),
    },
  ]
  const assets = (id: string) =>
    productDirectory(dir, edition, { id, releases }).assets.filter((a) => a.productIds?.includes('p'))
  expect(assets('p').map((a) => a.id)).toEqual(['visible', 'previous', 'common'])
  expect(assets('q').map((a) => a.id)).toEqual(['visible', 'common'])
  expect(assets('p')[0]?.revision).toBe('2')
  expect(dir.assets[0]?.productIds).toBeUndefined()
})

it('旧目录只按本人归属补编辑入口，显式拒绝、本人记录缺失和其他账号不补', () => {
  const dir: Directory = {
    titles: [],
    definitions: [],
    summaries: [],
    assets: ['owned', 'locked', 'other'].map((id) => ({
      id,
      name: id,
      revision: '1',
      category: 'knowledge',
      shared: false,
      productIds: ['p'],
      ...(id === 'locked' ? { editable: false } : {}),
    })),
  }
  const edition = { productId: 'p', pins: [] }
  expect(
    productDirectory(dir, edition, undefined, ['owned', 'locked']).assets.map((a) => a.editable),
  ).toEqual([true, false, undefined])
  expect(productDirectory(dir, edition).assets.map((a) => a.editable)).toEqual([undefined, false, undefined])
  expect(dir.assets[0]?.editable).toBeUndefined()
})
