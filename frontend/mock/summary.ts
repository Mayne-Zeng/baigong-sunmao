import { randomUUID as uid } from 'node:crypto'
import { topics, kinds, type Edition } from '../src/product/model.ts'
import { essential, groupedStandards } from '../src/product/daily.ts'
import type { Review } from '../src/studio/model.ts'
import { need, type Workspace } from './work.ts'

function evidence(db: Workspace, e: Edition) {
  const assets = new Map(db.assets.map((x) => [x.id, x]))
  const caps = e.capabilities.map((c) => ({
    id: c.capabilityId,
    definition: need(db.definitions.find((d) => d.id === c.definitionRef)),
    assets: e.pins
      .filter((pin) => pin.uses.some((u) => u.capabilityId === c.capabilityId))
      .flatMap((pin) => {
        const item = assets.get(pin.assetId)
        return item?.revisions.some((v) => v.revision === pin.revision && !v.blocked)
          ? [{ name: item.name, category: item.category, revision: pin.revision }]
          : []
      }),
  }))
  const facts = groupedStandards(caps, e.code)
  const gaps = caps.flatMap((c) =>
    essential
      .filter((k) => !c.assets.some((a) => a.category === k))
      .map((k) => c.definition.name + ' 缺' + kinds[k]),
  )
  if (!e.code.length) gaps.push('请同步有效的固定代码提交')
  if (!caps.length) gaps.push('尚未纳入能力')
  const clauses = topics.map((name, i) => {
    const parts = caps.map((row, k) => ({
      cap: row.id,
      text: row.definition.name + ' · ' + (facts[k]?.[i] || (i === 3 || i === 4 ? '未选用' : '待补充')),
    }))
    return { name, parts, text: parts.map((x) => x.text).join('\n') }
  })
  return { gaps, clauses }
}
export function summaryGap(db: Workspace, e: Edition, r: Review) {
  if (!r.fromCatalogue) return
  const { gaps, clauses } = evidence(db, e)
  if (gaps.length) return '汇总依据待补 · ' + gaps[0]
  if (r.clauses.some((c, i) => c.parts && clauses[i]?.text !== c.text))
    return '汇总依据发生变化，请更新工作稿'
}
// Only refresh derived content. Keep individually authored clauses and fixed source revisions.
export function refreshSummary(db: Workspace, e: Edition, r: Review, adopt = false) {
  if (adopt) r.fromCatalogue = true
  if (!r.fromCatalogue || r.batchId || r.sample) return
  const { clauses } = evidence(db, e)
  r.clauses = clauses.map((clause, i) => {
    const prior = r.clauses[i]
    if (prior && prior.text && !prior.parts) return adopt ? { ...prior, approved: false } : prior
    if (prior && prior.text === clause.text) return adopt ? { ...prior, approved: false } : prior
    return {
      ...clause,
      source: '能力目录与固定资产',
      revision: uid(),
      seq: (prior?.seq ?? 0) + 1,
      approved: false,
    }
  })
  r.decision ??= '按能力和原件汇总'
}
