import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium cursor-pointer transition-colors disabled:cursor-wait disabled:opacity-65 [&_svg]:size-4',
  {
    variants: {
      variant: {
        primary: 'h-11 px-5 bg-primary text-white hover:bg-emerald-900',
        subtle: 'h-9 px-3 text-primary hover:bg-emerald-50',
        outline: 'h-9 px-3 border border-line bg-white hover:bg-stone-50',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
)

type Props = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

export function Button({ asChild, className, variant, ...props }: Props) {
  const Component = asChild ? Slot : 'button'
  return <Component className={cn(button({ variant }), className)} {...props} />
}
