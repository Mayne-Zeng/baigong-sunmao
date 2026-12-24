import { useVersions } from './HistoryView'
import type { Product, Row } from '@/product/model'
import { useRead } from './api'

export const modeNames = { whole: '整套产品统一型', core: '核心能力统一型', interface: '业务与接口统一型' }
export type Summary = Row & {
  publicAssets: string[]
  capabilities: string[]
  pins: { id: string; revision: string }[]
  repositories: { id: string; revision: string }[]
  ready: number
  parent?: string
}
export type ProductSummary = Pick<Product, 'id' | 'name' | 'mode' | 'drafts'> & {
  department?: string
  team?: string
  owner?: string
  releases: Summary[]
  domains: string[]
}
export type ProjectSummary = {
  id: string
  name: string
  task: string
  owner?: string
  bindings: { productId: string; releaseId: string; version: string }[]
  receipts: number
  pending: number
  pendingIds: string[]
  last?: string
}
export type Navigation = {
  contributions: string[]
  drafts: string[]
  returned: string[]
  products: ProductSummary[]
  projects: ProjectSummary[]
  tasks: { id: string; name: string; receipt: string }[]
}
export const currentVersion = (p: ProductSummary) => p.releases.find((r) => r.state === 'current')
export function useDestination() {
  const { selected } = useVersions()
  return (p: ProductSummary) => destination(p, selected.get(p.id))
}
export const destination = (p: ProductSummary, preferred?: string) => {
  const current = p.releases.find((x) => x.id === preferred) ?? currentVersion(p)
  return current
    ? {
        to: '/products/$productId/releases/$releaseId' as const,
        params: { productId: p.id, releaseId: current.id },
      }
    : { to: '/products/$productId' as const, params: { productId: p.id } }
}
export function useNavigation() {
  return useRead<Navigation>('navigation')
}
