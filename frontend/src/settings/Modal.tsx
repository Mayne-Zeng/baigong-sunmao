import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { DialogActionScope, useWork } from '@/work/Session'
import { useRef, type ReactNode } from 'react'

export function Modal({
  title,
  detail,
  drawer = false,
  returnFocus,
  close,
  children,
}: {
  title: string
  detail: string
  drawer?: boolean
  returnFocus?: Element | null
  close: () => void
  children: ReactNode
}) {
  const { busy, suspended } = useWork()
  // A pending write may belong to the page behind a read-only drawer.
  const locked = busy && !drawer
  const previous = useRef(returnFocus ?? document.activeElement)
  return (
    <DialogActionScope>
      <Dialog.Root
        open={!suspended}
        onOpenChange={(open) => {
          if (!open && !locked) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className="dialog settings-dialog"
            data-drawer={drawer || undefined}
            onCloseAutoFocus={(event) => {
              const target = previous.current
              if (target instanceof HTMLElement && target.isConnected) {
                event.preventDefault()
                target.focus({ preventScroll: true })
              }
            }}
          >
            <div className="settings-dialog-head" data-fn>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description className={drawer ? 'sr-only' : undefined}>{detail}</Dialog.Description>
              <Dialog.Close
                className="tool close-settings"
                data-fn-tip={drawer ? '关闭详情' : '关闭当前窗口'}
                disabled={locked}
                aria-label="关闭"
              >
                <X />
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </DialogActionScope>
  )
}
