import { useRead } from '@/shared/api'
import type { AssetInfo, Directory } from './model'

// Both surfaces count the same authorized originals. Public is a subset of this
// product's catalogue, independent of the currently selected edition.
export function productItems(assets: AssetInfo[], productId: string) {
  const items = new Map<string, AssetInfo>()
  for (const asset of assets) {
    if (asset.productIds?.includes(productId)) items.set(asset.id, asset)
  }
  const all = [...items.values()]
  const shared = all.filter((asset) => asset.listedIn?.includes(productId))
  return { all, shared }
}

export function useInventory(productId: string) {
  const { data, error, refetch, isFetching } = useRead<Directory>('directory/' + productId)
  return {
    ...productItems(!error && data ? data.assets : [], productId),
    previous: !!data,
    ready: !!data && !error,
    partial: !!data?.unavailable,
    error,
    loading: isFetching,
    retry: () => void refetch(),
  }
}
