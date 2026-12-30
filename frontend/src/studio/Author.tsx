import { appendDescription, readEntries } from './entries'
import { EntryEditor } from './EntryEditor'
import { SkillDirectory } from './SkillDirectory'
import type { FileEntry } from './model'
import { Feedback } from '@/components/ui/feedback'
import { Form, FormArea } from '@/components/ui/form'
import { useState } from 'react'
import { FileUp, ListPlus } from 'lucide-react'
import { kinds, type Kind } from '@/product/model'

const templates: Record<Kind, string[]> = {
  knowledge: ['业务对象', '关系与定义', '适用边界', '依据'],
  model: ['对象与字段', '类型与长度', '必填或默认值', '字典与约束'],
  spec: ['场景与前置条件', '输入', '办理过程', '输出与异常'],
  rule: ['触发条件', '判定条件', '通过处理', '不通过处理'],
  skill: ['触发方式', '输入材料', '执行步骤', '产出与校验'],
  agent: ['职责', '允许的工具', '禁止的行为', '人工接管条件'],
  tool: ['调用入口', '权限要求', '参数与返回值', '兼容版本'],
  test: ['前置条件', '操作步骤', '预期结果', '反例与预期'],
}
export function Author({
  kind,
  value,
  change,
  attachments,
  entryFormId,
  register = false,
  compact = false,
  locked = false,
  files = [],
  original,
  changeFiles,
}: {
  kind: Kind
  value: string
  change: (s: string) => void
  attachments?: React.ReactNode
  entryFormId?: string
  register?: boolean
  compact?: boolean
  locked?: boolean
  files?: FileEntry[]
  original?: FileEntry[]
  changeFiles?: (files: FileEntry[]) => void
}) {
  const [rowsVisible, toggleRows] = useState(false)
  const [open, expand] = useState(false)
  const [draft, set] = useState<Record<string, string>>({})
  const [error, fail] = useState('')
  const fields = templates[kind]
  const labels = fields.filter((field) => draft[field]?.trim())
  const add = (text: string) => {
    const next = appendDescription(kind, value, text)
    change(next)
    if (mirror) changeFiles?.(files.map((f) => (f === entry ? { ...f, body: next } : f)))
  }
  const structured = readEntries(kind, value)
  const editor = <EntryEditor kind={kind} value={value} change={change} />
  const entry = kind === 'skill' && files.find((f) => f.path === 'SKILL.md')
  const mirror = entry && entry.body === value
  const label = register ? '原件内容' : '编辑原文'
  return (
    <section className="asset-author" inert={locked}>
      <div className="line">
        <div className="actions">
          <b>{structured.rows.length ? '分条维护' : kind === 'skill' ? '文件与说明' : label}</b>
          <small>{value.length.toLocaleString()} 字符</small>
        </div>
        <div className="actions">
          {compact && kind !== 'skill' && !structured.rows.length && (
            <button
              type="button"
              className="link"
              aria-expanded={rowsVisible}
              onClick={() => toggleRows(!rowsVisible)}
            >
              <ListPlus size={16} />
              {rowsVisible ? '收起分条录入' : '分条录入'}
            </button>
          )}
          {attachments}
          <label className="link">
            <FileUp size={15} /> {attachments ? '追加到正文' : '追加文本文件'}
            <input
              aria-label="追加文本文件"
              hidden
              type="file"
              accept=".txt,.md,.csv,.tsv,.sql,.yaml,.json,.yml,.xml"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                fail('')
                if (!file) return
                try {
                  if (!file.size || file.size > 1024 * 1024) throw Error()
                  const text = new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer())
                  if (!text.trim() || text.includes('\0')) throw Error()
                  add(text)
                } catch {
                  fail('请选择 1 MiB 以内的非空 UTF-8 文本。')
                }
              }}
            />
          </label>
          <button type="button" className="link" aria-expanded={open} onClick={() => expand(!open)}>
            <ListPlus size={16} />
            {open ? '收起字段' : compact ? '补充说明' : '按' + kinds[kind] + '字段录入'}
          </button>
        </div>
      </div>
      {kind === 'skill' && changeFiles ? (
        <SkillDirectory
          files={files}
          change={(next) => {
            changeFiles(next)
            const entry = next.find((f) => f.path === 'SKILL.md')
            if (entry && (!value || mirror)) change(entry.body)
          }}
          original={original}
        />
      ) : (
        (!compact || rowsVisible || !!structured.rows.length || structured.invalid) &&
        (entryFormId ? (
          <Form id={entryFormId} onSubmit={() => {}}>
            {editor}
          </Form>
        ) : (
          editor
        ))
      )}
      {error && <Feedback>{error}</Feedback>}
      {open && (
        <div className="asset-fields">
          {fields.map((field) => (
            <label key={field}>
              {field}
              <FormArea
                value={draft[field] ?? ''}
                onChange={(e) => set({ ...draft, [field]: e.target.value })}
              />
            </label>
          ))}
          <div className="actions">
            <button
              type="button"
              className="pick"
              disabled={!labels.length}
              onClick={() => {
                add(labels.map((k) => k + '：' + draft[k]!.trim()).join('\n'))
                set({})
              }}
            >
              追加到原文
            </button>
            <small>
              {compact
                ? '填写后点击追加到原文，保存时一起写入。'
                : '追加为文字说明。需要逐条维护时，请使用上方表格。'}
            </small>
          </div>
        </div>
      )}
      {structured.rows.length || mirror ? (
        <>
          <input type="hidden" name={register ? 'body' : undefined} value={value} />
          {!!structured.rows.length && (
            <details>
              <summary>{compact ? '查看源文本' : '查看当前原文'}</summary>
              <pre>{value}</pre>
            </details>
          )}
        </>
      ) : (
        <FormArea
          required={register}
          name={register ? 'body' : undefined}
          aria-label={label}
          value={value}
          onChange={(e) => change(e.target.value)}
          placeholder={'填写' + kinds[kind] + '原文，或按字段分条录入'}
        />
      )}
    </section>
  )
}
