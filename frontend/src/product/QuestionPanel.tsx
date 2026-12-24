import { Form, FormArea } from '@/components/ui/form'
import { useState } from 'react'
import { useParams } from '@tanstack/react-router'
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
    published.data?.published === releaseId &&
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
        <Dialog.Content className="question-panel">
          <div className="heading">
            <Dialog.Title className="actions">
              <Sparkles size={18} />
              产品标准助手
            </Dialog.Title>
            <Dialog.Close className="tool" aria-label="关闭助手">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {p.name} · {e.version}　仅检索本版定义
          </Dialog.Description>
          <div className="answer">
            <span className="tile">
              <Sparkles />
            </span>
            <h2>从产品标准中查找依据</h2>
            <p>输入能力名称或关键词，查看当前版本的原文。</p>
            {prompts.map((x) => (
              <button
                className="pick"
                key={x.id}
                onClick={() => {
                  set(x.name)
                  submit(x.name)
                }}
              >
                {x.name}的业务规则是什么？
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
              <Button aria-label="查询">
                <ArrowUp />
              </Button>
            </div>
          </Form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
