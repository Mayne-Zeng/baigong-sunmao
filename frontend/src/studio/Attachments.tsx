import { useRef } from 'react'
import { Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { Field } from '@/components/ui/field'
import { Form, FormArea, FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { TaskDialog } from '@/components/ui/workspace'
import { validFile } from './entries'
import type { FileEntry } from './model'

export type AttachmentInput = {
  path: string
  body: string
  original?: string
  sourceId?: string
  open?: boolean
}
export function changed(input: AttachmentInput) {
  return input.original === undefined ? !!(input.path || input.body) : input.body !== input.original
}

// Rebase only paths the user actually edited. Other attachments follow the latest authorized draft.
export function mergeAttachments(saved: FileEntry[], edits: FileEntry[]) {
  const result = new Map(saved.map((file) => [file.path, file]))
  for (const file of edits) result.set(file.path, file)
  return Array.from(result.values())
}

export function attachmentConflict(saved: FileEntry[], edits: FileEntry[]) {
  const latest = new Map(saved.map((file) => [file.path, file]))
  const replaced: string[] = []
  const removed: string[] = []
  for (const edit of edits) {
    const other = latest.get(edit.path)
    if (!other && edit.fileId) removed.push(edit.path)
    if (other && other.body !== edit.body && other.fileId !== edit.fileId) replaced.push(edit.path)
  }
  return [
    replaced.length ? '继续保存将覆盖同名附件 ' + replaced.join('、') + '。' : '',
    removed.length ? '最新工作稿中已没有 ' + removed.join('、') + '，继续保存将重新加入。' : '',
  ].join('')
}

export function Attachments({
  files,
  saved,
  edits,
  apply,
  input,
  change,
  locked,
}: {
  files: FileEntry[]
  saved: FileEntry[]
  edits: FileEntry[]
  apply: (edits?: FileEntry[]) => void
  input: AttachmentInput
  change: (input: AttachmentInput) => void
  locked: boolean
}) {
  const ask = useConfirm()
  const body = useRef<HTMLTextAreaElement>(null)
  const editing = input.original !== undefined
  const pending = edits.some((file) => file.path === input.path)
  const empty = { path: '', body: '' }
  const pick = (file?: FileEntry) =>
    change(
      file
        ? { path: file.path, body: file.body, original: file.body, sourceId: file.fileId, open: true }
        : { ...empty, open: true },
    )
  const discard = (returnFocus?: HTMLElement | null) =>
    !changed(input) ||
    ask({
      returnFocus,
      title: '放弃附件修改？',
      detail: '未应用的附件内容会丢失，原文和其他附件保持不变。',
      action: '放弃修改',
      cancel: '继续编辑',
    })
  const close = async () => {
    if (await discard()) change(empty)
  }
  const update = (undo = false) => {
    const path = editing ? input.path : input.path.trim()
    const next = edits.filter((file) => file.path !== path)
    if (!undo && saved.find((file) => file.path === path)?.body !== input.body)
      next.push({ path, body: input.body, fileId: input.sourceId ?? '' })
    apply(next.length ? next : undefined)
    change(empty)
  }
  return (
    <>
      <button
        type="button"
        className="link"
        aria-label="附件"
        aria-haspopup="dialog"
        disabled={locked}
        onClick={() => pick(files[0])}
      >
        <Paperclip size={15} /> 附件{files.length ? ' (' + files.length + ')' : ''}
      </button>
      {input.open && (
        <TaskDialog
          title="文本附件"
          description="附件与正文分开存放，保存工作稿时一起保存。"
          onClose={close}
          busy={locked}
          actions={
            <>
              {editing && pending && (
                <Button
                  type="button"
                  variant="subtle"
                  disabled={locked}
                  onClick={async () => {
                    if (
                      await ask({
                        title: '撤销这份附件的修改？',
                        detail: '放弃本次编辑中对这份附件的改动。',
                        action: '撤销修改',
                      })
                    )
                      update(true)
                  }}
                >
                  撤销附件修改
                </Button>
              )}
              <Button type="button" variant="outline" disabled={locked} onClick={close}>
                取消
              </Button>
              <Button
                type="submit"
                form="attachment-editor"
                disabled={locked || (editing && !changed(input))}
              >
                {editing ? '应用修改' : '添加附件'}
              </Button>
            </>
          }
        >
          <Form
            id="attachment-editor"
            className="attachment-form"
            checks={{
              path: (path) => {
                if (path === 'index.md') return '请在原文编辑区修改正文。'
                if (!validFile(path)) return '请填写有效的相对路径，例如 cases/order.md。'
                if (files.some((file) => file.path === path)) return '附件已存在，请从上方选择后编辑。'
                if (
                  ['index.md', ...files.map((f) => f.path)].some(
                    (name) => path.startsWith(name + '/') || name.startsWith(path + '/'),
                  )
                )
                  return '附件路径与已有文件或目录冲突，请更换路径。'
              },
            }}
            onSubmit={() => {
              if (!locked) update()
            }}
          >
            {files.length > 0 && (
              <Select
                field
                searchable
                aria-label="选择附件"
                disabled={locked}
                value={editing ? input.path : ''}
                onValueChange={async (path) => {
                  // The focused option is removed before the confirmation closes.
                  const trigger =
                    body.current?.form?.querySelector<HTMLButtonElement>('button[role="combobox"]')
                  if (trigger && (await discard(trigger)) && trigger.isConnected)
                    pick(files.find((file) => file.path === path))
                }}
              >
                <option value="">添加新附件</option>
                {files.map((file) => (
                  <option key={file.path} value={file.path}>
                    {file.path}
                  </option>
                ))}
              </Select>
            )}
            {!editing && (
              <Field caption="文件相对路径">
                {(id) => (
                  <FormInput
                    id={id}
                    data-initial-focus
                    name="path"
                    aria-label="文件相对路径"
                    value={input.path}
                    required
                    disabled={locked}
                    placeholder="例如 cases/order.md"
                    onChange={(e) => change({ ...input, path: e.target.value })}
                  />
                )}
              </Field>
            )}
            <Field key={editing ? input.path : ''} caption="文件正文">
              {(id) => (
                <FormArea
                  ref={body}
                  id={id}
                  name="body"
                  aria-label="文件正文"
                  rows={8}
                  required
                  disabled={locked}
                  value={input.body}
                  onChange={(e) => change({ ...input, body: e.target.value })}
                />
              )}
            </Field>
          </Form>
        </TaskDialog>
      )}
    </>
  )
}
