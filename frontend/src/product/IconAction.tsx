import type { LucideIcon } from 'lucide-react'
export function IconAction({
  icon: Icon,
  label,
  tip,
  onClick,
  disabled = false,
}: {
  icon: LucideIcon
  label: string
  tip?: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="action-icon"
      onClick={onClick}
      disabled={disabled}
      data-fn-tip={tip ?? label}
      aria-label={label}
    >
      <Icon size={16} aria-hidden />
    </button>
  )
}
