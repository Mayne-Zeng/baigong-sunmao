import { useFieldIssue } from './form'
import * as Popover from '@radix-ui/react-popover'
import * as Picker from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import {
  Fragment,
  useId,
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
  searchable?: boolean
  className?: string
  disabled?: boolean
  tip?: string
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
  tip,
  searchable,
  'aria-label': label,
}: Props & { id?: string }) {
  const items = choices(children)
  const [local, set] = useState(defaultValue)
  const [open, toggle] = useState(false)
  const { check, edit, hint } = useFieldIssue()
  const trigger = useRef<HTMLButtonElement | null>(null)
  // Keep a popup inside the containing task's keyboard focus boundary.
  const [host, setHost] = useState<HTMLElement>()
  const openMenu = (show: boolean) => {
    if (show) setHost(trigger.current?.closest<HTMLElement>('.task-dialog') ?? undefined)
    toggle(show)
  }
  const closeMenu = (event: KeyboardEvent) => {
    if (host) {
      event.preventDefault()
      if (!event.isComposing) toggle(false)
    }
  }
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
      toggle(false)
    }
    form.addEventListener('reset', reset)
    return () => form.removeEventListener('reset', reset)
  }, [defaultValue])
  const previous = useRef(current)
  useLayoutEffect(() => {
    if (previous.current === current) return
    previous.current = current
    if (trigger.current) edit?.(trigger.current)
  }, [current, edit])
  useEffect(() => {
    if (inactive) toggle(false)
  }, [inactive])

  if (searchable && items.length > 8) {
    return (
      <>
        {name && <input type="hidden" name={name} value={current} disabled={inactive} />}
        <Popover.Root modal open={open && !inactive} onOpenChange={openMenu}>
          <Popover.Trigger asChild>
            <button
              ref={trigger}
              type="button"
              role="combobox"
              aria-haspopup="dialog"
              aria-expanded={open}
              className={cn('select-trigger', className)}
              id={id}
              data-value={current}
              disabled={inactive}
              aria-label={label}
              aria-required={required}
              {...check}
              data-fn-tip={tip}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  openMenu(true)
                }
              }}
            >
              <span>{selected?.label || '暂无可选项'}</span>
              <ChevronDown size={16} aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal container={host}>
            <Popover.Content
              className="select-menu search-options"
              onEscapeKeyDown={closeMenu}
              align="start"
              sideOffset={5}
              collisionPadding={12}
              aria-label={label + '的选项'}
            >
              <OptionSearch
                items={items}
                current={current}
                label={label}
                pick={(raw) => {
                  if (value === undefined) set(raw)
                  toggle(false)
                  onValueChange?.(raw)
                }}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        {hint}
      </>
    )
  }

  return (
    <Picker.Root
      open={open && !inactive}
      onOpenChange={(next) => {
        if (!next) firstMove.current = 0
        openMenu(next)
      }}
      disabled={inactive}
      value={'v:' + current}
      onValueChange={(next) => {
        const raw = next.slice(2)
        if (value === undefined) set(raw)
        onValueChange?.(raw)
      }}
    >
      {name && <input type="hidden" name={name} value={current} disabled={inactive} />}
      <Picker.Trigger
        ref={trigger}
        className={cn('select-trigger', className)}
        id={id}
        data-value={current}
        data-no-choices={(required && !disabled && inactive) || undefined}
        aria-label={label}
        aria-required={required}
        {...check}
        data-fn-tip={tip}
        title={tip ? undefined : selected?.label || label}
        onKeyDown={(e) => {
          if (!open && !e.altKey) firstMove.current = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        }}
      >
        <Picker.Value>{selected?.label || '暂无可选项'}</Picker.Value>
        <Picker.Icon asChild>
          <ChevronDown size={16} aria-hidden />
        </Picker.Icon>
      </Picker.Trigger>
      {hint}
      <Picker.Portal container={host}>
        <Picker.Content
          className="select-menu"
          onEscapeKeyDown={closeMenu}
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

function OptionSearch({
  items,
  current,
  label,
  pick,
}: {
  items: Choice[]
  current: string
  label: string
  pick: (v: string) => void
}) {
  const listId = useId()
  const [query, search] = useState('')
  const [focus, highlight] = useState(current)
  const term = query.trim().toLowerCase()
  const rows = items.filter(
    (x) => !term || [x.label, x.detail, x.group].some((part) => part?.toLowerCase().includes(term)),
  )
  const available = rows.filter((x) => !x.disabled)
  const active = available.find((x) => x.value === focus) ?? available[0]
  const index = rows.findIndex((x) => x === active)
  const optionId = index >= 0 ? listId + '-' + index : undefined
  useLayoutEffect(() => {
    if (optionId) document.getElementById(optionId)?.scrollIntoView?.({ block: 'nearest' })
  }, [optionId, query])
  return (
    <>
      <div className="search-options-field">
        <input
          aria-label={'搜索' + label}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={optionId}
          placeholder="输入名称或关键词"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            highlight('')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              if (active) pick(active.value)
              return
            }
            if (!active || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            const i = available.indexOf(active)
            highlight(
              available[(i + available.length + (e.key === 'ArrowDown' ? 1 : -1)) % available.length]!.value,
            )
          }}
        />
      </div>
      <div id={listId} role="listbox" aria-label={label} className="search-option-list">
        {rows.map((row, i) => (
          <Fragment key={row.value}>
            {row.group && rows[i - 1]?.group !== row.group && <div className="select-group">{row.group}</div>}
            <div
              role="option"
              aria-label={row.label}
              id={listId + '-' + i}
              aria-selected={current === row.value}
              data-state={current === row.value ? 'checked' : 'unchecked'}
              data-highlighted={i === index ? '' : undefined}
              aria-disabled={!!row.disabled}
              data-disabled={row.disabled ? '' : undefined}
              className="select-option"
              data-value={row.value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!row.disabled) pick(row.value)
              }}
            >
              <span>
                {row.label}
                {row.detail && <small className="option-detail">{row.detail}</small>}
              </span>
              {row.value === current && (
                <span>
                  <Check size={15} />
                </span>
              )}
            </div>
          </Fragment>
        ))}
      </div>
      {!rows.length && <p role="status">没有匹配项，请换个关键词</p>}
    </>
  )
}
