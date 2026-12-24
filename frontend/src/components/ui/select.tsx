import * as Picker from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import {
  Fragment,
  Children,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Field } from './field'
import { cn } from '@/lib/utils'

type Props = {
  'aria-label': string
  children: ReactNode
  value?: string | number
  defaultValue?: string | number
  name?: string
  field?: boolean
  className?: string
  disabled?: boolean
  required?: boolean
  onValueChange?: (value: string) => void
}
type Choice = { value: string; label: string; disabled?: boolean; group?: string; detail?: string }

// Option declarations are data. Only the Radix trigger and menu are interactive.
function choices(children: ReactNode, group?: string): Choice[] {
  return Children.toArray(children).flatMap((node) => {
    if (
      !isValidElement<{
        value?: string | number
        children: ReactNode
        label?: string
        disabled?: boolean
        'data-detail'?: string
      }>(node)
    )
      return []
    if (node.type === 'optgroup') return choices(node.props.children, node.props.label)
    const label = Children.toArray(node.props.children).join('').trim()
    return [
      {
        value: String(node.props.value ?? label),
        label,
        disabled: node.props.disabled,
        group,
        detail: node.props['data-detail'],
      },
    ]
  })
}

export function Select({ field, ...props }: Props) {
  if (field) return <Field caption={props['aria-label']}>{(id) => <Control {...props} id={id} />}</Field>
  return <Control {...props} />
}
function Control({
  id,
  children,
  name,
  value,
  defaultValue,
  onValueChange,
  disabled,
  required,
  className,
  'aria-label': label,
}: Props & { id?: string }) {
  const items = choices(children)
  const [local, set] = useState(defaultValue)
  const [open, toggle] = useState(false)
  const [invalid, mark] = useState(false)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const firstMove = useRef(0)
  const wasOpen = useRef(false)
  useLayoutEffect(() => {
    if (wasOpen.current && !open) trigger.current?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open])
  const selected =
    items.find((x) => x.value === String(value ?? local ?? defaultValue)) ?? items.find((x) => !x.disabled)
  const current = selected?.value ?? ''
  const inactive = disabled || !items.some((x) => !x.disabled)
  useEffect(() => {
    const form = trigger.current?.form
    if (!form) return
    const reset = () => {
      set(defaultValue)
      mark(false)
      toggle(false)
    }
    const validate = (event: SubmitEvent) => {
      if (required && !current && !trigger.current?.matches(':disabled')) {
        if (!event.defaultPrevented) trigger.current?.focus()
        mark(true)
        event.preventDefault()
      }
    }
    form.addEventListener('reset', reset)
    form.addEventListener('submit', validate)
    return () => {
      form.removeEventListener('reset', reset)
      form.removeEventListener('submit', validate)
    }
  }, [defaultValue, current, required])
  useEffect(() => {
    if (inactive) toggle(false)
  }, [inactive])

  return (
    <Picker.Root
      open={open && !inactive}
      onOpenChange={(next) => {
        if (!next) firstMove.current = 0
        toggle(next)
      }}
      disabled={inactive}
      value={'v:' + current}
      onValueChange={(next) => {
        const raw = next.slice(2)
        if (value === undefined) set(raw)
        mark(false)
        onValueChange?.(raw)
      }}
    >
      {name && <input type="hidden" name={name} value={current} disabled={inactive} />}
      <Picker.Trigger
        ref={trigger}
        className={cn('select-trigger', className)}
        id={id}
        data-value={current}
        aria-label={label}
        aria-required={required}
        aria-describedby={invalid && !current && id ? id + '-issue' : undefined}
        aria-invalid={(invalid && !current) || undefined}
        title={selected?.label || label}
        onKeyDown={(e) => {
          if (!open && !e.altKey) firstMove.current = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        }}
      >
        <Picker.Value>{selected?.label || '暂无可选项'}</Picker.Value>
        <Picker.Icon asChild>
          <ChevronDown size={16} aria-hidden />
        </Picker.Icon>
      </Picker.Trigger>
      {invalid && !current && (
        <small role="alert" id={id ? id + '-issue' : undefined} className="field-error">
          请选择{label}
        </small>
      )}
      <Picker.Portal>
        <Picker.Content
          className="select-menu"
          position="popper"
          align="start"
          sideOffset={5}
          collisionPadding={10}
          aria-label={label + '的选项'}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
          onFocusCapture={(e) => {
            const step = firstMove.current
            if (!step) return
            const nodes = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not([data-disabled])'),
            )
            const index = nodes.indexOf(e.target as HTMLElement)
            if (index < 0) return
            firstMove.current = 0
            nodes[index + step]?.focus({ preventScroll: false })
          }}
        >
          <Picker.ScrollUpButton className="select-scroll">
            <ChevronUp size={14} />
          </Picker.ScrollUpButton>
          <Picker.Viewport className="select-viewport">
            {items.map((item, i) => (
              <Fragment key={item.value}>
                {item.group && items[i - 1]?.group !== item.group && (
                  <div className="select-group" role="presentation">
                    {item.group}
                  </div>
                )}
                <Picker.Item
                  className="select-option"
                  value={'v:' + item.value}
                  data-value={item.value}
                  textValue={item.label}
                  disabled={item.disabled}
                >
                  <Picker.ItemText>{item.label}</Picker.ItemText>
                  {item.detail && <small className="option-detail">{item.detail}</small>}
                  <Picker.ItemIndicator>
                    <Check size={15} strokeWidth={2.2} />
                  </Picker.ItemIndicator>
                </Picker.Item>
              </Fragment>
            ))}
          </Picker.Viewport>
          <Picker.ScrollDownButton className="select-scroll">
            <ChevronDown size={14} />
          </Picker.ScrollDownButton>
        </Picker.Content>
      </Picker.Portal>
    </Picker.Root>
  )
}
