import { readEntries } from '../studio/entries.ts'
import { type Definition, type Kind } from './model.ts'
export type ItemRef = { id: string; revision: string }
export type DraftFunction = Definition & { assets: ItemRef[] }
export type Candidate = {
  intakeId?: string
  intakeSeq?: number
  domain: string
  name: string
  statement: string
  source: string
  target?: string
  asset?: ItemRef
}
export const essential: Kind[] = ['knowledge', 'model', 'spec']
export function groupedStandards(
  caps: { definition: Definition; assets: { category: Kind; name: string; revision: string }[] }[],
  code: { module: string; commitRef: string }[],
) {
  return caps.map(({ definition: d, assets }) => {
    const names = (kinds: Kind[]) =>
      assets
        .filter((a) => kinds.includes(a.category))
        .map((a) => a.name + ' · ' + a.revision)
        .join('、')
    return [
      [d.statement, d.requirement, d.variation && '地方可调整范围 · ' + d.variation]
        .filter(Boolean)
        .join('。'),
      names(['knowledge']),
      names(['model', 'spec']),
      names(['rule', 'skill', 'agent', 'tool']),
      names(['test']),
      code.map((row) => row.module + ' @ ' + row.commitRef).join('、'),
    ]
  })
}
export function splitFields(line: string) {
  const sep = line.includes('\t') ? '\t' : line.includes(' | ') ? '|' : ','
  const cells: string[] = []
  let part = '',
    quote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === '"') {
      if (quote && line[i + 1] === '"') {
        part += '"'
        i++
      } else quote = !quote
    } else if (c === sep && !quote) {
      cells.push(part.trim())
      part = ''
    } else part += c
  }
  if (quote) throw Error('请核对清单中的引号或跨行单元格')
  return [...cells, part.trim()]
}
export function listCandidates(rows: { text: string; position: string }[], file: string): Candidate[] {
  let columns = { domain: 0, name: 1, statement: 2 }
  return rows.flatMap(({ text, position }) => {
    const cells = splitFields(text)
    const col = cells.findIndex((c) => /^(功能名称|功能点|功能|能力名称|产品能力|业务能力)$/.test(c))
    if (col >= 0) {
      columns = {
        domain: cells.findIndex((c) => /^(业务域|模块|分类|业务模块)$/.test(c)),
        name: col,
        statement: cells.findIndex((c) => /说明|描述|定义/.test(c)),
      }
      return []
    }
    const name = cells.length === 1 ? cells[0] : cells[columns.name]
    return [
      {
        name: name ?? '',
        domain: cells.length > 1 ? (cells[columns.domain] ?? '未分组') : '未分组',
        statement: cells[columns.statement] || name || '',
        source: file + ' · ' + position,
      },
    ]
  })
}
export function proposalFromAsset(name: string, body: string, asset: ItemRef, kind?: Kind): Candidate[] {
  if (kind) {
    const parsed = readEntries(kind, body)
    if (parsed.invalid) throw Error('请先修复原件表格，再提炼能力')
    if (parsed.rows.length) {
      const inferred =
        name.replace(
          /(测试用例|用例集|接口规范|操作规则|业务规则|规则集|规则|核对技能|技能|数据字典|业务词典|术语表)$/,
          '',
        ) || name
      return parsed.rows.map((row) => ({
        name: inferred,
        statement: row.cells.filter(Boolean).join(' · '),
        source: name + ' · ' + asset.revision + ' · ' + row.type + ' ' + row.id,
        domain: '未分组',
        asset,
      }))
    }
  }
  const found = body.split(/\r?\n/).flatMap((line, i) => {
    const match = line.match(/^\s*(?:#+\s*|(?:业务能力|功能名称|能力名称|业务场景|功能点)[：:]\s*)(.{2,60})$/)
    return match ? [{ name: match[1]!.trim(), at: ' · 第 ' + (i + 1) + ' 行' }] : []
  })
  const inferred =
    name.replace(/(测试用例|接口规范|操作规则|业务规则|规则集|规则|核对技能|技能|数据字典|业务词典)$/, '') ||
    name
  return (found.length ? found : [{ name: inferred, at: '' }]).map((item) => ({
    name: item.name,
    statement:
      body
        .split('\n')
        .find((l) => l.trim() && !l.startsWith('#'))
        ?.slice(0, 240) || item.name,
    domain: '未分组',
    asset,
    source: name + ' · ' + asset.revision + item.at,
  }))
}
