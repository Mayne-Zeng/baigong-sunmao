import { responsibilities, roles } from '@/work/types'
import type { Row } from '@/shared/wire'

// M01 returns one technical label. Only a successful, complete role replacement
// records both snapshots. Older grants and mock receipts carry no comparable pair.
export function roleChanges(receipt: Row) {
  const parts = receipt.label.split(' · ')
  if (receipt.state !== 'success' || parts.length !== 6 || parts[0] !== 'grantRole') return []
  const match = /^\d+\/\d+ \[([^\]]*)\] -> \[([^\]]*)\]$/.exec(parts[2] ?? '')
  if (!match) return []
  const parse = (value?: string) => (value ? value.split(', ') : [])
  const before = parse(match[1])
  const after = parse(match[2])
  if ([...before, ...after].some((key) => !Object.hasOwn(roles, key))) return []
  const system = (keys: string[]) => (keys.includes('admin') ? roles.admin : roles.member)
  const business = (keys: string[]) =>
    responsibilities
      .filter((key) => keys.includes(key))
      .map((key) => roles[key])
      .join('、') || roles.member
  return [
    { label: '系统角色', before: system(before), after: system(after) },
    { label: '业务角色', before: business(before), after: business(after) },
  ].filter((change) => change.before !== change.after)
}
