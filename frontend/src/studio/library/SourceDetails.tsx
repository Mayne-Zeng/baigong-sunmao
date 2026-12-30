import * as Dialog from '@radix-ui/react-dialog'
import { FileText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { size, type Original } from './service'

export function SourceDetails({ source, mappings = [] }: { source: Original; mappings?: string[] }) {
  const parts = source.path.split('/')
  const name = parts.pop()!
  const format = name.includes('.') ? name.split('.').at(-1)!.toUpperCase() : '未标注'
  return (
    <Dialog.Root>
      <Dialog.Trigger type="button" className="lib-title-link" data-fn-tip="查看原件信息">
        {source.path}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay task-shade" />
        <Dialog.Content className="workspace-drawer source-drawer">
          <div className="drawer-title">
            <Dialog.Title>原件信息</Dialog.Title>
            <Dialog.Close asChild>
              <Button type="button" variant="subtle" size="compact" aria-label="关闭原件信息">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div className="drawer-body">
            <Dialog.Description>
              <FileText size={24} />
              {name}
            </Dialog.Description>
            <dl>
              <div>
                <dt>上传人</dt>
                <dd>{source.uploader || '未记录'}</dd>
              </div>
              <div>
                <dt>上传时间</dt>
                <dd>{new Date(source.received).toLocaleString('zh-CN', { hour12: false })}</dd>
              </div>
              <div>
                <dt>来源说明</dt>
                <dd>{source.origin}</dd>
              </div>
              <div>
                <dt>文件格式</dt>
                <dd>{format}</dd>
              </div>
              <div>
                <dt>文件大小</dt>
                <dd>{size(source.size)}</dd>
              </div>
              {!!parts.length && (
                <div>
                  <dt>原始目录</dt>
                  <dd>{parts.join('/')}</dd>
                </div>
              )}
              {mappings.map((text, i) => (
                <div key={i}>
                  <dt>导入位置</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
