export type PhaseRecord = {
  asset: string
  action: 'build' | 'later' | 'disabled' | 'carry'
  test?: string
  prior?: string
  compatibility?: string
  priorRef?: string
  compatibilityRef?: string
}
export type Project = {
  code?: string
  department?: string
  recipient?: string
  engineering?: string
  originalScope?: string
  lockedPhases?: Record<string, import('@/shared/wire').PhaseItem[]>
  loadHistory?: {
    id: string
    version: string
    state: 'verified' | 'insufficient'
    refs: string[]
    modules: string[]
    proof: string
    by: string
    at: string
  }[]
  endpoint?: string
  mapping?: string
  confirmedScopes?: string[]
  acceptances?: {
    rows?: PhaseRecord[]
    approval?: string
    id: string
    releaseId: string
    evidence: string
    version: string
    verified: boolean
  }[]
  combination?: { reviewId: string; state: string; releases: string[]; issues: string[] }
  linkId: string
  taskRef: string
  loadId: string
  module?: string
  instanceId: string
  configuration?: {
    seq: number
    ref: string
    tools?: string[]
    instruction?: string
    instructionRef?: string
  }
  id: string
  name: string
  mode: '整版' | '首建' | '单借'
  refs: string[]
  phase: string
  task: string
  modules?: string[]
  loadedModules?: string[]
  loans?: { assetId: string; revision: string }[]
  loadedRefs?: string[]
  installed: string
  target: string
  owner: string
  materials: string
}
export type Connection = {
  project: string
  person: string
  read: boolean
  write: boolean
  model: boolean
  paused: boolean
  epoch: number
  memory: string
  memoryId?: string
  memorySeq?: number
  expiresAt?: string
  grantId?: string
  adviceId?: string
  source?: import('@/shared/wire').Source
  advice?: string
  accepted?: boolean
  citation?: string
}
export type Receipt = {
  firstAnalysis?: {
    shared: boolean
    time: string
    actual: string
    source: string
    target: string
    revision: string
    match: 'existing' | 'review' | 'proposed' | 'pending'
    suggestion?: string
  }
  releaseId?: string
  sharedExcerpt?: string
  sourceRev?: string
  comparedBy?: string
  hold?: 'mismatch' | 'late' | 'unbound' | 'load_pending' | 'order_pending'
  duplicateOf?: string
  snapshotId?: string
  confirmedExample?: string
  inclusionId?: string
  scopeDigest?: string
  modelAllowed?: boolean
  fingerprint?: string
  audience?: 'product' | 'maintainer'
  condition?: string
  loadRef?: string
  comparisons?: import('@/shared/wire').Row[]
  authorityRef?: string
  assignee?: string
  asset?: string
  id: string
  event: string
  project: string
  owner: string
  task: string
  target: string
  body: string
  share: boolean
  withdrawn: boolean
  seq: number
  state: string
  time: string
  execution?: string
  participants?: string
  environment?: string
  auditor?: string
  corrections: string[]
  history?: string[]
}
export type Projects = {
  templates: { id: string; name: string; refs: string[] }[]
  list: Project[]
  releases: { id: string; name: string; accepting: boolean }[]
  assets: { id: string; name: string }[]
}
export type TaskView = {
  pendingReviews?: { id: string; name: string; revision: string; sender: string }[]
  project: Project
  connection: Connection
  matches: boolean
  receipts: Receipt[]
  items: {
    id: string
    revision: string
    name: string
    body: string
    category?: string
    releaseIds?: string[]
  }[]
}

// Engineering files are separate from a revision's free-form text and private drafts.
export type ProjectFile = {
  assetId: string
  revision: string
  projectPath: string
  sourceRef: string
  sha256: string
  executable: boolean
  content: string
}
export type DeliveryOriginal = Pick<
  import('../studio/model').Original,
  'id' | 'name' | 'category' | 'revision' | 'revisions'
>
export type DeliverySnapshot = {
  projectId: string
  instance: string
  refs: string[]
  originals: DeliveryOriginal[]
  files: ProjectFile[]
}
