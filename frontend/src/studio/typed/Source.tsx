import { Bold, Code, Heading2, Italic, List, Quote, Columns2 } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { FormArea } from '@/components/ui/form'
import { apiOperations, flow, isApiSource, isObject, skill, type Edge } from './formats'
import { template } from './content'

export type SourceProps = { type: string; value: string }
export type EditProps = SourceProps & {
  validation?: number
  onChange: (value: string) => void
  modelFields?: string[]
}

export function Graph({ edges, onLocate }: { edges: Edge[]; onLocate?: (name: string) => void }) {
  const [zoom, setZoom] = useState(100)
  const continuous = edges.length > 1 && edges.every((edge, i) => !i || edges[i - 1]!.to === edge.from)
  const node = (text: string) =>
    onLocate ? (
      <button type="button" onClick={() => onLocate(text)}>
        {text}
      </button>
    ) : (
      <span>{text}</span>
    )
  return (
    <div className="typed-graph">
      <div className="typed-tools" data-fn>
        <Button
          type="button"
          size="compact"
          variant="subtle"
          disabled={zoom <= 75}
          onClick={() => setZoom(zoom - 25)}
        >
          缩小
        </Button>
        <small>{zoom}%</small>
        <Button
          type="button"
          size="compact"
          variant="subtle"
          disabled={zoom >= 200}
          onClick={() => setZoom(zoom + 25)}
        >
          放大
        </Button>
      </div>
      <ol className={continuous ? 'typed-chain' : undefined} style={{ fontSize: zoom + '%' }}>
        {edges.map(({ from, to, condition }, i) => (
          <li key={i}>
            {(!continuous || i === 0) && node(from)}
            <em>
              <span>{condition}</span>
              <span className="typed-arrow" aria-label="指向">
                {continuous ? '↓' : '→'}
              </span>
            </em>
            {node(to)}
          </li>
        ))}
      </ol>
    </div>
  )
}
const print = (v: unknown) => (typeof v === 'string' ? v : (JSON.stringify(v, null, 2) ?? '—'))
function apiView(source: string) {
  const operations = apiOperations(source)
  return (
    <div className="typed-operations">
      <small>共 {operations.length} 个接口 · 仅解析契约，不调用服务或打开外部引用</small>
      {operations.map(({ method, path, parameters, detail }, index) => (
        <details key={method + path} open={index === 0}>
          <summary>
            {method}　{path}　{print(detail.summary ?? '')}
          </summary>
          {parameters.length > 0 && (
            <div className="typed-scroll">
              <table>
                <thead>
                  <tr>
                    <th>参数</th>
                    <th>位置</th>
                    <th>类型</th>
                    <th>必填</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {parameters.map((p, i) => (
                    <tr key={i}>
                      <td>{print(p.name ?? p.$ref)}</td>
                      <td>{print(p.in)}</td>
                      <td>{print(isObject(p.schema) ? (p.schema.type ?? p.schema.$ref) : p.type)}</td>
                      <td>{p.required === true ? '是' : '否'}</td>
                      <td>{print(p.description ?? p.example)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {detail.description !== undefined && <p>{print(detail.description)}</p>}
          {detail.requestBody !== undefined && (
            <>
              <b>请求体</b>
              <pre>{print(detail.requestBody)}</pre>
            </>
          )}
          {isObject(detail.responses) &&
            Object.entries(detail.responses).map(([code, response]) => (
              <div key={code}>
                <b>响应 {code}</b>
                <pre>{print(response)}</pre>
              </div>
            ))}
        </details>
      ))}
    </div>
  )
}

export function Prose({ text }: { text: string }) {
  if (text.length > 120000)
    return (
      <>
        <small>长文请按原文阅读，已省略排版。</small>
        <pre>{text}</pre>
      </>
    )
  const titles = text.split(/\r?\n/).filter((line) => /^#{1,4} +/.test(line))
  return (
    <article className="typed-prose">
      {titles.length > 1 && (
        <details>
          <summary>章节目录 · {titles.length}</summary>
          <ol>
            {titles.map((line, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={(e) => {
                    const heading = e.currentTarget
                      .closest('article')
                      ?.querySelectorAll<HTMLElement>('h1,h2,h3,h4')[i]
                    heading?.scrollIntoView?.({ block: 'nearest' })
                  }}
                >
                  {line.replace(/^#+ +/, '')}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
      <Markdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          img: ({ alt }) => <span>〔图片 · {alt || '请查看原件'}〕</span>,
          a: ({ children }) => <span>{children}</span>,
        }}
      >
        {text}
      </Markdown>
    </article>
  )
}

export function sourceView(type: string, value: string) {
  if (!value.trim()) return <small>暂无正文</small>
  try {
    if (type === '03.02') return <Graph edges={flow(value)} />
    if (type === '03.05' && isApiSource(value)) return apiView(value)
    if (type === '05.03') {
      const { name, description, body } = skill(value)
      return (
        <>
          <strong>{name}</strong>
          <p>{description}</p>
          <Prose text={body} />
        </>
      )
    }
    return <Prose text={value} />
  } catch (error) {
    return <Feedback>{(error as Error).message}</Feedback>
  }
}

export function SourceReader({ type, value }: SourceProps) {
  const [raw, showRaw] = useState(false)
  return (
    <div className="typed-root typed-document">
      <div className="typed-modes">
        <button type="button" aria-pressed={!raw} onClick={() => showRaw(false)}>
          预览
        </button>
        <button type="button" aria-pressed={raw} onClick={() => showRaw(true)}>
          源码
        </button>
      </div>
      {raw ? <pre>{value}</pre> : sourceView(type, value)}
    </div>
  )
}

export function SourceEditor({ type, value, onChange, validation = 0 }: EditProps) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (validation) host.current?.querySelector('textarea')?.focus()
  }, [validation])
  const [preview, toggle] = useState(type === '03.02' || type === '03.05')
  const heading =
    type === '03.02'
      ? 'Mermaid 源码'
      : type === '03.05'
        ? '接口说明或 OpenAPI 源码'
        : type === '05.03'
          ? 'SKILL.md 正文'
          : 'Markdown 正文'
  function format(start: string, end = '') {
    const input = host.current?.querySelector('textarea')
    if (!input || input.disabled) return
    const from = input.selectionStart,
      to = input.selectionEnd
    const pos = end ? from : value.lastIndexOf('\n', Math.max(0, from - 1)) + 1
    const part = value.slice(pos, to)
    const replacement = end
      ? start + part + end
      : part
          .split('\n')
          .map((x) => start + x)
          .join('\n')
    onChange(value.slice(0, pos) + replacement + value.slice(to))
    requestAnimationFrame(() => {
      if (!input.isConnected) return
      input.focus()
      input.setSelectionRange(from + start.length, pos + replacement.length - end.length)
    })
  }
  const markdown = type !== '03.02' && type !== '03.05'
  return (
    <div ref={host} className="typed-root typed-source">
      <div className="typed-tools" data-fn>
        {markdown ? (
          <div className="md-toolbar" role="group" aria-label="Markdown 排版">
            {(
              [
                [Heading2, '二级标题', '## '],
                [Bold, '加粗', '**', '**'],
                [Italic, '斜体', '*', '*'],
                [List, '无序列表', '- '],
                [Quote, '引用', '> '],
                [Code, '行内代码', '`', '`'],
              ] as const
            ).map(([Icon, label, start, end]) => (
              <button
                key={label}
                type="button"
                className="tool"
                aria-label={label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(start, end)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        ) : (
          <b>{heading}</b>
        )}
        <small>{value.length.toLocaleString()} 字符</small>
        {!value.trim() && (
          <Button type="button" size="compact" variant="outline" onClick={() => onChange(template(type))}>
            插入模板
          </Button>
        )}
        <Button
          type="button"
          size="compact"
          variant="outline"
          aria-pressed={preview}
          onClick={() => toggle(!preview)}
        >
          <Columns2 />
          {preview ? '收起预览' : '分栏预览'}
        </Button>
      </div>
      {type === '03.02' && (
        <small>支持流程、状态及时序简图。每行写一条连线，例如 A[提交] --&gt;|超时| B[查原单]。</small>
      )}
      {type === '05.03' && <small>在开头的两行 --- 之间填写 name 和 description，之后编写技能正文。</small>}
      <div className={preview ? 'typed-pair' : 'typed-single'}>
        <FormArea
          aria-label={heading}
          value={value}
          placeholder={
            type === '03.05' ? '输入接口说明、OpenAPI JSON 或 YAML' : '输入正文，或使用上方模板开始编写'
          }
          rows={15}
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
        {preview && (
          <section aria-label="实时预览">
            {!value.trim() || value === template(type) ? (
              <small>填写后在此预览</small>
            ) : (
              sourceView(type, value)
            )}
          </section>
        )}
      </div>
    </div>
  )
}
