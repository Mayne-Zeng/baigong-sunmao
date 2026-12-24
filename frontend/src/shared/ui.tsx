import { Feedback } from '@/components/ui/feedback'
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
  accessibleTitle,level=1,
  children,
}: {
  title: string
  subtitle: ReactNode
  level?:1|2
  accessibleTitle?: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        {level===1?<h1 aria-label={accessibleTitle}>{title}</h1>:<h2 aria-label={accessibleTitle}>{title}</h2>}
        <p>{subtitle}</p>
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </div>
  )
}
