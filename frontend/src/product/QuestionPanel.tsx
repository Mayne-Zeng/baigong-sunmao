import { Form, FormArea } from '@/components/ui/form'
import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowUp, ArrowUpRight, BookOpen, Sparkles, X } from 'lucide-react'
import type { Directory, Edition, Product } from './model'
import type { PackageView } from '@/studio/model'
import { useRead } from '@/shared/api'
import { useTools } from '@/shared/Workspace'
import { Button } from '@/components/ui/button'
export default function QuestionPanel({
  p,
  e,
  dir,
  choose,
}: {
  p: Product
  e: Edition
  dir: Directory
  choose: (id: string) => void
}) {
  const { open, asking } = useTools()
  const [query, set] = useState('')
  const [term, submit] = useState('')
  const options = e.capabilities.flatMap((c) =>
    dir.definitions.filter((d) => d.id === c.definitionRef).map((d) => ({ ...d, key: c.capabilityId })),
  )
  const results = options.filter(
    (c) =>
      term &&
      ([c.name, c.statement, c.domain].some((text) => text.includes(term)) ||
        term.includes(c.name) ||
        term.includes(c.domain.slice(0, 2))),
  )
  const { releaseId } = useParams({ strict: false })
  const published = useRead<PackageView>('packages/' + e.id)
  const clauses =
    releaseId &&
    published.data?.published === releaseId &&
    published.data.edition.productId === p.id &&
    published.data?.edition.manifestRef === e.manifestRef &&
    !published.error
      ? (published.data?.review.clauses ?? [])
      : []
  const hits = clauses.filter(
    (c) => term && (c.name.includes(term) || c.text.includes(term) || term.includes(c.name)),
  )
  const prompts = options.filter((_, i) => i === 1 || i === 3 || i === 0).slice(0, 3)
  return (
    <Dialog.Root
      open={asking}
      onOpenChange={(state) => {
        if (!state) open('question')
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay pale" />
        <Dialog.Content
          className="question-panel"
          onOpenAutoFocus={(ev) => {
            ev.preventDefault()
            document.querySelector<HTMLTextAreaElement>('.question-panel textarea')?.focus()
          }}
          onCloseAutoFocus={(ev) => {
            ev.preventDefault()
            document.querySelector<HTMLButtonElement>('.ask-trigger')?.focus()
          }}
        >
          <div className="heading" data-fn>
            <Dialog.Title className="actions">
              <Sparkles size={18} />
              智能助手
            </Dialog.Title>
            <div className="actions">
              <Link
                className="link"
                to="/assistant"
                state={(prev) => ({ ...prev, assistantProduct: p.id })}
                data-fn-tip="切换到整个产品，查看会话记录或提问"
              >
                完整会话 <ArrowUpRight size={14} />
              </Link>
              <Dialog.Close className="tool" aria-label="关闭助手">
                <X />
              </Dialog.Close>
            </div>
          </div>
          <Dialog.Description>
            {p.name} · {e.version}
            {releaseId ? '' : ' 工作稿'}　仅查本版
          </Dialog.Description>
          <div className="answer">
            <span className="tile">
              <Sparkles />
            </span>
            <h2>查找本版依据</h2>
            <p>输入功能名称或关键词，查看功能定义和原文。完整会话可检索整个产品。</p>
            {prompts.map((x) => (
              <button
                className="pick"
                key={x.id}
                onClick={() => {
                  set(x.name)
                  submit(x.name)
                }}
              >
                {x.name}
                <ArrowUpRight size={14} />
              </button>
            ))}
            {term && <h3>“{term}” 的匹配依据</h3>}
            {term && !results.length && !hits.length && <p>本版暂无匹配依据，试试更短的关键词。</p>}
            {hits.map((c) => (
              <div key={c.revision + c.name} className="answer-item">
                <b>{c.name}</b>
                <p>{c.text}</p>
                <small>依据　{c.source}</small>
              </div>
            ))}
            {results.map((c) => (
              <div className="answer-item" key={c.key}>
                <p>{c.statement}</p>
                <button
                  className="link"
                  onClick={() => {
                    choose(c.key)
                    open('question')
                  }}
                >
                  <BookOpen size={14} />
                  {c.name} · 查看原件
                </button>
              </div>
            ))}
          </div>
          <Form
            onSubmit={() => {
              submit(query.trim())
            }}
          >
            <FormArea
              required
              name="query"
              value={query}
              aria-label="检索本版定义"
              onChange={(ev) => set(ev.target.value)}
              placeholder="结合当前版本提问…"
            />
            <div className="line">
              <small>本地检索</small>
              <Button aria-label="查询" data-fn-tip="检索本版定义">
                <ArrowUp />
              </Button>
            </div>
          </Form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
