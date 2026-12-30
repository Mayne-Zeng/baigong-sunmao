import { Failure, request, unavailable } from '@/shared/api'
import type { AssetInfo, Directory } from '@/product/model'
import type { AssetDraft, Dependency, FileToken, ManifestFile } from '@/shared/wire'
import type { Intent } from '@/work/commands'
import type { Fields } from '@/work/types'
import type { FileEntry, Original, Revision } from './model'

type LocalAsset = AssetInfo & { owner: string; hasDraft: boolean; canList: boolean }
type Snapshot = {
  assetId: string
  revision: string
  digest: string
  sealed: boolean
  files: FileEntry[]
  dependencies: Dependency[]
  backup: boolean
}

export async function localDirectory(productId: string, signal: AbortSignal): Promise<Directory> {
  const filter = productId ? '?filterRef=' + encodeURIComponent(productId) : ''
  const result = await request<{ items: LocalAsset[]; unavailable: boolean }>('assets' + filter, { signal })
  if (productId && result.items.some((item) => item.productIds?.[0] !== productId)) unavailable()
  return { titles: [], summaries: [], definitions: [], assets: result.items, unavailable: result.unavailable }
}

export async function localOriginal(path: string, signal: AbortSignal): Promise<Original> {
  const [, id, , fixed] = path.split('/')
  const root = 'assets/' + id
  const x = await request<Original & { draftId?: string }>(root + (fixed ? '?revision=' + fixed : ''), { signal })
  const revision = fixed ?? x.revision
  const current = x.revisions.find((r) => r.revision === revision)
  if (x.id !== id || !current || !x.productIds?.[0]) unavailable()
  const url = root + '/revisions/' + encodeURIComponent(revision)
  const [snapshot, raw, draft] = await Promise.all([
    request<Snapshot>(url, { signal }),
    request<{
      entryRef: string
      original: { sourceId: string; revision: string }
      fileRefs: string[]
      content: Record<string, string>
    }>(url + '/original', { signal }),
    x.draftId
      ? request<AssetDraft & { files: FileEntry[]; digest: string }>('asset-drafts/' + x.draftId, { signal }).catch((error) => {
          if (error instanceof Failure && error.code === 'STORAGE_UNAVAILABLE') return undefined
          throw error
        })
      : undefined,
  ])
  const files = snapshot.files.map((f) => ({ ...f, body: raw.content[f.path] ?? unavailable() }))
  if (!snapshot.sealed || snapshot.assetId !== id || snapshot.revision !== revision ||
      raw.original.sourceId !== id || raw.original.revision !== revision ||
      !files.some((f) => f.path === 'index.md' && f.fileId === raw.entryRef) ||
      files.length !== raw.fileRefs.length || files.some((f) => !raw.fileRefs.includes(f.fileId)) ||
      (draft && (draft.id !== x.draftId || draft.assetId !== id || draft.state !== 'editing'))) unavailable()
  const types = { runtime: '运行必需', verification: '验证必需', history: '说明引用' } as const
  Object.assign(current, {
    body: raw.content['index.md'],
    files: files.filter((f) => f.path !== 'index.md'),
    dependencies: snapshot.dependencies.map((e) => ({ ...e, kind: types[e.purpose] })),
    digest: snapshot.digest,
    localBackup: snapshot.backup,
  } satisfies Partial<Revision>)
  const entries = draft?.files ?? files
  return {
    ...x, working: draft, draftDigest: draft?.digest, savedFiles: entries, draftUnavailable: !!x.draftId && !draft,
    draft: draft && (draft.files.find((f) => f.path === 'index.md')?.body ?? unavailable()),
    draftFiles: draft?.files.filter((f) => f.path !== 'index.md'),
  }
}

const purpose = { 运行必需: 'runtime', 验证必需: 'verification', 说明引用: 'history' } as const
function dependencies(f: Fields) {
  return f.dependency ? [{
    assetId: f.dependency, revision: f.dependencyRev, locatorRef: 'index.md', conditionRef: 'always',
    purpose: purpose[f.kind as keyof typeof purpose],
  }] : []
}

