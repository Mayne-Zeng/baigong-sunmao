import { essential } from '../src/product/daily.ts'
import { dependencyChanged } from './edition.ts'
import { findings } from './operations.ts'
import { taskView, visibleProjects } from './projects.ts'
import { readableAssets } from './assetHttp.ts'
import { visibleProducts } from './productInfo.ts'
import type { Workspace } from './work.ts'
import type { Person } from '../src/work/types.ts'
import type { Navigation } from '../src/shared/navigation.ts'

// Only presentation fields. A summary never grants access to an original or a release.
export function navigation(db: Workspace, actor: Person): Navigation {
  if (!actor.writer)
    return { products: [], projects: [], tasks: [], contributions: [], drafts: [], returned: [] }
  const person = (id?: string) => db.people.find((p) => p.id === id && p.enabled)?.displayName
  const assets = readableAssets(db, actor)
  const projects = visibleProjects(db, actor)
  const receipts = projects.flatMap((p) =>
    taskView(db, p.id, actor).receipts.filter((r) => !r.withdrawn),
  )
  const pending = findings(db, actor).filter(
    (item) => !db.ops.candidates.some((c) => c.sources.includes(item.id) && c.state === '已纳入'),
  )
  return {
    contributions: assets.filter((x) => x.owner === actor.id).map((x) => x.id),
    drafts: assets.filter((x) => x.owner === actor.id && x.draft !== undefined).map((x) => x.id),
    returned: [...new Set(receipts.flatMap((r) => (r.asset ? [r.asset] : [])))],
    products: visibleProducts(db, actor).map((p) => {
      const releases = p.releases.flatMap((row) => {
        const release = db.releases.find((r) => r.releaseId === row.id && r.productId === p.id)
        const e = db.editions.find(
          (e) =>
            e.productId === p.id &&
            e.id === release?.draftId &&
            e.state === 'published' &&
            e.manifestRef === release?.manifestRef,
        )
        if (!e || !release) return []
        return [
          {
            ...row,
            dependencyChanged: db.reviews[e.id] ? dependencyChanged(db, e, db.reviews[e.id]!) : false,
            info: db.releaseInfo[e.id] ?? {
              ...db.summaries.find((s) => s.id === p.id),
              name: p.name,
              mode: p.mode,
              owner: person(p.ownerRef),
            },
            publicAssets: db.publicByEdition[e.id] ?? [],
            capabilities: e.capabilities.map((c) => c.capabilityId),
            ready: e.capabilities.filter(
              (c) =>
                essential.every((k) =>
                  c.checks.some((x) => x.category === k && x.kind === 'required' && x.evidenceRefs.length),
                ) &&
                c.checks.every((k) => k.kind === 'na' || (k.kind === 'required' && k.evidenceRefs.length)),
            ).length,
            pins: e.pins.map((pin) => ({ id: pin.assetId, revision: pin.revision })),
            repositories: e.code.map((c) => ({ id: c.repositoryRef, revision: c.commitRef })),
            parent: e.parentRelease,
          },
        ]
      })
      const metadata = db.summaries.find((s) => s.id === p.id)
      return {
        id: p.id,
        name: p.name,
        mode: p.mode,
        owner: person(p.ownerRef),
        ownerRef: p.ownerRef,
        seq: p.seq,
        scope: metadata?.scope,
        lead: metadata?.lead,
        department: metadata?.department,
        team: metadata?.team,
        domains: [
          ...new Set(db.definitions.filter((d) => p.capabilityIds.includes(d.id)).map((d) => d.domain)),
        ],
        releases,
        drafts: p.drafts,
      }
    }),
    projects: projects.map((p) => {
      const entries = receipts.filter((x) => x.project === p.id)
      return {
        id: p.id,
        name: p.name,
        owner: person(p.owner),
        task: p.task,
        receipts: entries.length,
        last: entries[0]?.event,
        pending: pending.filter((r) => r.projectId === p.id).length,
        feedback: pending
          .filter((x) => x.projectId === p.id)
          .map((item) => {
            const candidate = db.ops.candidates.find((c) => c.sources.includes(item.id))
            return {
              id: item.id,
              productId: item.productId,
              asset: item.asset,
              receipt: item.receipt,
              action:
                candidate?.state ??
                (item.match === 'existing'
                  ? '核对已有内容'
                  : item.match === 'review'
                    ? '核实业务差异'
                    : '查看改进建议'),
            }
          }),
        pendingIds: pending.filter((r) => r.projectId === p.id).map((r) => r.id),
        bindings:
          p.mode === '整版'
            ? p.refs.flatMap((id) =>
                db.releases
                  .filter((r) => r.releaseId === id)
                  .map(({ releaseId, productId, version }) => ({
                    releaseId,
                    productId,
                    version,
                    receipts: entries.filter((r) => r.releaseId === releaseId).length,
                  })),
              )
            : [],
      }
    }),
    tasks: pending
      .filter((x) => x.assignee === actor.id)
      .map((x) => ({ id: x.id, name: x.asset, receipt: x.receipt })),
  }
}
