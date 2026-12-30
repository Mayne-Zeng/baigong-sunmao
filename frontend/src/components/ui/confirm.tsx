import * as Dialog from '@radix-ui/react-dialog'
import { TriangleAlert } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from './button'

type Decision = {
  title: string
  detail: string
  action: string
  cancel?: string
  returnFocus?: HTMLElement | null
}
const Context = createContext<((decision: Decision) => Promise<boolean>) | null>(null)
export function useConfirm() {
  const ask = useContext(Context)
  if (!ask) throw Error('请在确认对话框的上下文中使用 useConfirm')
  return ask
}

export function ConfirmProvider({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  const [decision, set] = useState<Decision>()
  const resolve = useRef<((value: boolean) => void) | undefined>(undefined)
  const cancel = useRef<HTMLButtonElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const ask = useCallback(
    (next: Decision) => {
      if (disabled || resolve.current) return Promise.resolve(false)
      origin.current =
        next.returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
      return new Promise<boolean>((done) => {
        resolve.current = done
        set(next)
      })
    },
    [disabled],
  )
  const finish = useCallback((accepted: boolean) => {
    const done = resolve.current
    resolve.current = undefined
    set(undefined)
    done?.(accepted)
  }, [])
  // A confirmation opened inside an editor owns Escape before either dialog handles dismissal.
  useEffect(() => {
    if (!decision || !origin.current?.closest('[role="dialog"]')) return
    function cancelInner(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      finish(false)
    }
    window.addEventListener('keydown', cancelInner, true)
    return () => window.removeEventListener('keydown', cancelInner, true)
  }, [decision, finish])
  useEffect(() => {
    if (disabled) finish(false)
  }, [disabled, finish])
  useEffect(
    () => () => {
      resolve.current?.(false)
      resolve.current = undefined
    },
    [],
  )
  return (
    <Context.Provider value={ask}>
      {children}
      <Dialog.Root
        open={!!decision && !disabled}
        onOpenChange={(open) => {
          if (!open) finish(false)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className="dialog confirm-dialog"
            role="alertdialog"
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              cancel.current?.focus()
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (origin.current?.isConnected) origin.current.focus({ preventScroll: true })
            }}
          >
            <Dialog.Title>
              <TriangleAlert size={20} aria-hidden />
              {decision?.title}
            </Dialog.Title>
            <Dialog.Description>{decision?.detail}</Dialog.Description>
            <div className="actions">
              <Button type="button" ref={cancel} variant="outline" onClick={() => finish(false)}>
                {decision?.cancel ?? '取消'}
              </Button>
              <Button type="button" variant="danger" onClick={() => finish(true)}>
                {decision?.action}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Context.Provider>
  )
}
