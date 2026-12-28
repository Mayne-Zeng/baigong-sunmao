import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { DialogActionScope, useWork } from '@/work/Session'
import { useRef, type ReactNode } from 'react'

export function Modal({
  title,
  detail,
  close,
  children,
}: {
  title: string
  detail: string
  close: () => void
  children: ReactNode
}) {
  const { busy, suspended } = useWork()
  const previous = useRef(document.activeElement)
  return (
    <DialogActionScope>
      <Dialog.Root
        open={!suspended}
        onOpenChange={(open) => {
          if (!open && !busy) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className="dialog settings-dialog"
            onCloseAutoFocus={(event) => {
              const target = previous.current
              if (target instanceof HTMLElement && target.isConnected) {
                event.preventDefault()
                target.focus({ preventScroll: true })
              }
            }}
          >
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description>{detail}</Dialog.Description>
            <Dialog.Close
              className="tool close-settings"
              data-fn-tip="关闭当前窗口"
              disabled={busy}
              aria-label="关闭"
            >
              <X />
            </Dialog.Close>
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </DialogActionScope>
  )
}
