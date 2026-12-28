export type Path = {
  basis?: '直接引用' | '间接引用' | '已接收' | '已加载' | '已核实使用' | '单项借用'
  suggestion?: string
  seq?: number
  project?: string
  baseline?: string
  deliveryProof?: string
  responseRef?: string
  history?: { choice: string; basis: string; before: string; after: string; proof: string }[]
  noticeId?: string
  noticeSeq?: number
  decision?: 'pending' | 'affected' | 'excluded'
  id: string
  name: string
  stage: string
  owner: string
  proof: string[]
  choice?: string
}
export type Candidate = {
  sourceAsset?: string
  canManage?: boolean
  previous?: { draft: string; asset: string; revision: string; paths: Path[]; decisionId?: string }[]
  audience?: 'product' | 'maintainer'
  condition?: string
  submitter?: string
  seq?: number
  decisionId?: string
  proposalRef?: string
  id: string
  sources: string[]
  target: string
  asset: string
  execution: string
  original: string
  proposed: string
  parts: { text: string; included?: boolean }[]
  state: string
  assignee: string
  reason?: string
  draft?: string
  revision?: string
  paths: Path[]
}
export type UseProof = {
  project: string
  task: string
  phase: string
  proof: string
  active: boolean
  at: string
  author: string
}
export type Qualification = {
  epoch?: number
  id: string
  revision: string
  permits: { id?: string; person?: string; project: string; expires: string; scope: string }[]
  uses: UseProof[]
  assessment?: { id?: string; score: number; values: number[]; basis: string; reviewer: string }
  approval?: string
  periods: string[]
  paused: boolean
  approvedAt?: string
}
export type Cost = {
  source: string
  period: string
  project: string
  saved: number
  maintenance?: number
  bill?: number
  waiting?: number
  retry?: number
  comparison?: string
  quality?: string
  share: number
}
export function costSummary(ops: Pick<Ops, 'costs' | 'firsts'>, project: string, period: string) {
  const rows = ops.costs.filter((c) => c.period === period && c.project === project)
  const passed = ops.firsts.filter(
    (x) => x.period === period && x.project === project && x.result === '通过',
  ).length
  const known = rows.length > 0 && rows.every((c) => c.bill !== undefined)
  const amount = known ? rows.reduce((sum, c) => sum + (c.bill! * c.share) / 100, 0) : undefined
  const comparable =
    rows.length > 0 &&
    rows.every((c) => c.maintenance !== undefined && !!c.comparison && c.quality === '质量相当')
  return { passed, amount, unit: passed && amount !== undefined ? amount / passed : undefined, comparable }
}
export type Level = {
  id?: string
  details: Record<string, string>
  project: string
  period: string
  level: number
  basis: string
  reviewer: string
}
export type Ops = {
  firsts: { project: string; period: string; task: string; proof: string; result: string; changes: string[] }[]
  candidates: Candidate[]
  qualifications: Qualification[]
  costs: Cost[]
  levels: Level[]
}
export type Scope = {
  id: string
  name: string
  known: boolean
  rows: { id: string; name: string; manifest?: string; approval?: string; acceptance?: string }[]
}
export type Inbox = Ops & {
  scopes: Scope[]
  items: {
    assetId: string
    firstAnalysis?: import('../projects/model').Receipt['firstAnalysis']
    canPrepare: boolean
    verified: boolean
    excerpt?: string
    match?: 'existing' | 'review' | 'proposed' | 'pending'
    suggestion?: string
    audience?: 'product' | 'maintainer'
    condition?: string
    seq: number
    projectId: string
    productId: string
    id: string
    name: string
    body: string
    actual: string
    target: string
    asset: string
    sourceRev: string
    targetRev: string
    share: boolean
    receipt: string
    destination: string
    submittedBy: string
    assignee: string
    executedText: string
    targetText: string
  }[]
  projects: { id: string; name: string }[]
  skills: { id: string; name: string; revision: string; owner: string }[]
}
export const dimensions = ['任务正确性', '稳定与边界', '复用与接入', '效果与成本', '维护与追溯']
export function status(q: Qualification) {
  const count = new Set(q.uses.filter((x) => x.active).map((x) => x.project)).size
  const score = q.assessment?.score
  const eligible =
    !!q.assessment &&
    q.assessment.score >= 80 &&
    q.assessment.values.slice(0, 2).every((v) => v >= 3) &&
    count > 0 &&
    !q.paused
  return {
    count,
    score,
    eligible,
    shared: eligible && !!q.approval,
    recommended: eligible && !!q.approval && count >= 3 && q.periods.length >= 2 && (score ?? 0) >= 90,
  }
}

export function selectEvidence(qualifications: Qualification[], id: string, revision: string) {
  const row = qualifications.find((q) => q.id === id && q.revision === revision)
  const record = row && (row.uses.length || row.permits.length) ? row : undefined
  return {
    record,
    state: record?.uses.some((u) => u.active) ? '已验证复用' : record ? '有记录待核实' : '暂无记录',
  }
}
