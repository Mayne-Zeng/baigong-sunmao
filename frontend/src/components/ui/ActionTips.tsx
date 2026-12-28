import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// One layer for title actions, including controls inside Radix portals.
const selector =
  '[data-fn-tip], .tool[aria-label], .action-icon, [data-fn] :is(button,a):not([role=combobox])'
function action(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>(selector) : null
}

export function ActionTips() {
  const id = useId()
  const tip = useRef<HTMLDivElement>(null)
  const [anchor, show] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let timer: number | undefined
    function hide() {
      window.clearTimeout(timer)
      show(null)
    }
    function enter(event: PointerEvent | FocusEvent) {
      const next = action(event.target)
      if (!next || next === action(event.relatedTarget)) return
      if (event.type === 'focusin' && !next.matches(':focus-visible')) return
      hide()
      timer = window.setTimeout(
        () => {
          if (
            next.isConnected &&
            !next.matches('[data-state=open]') &&
            !next.closest('[inert],[aria-hidden=true]')
          )
            show(next)
        },
        event.type === 'focusin' ? 0 : 240,
      )
    }
    function leave(event: PointerEvent | FocusEvent) {
      if (action(event.target) !== action(event.relatedTarget)) hide()
    }
    const abort = new AbortController()
    const options = { capture: true, signal: abort.signal }
    document.addEventListener('pointerover', enter, options)
    document.addEventListener('pointerout', leave, options)
    document.addEventListener('focusin', enter, options)
    document.addEventListener('focusout', leave, options)
    for (const type of ['pointerdown', 'keydown', 'scroll', 'resize', 'blur'])
      window.addEventListener(type, hide, options)
    return () => {
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [])
  const text = anchor?.dataset.fnTip || anchor?.getAttribute('aria-label') || anchor?.textContent?.trim()
  useLayoutEffect(() => {
    const box = tip.current
    if (!box || !anchor) return
    const rect = anchor.getBoundingClientRect()
    const center = rect.left + (rect.width - box.offsetWidth) / 2
    box.style.left = Math.max(8, Math.min(center, innerWidth - box.offsetWidth - 8)) + 'px'
    box.style.top =
      (rect.top < box.offsetHeight + 16 ? rect.bottom + 7 : rect.top - box.offsetHeight - 7) + 'px'
    const previous = anchor.getAttribute('aria-describedby')
    anchor.setAttribute('aria-describedby', [previous, id].filter(Boolean).join(' '))
    const observer = new ResizeObserver(() => {
      if (!anchor.getClientRects().length) show(null)
    })
    observer.observe(anchor)
    return () => {
      observer.disconnect()
      if (previous) anchor.setAttribute('aria-describedby', previous)
      else anchor.removeAttribute('aria-describedby')
    }
  }, [anchor, id, text])
  return text
    ? createPortal(
        <div ref={tip} id={id} role="tooltip" className="action-tip">
          {text}
        </div>,
        document.body,
      )
    : null
}
