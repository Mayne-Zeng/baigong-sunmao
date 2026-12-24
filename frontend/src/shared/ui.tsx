import { type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { RefreshCw } from 'lucide-react'

export function State({
  error,
  retry,
  children,
}: {
  error?: Error | null
  retry?: () => void
  children?: ReactNode
}) {
  return (
    <div className="empty" role={error ? 'alert' : 'status'}>
      {error?.message || children || '正在读取…'}{' '}
      {retry && (
        <Button variant="outline" onClick={retry}>
          <RefreshCw />
          重试
        </Button>
      )}
    </div>
  )
}
export function Panel({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <div className="bar">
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
}: {
  value: string
  onChange: (s: string) => void
  label: string
}) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export function PageHeader({
  title,
  subtitle,
  accessibleTitle,
  children,
}: {
  title: string
  subtitle: ReactNode
  accessibleTitle?: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        <h1 aria-label={accessibleTitle}>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </div>
  )
}
