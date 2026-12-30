import { Failure, request } from '@/shared/api'
import type * as W from '@/shared/wire'
import type { Fields, Person } from '@/work/types'
import type { FileEntry } from './model'

async function stage(headers: Fields, body: string, files: FileEntry[]) {
  const plan: W.ManifestPlan = { entry: 'index.md', files: [] }
  for (const file of [{ body, path: plan.entry }, ...files]) {
    const token = await request<W.FileToken>('files', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Idempotency-Key': crypto.randomUUID() },
      body: new TextEncoder().encode(file.body),
    })
    if (token.scan !== 'verified') throw new Failure('FILE_REJECTED', '文件未通过核对，请更换后重试。')
    plan.files.push({ relativeName: file.path, fileRef: token.fileRef, digest: token.digest })
  }
  const result = await request<W.StagedManifest>('asset-manifests', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(plan),
  })
  return result.manifestRef
}
export async function prepareAsset(
  op: string,
  f: Fields,
  a: Person,
  headers: Fields,
  ref: (kind: string, value: string, subject?: string) => Promise<string>,
) {
  const { id = '', body = '', revision = '', draftId = '', productId = '' } = f
  const asset = 'assets/' + encodeURIComponent(id)
  const assetVersion = Number(f.seq)
  const draftSeq = Number(f.draftSeq)
  const prepare = (
    operationId: string,
    path: string,
    body: unknown,
    message: string,
    scope: string,
    version?: number,
  ) => ({ operationId, path, body, message, scope, version })
  switch (op) {
    case 'registerAsset': {
      const sourceKey = await stage(headers, body, JSON.parse(f.files??'[]'))
      const dependency = f.dependency ?? ''
      const ownershipRef = await ref(
        'ownership',
        JSON.stringify({ owner: a.id, dependency, kind: f.kind, revision: f.dependencyRev }),
        sourceKey,
      )
      return prepare(
        op,
        'assets',
        {
          name: f.name!,
          category: f.category as W.Category,
          sourceNamespace: 'local',
          sourceKey,
          ownershipRef,
        } satisfies W.AssetCreate,
        '已登记并封存首版',
        'collection.registerAsset',
      )
    }
    case 'editAssetDraft':
    case 'newAssetDraft':
    case 'saveAssetFile': {
      const previous = JSON.parse(f.files ?? '[]') as FileEntry[]
      const files =
        op === 'saveAssetFile'
          ? [...previous.filter((x) => x.path !== f.path), { fileId: '', path: f.path!, body }]
          : previous
      const contentRef = await stage(headers, op === 'saveAssetFile' ? f.saved! : body, files)
      const message =
        op === 'saveAssetFile'
          ? '附件已保存到工作稿'
          : op === 'newAssetDraft'
            ? '已从历史修订起草'
            : '工作稿已保存，原件仍为原修订'
      if (!draftId)
        return prepare(
          'newAssetDraft',
          asset + '/drafts',
          { contentRef, baseRev: revision } satisfies W.DraftStart,
          message,
          id,
          assetVersion,
        )
      return prepare(
        'editAssetDraft',
        'asset-drafts/' + draftId,
        { action: 'save', contentRef, reason: 'manual' } satisfies W.DraftChange,
        message,
        draftId,
        draftSeq,
      )
    }
    case 'restore':
      return prepare(
        'editAssetDraft',
        'asset-drafts/' + draftId,
        { action: 'restore', pointId: f.point! } satisfies W.DraftChange,
        '已恢复至上次保存前',
        draftId,
        draftSeq,
      )
    case 'revise': {
      if (!draftId || f.saved !== body) throw new Failure('INVALID_INPUT', '请先保存当前输入并核对修订')
      const source = await request<W.Revision>(asset + '/revisions/' + encodeURIComponent(revision))
      const manifestRef = await stage(headers, body, JSON.parse(f.files ?? '[]'))
      return prepare(
        op,
        asset + '/revisions',
        {
          manifestRef,
          dependencies: source.dependencies,
          draftId,
          draftSeq,
          reason: f.reason?.trim() || '核对工作稿后封存',
        } satisfies W.RevisionInput,
        '新修订已封存，已发布清单保持原版',
        id,
        assetVersion,
      )
    }
    case 'addLocation':
      return prepare(
        op,
        asset + '/locations',
        {
          revision,
          provider: 'reference',
          objectRef: await ref('location', f.ref!),
          verificationRef: await ref('verification', body),
        } satisfies W.LocationInput,
        '已核实第二位置',
        id,
        assetVersion,
      )
    case 'listPublic':
      return prepare(
        op,
        'products/' + productId + '/public-assets',
        {
          assetId: id,
          listed: f.listed === 'true',
          decisionRef: await ref('listing', id, productId),
        } satisfies W.PublicListing,
        '已更新公共登记，版本清单未变',
        productId,
        Number(f.productSeq),
      )
  }
}
