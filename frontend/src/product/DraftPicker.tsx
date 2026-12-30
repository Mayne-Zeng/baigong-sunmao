import { canonicalVersion, versionChecks } from '@/shared/version'
import { NextVersion } from './NextVersion'
import * as Dialog from '@radix-ui/react-dialog'
import { useState, useRef, useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { FilePenLine, ChevronRight, X } from 'lucide-react'
import { useAction } from '@/work/Session'
import { useNavigation } from '@/shared/navigation'
import { Form } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { kindNames, type Focus, type Props } from './views'

export function DraftPicker({ view, focus, close }: { view: Props; focus: Focus; close: () => void }) {
  const p = view.product,
    nav = useNavigation(),
    navigate = useNavigate()
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const [lost, missing] = useState('')
  const { busy, run, button, notice, clear } = useAction()
  const enter = (id: string) =>
    navigate({
      to: '/editions/$draftId',
      params: { draftId: id },
      state: (prev) => ({ ...prev, draftFocus: { id, product: p.id, focus } }),
    })
  const release = p.releases.find((x) => x.state === 'current')
  const cap = view.edition.capabilities.find((c) => c.capabilityId === focus.cap)
  const name = view.dir.definitions.find((x) => x.id === cap?.definitionRef)?.name
  const openSaved = async (v: string) => {
    const result = await nav.refetch()
    if (!alive.current) return
    const row = result.data?.products
      .find((x) => x.id === p.id)
      ?.drafts.find((x) => canonicalVersion(x.label) === v)
    if (row && !result.error) await enter(row.id)
    else missing(v)
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog flyout draft-picker">
          <div className="heading">
            <Dialog.Title>选择版本草稿</Dialog.Title>
            <Dialog.Close className="tool" aria-label="关闭">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {name ? name + ' · ' : ''}
            {focus.task}
            {focus.task.includes('资产') ? ' · ' + kindNames[focus.category] : ''}。已发布的{' '}
            {view.edition.version} 保持不变。
          </Dialog.Description>
          {p.drafts.length > 0 && (
            <section>
              <h3>继续已有草稿</h3>
              {p.drafts.map((d) => (
                <button key={d.id} className="draft-choice" disabled={busy} onClick={() => void enter(d.id)}>
                  <FilePenLine size={16} />
                  <b>{d.label}</b>
                  <span>继续编辑</span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          )}
          {lost ? (
            <Feedback
              actions={
                <button className="link" onClick={() => void openSaved(lost)}>
                  重新打开
                </button>
              }
            >
              已建好 {lost}，暂时无法进入。
            </Feedback>
          ) : (
            <Form
              className="draft-create"
              checks={versionChecks}
              onEdit={clear}
              onSubmit={async (form) => {
                const version = canonicalVersion(String(new FormData(form).get('version') ?? ''))
                if (release)
                  await run(
                    'createEdition',
                    {
                      productId: p.id,
                      seq: String(p.seq),
                      version,
                      parent: release.id,
                    },
                    () => {
                      if (alive.current) void openSaved(version)
                    },
                  )
              }}
            >
              <h3>从 {view.edition.version} 新建</h3>
              <NextVersion current={view.edition.version} product={p} busy={busy} onEdit={clear} />
              {notice}
              <div className="modal-footer">
                <Dialog.Close asChild>
                  <Button type="button" variant="outline" disabled={busy}>
                    取消
                  </Button>
                </Dialog.Close>
                <Button type="submit" {...button} disabled={busy || !release}>
                  新建并继续
                </Button>
              </div>
            </Form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
