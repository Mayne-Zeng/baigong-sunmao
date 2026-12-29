import { validIdentityWrite } from './identityResponse'
import { Failure, responseFailure, transportFailure } from './problems'
export { Failure } from './problems'
import { useQuery } from '@tanstack/react-query'
import type * as Wire from './wire'
import type { Session } from '@/work/types'
import type { TaskView, Projects } from '@/projects/model'

declare const __IDENTITY__: boolean
const identity = typeof __IDENTITY__ !== 'undefined' && __IDENTITY__
export function unavailable(): never {
  throw new Failure('NOT_FOUND', '无法访问指定内容，请核对地址或访问权限。')
}
async function fetchJson<T>(prefix: string, path: string, options: RequestInit = {}): Promise<T> {
  const write = (options.method ?? 'GET') !== 'GET' &&
    !(identity && ['assets/search', 'external-assets/resolve'].includes(path))
  try {
    const response = await fetch(prefix + path, {
      cache: 'no-store',
      redirect: 'error',
      ...options,
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(options.signal ? [options.signal] : [])]),
    })
    if (
      identity &&
      path === 'session' &&
      response.ok &&
      response.headers.get('X-Sunmao-Identity') !== 'local'
    )
      throw new Failure('TEMPORARY', '未连接本地账号服务，请核对启动方式。')
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      if (
        response.status === 401 ||
        (response.status === 403 &&
          body &&
          typeof body === 'object' &&
          'code' in body &&
          body.code === 'CSRF_INVALID')
      )
        window.dispatchEvent(new Event('session-ended'))
      throw responseFailure(
        response.status,
        body,
        path,
        write,
        identity ? 'identity' : prefix === '/api/sample/' ? 'sample' : 'mock',
      )
    }
    const body = await response.json()
    if (identity && write && !validIdentityWrite(path, body, options.body)) throw transportFailure(true)
    return body
  } catch (err) {
    if (err instanceof Failure || options.signal?.aborted) throw err
    throw transportFailure(write)
  }
}
export const request = <T>(path: string, options?: RequestInit) => fetchJson<T>('/api/v1/', path, options)
export const sample = <T>(path: string, options?: RequestInit) => fetchJson<T>('/api/sample/', path, options)

export async function readSession(signal?: AbortSignal): Promise<Session> {
  const s = await request<Wire.Session>('session', { signal })
  if (identity) {
    if (s.state !== 'authenticated') return { presetEnabled: false, ...s, identity: true }
    const details = await request<Pick<Session, 'actor' | 'presetEnabled'>>('identity/context', { signal })
    if (details.actor?.id !== s.personId) unavailable()
    return { ...s, ...details, actor: { ...details.actor!, canCreate: details.actor?.businessRoles?.includes('product') }, identity: true }
  }
  const details = await sample<Pick<Session, 'actor' | 'presetEnabled'>>('context', { signal })
  if (s.state === 'authenticated' ? details.actor?.id !== s.personId : !!details.actor) unavailable()
  return { ...s, ...details }
}
async function query(path: string, signal: AbortSignal): Promise<unknown> {
  if (identity) {
    if (path === 'session') return readSession(signal)
    if (path === 'work') {
      const [work, notes] = await Promise.all([
        request<object>('identity/work', { signal }),
        request<{ items: import('@/work/types').Note[] }>('intakes', { signal }),
      ])
      return { ...work, identity: true, transfers: [], notes: notes.items, proposals: [] }
    }
    if (path.startsWith('assets/')) return (await import('@/studio/localAssets')).localOriginal(path, signal)
    if (path === 'directory' || path.startsWith('directory/'))
      return (await import('@/studio/localAssets')).localDirectory(path.split('/')[1] ?? '', signal)
    return (await import('@/product/service')).productQuery(path, signal)
  }
  if (path === 'directory') return (await import('./projections')).directory(signal)
  if (path === 'operations') return (await import('./projections')).operations(signal)
  if (path.startsWith('packages/')) return (await import('./projections')).packageInfo(path, signal)
  if (path.startsWith('code/')) return (await import('./projections')).code(path, signal)
  if (path.startsWith('assets/')) return (await import('../studio/readAsset')).readAsset(path, signal)
  if (path.startsWith('issues/') || path.startsWith('instances/') || path.startsWith('imports/'))
    return request(path, { signal })
  if (/^(dependency-conflicts|conversations|requests|runs|agents|models)\//.test(path))
    return request(path, { signal })
  if (path === 'session') return readSession(signal)
  if (path === 'products') return (await import('./projections')).page(path, signal)
  if (path.startsWith('products/') || path.startsWith('releases/')) return request(path, { signal })
  if (path === 'projects') {
    const list = await (await import('./projections')).page('projects', signal)
    const projection = await sample<Projects>('projects', { signal })
    return { ...projection, list: projection.list.filter((x) => list.items.some((p) => p.id === x.id)) }
  }
  if (path.startsWith('projects/')) {
    const id = path.slice(9)
    const project = await request<Wire.Project>(path, { signal })
    if (project.id !== id) throw new Failure('BASIS_CHANGED', '无法核实项目、任务或本人连接，请重新读取。')
    const t = await sample<TaskView>(path, { signal })
    if (t.project.id !== id || t.project.name !== project.name) unavailable()
    return (await import('./projections')).projectInfo(t, signal)
  }
  return sample(path, { signal })
}
export function useRead<T>(path: string) {
  return useQuery({
    queryKey: ['workspace', path],
    // StrictMode remounts the first observer. Keep the initial cookie-issuing session read
    // shared until it settles so an abandoned request cannot replace the active CSRF cookie.
    queryFn: (ctx) => (identity && path === 'session' ? readSession() : query(path, ctx.signal)) as Promise<T>,
    // Session verifies identity on reconnect. Keep the loaded edit version until explicit refresh.
    refetchOnReconnect: (q) => path !== 'work' || q.state.data === undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function useWire<T>(path: string | undefined) {
  return useQuery({
    queryKey: ['workspace', path],
    enabled: !!path,
    queryFn: ({ signal }) => request<T>(path!, { signal }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
export function useLookup<T>(path: string, token: string, body: object | undefined) {
  return useQuery({
    queryKey: ['workspace', path, body],
    enabled: !!body,
    queryFn: ({ signal }) =>
      request<T>(path, {
        signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': token },
        body: JSON.stringify(body),
      }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
