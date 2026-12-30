import type { WorkspaceConfig } from '../settings/model.ts'
export function identityPassword(value: string) {
  if (!value.trim()) return '密码不能全为空格。'
  if (new TextEncoder().encode(value).length > 72) return '密码按 UTF-8 编码最多 72 字节。'
}
export const roles = {
  admin: '系统管理员',
  product: '产品负责人',
  project: '项目负责人',
  member: '普通成员',
} as const
export type Role = keyof typeof roles
export const responsibilities = ['product', 'project'] as const
export type BusinessRole = (typeof responsibilities)[number]
export type SystemRole = 'admin' | 'member'
export function businessLabel(person: Person) {
  return person.businessRoles?.map((key) => roles[key]).join('、') || roles.member
}
export type Person = {
  accessStamp?: Record<string, 'owner' | 'editor' | 'member' | 'held'>
  canCreate?: boolean
  personalLibrary?: boolean
  held?: boolean
  loginName?: string
  samePerson?: boolean
  personName?: string
  roleHeld?: boolean
  businessRoles?: BusinessRole[]
  source: 'personal' | 'ldap'
  role: SystemRole
  seq: number
  id: string
  displayName: string
  enabled: boolean
  mustChange: boolean
  admin: boolean
  writer: boolean
  kind: 'personal' | 'preset'
}
export function canOwnProduct(person: Person, presetEnabled: boolean) {
  return (
    person.enabled &&
    (person.canCreate ?? person.writer) &&
    !!person.businessRoles?.includes('product') &&
    person.source === 'personal' &&
    (person.kind === 'personal' || presetEnabled)
  )
}
export type Session = {
  identity?: boolean
  state: 'anonymous' | 'change_only' | 'authenticated'
  csrfToken: string
  actor?: Person
  presetEnabled: boolean
}
export type MemoLink = {
  productId: string
  editionId: string
  capabilityId: string
  name: string
  intakeSeq: number
  editing: boolean
}
export type Note = {
  links?: MemoLink[]
  createdAt?: string
  updatedAt?: string
  question?: string
  seq: number
  contentRef: string
  decisionRefs: string[]
  id: string
  owner: string
  statement: string
  name: string
  department: string
  mode?: 'whole' | 'core' | 'interface'
  state: '个人稿'
  history: string[]
  productId?: string
}
export type Log = { target?: string; when: string; actor: string; op: string; result: string; key: string }
export type Work = {
  identity?: boolean
  policyHeld?: boolean
  presetEnabled?: boolean
  config: WorkspaceConfig
  policyVersion: number
  seq: number
  people: Person[]
  transfers: string[]
  notes: Note[]
  log: Log[]
  personalLog?: Log[]
  proposals: { source?: string; seq: number; id: string; productId: string; statement: string }[]
}
export type Fields = Record<string, string>
export type DraftReceipt = { id: string; seq: number; contentRef: string; recovered?: boolean }
export type Outcome = { message: string; key: string; id?: string; draft?: DraftReceipt }
export const sensitive = (op: string) => ['createAccount', 'manageAccount', 'grantMcp', 'endMcp'].includes(op)
export const resource = (op: string, f: Fields) => f.id ?? f.productId ?? 'collection.' + op
