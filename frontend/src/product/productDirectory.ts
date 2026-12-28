import type { Directory, Edition } from './model'
import type { ProductSummary } from '@/shared/navigation'

// Earlier local previews returned readable originals without product membership.
// Project only the current product's visible references, never a synthetic original.
export function productDirectory(
  dir: Directory,
  edition: Pick<Edition, 'productId' | 'pins'>,
  summary?: Pick<ProductSummary, 'id' | 'releases'>,
  contributions?: readonly string[],
): Directory {
  if (dir.assets.every((a) => a.productIds !== undefined && a.editable !== undefined)) return dir
  // Older previews expose ownership through the signed-in person's contributions.
  // Do not infer write access from a product role, membership or a shared reference.
  const mine = new Set(contributions)
  const id = edition.productId
  const included = new Set(edition.pins.map((pin) => pin.assetId))
  if (summary?.id === id) {
    for (const release of summary.releases) {
      for (const pin of release.pins) included.add(pin.id)
    }
  }
  return {
    ...dir,
    assets: dir.assets.map((a) => {
      const member = a.productIds === undefined && (included.has(a.id) || a.listedIn?.includes(id))
      const owned = a.editable === undefined && mine.has(a.id)
      if (!member && !owned) return a
      return { ...a, ...(member ? { productIds: [id] } : {}), ...(owned ? { editable: true } : {}) }
    }),
  }
}
