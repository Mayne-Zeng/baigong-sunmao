import type { Original } from '../src/studio/model.ts'
import type { Pin } from '../src/product/model.ts'
type Reference = Pick<Pin, 'assetId' | 'revision'>
export function dependencies(assets: Original[], roots: Reference[]) {
  const paths = new Map<string, { name: string; revision: string; path: string }>()
  const issues = new Set<string>()
  const stack: string[] = []
  const references: string[] = []
  function visit({ assetId, revision }: Reference, parent: string) {
    const asset = assets.find((a) => a.id === assetId)
    const rev = asset?.revisions.find((v) => v.revision === revision && !v.blocked)
    if (!asset || !rev) {
      issues.add(parent + ' → 原件失效')
      return
    }
    const path = parent + ' → ' + asset.name + '@' + revision
    const prior = paths.get(assetId)
    if (prior) {
      if (prior.revision !== revision) issues.add('修订冲突　' + prior.path + ' / ' + path)
      const start = stack.indexOf(assetId)
      if (start !== -1) {
        const cycle = stack.slice(start)
        const evidence = rev.reproduction
        if (
          !evidence?.proof ||
          !evidence.checkedBy ||
          evidence.order.length !== cycle.length ||
          cycle.some(
            (id) => !evidence.order.includes(id) || assets.find((a) => a.id === id)?.owner === evidence.checkedBy,
          )
        ) {
          issues.add('必要依赖成环，缺少独立装配与复现依据　' + path)
        }
      }
      return
    }
    paths.set(assetId, { name: asset.name, revision, path })
    stack.push(assetId)
    for (const ref of rev.dependencies ?? []) {
      if (ref.kind === '说明引用') {
        references.push(path + ' → 说明引用 · ' + ref.assetId + '@' + ref.revision)
        continue
      }
      visit(ref, path)
    }
    stack.pop()
  }
  for (const root of roots) visit(root, '清单')
  return { paths, references, issues: [...issues] }
}
