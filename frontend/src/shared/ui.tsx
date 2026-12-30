import { Feedback } from '@/components/ui/feedback'
import { useId, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { RefreshCw, Search as Magnifier, X } from 'lucide-react'

export function State({
  error,
  retry,
  children,
}: {
  error?: Error | null
  retry?: () => void
  children?: ReactNode
}) {
  if (error)
    return (
      <Feedback
        className="load-issue"
        actions={
          retry && (
            <Button type="button" variant="outline" size="compact" onClick={retry}>
              <RefreshCw />
              重试
            </Button>
          )
        }
      >
        {error.message || '暂时无法加载，请稍后重试。'}
      </Feedback>
    )
  return (
    <div className="empty" role="status">
      {children || '正在读取…'}
      {children && retry && (
        <Button type="button" variant="outline" onClick={retry}>
          <RefreshCw />
          重试
        </Button>
      )}
    </div>
  )
}
export function Panel({
  title,
  action,
  children,
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="panel">
      <div className="bar" data-fn>
        <h2>{title}</h2>
        {action}
      </div>
      <div className="content">{children}</div>
    </section>
  )
}
export function Search({
  value,
  onChange,
  label,
  placeholder,
  icon = false,
}: {
  value: string
  onChange: (s: string) => void
  label: string
  placeholder?: string
  icon?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  return (
    <div className="field-search">
      <label htmlFor={id}>
        {icon && <Magnifier aria-hidden />}
        <input
          id={id}
          ref={input}
          type="search"
          aria-label={label}
          placeholder={placeholder ?? label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {value.length > 0 && (
        <button
          type="button"
          className="search-clear"
          aria-label="清空搜索"
          aria-description={label}
          data-fn-tip="清空搜索"
          aria-controls={id}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange('')
            input.current?.focus({ preventScroll: true })
          }}
        >
          <X aria-hidden />
        </button>
      )}
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  accessibleTitle,
  level = 1,
  children,
}: {
  title: string
  subtitle?: ReactNode
  level?: 1 | 2
  accessibleTitle?: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        {level === 1 ? (
          <h1 aria-label={accessibleTitle}>{title}</h1>
        ) : (
          <h2 aria-label={accessibleTitle}>{title}</h2>
        )}
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && (
        <div className="page-head-actions" data-fn>
          {children}
        </div>
      )}
    </div>
  )
}
