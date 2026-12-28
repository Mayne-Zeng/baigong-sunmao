import { Form, FormInput } from '@/components/ui/form'
import * as Dialog from '@radix-ui/react-dialog'
import { useNavigate } from '@tanstack/react-router'
import { Copy, Link2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { validId, versionTarget, type ReleaseLocation } from '@/location'
import { Button } from './ui/button'

function CurrentLink({ address, draft }: { address: string; draft: boolean }) {
  const [status, set] = useState('')
  useEffect(() => {
    if (status !== '已复制') return
    const timer = window.setTimeout(() => set(''), 5000)
    return () => window.clearTimeout(timer)
  }, [status])
  const label = draft ? '工作稿' : '版本'
  return (
    <section className="current-address">
      <div className="line" data-fn>
        <b>当前{label}</b>
        <button
          className="link"
          data-fn-tip={'复制当前' + label + '的链接'}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(address)
              set('已复制')
            } catch {
              set('复制失败，请手动复制上方链接。')
            }
          }}
        >
          <Copy size={14} />
          复制{label}链接
        </button>
      </div>
      <p>{address}</p>
      {status && <span role={status === '已复制' ? 'status' : 'alert'}>{status}</span>}
    </section>
  )
}
export function ReleaseDialog({ current, draft }: { current?: ReleaseLocation; draft?: string }) {
  const [open, setOpen] = useState(false)
  const [byId, setById] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const path = current
    ? '/products/' + current.productId + '/releases/' + current.releaseId
    : draft
      ? '/editions/' + draft
      : ''
  const checkId = (value: string) =>
    validId(value) ? undefined : '以字母或数字开头，最多 160 位，仅支持字母、数字、点、下划线和短横线。'
  const checkLink = (value: string) =>
    versionTarget(value, location.origin) ? undefined : '请粘贴本站完整的版本或工作稿链接。'
  function submit(form: HTMLFormElement) {
    const values = new FormData(form)
    const target = byId
      ? {
          to: '/products/$productId/releases/$releaseId' as const,
          params: {
            productId: String(values.get('productId') ?? '').trim(),
            releaseId: String(values.get('releaseId') ?? '').trim(),
          },
        }
      : versionTarget(String(values.get('address') ?? ''), location.origin)
    if (!target) return
    setOpen(false)
    void navigate(target)
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setById(false)
        setOpen(next)
      }}
    >
      <Dialog.Trigger asChild>
        <button
          className="tool"
          aria-label="版本链接"
          data-fn-tip={path ? '版本链接 · 复制当前链接或打开其他版本' : '通过链接或编号打开版本'}
        >
          <Link2 />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog flyout version-link"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            first.current?.focus()
          }}
        >
          <div className="heading">
            <Dialog.Title>版本链接</Dialog.Title>
            <Dialog.Close className="tool" aria-label="关闭">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>链接只用于定位，打开时仍会核对访问权限。</Dialog.Description>
          {path && <CurrentLink key={path} address={location.origin + path} draft={!!draft} />}
          <div className="line mt-5" data-fn>
            <h3>打开版本</h3>
            <div className="switch">
              <button aria-pressed={!byId} onClick={() => setById(false)}>
                粘贴链接
              </button>
              <button aria-pressed={byId} onClick={() => setById(true)}>
                按编号定位
              </button>
            </div>
          </div>
          <Form
            key={String(byId)}
            checks={{ productId: checkId, releaseId: checkId, address: checkLink }}
            onSubmit={submit}
          >
            {byId ? (
              (['productId', 'releaseId'] as const).map((key) => (
                <label key={key}>
                  {key === 'productId' ? '产品标识' : '发布标识'}
                  <FormInput
                    aria-label={key === 'productId' ? '产品标识' : '发布标识'}
                    ref={key === 'productId' ? first : undefined}
                    name={key}
                    autoComplete="off"
                    required
                    spellCheck={false}
                    defaultValue={current?.[key]}
                  />
                </label>
              ))
            ) : (
              <FormInput
                name="address"
                aria-label="版本或工作稿链接"
                placeholder="粘贴版本或工作稿链接"
                required
                autoComplete="off"
                spellCheck={false}
                ref={first}
              />
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button type="button" variant="outline">
                  取消
                </Button>
              </Dialog.Close>
              <Button type="submit">打开版本</Button>
            </div>
          </Form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
