// Local simulation of the project-side return filter. Only non-content switches are stored.
export const types = { design: '设计', spec: '规格', rule: '规则', test: '用例', other: '其他成果' } as const
export type OutputKind = keyof typeof types
export type HostPolicy = { installed: boolean; enabled: boolean; allow: boolean; blocked: OutputKind[] }
export const defaults: HostPolicy = { installed: true, enabled: true, allow: true, blocked: [] }
export const policyKey = (instance: string, actor: string) => 'sunmao.host.' + instance + '.' + actor
const closed: HostPolicy = { installed: false, enabled: false, allow: false, blocked: [] }
export function decode(raw: string | null): HostPolicy {
  if (raw === null) return defaults
  try {
    const fields: unknown = JSON.parse(raw)
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return closed
    const x = fields as Partial<HostPolicy>
    if (
      typeof x.installed !== 'boolean' ||
      typeof x.enabled !== 'boolean' ||
      typeof x.allow !== 'boolean' ||
      !Array.isArray(x.blocked) ||
      x.blocked.some((k) => typeof k !== 'string' || !Object.hasOwn(types, k))
    )
      return closed
    return { installed: x.installed, enabled: x.enabled, allow: x.allow, blocked: x.blocked }
  } catch {
    return closed
  }
}
export function allowed(policy: HostPolicy, kind: string) {
  return (
    policy.installed &&
    policy.enabled &&
    policy.allow &&
    typeof kind === 'string' &&
    Object.hasOwn(types, kind) &&
    !policy.blocked.includes(kind as OutputKind)
  )
}
export function readPolicy(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return '{}'
  }
}
export function mergePolicy(raw: string | null, patch: Partial<HostPolicy>) {
  const old = raw ? JSON.parse(raw) : {}
  if (!old || typeof old !== 'object' || Array.isArray(old)) throw Error('原设置无法核实，未写入')
  const verified = decode(raw)
  if (verified === closed) throw Error('原设置无法核实，未写入')
  return JSON.stringify({ ...old, ...verified, ...patch })
}
export function localCheck(key: string, kind: string) {
  if (!key || !navigator.onLine || !allowed(decode(readPolicy(key)), kind))
    throw Error('当前工程未允许此类成果回传，正文已留在本机。')
}
