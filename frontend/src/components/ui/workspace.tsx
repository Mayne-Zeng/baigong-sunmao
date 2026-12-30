import { useRef, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { Button } from './button'
import './workspace.css'

/** Keep identity, state and the object's actions together across read, edit and history. */
export function ObjectBar({
  title,
  icon,
  meta,
  status,
  actions,
  sticky = false,
}: {
  title: string
  icon: ReactNode
  meta?: ReactNode
  status?: ReactNode
  actions?: ReactNode
  sticky?: boolean
}) {
  return (
    <div className={'object-bar page-head' + (sticky ? ' object-sticky' : '')}>
      <div className="object-identity">
        <span className="object-mark" aria-hidden>
          {icon}
        </span>
        <div className="object-info">
          <div className="object-title">
            <h1>{title}</h1>
            {status}
          </div>
          {meta && <div className="object-meta">{meta}</div>}
        </div>
      </div>
      {actions && (
        <div className="object-actions" data-fn>
          {actions}
        </div>
      )}
    </div>
  )
}

/** A rail and its dependent content are a single workspace, with independent scroll owners. */
export function WorkSplit({
  rail,
  children,
  className = '',
}: {
  rail: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={'work-split panel ' + className}>
      <div className="work-rail">{rail}</div>
      <div className="work-detail">{children}</div>
    </div>
  )
}

export function TaskDialog({
  title,
  description,
  children,
  actions,
  blocked,
  onClose,
  busy = false,
  wide = false,
  open = true,
}: {
  title: string
  description?: string
  children: ReactNode
  actions?: ReactNode
  blocked?: ReactNode
  onClose: () => void
  busy?: boolean
  wide?: boolean
  open?: boolean
}) {
  const previous = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLDivElement>(null)
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(show) => {
        if (!show && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay task-shade" />
        <Dialog.Content
          ref={content}
          className={'task-dialog' + (wide ? ' task-wide' : '')}
          onOpenAutoFocus={(event) => {
            previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
            const first = content.current?.querySelector<HTMLElement>('[data-initial-focus]')
            if (first) {
              event.preventDefault()
              first.focus()
            }
          }}
          onCloseAutoFocus={(event) => {
            if (previous.current?.isConnected) {
              event.preventDefault()
              previous.current.focus({ preventScroll: true })
            }
          }}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            // Nested selects own the first Escape, even across separate Radix layers.
            if (busy || content.current?.querySelector('button[role="combobox"][aria-expanded="true"]'))
              e.preventDefault()
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="task-title">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <Button type="button" size="compact" variant="subtle" aria-label="关闭" disabled={busy}>
                <X />
              </Button>
            </Dialog.Close>
          </div>
          {blocked && <div className="task-blocked">{blocked}</div>}
          <div className="task-body" inert={!!blocked}>
            {children}
          </div>
          {actions && (
            <div className="task-actions" inert={!!blocked} data-fn>
              {actions}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
