import { useLocation } from '@tanstack/react-router'
import { versionTarget } from '@/location'
import { useCallback, createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react'

// Keep only viewport controls in the current authenticated tree, never business snapshots or draft bodies.
const Versions = createContext<{
  selected: ReadonlyMap<string, string>
  remember: (product: string, release: string) => void
}>({ selected: new Map(), remember: () => {} })
export function useVersions() {
  return useContext(Versions)
}
const HistoryView = createContext<Map<string, unknown> | undefined>(undefined)
export function ViewMemory({ children }: { children: ReactNode }) {
  const [entries] = useState(() => new Map<string, unknown>())
  const [selected, set] = useState(new Map<string, string>())
  const remember = useCallback((product: string, release: string) => {
    set((prev) => (prev.get(product) === release ? prev : new Map(prev).set(product, release)))
  }, [])
  return (
    <HistoryView.Provider value={entries}>
      <Versions.Provider value={{ selected, remember }}>{children}</Versions.Provider>
    </HistoryView.Provider>
  )
}
// A round trip through the original editor can span multiple revision routes.
// Only carry a route and an opaque view key. All controls stay in this session's map.
type ViewOrigin = { path: string; key: string }
declare module '@tanstack/react-router' {
  interface HistoryState {
    assistantProduct?: string
    projectConversation?: string
    idea?: { id: string; seq: number }
    memoTarget?: { product: string; edition: string; cap: string }
    draftFocus?: { id: string; product: string; focus: import('../product/views').Focus }
    assetRead?: boolean
    assetFrom?: ViewOrigin
    restoreView?: ViewOrigin
  }
}
export function useViewKey() {
  return useLocation({
    select: ({ pathname, state }) => {
      const resume = state.restoreView
      return resume?.path === pathname && typeof resume.key === 'string'
        ? resume.key
        : String(state.__TSR_key ?? state.__TSR_index)
    },
  })
}
export function useAssetReturn() {
  const from = useLocation({ select: (l) => l.state.assetFrom })
  if (!from || typeof from.path !== 'string' || typeof from.key !== 'string' || !from.path.startsWith('/'))
    return
  const target = versionTarget(from.path, location.origin)
  if (target) return { from, target }
}
export function useView<T>(name: string, initial: T, inherit = true): readonly [T, (value: T) => void] {
  const entries = useContext(HistoryView)
  const path = useLocation({ select: (l) => l.pathname })
  const route = path + '@' + useViewKey()
  const key = route + ':' + name
  // A new version inherits current controls. Back/forward restores the destination's own values.
  const read = (fallback: T) => (entries?.has(key) ? (entries.get(key) as T) : fallback)
  const [record, update] = useState(() => ({ key, value: read(initial) }))
  if (record.key !== key) update({ key, value: read(inherit ? record.value : initial) })
  useLayoutEffect(() => {
    if (!entries || key !== record.key) return
    entries.set(key, record.value)
    if (entries.size > 256) entries.delete(entries.keys().next().value!)
  }, [entries, key, record])
  return [record.value, (value: T) => update({ key, value })] as const
}
