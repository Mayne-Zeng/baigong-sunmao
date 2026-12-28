import { Failure, sample, request, unavailable } from './api'
import type * as W from './wire'
import type { Inbox } from '@/operations/model'
import type { Directory } from '@/product/model'
import type { PackageView } from '@/studio/model'

export async function page(path: string, signal: AbortSignal) {
  const items: W.Row[] = []
  const seen = new Set<string>()
  let next: string | undefined
  do {
    const result: W.Page = await request<W.Page>(path + (next ? '?cursor=' + encodeURIComponent(next) : ''), {
      signal,
    })
    if (!Array.isArray(result.items) || (result.next && seen.has(result.next))) unavailable()
    items.push(...result.items)
    next = result.next
    if (next) seen.add(next)
  } while (next)
  return { items }
}
export async function directory(signal: AbortSignal) {
  const [raw, list] = await Promise.all([sample<Directory>('directory', { signal }), page('assets', signal)])
  const assets = list.items.map((row) => {
    const details = raw.assets.find(
      (x) =>
        x.id === row.id && x.name === row.label && x.category === row.state && x.revision === row.revision,
    )
    return details ?? unavailable()
  })
  return { ...raw, assets }
}
export async function operations(signal: AbortSignal) {
  const [raw, work, review] = await Promise.all([
    sample<Inbox>('operations', { signal }),
    page('work-items', signal),
    page('candidates', signal),
  ])
  const items = work.items.map(
    (row) => raw.items.find((x) => x.id === row.id && x.seq === row.seq) ?? unavailable(),
  )
  const candidates = review.items.map(
    (row) => raw.candidates.find((x) => x.id === row.id && (x.seq ?? 1) === row.seq) ?? unavailable(),
  )
  return { ...raw, items, candidates }
}
export async function packageInfo(path: string, signal: AbortSignal) {
  const id = path.split('/')[1]
  const [view, e] = await Promise.all([
    sample<PackageView>(path, { signal }),
    request<W.Edition>('editions/' + id, { signal }),
  ])
  if (
    e.id !== id ||
    e.seq !== view.edition.seq ||
    e.productId !== view.edition.productId ||
    e.manifestRef !== view.edition.manifestRef
  )
    unavailable()
  if (view.previewId && view.review.preview && e.state === 'editing') {
    const result = await Promise.all([
      request<W.Preview>('previews/' + view.previewId, { signal }),
      request<W.PreviewDetail>('previews/' + view.previewId + '/manifest', { signal }),
    ]).catch((error) => {
      if (error instanceof Failure && error.code === 'PREVIEW_STALE') return null
      throw error
    })
    if (!result)
      return {
        ...view,
        edition: e,
        previewId: undefined,
        previewExpiresAt: undefined,
        previewEligible: false,
      }
    const [preview, detail] = result
    const matches = (item: W.Preview) =>
      item.previewId === view.previewId &&
      item.draftId === e.id &&
      item.seq === e.seq &&
      item.manifestRef === e.manifestRef &&
      item.expiresAt === view.previewExpiresAt
    if (
      !matches(preview) ||
      !matches(detail.preview) ||
      preview.eligible !== detail.preview.eligible ||
      detail.snapshot.id !== e.id ||
      detail.snapshot.productId !== e.productId ||
      detail.snapshot.seq !== e.seq ||
      detail.snapshot.manifestRef !== e.manifestRef
    )
      unavailable()
    return { ...view, edition: e, previewEligible: preview.eligible === true }
  }
  return { ...view, edition: e, previewEligible: false }
}
export async function code(path: string, signal: AbortSignal) {
  const e = await request<W.Edition>('editions/' + path.split('/')[1], { signal })
  if (e.state !== 'published') return sample(path, { signal })
  const [p, s] = await Promise.all([
    request<W.Product>('products/' + e.productId, { signal }),
    request<W.Session>('session', { signal }),
  ])
  const releaseId = p.releases.find((r) => r.label === e.version)?.id
  if (!releaseId) unavailable()
  const entries = await Promise.all(
    e.code.map(async (pin) => {
      const { repositoryRef, module, commitRef, adaptationRef } = pin
      const input: W.NewCommit = {
        kind: 'release',
        releaseId,
        repositoryRef,
        module,
        commitRef,
        locatorRef: adaptationRef,
      }
      const text = await request<W.Citation>('code/view', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
        body: JSON.stringify(input),
      })
      if (text.source.sourceId !== repositoryRef || text.source.revision !== commitRef) unavailable()
      return { repositoryRef, commitRef, path: module + '/version.ts', content: text.excerpt }
    }),
  )
  return { id: e.id, entries }
}

// Extra view labels come from the local directory. Check all actionable references against typed reads.
export async function projectInfo(t: import('@/projects/model').TaskView, signal: AbortSignal) {
  const { project: p } = t
  // A project can be received before this user has connected a task. An unconfirmed
  // connection must never expose task content, even if the sample includes it.
  const missingGrant = t.connection.read && !t.connection.grantId
  const c: typeof t.connection = missingGrant
    ? {
        project: t.connection.project,
        person: t.connection.person,
        epoch: t.connection.epoch,
        read: false,
        write: false,
        model: false,
        paused: false,
        memory: '',
      }
    : t.connection
  const read = <T>(path: string) => request<T>(path, { signal })
  const root = 'projects/' + p.id
  const [receipts, links, load, grant, setting, memory] = await Promise.all([
    page(root + '/receipts', signal),
    p.task ? page('instances/' + p.instanceId + '/links', signal) : undefined,
    p.task && p.installed
      ? read<W.IntegrationReceipt>(root + '/links/' + p.linkId + '/loads/' + p.loadId)
      : undefined,
    c.read && c.grantId ? read<W.GrantView>('connections/grants/' + c.grantId) : undefined,
    c.read ? read<W.ReturnSetting>('instances/' + p.instanceId + '/return-setting') : undefined,
    c.read && c.memoryId ? read<W.Memory>('memories/' + c.memoryId) : undefined,
  ])
  if (links && !links.items.some((x) => x.id === p.linkId && x.label === p.task)) unavailable()
  if (load && (load.id !== p.loadId || t.matches !== (load.state === 'verified'))) unavailable()
  if (
    c.read &&
    (!grant ||
      grant.id !== c.grantId ||
      grant.instanceId !== p.instanceId ||
      grant.state !== 'active' ||
      Date.parse(grant.expiresAt) <= Date.now() ||
      setting?.seq !== c.epoch ||
      setting.instanceId !== p.instanceId ||
      setting.paused !== c.paused)
  )
    unavailable()
  if (
    memory &&
    (memory.kind !== 'project' ||
      memory.id !== c.memoryId ||
      memory.instanceId !== p.instanceId ||
      memory.seq !== c.memorySeq)
  )
    unavailable()
  const visible = receipts.items.map((row) => {
    const r = t.receipts.find((r) => r.id === row.id && r.event === row.label && r.seq === row.seq)
    if (!r) unavailable()
    if (!missingGrant) return r
    const { id, event, project, owner, task, target, share, withdrawn, seq, state, time } = r
    return {
      id,
      event,
      project,
      owner,
      task,
      target,
      share,
      withdrawn,
      seq,
      state,
      time,
      body: '',
      corrections: [],
    }
  })
  return {
    ...t,
    items: c.read ? t.items : [],
    pendingReviews: c.read ? t.pendingReviews : undefined,
    receipts: visible,
    connection: {
      ...c,
      memory: memory?.content ?? '',
      write: !!setting?.returnAllowed,
      expiresAt: grant?.expiresAt,
    },
  }
}
