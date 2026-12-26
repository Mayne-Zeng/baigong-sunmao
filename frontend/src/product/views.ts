import {
  BookOpen,
  Boxes,
  FileText,
  Scale,
  CodeXml,
  TestTubeDiagonal,
  Bot,
  Wrench,
  Users,
  ShoppingBag,
  ContactRound,
} from 'lucide-react'
import { standardsFor } from './changes'
import type { AssetInfo, Directory, Edition, Pin, Product } from './model'

export const tabs = [
  '产品首页',
  '产品标准',
  '能力与资产',
  '产品资产',
  '代码与仓库',
  '变更影响',
  '项目实例',
  '整版清单',
  '版本记录',
] as const
export type Tab = (typeof tabs)[number]
export type Props = {
  draft?: import('@/studio/model').PackageView
  canEdit?: boolean
  editInfo?: () => void
  publicAssets?: string[]
  product: Product
  edition: Edition
  dir: Directory
  tab: Tab
  table: { page: number; all: boolean; matrix: boolean; inclusion?: string }
  setTable: (value: Props['table']) => void
  go: (tab: Tab) => void
  filter: string
  setFilter: (s: string) => void
  cap: string
  selectCap: (s: string) => void
  kind: string
  setKind: (s: string) => void
  scope: string
  setScope: (s: string) => void
}
export const glyphs = {
  knowledge: BookOpen,
  model: Boxes,
  spec: FileText,
  rule: Scale,
  skill: CodeXml,
  test: TestTubeDiagonal,
  agent: Bot,
  tool: Wrench,
}
export const domainIcons = [Users, ShoppingBag, ContactRound]
export const kindNames = {
  knowledge: '业务知识与本体',
  model: '核心业务模型与数据标准',
  spec: '业务与接口规范',
  rule: 'Rules · 规则',
  skill: 'Skills · 技能',
  agent: '智能体角色',
  tool: '工具与组件',
  test: '测试与评测资产',
}
export const scopes = ['产品公共', '能力共用', '能力专属']
export type Pinned = Pin & { asset?: AssetInfo; scope: string }
export function projectEdition({
  edition: e,
  dir,
  publicAssets,
}: Pick<Props, 'edition' | 'dir' | 'publicAssets'>) {
  const caps = e.capabilities.map((c) => ({ ...c, ...dir.definitions.find((d) => d.id === c.definitionRef) }))
  const pins: Pinned[] = e.pins.map((pin) => {
    const asset = dir.assets.find((x) => x.id === pin.assetId)
    const count = new Set(pin.uses.map((u) => u.capabilityId)).size
    return {
      ...pin,
      asset,
      scope: !publicAssets
        ? '待核'
        : publicAssets.includes(pin.assetId) || !count
          ? '产品公共'
          : count > 1
            ? '能力共用'
            : '能力专属',
    }
  })
  const domains = [...new Set(caps.map((c) => c.domain ?? '未分组'))]
  return { caps, pins, domains }
}

export function draftSnapshot({ edition, review }: import('@/studio/model').PackageView): Edition {
  return {
    ...edition,
    standards: standardsFor(edition, review),
    capabilities: edition.capabilities.map((c) => ({
      ...c,
      checks: c.checks.map((check) => {
        const uses = edition.pins.flatMap((pin) =>
          pin.uses.filter((u) => u.capabilityId === c.capabilityId && u.purpose === check.category),
        )
        if (uses.length && uses.every((u) => u.assertionIds.length)) {
          return {
            category: check.category,
            kind: 'required',
            evidenceRefs: uses.flatMap((u) => u.assertionIds),
          }
        }
        const record = review.checks[c.capabilityId]
        if (
          !uses.length &&
          (check.category === 'agent' || check.category === 'tool') &&
          !review.mandatory.includes(check.category) &&
          !review.mandatory.includes(c.capabilityId + '.' + check.category) &&
          record?.reason &&
          record.outcome === 'pass'
        )
          return {
            category: check.category,
            kind: 'na',
            reason: record.reason,
            scopeRef: c.capabilityId,
            reviewRef: record.actor,
          }
        return { category: check.category, kind: 'pending' }
      }),
    })),
  }
}
