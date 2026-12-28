import { essential } from './daily.ts'
import { categories, type Directory, type Edition } from './model.ts'
import type { Review } from '../studio/model'

export function standardsFor(e: Edition, review: Review): Edition['standards'] {
  return review.clauses
    .map((s, i) => ({
      standardId: 'standard-' + i,
      revision: s.revision,
      conditionRef: 'general',
      scenarioRef: 'all',
      capabilityIds: e.capabilities.map((c) => c.capabilityId),
    }))
    .filter((_, i) => !review.clauses[i]?.parts && !!review.clauses[i]?.text.trim())
}

type Entry = { id: string; name: string; revision?: string; fields: Record<string, string> }
function diff(label: string, before: Entry[], after: Entry[]) {
  const old = new Map(before.map((row) => [row.id, row]))
  const added: string[] = [],
    updated: string[] = []
  for (const row of after) {
    const prior = old.get(row.id)
    if (!prior) {
      added.push(row.name)
      continue
    }
    old.delete(row.id)
    const details = Object.keys(row.fields).filter((key) => prior.fields[key] !== row.fields[key])
    if (row.revision !== prior.revision) details.unshift(prior.revision + ' → ' + row.revision)
    if (details.length) updated.push(row.name + ' · ' + details.join('、'))
  }
  return { label, added, updated, removed: [...old.values()].map((row) => row.name) }
}

// Compare business references, ignoring array order and per-release evidence IDs.
const stable = (rows: unknown[]) => JSON.stringify(rows.map((x) => JSON.stringify(x)).sort())
function entries(e: Edition, dir: Pick<Directory, 'definitions' | 'titles' | 'assets'>) {
  const capabilities = e.capabilities.map((c) => ({
    id: c.capabilityId,
    name: dir.definitions.find((d) => d.id === c.definitionRef)?.name ?? c.capabilityId,
    fields: {
      定义: c.definitionRef,
      适用条件: c.conditionRef,
      业务依据: stable(
        e.standards
          .filter((s) => s.capabilityIds.includes(c.capabilityId))
          .map((s) => [s.standardId, s.revision, s.scenarioRef, s.conditionRef]),
      ),
      依赖: stable(
        e.edges
          .filter((edge) => edge.fromCap === c.capabilityId)
          .map((x) => [x.toCap, x.conditionRef, x.locatorRef]),
      ),
    },
  }))
  const standards = e.standards.map((s) => ({
    id: s.standardId,
    name: dir.titles.find((d) => d.id === s.standardId)?.name ?? s.standardId,
    revision: s.revision,
    fields: { 适用情形: s.scenarioRef, 适用条件: s.conditionRef, 引用能力: stable(s.capabilityIds) },
  }))
  const assets = e.pins.map((p) => ({
    id: p.assetId,
    name: dir.assets.find((d) => d.id === p.assetId)?.name ?? p.assetId,
    revision: p.revision,
    fields: {
      引用范围: stable(p.uses.map((x) => [x.capabilityId, x.purpose, x.locatorRef, x.conditionRef])),
    },
  }))
  const repositories = [...new Set(e.code.map((c) => c.repositoryRef))].map((id) => {
    const rows = e.code.filter((c) => c.repositoryRef === id)
    return {
      id,
      name: rows[0]!.label,
      revision: [...new Set(rows.map((x) => x.commitRef))].sort().join('、'),
      fields: {
        适用模块: stable(rows.map((x) => [x.module, x.adaptationRef, rows.length === 1 ? '' : x.commitRef])),
      },
    }
  })
  return { capabilities, standards, assets, repositories }
}
export function changes(
  current: Edition,
  parent: Edition,
  dir: Pick<Directory, 'definitions' | 'titles' | 'assets'>,
) {
  const a = entries(parent, dir),
    b = entries(current, dir)
  return [
    diff('能力', a.capabilities, b.capabilities),
    diff('来源资料', a.standards, b.standards),
    diff('资产', a.assets, b.assets),
    diff('仓库', a.repositories, b.repositories),
  ]
}

export function draftSnapshot({ edition, review }: { edition: Edition; review: Review }): Edition {
  return {
    ...edition,
    standards: standardsFor(edition, review),
    capabilities: edition.capabilities.map((c) => ({
      ...c,
      checks: categories
        .filter(
          (category) =>
            essential.includes(category) ||
            review.mandatory.includes(category) ||
            review.mandatory.includes(c.capabilityId + '.' + category) ||
            edition.pins.some((pin) =>
              pin.uses.some((u) => u.capabilityId === c.capabilityId && u.purpose === category),
            ),
        )
        .map((category) => {
          const check = { category }
          const uses = edition.pins.flatMap((pin) =>
            pin.uses.filter((u) => u.capabilityId === c.capabilityId && u.purpose === check.category),
          )
          if (uses.length && uses.every((u) => u.assertionIds.length)) {
            return {
              category: check.category,
              kind: 'required',
              evidenceRefs: uses.flatMap((u) => u.assertionIds),
            }
          }
          return { category: check.category, kind: 'pending' }
        }),
    })),
  }
}
