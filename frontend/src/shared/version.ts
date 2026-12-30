export const firstVersion = 'V1.0.0'
export const versionPattern = /^V\d+\.\d+(?:\.\d+)?$/
export const versionHint = '请按 V主版本.功能版本.修正版本 填写，例如 V1.0.0'
export const levels = { patch: '修正', feature: '功能', major: '主版本' } as const
export type Level = keyof typeof levels

export function canonicalVersion(input: string) {
  const value = input.trim()
  if (!versionPattern.test(value) || value.length > 160) return value
  const [major, feature, patch = '0'] = value.slice(1).split('.')
  return 'V' + [major!, feature!, patch].map((x) => BigInt(x).toString()).join('.')
}

export function checkVersion(value: string) {
  if (!versionPattern.test(value)) return versionHint
  if (value.length > 160 || canonicalVersion(value).length > 160) return '完整三段版号最多 160 个字符'
}

export const versionChecks = { version: checkVersion }

export function nextVersion(current: string, level: Level, used: string[] = []) {
  const label = canonicalVersion(current)
  if (!versionPattern.test(label) || label.length > 160) return ''
  const [major = 0n, feature = 0n, patch = 0n] = label.slice(1).split('.').map(BigInt)
  const occupied = new Set(used.map(canonicalVersion))
  // Skip occupied versions without floating point conversion or a wrap to V1.
  for (let i = 1n; ; i++) {
    const proposed =
      level === 'major'
        ? 'V' + (major + i) + '.0.0'
        : level === 'feature'
          ? 'V' + major + '.' + (feature + i) + '.0'
          : 'V' + major + '.' + feature + '.' + (patch + i)
    if (proposed.length > 160) return ''
    if (!occupied.has(proposed)) return proposed
  }
}
