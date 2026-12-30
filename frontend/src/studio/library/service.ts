import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { useLayoutEffect, useRef, useState } from 'react'
import { Failure, request } from '@/shared/api'
import { useWork } from '@/work/Session'
import { initialContent, types } from '../typed'

export type Summary = {
  versionLabel?: string
  id: string
  name: string
  description: string
  seq: number
  version: number | null
  draft: boolean
  type: string
  imported: boolean
  saved: string
}
export type Catalog = { items: Summary[]; replica: boolean }
export type Original = {
  uploader?: string
  id: string
  path: string
  origin: string
  sha: string
  size: number
  received: string
}
export type Raw = Original & {
  content: string
  text: boolean
  entries?: { path: string; content: string; text: boolean }[]
}
export type Entry = {
  path: string
  kind: 'typed' | 'text' | 'binary'
  body: string
  source: string
  member: string
}
export type Content = {
  schema: 1
  entry: string
  files: Entry[]
  imports: { source: string; mapping: string }[]
}
export type Dependency = {
  versionLabel?: string
  asset: string
  version: number
  purpose: string
  name?: string
  type?: string
}
export type Form = { name: string; description: string; content: Content; links: Dependency[] }
export type Point = {
  versionLabel?: string
  key: number
  version: number | null
  reason: string
  author: string
  saved: string
  name: string
  description: string
  digest: string
  replicated: boolean
}
export type Snapshot = Point & Form & { id: string; sources: Original[] }
export type RecordView = {
  id: string
  type: string
  seq: number
  owner: string
  replica: boolean
  points: Point[]
}
export type Receipt = {
  id: string
  seq: number
  digest: string
  revision?: string
  size?: number
  traceId: string
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    libraryPublished?: { account: string; id: string; key: number; digest: string }
    libraryKey?: string
    libraryDirect?: boolean
    historyMode?: 'read' | 'info' | 'comparison'
    historyBase?: string
    libraryCompare?: number
    libraryReturnVersion?: string
    libraryPath?: '/assets' | '/assets/products'
    libraryType?: string
    libraryRestore?: number
    librarySource?: string
  }
}

export function useLibraryState() {
  return useLocation({ select: (loc) => loc.state })
}
export function useLibrary<T>(path: string, enabled = true) {
  const { a } = useWork()
  return useQuery({
    queryKey: ['workspace', 'library', a.id, path],
    queryFn: ({ signal }) => request<T>('library' + path, { signal }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled,
  })
}
export function typeName(code: string) {
  return types.find((t) => t.id === code)?.name ?? code
}
export function date(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}
export function size(n: number) {
  return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
}
export function initial(type: string): Content {
  const entry =
    type === '05.03'
      ? 'SKILL.md'
      : type === '05.02'
        ? 'AGENTS.md'
        : type === '03.02'
          ? 'flow.mmd'
          : type === '03.05'
            ? 'openapi.yaml'
            : types.find((t) => t.id === type)?.structured
              ? 'data.json'
              : 'index.md'
  return {
    schema: 1,
    entry,
    files: [{ path: entry, kind: 'typed', body: initialContent(type), source: '', member: '' }],
    imports: [],
  }
}
export function bytes(base64: string) {
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < output.length; i++) output[i] = raw.charCodeAt(i)
  return output
}
export function base64(data: Uint8Array) {
  let raw = ''
  for (let offset = 0; offset < data.length; offset += 32768)
    raw += String.fromCharCode(...data.subarray(offset, offset + 32768))
  return btoa(raw)
}
// The session keeps editors mounted while it verifies access. End reads from the
// previous session window, including follow-up work after a write receipt arrives.
export function useSourceAccess(blocked = false) {
  const { suspended } = useWork()
  const access = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    if (suspended || blocked) return
    const controller = new AbortController()
    access.current = controller
    return () => {
      controller.abort(new Error('读取已暂停，请重新选择原件。'))
      access.current = null
    }
  }, [suspended, blocked])
  return access
}

export function getSource(id: string, signal: AbortSignal, unpack = false) {
  signal.throwIfAborted()
  return request<Raw>('library/sources/' + id + (unpack ? '?unpack=true' : ''), { signal }).then((result) => {
    signal.throwIfAborted()
    if (result.id !== id) throw Error('原件标识有变，请重新读取。')
    return result
  })
}
export function download(name: string, data: Uint8Array) {
  const link = document.createElement('a')
  link.download = name.split('/').at(-1) || '原件'
  link.href = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/octet-stream' }))
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

type Operation = 'createPersonal' | 'savePersonal' | 'receiveSource' | 'copyPersonal'
type Pending = { op: Operation; scope: string; key: string; path: string; body: string; version?: number }
export const explain = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重试。')
export function useWrite() {
  const { s } = useWork()
  const unresolved = useRef<Pending | undefined>(undefined)
  const [pending, setPending] = useState(false)
  async function send(
    op: Operation,
    path: string,
    body: unknown,
    id?: string,
    version?: number,
  ): Promise<Receipt> {
    const json = JSON.stringify(body)
    const item = unresolved.current ?? {
      op,
      scope: id ?? 'collection.' + op,
      key: crypto.randomUUID(),
      path,
      body: json,
      version,
    }
    if (item.path !== path || item.body !== json || item.version !== version)
      throw Error('上次操作结果待核，请先核对原操作。')
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-CSRF-TOKEN': s.csrfToken,
    }
    try {
      const data = await request<Receipt>(path, {
        method: 'POST',
        headers: {
          ...headers,
          'Idempotency-Key': item.key,
          ...(version ? { 'If-Match': '"' + version + '"' } : {}),
        },
        body: json,
      })
      unresolved.current = undefined
      setPending(false)
      return data
    } catch (e) {
      if (!(e instanceof Failure && e.code === 'RESULT_UNKNOWN')) {
        // A definitive rejection of the original POST resolves its uncertainty.
        // Errors from lookup() itself keep the same receipt and recovery actions.
        if (
          e instanceof Failure &&
          [
            'VERSION_CHANGED',
            'FILE_REJECTED',
            'DEPENDENCY_CONFLICT',
            'KEY_CONFLICT',
            'INVALID_INPUT',
            'IF_MATCH_REQUIRED',
            'NOT_FOUND',
            'BASIS_CHANGED',
          ].includes(e.code)
        ) {
          unresolved.current = undefined
          setPending(false)
        }
        throw e
      }
      unresolved.current = item
      setPending(true)
      return lookup()
    }
  }
  async function lookup(): Promise<Receipt> {
    const item = unresolved.current
    if (!item) throw Error('没有待核操作。')
    const answer = await request<{ state: string; result?: Receipt }>('commands/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
      body: JSON.stringify({ operationId: item.op, scope: item.scope, key: item.key }),
    })
    if (answer.state !== 'committed' || !answer.result)
      throw Error('尚未查到提交结果，可以重新核对或用同一请求重试。')
    unresolved.current = undefined
    setPending(false)
    return answer.result
  }
  return {
    send,
    pending,
    lookup,
    retry: () => {
      const item = unresolved.current!
      return send(item.op, item.path, JSON.parse(item.body), item.scope, item.version)
    },
  }
}
