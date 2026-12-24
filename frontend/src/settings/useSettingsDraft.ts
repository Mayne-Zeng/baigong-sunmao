import { useState } from 'react'

// Keep only explicit edits in the mounted view. Untouched fields follow the latest read.
export function useSettingsDraft() {
  const [edits, set] = useState<Record<string, string>>({})
  function field(name: string, saved = '') {
    return {
      name,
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
  function committed(submitted: Record<string, string | undefined>) {
    // A new edit may already have been made while the request was in flight.
    set((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([key, value]) => submitted[key] !== value.trim())),
    )
  }
  return { field, committed }
}
