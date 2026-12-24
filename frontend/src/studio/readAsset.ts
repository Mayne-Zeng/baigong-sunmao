import type * as W from '@/shared/wire'
import { request, sample, unavailable } from '@/shared/api'
import type { Original } from './model'

async function text(id: string, signal: AbortSignal) {
  const meta = await request<W.Resource>('files/' + id, { signal })
  if (meta.contentRef !== id) unavailable()
  let result = '',
    offset = 0
  for (;;) {
    const chunk = await request<W.Content>('files/' + id + '/content?offset=' + offset, { signal })
    if (chunk.kind !== 'text') unavailable()
    result += chunk.text
    if (chunk.nextOffset === undefined) return result
    if (chunk.nextOffset <= offset) unavailable()
    offset = chunk.nextOffset
  }
}

export async function readAsset(path: string, signal: AbortSignal) {
  const id = path.split('/')[1]!
  const root = 'assets/' + id
  const [asset, detail] = await Promise.all([
    request<W.Asset>(root, { signal }),
    sample<Original>(root, { signal }),
  ])
  if (
    asset.id !== id ||
    detail.id !== id ||
    asset.seq !== (detail.seq ?? 1) ||
    asset.name !== detail.name ||
    asset.category !== detail.category
  )
    unavailable()
  const revision = path === root ? detail.revision : decodeURIComponent(path.split('/')[3]!)
  const r = detail.revisions.find((x) => x.revision === revision)
  if (!r || !asset.revisions.some((x) => x.revision === revision)) unavailable()
  const url = root + '/revisions/' + encodeURIComponent(revision)
  const [sealed, raw, draft] = await Promise.all([
    request<W.Revision>(url, { signal }),
    request<W.RawAsset>(url + '/original', { signal }),
    asset.drafts[0] ? request<W.AssetDraft>('asset-drafts/' + asset.drafts[0].id, { signal }) : undefined,
  ])
  if (
    !sealed.sealed ||
    sealed.assetId !== id ||
    sealed.revision !== revision ||
    raw.original.sourceId !== id ||
    raw.original.revision !== revision ||
    !raw.fileRefs.includes(raw.entryRef) ||
    sealed.files.length !== raw.fileRefs.length ||
    !sealed.files.every((x) => raw.fileRefs.includes(x.id)) ||
    draft?.seq !== detail.working?.seq ||
    draft?.id !== detail.working?.id ||
    (draft && draft.assetId !== id)
  )
    unavailable()
  const bodies = await Promise.all(
    sealed.files.map(async (file) => ({ fileId: file.id, path: file.label, body: await text(file.id, signal) })),
  )
  r.body = bodies.find((x) => x.fileId === raw.entryRef)?.body ?? unavailable()
  r.files = bodies.filter((x) => x.fileId !== raw.entryRef)
  if (r.locationId) {
    const session = await request<W.Session>('session', { signal })
    const location = await request<W.ExternalReference>('external-assets/resolve', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': session.csrfToken },
      body: JSON.stringify({
        reference: { sourceId: id, revision, locationRef: r.locationId },
        purpose: 'read',
      } satisfies W.AssetLookup),
    })
    if (location.id !== id || location.reference.locationRef !== r.locationId) unavailable()
    r.offline = !location.available
  }
  return { ...detail, seq: asset.seq, working: draft }
}
