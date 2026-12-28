import { useQuery } from '@tanstack/react-query'
import { request, unavailable } from '@/shared/api'
import { matchesProduct, matchesManifest, type Release, type Edition, type Product } from './model'

// A comparison must pass the same ownership and fixed-reference checks as a direct visit.
export function useManifest(
  product: Product | undefined,
  releaseId: string | undefined,
  role: 'manifest' | 'comparison' = 'manifest',
) {
  const productId = product?.id
  return useQuery({
    queryKey: ['workspace', role, productId, releaseId],
    enabled: !!releaseId && !!product?.releases.some((x) => x.id === releaseId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (!product || !productId || !releaseId) return unavailable()
      const r = await request<Release>('releases/' + releaseId, { signal })
      if (!matchesProduct(product, { productId, releaseId }, r)) return unavailable()
      const path = 'releases/' + releaseId + '/manifest'
      const e = product.capabilityOnly
        ? await (await import('./service')).readContent(path, signal)
        : await request<Edition>(path, { signal })
      if (!matchesManifest(r, e)) return unavailable()
      return e
    },
  })
}
