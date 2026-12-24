import * as Dialog from '@radix-ui/react-dialog'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight, LocateFixed, X } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { validId, type ReleaseLocation } from '@/location'
import { Button } from './ui/button'

export function ReleaseDialog({ current }: { current?: ReleaseLocation }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<keyof ReleaseLocation>()
  const productInput = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const params = {
      productId: String(values.get('productId') ?? '').trim(),
      releaseId: String(values.get('releaseId') ?? '').trim(),
    }
    for (const key of ['productId', 'releaseId'] as const) {
      if (!validId(params[key])) {
        setError(key)
        form.querySelector<HTMLInputElement>('input[name="' + key + '"]')?.focus()
        return
      }
    }
    setOpen(false)
    void navigate({ to: '/products/$productId/releases/$releaseId', params })
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setError(undefined)
      }}
    >
      <Dialog.Trigger asChild>
        <button className="tool" aria-label={current ? '切换定位' : '定位版本'} title="定位固定版本">
          <LocateFixed />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-emerald-950/30" />
        <Dialog.Content
          className="dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            productInput.current?.focus()
          }}
        >
          <Dialog.Title className="text-xl font-semibold">定位版本套餐</Dialog.Title>
          <Dialog.Description className="my-3 text-sm leading-6 text-muted">
            输入链接里的两个公开标识。打开后将核对版本归属与访问权限。
          </Dialog.Description>
          <Dialog.Close asChild>
            <Button variant="subtle" aria-label="关闭" className="absolute top-5 right-4">
              <X />
            </Button>
          </Dialog.Close>
          <form noValidate onSubmit={submit}>
            {(['productId', 'releaseId'] as const).map((key) => (
              <label className="mt-5 block text-sm font-medium" key={key}>
                {key === 'productId' ? '产品标识' : '发布标识'}
                <input
                  ref={key === 'productId' ? productInput : undefined}
                  name={key}
                  autoComplete="off"
                  required
                  spellCheck={false}
                  defaultValue={current?.[key]}
                  aria-invalid={error === key}
                  aria-describedby={error === key ? 'id-error' : undefined}
                />
              </label>
            ))}
            {error && (
              <p id="id-error" className="mt-3 text-sm text-red-800" role="alert">
                {error === 'productId' ? '产品标识' : '发布标识'}需以字母或数字开头，最多 160
                位，可包含点、下划线和短横线。
              </p>
            )}
            <div className="mt-7 flex justify-end">
              <Button type="submit">
                打开固定地址
                <ArrowRight />
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
