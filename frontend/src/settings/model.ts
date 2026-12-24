import type { ModelOptions, ProviderKind } from './modelOptions.ts'
export type WorkspaceConfig = { name: string; announcement: string; sessionMinutes: number }
export type Provider = {
  id: string
  code: string
  kind: ProviderKind
  name: string
  endpoint: string
  credentialRef: string
  enabled: boolean
}
export type ModelEntry = ModelOptions & {
  id: string
  name: string
  providerId: string
  modelKey: string
  historical?: boolean
  enabled: boolean
}
export type Registry = { providers: Provider[]; models: ModelEntry[] }

export function endpointIssue(value: string) {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash)
      return
  } catch {
    /* Return a field-level hint below. */
  }
  return '请填写 HTTP 或 HTTPS 服务地址，不要包含凭据、参数或片段。'
}
export const durations = [15, 30, 60, 120, 240, 480]

export const directorySample = [
  { id: 'ldap-design', name: '设计协作员', department: '产品设计组' },
  { id: 'ldap-delivery', name: '交付协作员', department: '项目交付组' },
]
export const credentialIssue = (key: string) =>
  /^[A-Z][A-Z0-9_]{1,63}$/.test(key) ? undefined : '请填写大写环境变量名，例如 MODEL_API_KEY，不要填写密钥。'