export async function localAssetWrite(op: string, f: Fields, headers: Fields, intent: Intent) {
  if (!['registerAsset', 'saveAssetFile', 'newAssetDraft', 'editAssetDraft', 'revise',
    'restore', 'listPublic', 'addLocation'].includes(op)) return
  const { key } = intent
  const productId = f.productId!
  const id = op === 'registerAsset' ? key : f.id!
  const seq = Number(f.seq)
  const root = 'assets/' + id
  const write = (operationId: string, path: string, body: object, message: string, scope = id, version?: number) =>
    ({ operationId, path, body, message, scope, version,
      localRevision: ['registerAsset', 'revise', 'addLocation'].includes(operationId) })
  if (op === 'listPublic')
    return write(op, 'products/' + productId + '/public-assets', { assetId: id, listed: f.listed === 'true' },
      '已更新公共登记，版本清单未变', productId, Number(f.productSeq))
  if (op === 'addLocation')
    return write(op, root + '/locations', { provider: 'local', revision: f.revision, digest: f.digest },
      '本地第二位置已核实', id, seq)
  if (op === 'restore')
    return write('editAssetDraft', 'asset-drafts/' + f.draftId, { action: 'restore', pointId: f.point },
      '已恢复上次保存前的内容', f.draftId, Number(f.draftSeq))
  if (op === 'revise') {
    if (!f.draftId || f.body !== f.saved) throw new Failure('INVALID_INPUT', '请先保存当前输入并核对修订。')
    const base = await request<Snapshot>(root + '/revisions/' + f.baseRev)
    if (base.assetId !== id || base.revision !== f.baseRev || !base.sealed) unavailable()
    return write(op, root + '/revisions', {
      draftId: f.draftId, draftSeq: Number(f.draftSeq), manifestRef: f.contentRef,
      revision: String(Number(f.revision) + 1), digest: f.draftDigest,
      dependencies: base.dependencies.map(({assetId,revision,purpose,conditionRef,locatorRef})=>({assetId,revision,purpose,conditionRef,locatorRef})), reason: f.reason?.trim() || '修订了原件内容',changeKind:f.changeKind,
    }, '新修订已封存，原修订仍可查阅', id, seq)
  }

  // Each upload and the complete manifest have independent keys derived from the original intent.
  const previous: FileEntry[] = JSON.parse(f.previous ?? '[]')
  const attachments: FileEntry[] = JSON.parse(f.files ?? '[]')
  if (op === 'saveAssetFile') {
    if (f.path === 'index.md') throw new Failure('FILE_REJECTED', '请在原文编辑区修改正文。')
    const file = attachments.find((v) => v.path === f.path)
    if (file) file.body = f.body!
    else attachments.push({ path: f.path!, body: f.body!, fileId: '' })
  }
  const entries = [{ path: 'index.md', body: op === 'saveAssetFile' ? f.saved! : f.body! }, ...attachments]
  if (entries.some((file) => !file.body?.trim() || file.body.includes('\0')) ||
      entries.reduce((sum, file) => sum + new TextEncoder().encode(file.body).length, 0) > 4 * 1024 * 1024)
    throw new Failure('FILE_REJECTED', '请使用非空文本文件，整份原件内容不超过 4 MiB。')
  if (f.category === 'skill' && !entries.some((entry) => entry.path === 'SKILL.md'))
    throw new Failure('FILE_REJECTED', '技能目录根部需要 SKILL.md，请先创建或导入。')
  const files: ManifestFile[] = []
  for (const [i, file] of entries.entries()) {
    const prior = previous.find((entry) => entry.path === file.path && entry.body === file.body)
    if (!prior?.digest) intent.staging = { operationId: 'stageFile', key: key + '-' + i }
    const token = prior?.digest ? { fileRef: prior.fileId, digest: prior.digest } : await request<FileToken>(
      'files?' + new URLSearchParams({ productId, assetId: id }), {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Idempotency-Key': key + '-' + i },
        body: new TextEncoder().encode(file.body),
      })
    files.push({ fileRef: token.fileRef, digest: token.digest, relativeName: file.path })
  }
  intent.staging = { operationId: 'prepareManifest', key: key + '-manifest' }
  const { manifestRef, digest } = await request<{ manifestRef: string; digest: string }>('asset-manifests', {
    method: 'POST', headers: { ...headers, 'Idempotency-Key': key + '-manifest' },
    body: JSON.stringify({ productId, assetId: id, entry: 'index.md', files }),
  })
  delete intent.staging
  if (op === 'registerAsset')
    return write(op, 'assets', {
      productId, assetId: id, digest, revision: '1', name: f.name, category: f.category, sourceNamespace: 'local', sourceKey: manifestRef,
      dependencies: dependencies(f), listed: f.action === 'public',
    }, '已登记并封存首版', 'collection.registerAsset', f.action === 'public' ? Number(f.productSeq) : undefined)
  if (f.draftId && op !== 'newAssetDraft')
    return write('editAssetDraft', 'asset-drafts/' + f.draftId,
      { action: 'save', reason: 'manual', contentRef: manifestRef }, '工作稿已保存', f.draftId, Number(f.draftSeq))
  return write('newAssetDraft', root + '/drafts', { baseRev: f.revision, contentRef: manifestRef },
    '已保存为工作稿，封存修订不变', id, seq)
}
