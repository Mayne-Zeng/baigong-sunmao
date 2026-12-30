import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

export type Tone = 'error' | 'warning' | 'success' | 'info'
const icons = { error: CircleAlert, warning: TriangleAlert, success: CircleCheck, info: Info }
export function Feedback({
  tone = 'error',
  children,
  actions,
  id,
  className = '',
}: {
  tone?: Tone
  children: ReactNode
  actions?: ReactNode
  id?: string
  className?: string
}) {
  const Icon = icons[tone]
  return (
    <div
      id={id}
      className={'feedback feedback-' + tone + ' ' + className}
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
    >
      <Icon className="feedback-icon" size={17} aria-hidden />
      <div className="feedback-body">{children}</div>
      {actions && <div className="feedback-actions inline-actions">{actions}</div>}
    </div>
  )
}
