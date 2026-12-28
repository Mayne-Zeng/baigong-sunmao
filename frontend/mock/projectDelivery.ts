import type { Fields, Person } from '../src/work/types.ts'
import type { DeliverySnapshot } from '../src/projects/model.ts'
import { matchesManifest, matchesProduct } from '../src/product/model.ts'
import { canReadEdition } from './productInfo.ts'
import { readableAssets } from './assetHttp.ts'
import { taskView, visibleProjects } from './projects.ts'
import { check, need, type Workspace } from './work.ts'

// One authorized snapshot. The request never chooses files, paths or revisions.
export function projectDelivery(db: Workspace, actor: Person, id: string, f: Fields): DeliverySnapshot {
  const project = need(visibleProjects(db, actor).find((x) => x.id === id))
  check(
    actor.writer &&
      actor.id === f.actor &&
      project.mode === '整版' &&
      project.instanceId === f.instance &&
      project.refs.length &&
      project.refs.join('~') === f.refs,
    '请核对项目与套餐范围',
    'ACCESS_DENIED',
  )
  const pins = new Map<string, string>()
  const commits = new Map<string, Set<string>>()
  const connection = taskView(db, id, actor).connection
  for (const releaseId of project.refs) {
    const release = need(db.releases.find((r) => r.releaseId === releaseId))
    const product = need(db.products.find((p) => p.id === release.productId))
    const e = need(db.editions.find((x) => x.id === release.draftId))
    check(
      (actor.id === project.owner ||
        actor.id === product.ownerRef ||
        (connection.read && connection.grantId)) &&
        canReadEdition(db, actor, e) &&
        matchesProduct(product, release, release) &&
        matchesManifest(release, e),
      '请核对项目交付权限',
      'ACCESS_DENIED',
    )
    for (const pin of e.pins) {
      check(!pins.has(pin.assetId) || pins.get(pin.assetId) === pin.revision, '整版固定修订冲突')
      pins.set(pin.assetId, pin.revision)
      commits.set(
        pin.assetId,
        new Set([...(commits.get(pin.assetId) ?? []), ...e.code.map((c) => c.commitRef)]),
      )
    }
  }
  const visible = new Map(readableAssets(db, actor).map((a) => [a.id, a]))
  const originals = Array.from(pins, ([id, revision]) => {
    const item = need(visible.get(id))
    const r = need(item.revisions.find((r) => r.revision === revision && !r.offline && !r.blocked))
    const { body, files, dependencies } = r
    return {
      id,
      name: item.name,
      category: item.category,
      revision,
      revisions: [{ revision, body, files, dependencies }],
    }
  })
  const files = db.deliveryFiles.filter((x) => pins.get(x.assetId) === x.revision)
  for (const file of files) {
    check(
      [...need(commits.get(file.assetId))].some((ref) => ref.length >= 7 && file.sourceRef.startsWith(ref)),
      '项目文件与固定版本不一致',
    )
  }
  return { projectId: id, instance: project.instanceId, refs: project.refs, originals, files }
}
