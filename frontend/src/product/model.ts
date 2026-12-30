import { validId } from '../location.ts'
import type { ReleaseLocation } from '@/location'

export {versionPattern,versionHint} from '../shared/version.ts'
export const kinds = {
  knowledge: '知识',
  model: '模型',
  spec: '规格',
  rule: '规则',
  skill: '技能',
  test: '测试用例',
  agent: '智能体',
  tool: '工具',
}
export type Kind = keyof typeof kinds
export const categories = Object.keys(kinds) as Kind[]
export const topics = [
  '功能与场景',
  '知识与本体',
  '核心模型、接口与数据',
  '工程化资产',
  '质量与验收',
  '版本与交付',
]
export type Row = { accepting?: boolean; id: string; label: string; state: string; revision?: string; seq?: number }
export type Product = {
  assetsEnabled?: boolean
  capabilityOnly?: boolean
  canEdit?: boolean
  canManage?: boolean
  membership?: 'member' | 'editor' | 'none'
  id: string
  name: string
  seq: number
  mode: 'whole' | 'core' | 'interface'
  ownerRef?: string
  capabilityIds: string[]
  releases: Row[]
  drafts: Row[]
}
export type Release = ReleaseLocation & {
  version: string
  draftId: string
  manifestRef: string
  supportEpoch: number
  accepting: boolean
}
export type Check = { category: Kind } & (
  | { kind: 'required'; evidenceRefs: string[] }
  | { kind: 'pending' }
  | { kind: 'na'; scopeRef: string; reason: string; reviewRef: string }
)
export type Use = {
  useId: string
  capabilityId: string
  purpose: string
  locatorRef: string
  conditionRef: string
  assertionIds: string[]
}
export type Pin = { assetId: string; revision: string; uses: Use[] }
export type CodePin = {
  repositoryRef: string
  module: string
  commitRef: string
  label: string
  adaptationRef: string
}
export type Edition = {
  definitions?: Definition[]
  id: string
  productId: string
  version: string
  seq: number
  manifestRef: string
  state: 'published' | 'editing' | 'discarded'
  parentRelease?: string
  capabilities: { capabilityId: string; definitionRef: string; conditionRef: string; checks: Check[] }[]
  pins: Pin[]
  code: CodePin[]
  standards: {
    standardId: string
    revision: string
    scenarioRef: string
    conditionRef: string
    capabilityIds: string[]
  }[]
  edges: { fromCap: string; toCap: string; conditionRef: string; locatorRef: string }[]
}
export type Definition = {
  question?: string
  capabilityId?: string
  requirement?: string
  variation?: string
  sources?: string[]
  id: string
  name: string
  domain: string
  statement: string
}
// The capability ID survives renames. Only the manifest chooses which definition applies.
export function definitionFor(
  definitions: Definition[],
  capabilities: { capabilityId: string; definitionRef: string }[],
  id: string,
) {
  const ref = capabilities.find((c) => c.capabilityId === id)?.definitionRef
  return definitions.find((d) => d.id === ref && (d.capabilityId ?? d.id) === id)
}
export type AssetInfo = {
  canList?: boolean
  versionLabel?: string
  owner?: string
  hasDraft?: boolean
  productIds?: string[]
  editable?: boolean
  id: string
  name: string
  category: Kind
  revision: string
  shared: boolean
  listedIn?: string[]
}
export type Directory = {
  unavailable?: boolean
  titles: { id: string; name: string }[]
  definitions: Definition[]
  assets: AssetInfo[]
  summaries: { id: string; scope: string }[]
}
export function matchesProduct(product: Product, target: ReleaseLocation, release: Release) {
  return (
    product.id === target.productId &&
    product.releases.some((r) => r.id === target.releaseId) &&
    release.releaseId === target.releaseId &&
    release.productId === target.productId
  )
}
function identified(id: unknown): id is string {
  return typeof id === 'string' && validId(id)
}
function unique(ids: string[]) {
  return ids.every(identified) && new Set(ids).size === ids.length
}
export function matchesManifest(r: Release, e: Edition) {
  return (
    e.state === 'published' &&
    identified(e.id) &&
    identified(e.manifestRef) &&
    identified(e.productId) &&
    typeof e.version === 'string' &&
    e.version.trim().length > 0 &&
    Array.isArray(e.capabilities) &&
    Array.isArray(e.pins) &&
    Array.isArray(e.code) &&
    Array.isArray(e.standards) &&
    Array.isArray(e.edges) &&
    unique(e.capabilities.map((c) => c.capabilityId)) &&
    e.capabilities.every(
      (c) => identified(c.definitionRef) && identified(c.conditionRef) && Array.isArray(c.checks),
    ) &&
    unique(e.pins.map((p) => p.assetId)) &&
    unique(e.pins.flatMap((p) => p.uses.map((u) => u.useId))) &&
    e.pins.every(
      (p) =>
        typeof p.revision === 'string' &&
        p.revision.trim() &&
        p.uses.every(
          (u) => [u.purpose, u.conditionRef, u.locatorRef].every(identified) && Array.isArray(u.assertionIds),
        ),
    ) &&
    e.code.every((c) => identified(c.repositoryRef) && identified(c.commitRef)) &&
    e.standards.every(
      (c) =>
        identified(c.standardId) &&
        typeof c.revision === 'string' &&
        c.revision.trim() &&
        Array.isArray(c.capabilityIds),
    ) &&
    e.id === r.draftId &&
    e.productId === r.productId &&
    e.version === r.version &&
    !!r.manifestRef &&
    e.manifestRef === r.manifestRef &&
    e.pins.every((p) => p.uses.every((u) => e.capabilities.some((c) => c.capabilityId === u.capabilityId)))
  )
}

export const releaseRequirements = {
  whole: ['整体软件包', '主干和架构说明', '环境配置', '扩展点'],
  core: ['独立升级核心', '接入接口', '兼容清单', '公共用例'],
  interface: ['共同定义', '核心数据', '运行接口', '状态与异常样例'],
}
