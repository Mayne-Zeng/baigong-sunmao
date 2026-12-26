import { Feedback } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { DraftEdits } from '@/product/DraftEdits'
import { useId, useContext, useEffect, useState, useRef } from 'react'
import { FileUp, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAction, useWork } from '@/work/Session'
import { request } from '@/shared/api'
import type { FileToken } from '@/shared/wire'
import { topics } from '@/product/model'
import type { PackageView } from './model'
import { extract, type Excerpt } from './extract'

type Choice = {
  id: string
  file: File
  rows: Excerpt[]
  topic: number
  capability: string
  allowed: boolean
  error?: string
  token?: FileToken
}
export function ImportFiles({ view }: { view: PackageView }) {
  const { a, s } = useWork()
  const { button, notice, run, busy, clear } = useAction()
  const [files, choose] = useState<Choice[]>([])
  const [working, set] = useState(false)
  const [error, fail] = useState('')
  const track = useContext(DraftEdits)
  const fieldId = useId()
  const pending = working || files.length > 0
  useEffect(() => {
    track?.(fieldId, pending)
    return () => track?.(fieldId, false)
  }, [fieldId, track, pending])
  const lock = useRef(false)
  const { review, edition: e } = view
  if (e.parentRelease || a.id !== view.owner || review.sample || !view.intake) return null
  const intake = view.intake
  const current = review.sources.some((x) => !x.withdrawn) && !!review.batchId
  function change(id: string, patch: Partial<Choice>) {
    choose((old) => old.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  }
  async function inspect(selected: File[]) {
    if (lock.current) return
    lock.current = true
    set(true)
    clear?.()
    fail('')
    try {
      for (const file of selected) {
        const topic = /字典|表结构|接口/.test(file.name)
          ? 2
          : /测试|用例|验收/.test(file.name)
            ? 4
            : /规则|知识/.test(file.name)
              ? 1
              : 0
        const item: Choice = {
          file,
          rows: [],
          id: crypto.randomUUID(),
          allowed: false,
          topic,
          capability: '',
        }
        try {
          item.rows = await extract(file)
        } catch (e) {
          item.error = (e as Error).message
        }
        choose((old) => [...old, item])
      }
    } finally {
      lock.current = false
      set(false)
    }
  }
  async function upload() {
    if (lock.current) return
    lock.current = true
    set(true)
    clear?.()
    fail('')
    const selected = files.filter((f) => !f.error)
    try {
      const sources = []
      for (const item of selected) {
        const token =
          item.token ??
          (await request<FileToken>('files', {
            method: 'POST',
            headers: {
              'X-CSRF-TOKEN': s.csrfToken,
              'Idempotency-Key': item.id,
              'Content-Type': 'application/octet-stream',
            },
            body: item.file,
          }))
        change(item.id, { token })
        if (token.scan !== 'verified') throw Error(item.file.name + ' 未核实，不能纳入')
        sources.push({
          fileRef: token.fileRef,
          name: item.file.name,
          rows: item.rows,
          topic: item.topic,
          allowed: item.allowed,
          capability: item.capability.trim(),
        })
      }
      const op = current ? 'supplement' : 'importMaterials'
      await run(
        op,
        {
          id: e.id,
          seq: String(e.seq),
          intake: intake.id,
          intakeSeq: String(intake.seq),
          batchId: review.batchId ?? '',
          batchSeq: String(review.batchSeq ?? 1),
          sources: JSON.stringify(sources),
        },
        () => choose((old) => old.filter((file) => !selected.some((x) => x.id === file.id))),
      )
    } catch (err) {
      fail((err as Error).message)
    } finally {
      lock.current = false
      set(false)
    }
  }
  return (
    <div className="intake-files">
      <div className="line">
        <div>
          <h3>{current ? '补传资料' : '从项目资料整理'}</h3>
          <p>支持 DOCX、XLSX、文字 PDF 和 UTF-8 文本。选择后先核对出处，未勾选的文件仅供人工处理。</p>
        </div>
        <label className="pick">
          <FileUp size={16} />
          选择资料
          <input
            aria-label="选择资料"
            disabled={working || busy}
            type="file"
            multiple
            accept=".md,.txt,.csv,.tsv,.json,.sql,.yaml,.yml,.docx,.xlsx,.pdf"
            onChange={(ev) => {
              void inspect(Array.from(ev.target.files ?? []))
              ev.target.value = ''
            }}
          />
        </label>
      </div>
      {files.map((item) => (
        <section key={item.id} className="review-source">
          <div className="line">
            <b>{item.file.name}</b>
            <button
              className="tool"
              disabled={working}
              aria-label={'移除 ' + item.file.name}
              onClick={() => choose((old) => old.filter((x) => x.id !== item.id))}
            >
              <X />
            </button>
          </div>
          {item.error ? (
            <Feedback tone="warning">待补传 · {item.error}</Feedback>
          ) : (
            <>
              <div className="actions">
                <Select
                  disabled={working}
                  aria-label={item.file.name + ' 对应标准'}
                  value={item.topic}
                  onValueChange={(next) => change(item.id, { topic: Number(next) })}
                >
                  {topics.map((t, i) => (
                    <option key={t} value={i}>
                      {t}
                    </option>
                  ))}
                </Select>
                <input
                  disabled={working}
                  value={item.capability}
                  aria-label={item.file.name + ' 能力名称'}
                  placeholder="新能力名称，留空仅作标准依据"
                  onChange={(ev) => change(item.id, { capability: ev.target.value })}
                />
                <label>
                  <input
                    disabled={working}
                    type="checkbox"
                    checked={item.allowed}
                    onChange={(ev) => change(item.id, { allowed: ev.target.checked })}
                  />{' '}
                  允许本次模型使用
                </label>
              </div>
              <details>
                <summary>核对出处 · {item.rows.length} 处</summary>
                <pre>{item.rows.map((x) => x.position + '　' + x.text).join('\n')}</pre>
              </details>
            </>
          )}
        </section>
      ))}
      {notice}
      {error && <Feedback>{error}</Feedback>}
      {!!files.length && (
        <Button
          {...button}
          loading={working || button.loading}
          failed={button.failed || !!error}
          disabled={working || busy || !files.some((x) => !x.error)}
          onClick={upload}
        >
          {working ? '正在处理…' : current ? '确认补传' : '确认导入'} · {files.filter((f) => !f.error).length}{' '}
          份
        </Button>
      )}
    </div>
  )
}
