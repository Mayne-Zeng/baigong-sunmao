import { useId, type ReactNode } from 'react'

export function Field({
  caption,
  children,
  optional,
  wide = false,
}: {
  caption: string
  children: (id: string) => ReactNode
  optional?: boolean
  wide?: boolean
}) {
  const id = useId()
  return (
    <div className={wide ? 'form-field form-field-wide' : 'form-field'}>
      <label htmlFor={id} className="field-caption">
        {caption}
        {optional && <small>选填</small>}
      </label>
      {children(id)}
    </div>
  )
}
