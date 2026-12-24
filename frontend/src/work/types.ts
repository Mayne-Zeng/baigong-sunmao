import type { WorkspaceConfig } from '../settings/model.ts'
export const roles = {
  admin: '系统管理员',
  product: '产品负责人',
  project: '项目负责人',
  member: '普通成员',
} as const
export type Role = keyof typeof roles
export type Person = {
  source: 'personal' | 'ldap'
  role: Role
  seq: number
  id: string
  displayName: string
  enabled: boolean
  mustChange: boolean
  approver: boolean
  admin: boolean
  writer: boolean
  kind: 'personal' | 'preset'
}
export function canOwnProduct(person: Person, presetEnabled: boolean) {
  return (
    person.enabled &&
    person.writer &&
    person.source === 'personal' &&
    (person.kind === 'personal' || presetEnabled)
  )
}
export type Session = {
  state: 'anonymous' | 'change_only' | 'authenticated'
  csrfToken: string
  actor?: Person
  presetEnabled: boolean
}
export type Note = {
  seq: number
  contentRef: string
  decisionRefs: string[]
  id: string
  owner: string
  statement: string
  name: string
  department: string
  mode?: 'whole' | 'core' | 'interface'
  state: '个人稿' | '已认领' | '待准入' | '已退回' | '已准入' | '已转投'
  history: string[]
  productId?: string
}
export type Log = { target?: string; when: string; actor: string; op: string; result: string; key: string }
export type Work = {
  config: WorkspaceConfig
  policyVersion: number
  seq: number
  people: Person[]
  transfers: string[]
  notes: Note[]
  log: Log[]
  proposals: { source?: string; seq: number; id: string; productId: string; statement: string }[]
}
export type Fields = Record<string, string>
export type Outcome = { message: string; key: string; id?: string }
export const sensitive = (op: string) => ['createAccount', 'manageAccount', 'grantMcp', 'endMcp'].includes(op)
export const resource = (op: string, f: Fields) => f.id ?? f.productId ?? 'collection.' + op
