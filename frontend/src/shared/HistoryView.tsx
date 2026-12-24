import { useLocation } from '@tanstack/react-router'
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
export function useView<T>(name: string, initial: T) {
  const entries = useContext(HistoryView)
  const route = useLocation({ select: (l) => l.pathname + '@' + (l.state.__TSR_key ?? l.state.__TSR_index) })
  const key = route + ':' + name
  // A new version inherits current controls. Back/forward restores the destination's own values.
  const read = (fallback: T) => (entries?.has(key) ? (entries.get(key) as T) : fallback)
  const [record, update] = useState(() => ({ key, value: read(initial) }))
  if (record.key !== key) update({ key, value: read(record.value) })
  useLayoutEffect(() => {
    if (!entries || key !== record.key) return
    entries.set(key, record.value)
    if (entries.size > 256) entries.delete(entries.keys().next().value!)
  }, [entries, key, record])
  return [record.value, (value: T) => update({ key, value })] as const
}
