import { createContext, useCallback, useState, type ReactNode } from 'react'
import { useDiscard } from '@/components/ui/use-discard'
import { tabs, type Tab } from './views'

type Track = (field: string, changed: boolean) => void
export const UnsavedTabs = createContext<readonly Tab[]>([])
export const DraftEdits = createContext<Track | null>(null)

// Only retain a panel while it has uncommitted input. Its lifetime is bounded by
// the authenticated edition tree, never by browser storage or the query cache.
export function EditionPanels({ active, render }: { active: Tab; render: (tab: Tab) => ReactNode }) {
  const [dirty, set] = useState(new Map<string, Tab>())
  const track = useCallback((tab: Tab, field: string, changed: boolean) => {
    set((old) => {
      if (changed === old.has(field)) return old
      const next = new Map(old)
      if (changed) next.set(field, tab)
      else next.delete(field)
      return next
    })
  }, [])
  useDiscard(
    dirty.size > 0,
    '离开当前工作稿？',
    [...new Set(dirty.values())].join('、') + '有尚未保存的输入。离开后将放弃这些内容。',
    '放弃并离开',
  )
  const retained = new Set(dirty.values())
  return (
    <UnsavedTabs.Provider value={[...retained]}>
      {tabs.map(
        (tab) =>
          (tab === active || retained.has(tab)) && (
            <Panel key={tab} tab={tab} track={track} visible={tab === active}>
              {render(tab)}
            </Panel>
          ),
      )}
    </UnsavedTabs.Provider>
  )
}

function Panel({
  tab,
  track,
  visible,
  children,
}: {
  tab: Tab
  track: (tab: Tab, field: string, changed: boolean) => void
  visible: boolean
  children: ReactNode
}) {
  const update = useCallback<Track>((field, changed) => track(tab, field, changed), [tab, track])
  return (
    <DraftEdits.Provider value={update}>
      <div hidden={!visible}>{children}</div>
    </DraftEdits.Provider>
  )
}
