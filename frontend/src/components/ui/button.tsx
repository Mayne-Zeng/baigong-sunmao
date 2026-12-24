import { LoaderCircle } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium cursor-pointer transition-[background-color,transform,color] active:enabled:translate-y-px disabled:cursor-wait disabled:opacity-65 [&_svg]:size-4',
  {
    variants: {
      size: { normal: 'h-9 px-3', large: 'h-12 px-5 text-base', compact: 'h-[30px] px-2.5 text-xs' },
      variant: {
        danger: 'bg-danger text-white hover:bg-red-900',
        primary: 'bg-primary text-white hover:bg-emerald-900 shadow-xs',
        subtle: 'text-primary hover:bg-emerald-50',
        outline: 'border border-line bg-white hover:bg-stone-50',
      },
    },
    defaultVariants: { variant: 'primary', size: 'normal' },
  },
)

type Props = ComponentProps<'button'> &
  VariantProps<typeof button> & { asChild?: boolean; loading?: boolean; failed?: boolean }

export function Button({ asChild, className, variant, size, loading, failed, children, ...props }: Props) {
  const classes = cn(button({ variant, size }), className)
  if (asChild)
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    )
  return (
    <button
      {...props}
      className={classes}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      data-failed={(failed && !loading) || undefined}
    >
      {loading && <LoaderCircle className="feedback-spinner" size={16} aria-hidden />}
      {children}
    </button>
  )
}
