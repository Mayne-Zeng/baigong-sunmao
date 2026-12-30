import { canonicalVersion, versionChecks } from '@/shared/version'
import { NextVersion } from './NextVersion'
import { Form } from '@/components/ui/form'
import { useState } from 'react'
import type { Product, Edition } from './model'
import * as Dialog from '@radix-ui/react-dialog'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useWork, useAction } from '@/work/Session'
import { useOpenEdition } from '@/work/Forms'

export function ProductActions({
  p,
  releaseId,
  edition,
}: {
  p: Product
  releaseId: string
  edition: Edition
}) {
  const { a, suspended } = useWork()
  const { busy, run, button, clear, detach, notice } = useAction()
  const [dialog, set] = useState(false)
  const { open: openEdition, recovery } = useOpenEdition(p.id)
  if (suspended) return null
  const version = p.releases.find((r) => r.id === releaseId)
  const canCreate =
    (p.canEdit ?? p.ownerRef === a.id) && version?.state === 'current' && version.accepting !== false
  return (
    <>
      {recovery}
      <Dialog.Root
        open={dialog && canCreate}
        onOpenChange={(state) => {
          if (!state) {
            set(false)
            clear?.()
            detach()
          }
        }}
      >
        {canCreate && (
          <Button data-fn-tip="继承当前版本，建立新的版本工作稿" onClick={() => set(true)}>
            <Plus />
            新建版本套餐
          </Button>
        )}
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog flyout">
            <div className="heading">
              <Dialog.Title>新建版本套餐</Dialog.Title>
              <Dialog.Close aria-label="关闭" className="tool">
                <X />
              </Dialog.Close>
            </div>
            <Dialog.Description>
              {p.name} · {version?.label}　{' '}
              {p.capabilityOnly
                ? '沿用本版功能定义，保留已发布版本。'
                : '沿用本版能力与固定引用，保留原版和项目绑定。'}
            </Dialog.Description>
            <Form
              className="new-version"
              checks={versionChecks}
              onEdit={clear}
              onSubmit={async (form) => {
                const v = canonicalVersion(String(new FormData(form).get('version') ?? ''))
                await run(
                  'createEdition',
                  {
                    productId: p.id,
                    seq: String(p.seq),
                    version: v,
                    parent: releaseId,
                  },
                  () => {
                    set(false)
                    void openEdition(v)
                  },
                )
              }}
            >
              <div className="inheritance">
                <h3>从 {edition.version} 继承</h3>
                <div className="inheritance-lines">
                  <span>{edition.capabilities.length} 项能力</span>
                  {!p.capabilityOnly && <span>{edition.pins.length} 份固定资产</span>}
                  {!p.capabilityOnly && <span>{edition.code.length} 项代码提交</span>}
                </div>
                <small>
                  {p.capabilityOnly
                    ? '已发布的功能定义保持不变。'
                    : '进入工作稿后可直接维护功能和资产。已绑定项目保持原版。'}
                </small>
              </div>
              <NextVersion current={edition.version} product={p} busy={busy} onEdit={clear} />
              <div className="actions">
                <Dialog.Close asChild>
                  <Button type="button" variant="outline">
                    取消
                  </Button>
                </Dialog.Close>
                <Button {...button} disabled={busy}>
                  建立工作稿
                </Button>
              </div>
              {notice}
            </Form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
