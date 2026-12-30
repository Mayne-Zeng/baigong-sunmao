import type { AssetInfo, Edition, Definition } from '@/product/model'
export type FileEntry = { digest?: string; path: string; body: string; fileId: string }
export type Revision = {
  versionLabel?: string
  localBackup?: boolean
  digest?: string
  reason?: string
  author?: string
  created?: string
  dependencies?: { assetId: string; versionLabel?:string; revision: string; kind?: '运行必需' | '验证必需' | '说明引用' }[]
  reproduction?: { order: string[]; checkedBy: string; proof: string }
  blocked?: boolean
  files?: FileEntry[]
  revision: string
  body: string
  locationId?: string
  external?: string
  offline?: boolean
}
export type Original = AssetInfo & {
  seq?: number
  previousRef?: string
  listedIn?: string[]
  canList?: boolean
  canCopy?: boolean
  draftDigest?: string
  draftUnavailable?: boolean
  listings?: { seq: number; actor: string; time: string; listed: boolean }[]
  savedFiles?: FileEntry[]
  working?: import('@/shared/wire').AssetDraft
  owner: string
  revisions: Revision[]
  draftFiles?: FileEntry[]
  restoreFiles?: FileEntry[]
  draft?: string
  restore?: string
}
export type Clause = {
  parts?: { cap: string; text: string }[]
  reference?: import('@/shared/wire').Source
  seq?: number
  basis?: string
  suggestion?: string
  needsReview?: boolean
  name: string
  text: string
  approved: boolean
  revision: string
  source: string
}
export type Material = {
  sourceId?: string
  revision?: string
  locationRef?: string
  capability?: string
  topic?: number
  rows?: { position: string; text: string }[]
  name: string
  body: string
  allowed: boolean
  withdrawn: boolean
}
export type InitialOutline = {
  time: string
  product: string
  version: string
  sources: string[]
  capabilities: string[]
  sections: { title: string; text: string; source: string }[]
  gaps: string[]
}
export type Review = {
  initial?: InitialOutline
  fromCatalogue?: boolean
  batchId?: string
  batchSeq?: number
  conflicts?: {
    recipient?: string
    seq: number
    id: string
    key: string
    values: string[]
    actor?: string
    resolution?: string
    deferred?: string
  }[]
  membership?: { primary: number; secondary: number; includesPrimary: boolean }
  sources: Material[]
  decision?: string
  delegate?: string
  resolvedBy?: string
  approval?: string
  standardBasis?: string
  typeBasis?: string
  history: {
    actor: string
    proof: string
    use: string
    revision: string
    expected: string
    observed: string
    result: string
  }[]
  checks: Record<string, { actor: string; reason: string; proof: string; outcome: string }>
  clauses: Clause[]
  mandatory: string[]
  author: string
  preview?: number
  sample?: boolean
}
export type CheckArea =
  | 'info'
  | 'standards'
  | 'assets'
  | 'code'
  | 'capabilities'
  | 'compare'
  | 'review'
  | 'tests'
export type PackageView = {
  checkAreas?: CheckArea[]
  example?: { name: string; title: string; question: string; options: string[]; label: string }
  delegatedIssues?: NonNullable<Review['conflicts']>
  intake?: { id: string; seq: number }
  publicAssets?: string[]
  dependencyChanged?: boolean
  previewExpiresAt?: string
  previewEligible?: boolean
  previewId?: string
  edition: Edition
  review: Review
  blockers: string[]
  impact: string[]
  owner: string
  mode: 'whole' | 'core' | 'interface'
  definitions: Definition[]
  published?: string
}
export type Job = {
  modelRef?: string
  productId?: string
  requestId?: string
  runId?: string
  version?: number
  manual?: boolean
  change?: number
  id: string
  state: '已受理' | '运行中' | '等待补写' | '已完成' | '停止待确认' | '已停止'
  model: string
  citations: { name: string; assetId: string; revision: string }[]
  turns: { question: string; answer: string; model: string; citations: Job['citations'] }[]
  compressed?: string
  cursor: number
  question: string
  answer: string
  attempt: number
  tokens?: number
}
export type Assistant = {
  configSeq?: number
  defaultSeq?: number
  denied: string
  primary: string
  backup: string
  override: string
  chats: Job[]
}
