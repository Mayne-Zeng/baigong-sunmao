import { Form } from '@/components/ui/form'
import { useState } from 'react'
import type { Product, Edition } from './model'
import { Link } from '@tanstack/react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowUpRight, Folder, Plus, Sparkles, SquareTerminal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTools } from '@/shared/Workspace'
import { useWork, useAction } from '@/work/Session'
import { useNavigation } from '@/shared/navigation'
import { VersionField, useOpenEdition } from '@/work/Forms'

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
  const { open } = useTools()
  const [dialog, set] = useState<'kit' | 'new'>()
  const { data } = useNavigation()
  const { open: openEdition, recovery } = useOpenEdition(p.id)
  const projects = data?.projects.filter((x) =>
    x.bindings.some((b) => b.releaseId === releaseId && b.productId === p.id),
  )
  if (suspended) return null
  const version = p.releases.find((r) => r.id === releaseId)
  const canCreate = p.ownerRef === a.id && version?.state === 'current'
  return (
    <>
      {recovery}
      <Button variant="outline" onClick={() => open('question')}>
        <Sparkles />
        问标准
      </Button>
      <Dialog.Root
        open={dialog === 'kit' || (dialog === 'new' && canCreate)}
        onOpenChange={(state) => {
          if (!state) {
            set(undefined)
            clear?.()
            detach()
          }
        }}
      >
        <Button variant="outline" onClick={() => set('kit')}>
          <SquareTerminal />
          ProjectKit
        </Button>
        {canCreate && (
          <Button onClick={() => set('new')}>
            <Plus />
            新建版本套餐
          </Button>
        )}
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog flyout">
            <div className="heading">
              <Dialog.Title>{dialog === 'new' ? '新建版本套餐' : 'ProjectKit · 项目连接'}</Dialog.Title>
              <Dialog.Close aria-label="关闭" className="tool">
                <X />
              </Dialog.Close>
            </div>
            <Dialog.Description>
              {p.name} · {version?.label}　
              {dialog === 'new'
                ? '沿用本版能力与固定引用，保留原版和项目绑定。'
                : '选择已采用这版的项目，核对原任务、实装与个人授权。'}
            </Dialog.Description>
            {dialog === 'new' ? (
              <Form
                className="new-version"
                onEdit={clear}
                onSubmit={async (form) => {
                  const v = String(new FormData(form).get('version') ?? '').trim()
                  if (
                    await run('createEdition', {
                      productId: p.id,
                      seq: String(p.seq),
                      version: v,
                      parent: releaseId,
                    })
                  ) {
                    set(undefined)
                    await openEdition(v)
                  }
                }}
              >
                <div className="inheritance">
                  <h3>从 {edition.version} 继承</h3>
                  <div className="inheritance-lines">
                    <span>{edition.capabilities.length} 项能力</span>
                    <span>{edition.standards.length} 项标准</span>
                    <span>{edition.pins.length} 份固定资产</span>
                    <span>{edition.code.length} 项代码提交</span>
                  </div>
                  <small>新稿不会变更项目绑定。请按用途复测后再发布。</small>
                </div>
                <VersionField />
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
            ) : (
              <div className="search-results">
                {projects?.map((project) => (
                  <Link key={project.id} to="/projects/$projectId" params={{ projectId: project.id }}>
                    <Folder />
                    {project.name}
                    <small>{project.task || '待绑定'}</small>
                  </Link>
                ))}
                <Link to="/projects">
                  全部项目 <ArrowUpRight />
                </Link>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
