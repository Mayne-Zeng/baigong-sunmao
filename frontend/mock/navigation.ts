import { findings } from './operations.ts'
import type { Workspace } from './work.ts'
import type { Person } from '../src/work/types.ts'
import type { Navigation } from '../src/shared/navigation.ts'

// Only presentation fields. A summary never grants access to an original or a release.
export function navigation(db: Workspace, actor: Person): Navigation {
  if (!actor.writer) return { products: [], projects: [], tasks: [], contributions: [], drafts: [], returned: [] }
  const person = (id?: string) => db.people.find((p) => p.id === id && p.enabled)?.displayName
  const receipts = db.projects.receipts.filter((r) => !r.withdrawn && (r.owner === actor.id || r.share))
  const pending = findings(db, actor).filter(
    (item) => !db.ops.candidates.some((c) => c.sources.includes(item.id) && c.state === '已纳入'),
  )
  return {
    contributions: db.assets.filter((x) => x.owner === actor.id).map((x) => x.id),
    drafts: db.assets.filter((x) => x.owner === actor.id && x.draft !== undefined).map((x) => x.id),
    returned: [...new Set(receipts.flatMap((r) => (r.asset ? [r.asset] : [])))],
    products: db.products.map((p) => {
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
            publicAssets: db.publicByEdition[e.id] ?? [],
            capabilities: e.capabilities.map((c) => c.capabilityId),
            ready: e.capabilities.filter(
              (c) =>
                c.checks.length === 8 &&
                c.checks.every((k) => k.kind === 'na' || (k.kind === 'required' && k.evidenceRefs.length)),
            ).length,
            pins: e.pins.map((pin) => ({ id: pin.assetId, revision: pin.revision })),
            repositories: e.code.map((c) => ({ id: c.repositoryRef, revision: c.commitRef })),
            parent: e.parentRelease,
          },
        ]
      })
      const note = db.notes.find((n) => n.state === '已准入' && n.productId === p.id)
      const metadata = db.summaries.find((s) => s.id === p.id)
      return {
        id: p.id,
        name: p.name,
        mode: p.mode,
        owner: person(p.ownerRef),
        department: note?.department ?? metadata?.department,
        team: metadata?.team,
        domains: [...new Set(db.definitions.filter((d) => p.capabilityIds.includes(d.id)).map((d) => d.domain))],
        releases,
        drafts: p.drafts,
      }
    }),
    projects: db.projects.list.map((p) => {
      const entries = receipts.filter((x) => x.project === p.id)
      return {
        id: p.id,
        name: p.name,
        owner: person(p.owner),
        task: p.task,
        receipts: entries.length,
        last: entries[0]?.event,
        pending: pending.filter((r) => r.projectId === p.id).length,
        pendingIds: pending.filter((r) => r.projectId === p.id).map((r) => r.id),
        bindings:
          p.mode === '整版'
            ? p.refs.flatMap((id) =>
                db.releases
                  .filter((r) => r.releaseId === id)
                  .map(({ releaseId, productId, version }) => ({ releaseId, productId, version })),
              )
            : [],
      }
    }),
    tasks: pending
      .filter((x) => x.assignee === actor.id)
      .map((x) => ({ id: x.id, name: x.asset, receipt: x.receipt })),
  }
}
