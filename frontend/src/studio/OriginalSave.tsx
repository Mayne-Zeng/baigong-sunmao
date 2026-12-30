import { useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback } from '@/components/ui/feedback'
import { useAction, useWork } from '@/work/Session'
import type { DraftReceipt, Fields } from '@/work/types'
import { kinds } from '@/product/model'
import type { FileEntry, Original, Revision } from './model'
import { AssetSaveActions, VersionReview } from './library/AssetSave'
import { labelOf } from './library/Versions'
import type { Level } from '@/shared/version'
import { readEntries } from './entries'
import { OriginalDifferences } from './RevisionCompare'
import { originalChanges, sameFiles } from './originalChanges'
import { matchesSavedDraft, savePoint } from './draftReceipt'

type Review = {
  point: string
  body: string
  files: FileEntry[]
  changes: ReturnType<typeof originalChanges>
}

type Props = {
  asset: Original
  entryFormId: string
  current: Revision
  body: string
  files: FileEntry[]
  data: Fields
  draft: ReturnType<typeof useAction>
  conflict: boolean
  fileDirty: boolean
  reason: string
  setReason: (s: string) => void
  onDraft: () => void
  onVersion: () => void
  onBusy: (busy: boolean) => void
}

export function OriginalSave({
  asset,
  entryFormId,
  current,
  body,
  files,
  data,
  draft,
  conflict,
  fileDirty,
  reason,
  setReason,
  onDraft,
  onVersion,
  onBusy,
}: Props) {
  const { w, busy, suspended } = useWork()
  const local = !!w.identity
  const action = useAction()
  const client = useQueryClient()
  const [review, show] = useState<Review>()
  const [level, select] = useState<Level>()
  const [message, report] = useState('')
  const [saving, lock] = useState(false)
  const attempt = useRef<object | undefined>(undefined)
  const recovered = useRef<((next: Original) => void) | undefined>(undefined)
  useLayoutEffect(() => {
    if (busy || suspended || !recovered.current) return
    const finish = recovered.current
    recovered.current = undefined
    finish(asset)
  }, [busy, suspended, asset])
  const point = savePoint(asset)
  const changed = !asset.working || asset.draft !== body || !sameFiles(asset.draftFiles, files)
  const stale =
    !!review && (review.point !== point || review.body !== body || !sameFiles(review.files, files))
  const disabled = busy || conflict || saving || fileDirty
  const hint = conflict ? '请先核对其他窗口的修改' : fileDirty ? '请先处理附件内容' : undefined

  useLayoutEffect(() => {
    const interrupt = () => {
      attempt.current = undefined
    }
    if (suspended) interrupt()
    window.addEventListener('offline', interrupt)
    document.addEventListener('visibilitychange', interrupt)
    return () => {
      interrupt()
      window.removeEventListener('offline', interrupt)
      document.removeEventListener('visibilitychange', interrupt)
    }
  }, [suspended])

  function open() {
    if (disabled || review) return
    const entries = readEntries(asset.category, body)
    if (entries.invalid || entries.rows.some((row) => !row.cells[0]?.trim() || !row.cells[1]?.trim())) {
      const form = document.getElementById(entryFormId)
      if (form instanceof HTMLFormElement) {
        form.requestSubmit()
        if (entries.invalid)
          form
            .closest('.asset-author')
            ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="编辑原文"]')
            ?.focus()
      }
      return
    }
    select(undefined)
    report('')
    action.clear?.()
    show({ point, body, files, changes: originalChanges(asset.category, current, { body, files }) })
  }

  async function saveReviewedVersion() {
    const suggestion = review?.changes.suggestion
    if (!review || disabled || stale || !suggestion || attempt.current) return
    const token = {}
    attempt.current = token
    lock(true)
    onBusy(true)
    report('')
    try {
      let target = asset
      if (changed) {
        let receipt: DraftReceipt | undefined
        const ok = await action.run('editAssetDraft', { ...data, body }, (_, saved) => {
          receipt = saved
          // A later reconciliation may finish this draft, never a second command.
          if (attempt.current !== token || saved?.recovered || !saved) {
            recovered.current = (next) => {
              if (matchesSavedDraft(asset, next, saved, body, files, local)) {
                onDraft()
                show({ ...review, point: savePoint(next) })
              }
              report('已核实草稿保存结果。尚未生成新版本，请返回编辑并重新核对。')
            }
          }
        })
        if (!ok || receipt?.recovered) return
        const path = 'assets/' + asset.id + '/revisions/' + encodeURIComponent(current.revision)
        const state = client.getQueryState<Original>(['workspace', path])
        const fresh = state?.data
        if (
          attempt.current !== token ||
          document.hidden ||
          !navigator.onLine ||
          !fresh ||
          state.status !== 'success' ||
          state.fetchStatus !== 'idle' ||
          state.isInvalidated ||
          !matchesSavedDraft(asset, fresh, receipt, body, files, local)
        ) {
          report('草稿已保存，但未能核对同一份草稿。尚未生成新版本，请返回编辑重新核对。')
          return
        }
        target = fresh
        onDraft()
        show({ ...review, point: savePoint(target) })
        report('草稿已保存。')
      }
      if (!target.working || attempt.current !== token) return
      await action.run(
        'revise',
        {
          ...data,
          body,
          saved: body,
          seq: String(target.seq ?? 1),
          draftId: target.working.id,
          draftSeq: String(target.working.seq),
          contentRef: target.working.contentRef,
          draftDigest: target.draftDigest ?? '',
          baseRev: target.working.baseRev ?? current.revision,
          changeKind: level ?? suggestion.level,
          reason: reason.trim() || suggestion.message,
        },
        () => {
          show(undefined)
          report('')
          onVersion()
        },
        () => attempt.current === token && !document.hidden && navigator.onLine,
      )
    } finally {
      if (attempt.current === token) attempt.current = undefined
      lock(false)
      onBusy(false)
    }
  }

  const valid =
    !!body.trim() && !body.includes('\0') && files.every((f) => !!f.body.trim() && !f.body.includes('\0'))
  const changedVersion = !!review?.changes.suggestion
  return (
    <>
      <AssetSaveActions
        hint={hint}
        draft={{
          ...draft.button,
          disabled: disabled || !changed,
          onClick: () => void draft.run('editAssetDraft', { ...data, body }, onDraft),
        }}
        version={{ disabled, onClick: open }}
      />
      {review && !suspended && (
        <VersionReview
          description={asset.name + '　·　' + kinds[asset.category]}
          current={labelOf(current)}
          demoRevision={local ? undefined : 'V1.' + asset.revisions.length}
          suggested={review.changes.suggestion}
          override={level}
          change={select}
          reason={reason}
          onReason={(value) => {
            setReason(value)
            action.clear?.()
          }}
          loading={saving || action.button.loading}
          pending={action.pending}
          changed={changedVersion}
          disabled={disabled || stale || !valid || (!!message && !action.notice)}
          onClose={() => {
            action.clear?.('discard')
            show(undefined)
          }}
          onConfirm={() => void saveReviewedVersion()}
          notice={
            <>
              {!saving && message && <Feedback tone="info">{message}</Feedback>}
              {!saving && stale && !message && (
                <Feedback tone="warning">内容已更新，请返回编辑重新核对。</Feedback>
              )}
              {action.notice}
            </>
          }
        >
          {!valid && <Feedback>正文和附件须为非空文本，请返回编辑补充。</Feedback>}
          <OriginalDifferences changes={review.changes} />
        </VersionReview>
      )}
    </>
  )
}
