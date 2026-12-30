import type { DraftReceipt } from '@/work/types'
import type { FileEntry, Original } from './model'
import { sameFiles } from './originalChanges'

export function savePoint(x: Original) {
  return [x.revision, x.seq, x.working?.id, x.working?.seq, x.working?.contentRef].join('/')
}

// A successful draft POST is not permission to seal whatever is now at the head.
// Require the exact manifest and sequences that the confirmed edit could have produced.
export function matchesSavedDraft(
  initial: Original,
  fresh: Original | undefined,
  receipt: DraftReceipt | undefined,
  body: string,
  files: FileEntry[],
  identity: boolean,
) {
  const draft = fresh?.working
  if (!fresh || !receipt || !draft || !receipt.contentRef || !receipt.id) return false
  const first = !initial.working
  return (
    fresh.id === initial.id &&
    fresh.category === initial.category &&
    fresh.revision === initial.revision &&
    fresh.seq === (initial.seq ?? 1) + (first ? 1 : 0) &&
    (identity
      ? fresh.editable && !!fresh.draftDigest && fresh.productIds?.[0] === initial.productIds?.[0]
      : fresh.owner === initial.owner) &&
    !fresh.draftUnavailable &&
    draft.state === 'editing' &&
    draft.assetId === initial.id &&
    (first || draft.id === initial.working?.id) &&
    draft.id === receipt.id &&
    draft.seq === receipt.seq &&
    draft.seq === (initial.working?.seq ?? 0) + 1 &&
    draft.contentRef === receipt.contentRef &&
    draft.baseRev === (initial.working?.baseRev ?? initial.revision) &&
    fresh.draft === body &&
    sameFiles(fresh.draftFiles, files)
  )
}
