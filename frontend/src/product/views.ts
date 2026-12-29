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
import type { AssetInfo, Directory, Edition, Pin, Product, Kind } from './model'

export const tabs = [
  '产品首页',
  '能力与资产',
  '产品资产',
  '代码与仓库',
  '变更影响',
  '项目实例',
  '整版清单',
  '版本记录',
] as const
export type Tab = (typeof tabs)[number]
export type DraftTask =
  | '编辑功能'
  | '关联资产'
  | '新增资产'
  | '修订原件'
  | '新建能力'
  | '从资产提炼'
  | '导入功能清单'
export type Focus = {
  idea?: { id: string; seq: number }
  task: DraftTask
  cap?: string
  category: Kind
  asset?: string
}
export type Props = {
  draft?: import('@/studio/model').PackageView
  canEdit?: boolean
  editInfo?: () => void
  focus?: Focus
  requestEdit: (focus: Focus | undefined) => void
  category: Kind
  selectCategory: (kind: Kind) => void
  impactAsset: string
  trace: (asset: string) => void
  publicAssets?: string[]
  product: Product
  edition: Edition
  dir: Directory
  tab: Tab
  go: (tab: Tab) => void
  filter: string
  setFilter: (s: string) => void
  cap: string
  linkedCap?: string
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
