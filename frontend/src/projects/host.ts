import { localCheck } from './returnPolicy'
import { Failure, request, sample } from '@/shared/api'
import type * as T from '@/shared/toolWire'
import type * as W from '@/shared/wire'
import type { Fields } from '@/work/types'

export type Host = {
  endpointKey: string
  access: string
  hostTaskProof: string
  task: string
  engineeringRef: string
  module: string
  linkId: string
  loadRef: string
}
type Tools = {
  project_context: T.project_context
  list_project_assets: T.list_project_assets
  search_project: T.search_project
  read_project_item: T.read_project_item
  related_project_items: T.related_project_items
  submit_confirmed_result: T.submit_confirmed_result
  get_result_receipt: T.get_result_receipt
  revoke_result: T.revoke_result
}
export function exchange(headers: Fields, grantId: string) {
  return sample<Host>('host', { method: 'POST', headers, body: JSON.stringify({ grantId }) })
}
export async function invoke<K extends keyof Tools>(
  h: Host,
  name: K,
  args: Tools[K]['input'],
): Promise<Tools[K]['output']> {
  const id = crypto.randomUUID()
  try {
    const res = await fetch('/mcp/' + h.endpointKey, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + h.access,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id, jsonrpc: '2.0', method: 'tools/call', params: { name, arguments: args } }),
    })
    const data = await res.json()
    if (!res.ok || data.error)
      throw new Failure(
        data.code ?? 'TOOL_FAILED',
        data.message ?? data.error?.message ?? '请重新核实原任务授权。',
      )
    if (data.id !== id || !data.result?.structuredContent) throw new Failure('TEMPORARY', '工具结果待核对。')
    return data.result.structuredContent
  } catch (e) {
    if (e instanceof Failure) throw e
    throw new Failure('TEMPORARY', '连接中断，请核查原任务。')
  }
}
export async function evidence(headers: Fields, f: Fields) {
  if (f.modelAllowed !== 'true') throw new Failure('MODEL_DENIED', '尚未获得模型使用许可')
  const h = await exchange(headers, f.grantId!)
  const resolution = await request<W.Page>('instances/' + f.instanceId + '/resolve', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      taskRef: h.task,
      engineeringRef: h.engineeringRef,
      module: h.module,
    } satisfies W.Resolve),
  })
  if (
    resolution.items.length !== 1 ||
    resolution.items[0]?.id !== h.linkId ||
    h.linkId !== f.linkId ||
    h.task !== f.taskRef
  )
    throw new Failure('AMBIGUOUS', '原任务与已选项目不一致，请重新确认。')
  const ctx = await invoke(h, 'project_context', { hostTaskProof: h.hostTaskProof })
  if (ctx.state !== 'ready' || ctx.taskRef !== h.task) throw new Failure('AMBIGUOUS', '请重新核实本次任务。')
  const { contextRef, tools } = ctx
  if (!tools.includes('read_project_item') || !tools.includes(f.focus ? 'list_project_assets' : 'search_project'))
    throw new Failure('SCOPE_EXPANSION', '工具范围已收窄，请核对项目配置')
  let item: T.list_project_assets['output']['items'][number] | undefined
  if (f.focus) {
    let cursor: string | undefined
    do {
      const page = await invoke(h, 'list_project_assets', { contextRef, cursor })
      item = page.items.find((x) => x.id === f.focus)
      cursor = page.next
    } while (!item && cursor)
  } else item = (await invoke(h, 'search_project', { contextRef, question: f.question! })).items[0]
  if (!item) throw new Failure('NOT_FOUND', '本任务没有匹配依据，请指定原件或转人工核实。')
  const source = await invoke(h, 'read_project_item', { contextRef, id: item.id })
  if (source.id !== item.id || source.revision !== item.revision || source.locatorRef !== item.locatorRef)
    throw new Failure('BASIS_CHANGED', '固定原件已变化。')
  return { sourceId: source.id, revision: source.revision, locationRef: source.locatorRef }
}
export async function submission(
  headers: Fields,
  f: Fields,
  ref: (kind: string, text: string, subject: string) => Promise<string>,
) {
  if (!f.event || f.confirm !== 'on' || !f.body?.trim() || !f.asset)
    throw new Failure('INVALID_INPUT', '请确认原任务、原件与回传正文')
  if (f.excerpt?.trim() && f.share !== 'on')
    throw new Failure('INVALID_INPUT', '请先允许提炼共享稿，或清空共享片段。')
  localCheck(f.storageKey!, f.kind!)
  const grantId = f.grantId!
  const host = await exchange(headers, grantId)
  const link = await request<W.Link>('projects/' + f.id + '/links/' + host.linkId)
  const target = link.targets.find((t) =>
    t.kind === 'artifact' ? f.asset === 'origin' : t.assetId === f.asset,
  )
  if (
    !target ||
    !link.loadedRefs.includes(host.loadRef) ||
    link.taskRef !== host.task ||
    host.task !== f.taskRef ||
    host.loadRef !== f.loadId
  )
    throw new Failure('BASIS_CHANGED', '实装已变更，请核对任务后重新提交。')
  const base = {
    eventId: f.event,
    task: host.task,
    engineeringRef: host.engineeringRef,
    module: host.module,
    sourceRev: target.expectedRev,
    returnGrantRef: grantId,
    segmentRef: await ref(
      'segment',
      JSON.stringify({
        target: target.id,
        kind: f.kind,
        previous: f.previous,
        audience: f.audience ?? 'product',
        condition: f.condition ?? '',
        excerpt: f.share === 'on' ? f.excerpt?.trim() : undefined,
      }),
      grantId,
    ),
    purpose: 'delivery',
    content: f.body,
    confirmed: true,
    returnAllowed: true,
    modelAllowed: f.modelAllowed === 'true',
    shareAllowed: f.share === 'on',
    linkId: link.id,
    loadedRevision: target.expectedRev,
    loadRef: host.loadRef,
  } as const
  const shape = async () => {
    if (link.scope.kind === 'initial' && target.kind === 'artifact')
      return { ...base, kind: 'initial', artifactRef: target.artifactRef } as const
    if (link.scope.kind === 'loan')
      return { ...base, kind: 'loan', loanRef: link.scope.id, assetKey: f.asset! } as const
    const p = await request<W.Project>('projects/' + f.id)
    for (const s of p.scopes) {
      const scope = await request<W.BoundScope>('projects/' + p.id + '/scopes/' + s.id)
      if (scope.kind !== 'package') continue
      if (p.scopes.length > 1 && !f.releaseId)
        throw new Failure('AMBIGUOUS', '请选择接收本次回传的产品版本。')
      if (f.releaseId && scope.releaseId !== f.releaseId) continue
      const release = await request<W.Release>('releases/' + scope.releaseId)
      const edition = await request<W.Edition>('releases/' + scope.releaseId + '/manifest')
      if (edition.pins.some((x) => x.assetId === f.asset && x.revision === target.expectedRev))
        return {
          ...base,
          kind: 'package',
          pid: release.productId,
          productVersion: release.version,
          assetKey: f.asset!,
        } as const
    }
    throw new Failure('BASIS_CHANGED', '请先核对采用范围')
  }
  const data = await shape()
  localCheck(f.storageKey!, f.kind!)
  const confirmationRef = await ref('confirmation', JSON.stringify(data), grantId)
  return { host, body: { ...data, confirmationRef } satisfies T.submit_confirmed_result['input'] }
}
