import { useVersions } from './HistoryView'
import type { Product, Row } from '@/product/model'
import { useRead } from './api'

export const modeNames = { whole: '整套产品统一型', core: '核心能力统一型', interface: '业务与接口统一型' }
export type ProductIdentity = {
  name: string
  mode: Product['mode']
  owner?: string
  department?: string
  team?: string
  scope?: string
  lead?: string
}
export type Summary = Row & {
  dependencyChanged?: boolean
  info?: ProductIdentity
  publicAssets: string[]
  capabilities: string[]
  pins: { id: string; revision: string }[]
  repositories: { id: string; revision: string }[]
  ready: number
  parent?: string
}
export type ProductSummary = Pick<Product, 'id' | 'name' | 'mode' | 'drafts' | 'ownerRef' | 'membership' | 'canManage' | 'assetsEnabled'> & {
  scope?: string
  canEdit?: boolean
  lead?: string
  seq?: number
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
  bindings: { productId: string; releaseId: string; version: string; receipts?: number }[]
  receipts: number
  pending: number
  pendingIds: string[]
  feedback?: { id: string; productId?: string; asset: string; action: string; receipt: string }[]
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
// A project can receive more than one product. Its inbox is not the inbox for each product.
export function projectsForRelease(
  projects: ProjectSummary[] | undefined,
  productId: string,
  releaseId?: string,
) {
  return projects?.flatMap((project) => {
    const bound = project.bindings.find((b) => b.productId === productId && b.releaseId === releaseId)
    if (!bound) return []
    if (project.bindings.length === 1) return [project]
    const feedback = project.feedback?.filter((row) => row.productId === productId) ?? []
    return [
      {
        ...project,
        feedback,
        receipts: bound.receipts ?? 0,
        pending: feedback.length,
        pendingIds: feedback.map((row) => row.id),
      },
    ]
  })
}
export function useDestination() {
  const { selected } = useVersions()
  return (p: ProductSummary) => destination(p, selected.get(p.id))
}
export const destination = (p: ProductSummary, preferred?: string) => {
  const current = p.releases.find((x) => x.id === preferred) ?? currentVersion(p)
  const draft = p.drafts[0]
  // A product is opened at a version: its release, or the working draft while nothing is published.
  if (current)
    return {
      to: '/products/$productId/releases/$releaseId' as const,
      params: { productId: p.id, releaseId: current.id },
    }
  if (draft) return { to: '/editions/$draftId' as const, params: { draftId: draft.id } }
  return { to: '/products/$productId' as const, params: { productId: p.id } }
}
export function useNavigation() {
  return useRead<Navigation>('navigation')
}
