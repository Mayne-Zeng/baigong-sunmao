import { useState } from 'react'
import { useWork } from '@/work/Session'

// Keep only explicit edits in the mounted view. Untouched fields follow the latest read.
export function useSettingsDraft() {
  const { busy } = useWork()
  const [edits, set] = useState<Record<string, string>>({})
  function field(name: string, saved = '') {
    return {
      name,
      disabled: busy,
      value: edits[name] ?? saved,
      onValueChange(value: string) {
        set((prev) => {
          const next = { ...prev }
          if (value === saved) delete next[name]
          else next[name] = value
          return next
        })
      },
    }
  }
  function committed() {
    set({})
  }
  return { field, committed }
}
