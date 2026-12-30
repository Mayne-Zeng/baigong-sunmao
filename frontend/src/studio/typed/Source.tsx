import {
  Bold,
  Code,
  Heading2,
  Italic,
  List,
  Quote,
  ListTree,
  Plus,
  Columns2,
  PencilLine,
  Eye,
} from 'lucide-react'
import { useState, useEffect, useRef, useMemo } from 'react'
import { MarkdownBody } from '@/components/ui/markdown'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { FormArea } from '@/components/ui/form'
import { apiOperations, flow, isApiSource, isObject, skill, type Edge } from './formats'
import { template } from './content'
import { guidance, outline, outlineGaps } from './writing'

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
    <MarkdownBody text={text}>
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
    </MarkdownBody>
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
      {type === '01.01' ? (
        <button type="button" className="link source-toggle" aria-pressed={raw} onClick={() => showRaw(!raw)}>
          {raw ? '返回排版' : '查看源码'}
        </button>
      ) : (
        <div className="typed-modes">
          <button type="button" aria-pressed={!raw} onClick={() => showRaw(false)}>
            预览
          </button>
          <button type="button" aria-pressed={raw} onClick={() => showRaw(true)}>
            源码
          </button>
        </div>
      )}
      {raw ? <pre>{value}</pre> : sourceView(type, value)}
    </div>
  )
}

export function SourceEditor({
  type,
  value,
  onChange,
  validation = 0,
  fileLabel,
}: EditProps & { fileLabel?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const formatSource = type === '03.02' || type === '03.05'
  const [view, setView] = useState<'edit' | 'split' | 'preview'>(formatSource ? 'split' : 'edit')
  const [show, toggle] = useState(!formatSource && !fileLabel)
  const markdown = !formatSource
  const heading =
    fileLabel ??
    (type === '03.02'
      ? 'Mermaid 源码'
      : type === '03.05'
        ? '接口说明或 OpenAPI 源码'
        : type === '05.03'
          ? 'SKILL.md 正文'
          : 'Markdown 正文')
  const input = () => host.current?.querySelector('textarea')
  const text = value.replace(/\r\n?/g, '\n')
  const titles = useMemo(
    () => (markdown && show && text.length <= 120000 ? outline(text) : []),
    [markdown, show, text],
  )
  const suggestions = markdown ? outlineGaps(type, titles) : []
  const focus = (start: number, end = start, jump = false) => {
    requestAnimationFrame(() => {
      const node = input()
      if (!node?.isConnected || node.matches(':disabled') || node.closest('[inert]')) return
      node.focus({ preventScroll: true })
      node.setSelectionRange(start, end)
      if (start >= node.value.length) node.scrollTop = node.scrollHeight
      else if (jump) {
        // Match actual line wrapping instead of estimating from newline count.
        const style = getComputedStyle(node)
        const measure = document.createElement('div')
        Object.assign(measure.style, {
          position: 'fixed',
          visibility: 'hidden',
          pointerEvents: 'none',
          top: '0',
          left: '0',
          width: node.clientWidth + 'px',
          boxSizing: 'border-box',
          padding: style.padding,
          font: style.font,
          letterSpacing: style.letterSpacing,
          lineHeight: style.lineHeight,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'break-word',
          tabSize: style.tabSize,
        })
        measure.textContent = node.value.slice(0, start) + '#'
        document.body.appendChild(measure)
        node.scrollTop = Math.max(0, measure.offsetHeight - 3 * parseFloat(style.lineHeight))
        measure.remove()
      }
    })
  }
  useEffect(() => {
    if (!validation) return
    setView((v) => (v === 'preview' ? 'edit' : v))
    const handle = requestAnimationFrame(() => input()?.focus())
    return () => cancelAnimationFrame(handle)
  }, [validation])

  function format(start: string, end = '') {
    const node = input()
    if (!node || node.matches(':disabled')) return
    const from = node.selectionStart,
      to = node.selectionEnd
    const pos = end ? from : from ? text.lastIndexOf('\n', from - 1) + 1 : 0
    const part = text.slice(pos, to)
    const replacement = end
      ? start + part + end
      : part
          .split('\n')
          .map((line) => start + line)
          .join('\n')
    onChange(text.slice(0, pos) + replacement + text.slice(to))
    focus(from + start.length, pos + replacement.length - end.length)
  }
  function append(title: string) {
    const updated = (value ? value + (value.endsWith('\n') ? '\n' : '\n\n') : '') + '## ' + title + '\n'
    onChange(updated)
    focus(updated.length)
  }
  const planning = markdown && show && view === 'edit' && text.length <= 120000
  return (
    <div className="typed-root typed-source" ref={host}>
      <div className="source-actions" data-fn>
        {markdown && view !== 'preview' ? (
          <>
            {view === 'edit' && text.length <= 120000 && (
              <button
                type="button"
                className="outline-toggle"
                aria-pressed={show}
                onClick={() => toggle(!show)}
              >
                <ListTree size={16} />
                章节
              </button>
            )}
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
                  className="tool"
                  type="button"
                  aria-label={label}
                  data-fn-tip={label}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => format(start, end)}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <strong>{view === 'preview' ? '内容预览' : heading}</strong>
        )}
        <small>{value.length.toLocaleString()} 字符</small>
        {view !== 'preview' && !value.trim() && (
          <Button
            type="button"
            size="compact"
            variant="outline"
            onClick={() => {
              onChange(template(type))
              focus(0)
            }}
          >
            插入模板
          </Button>
        )}
        <div className="typed-modes" role="group" aria-label="编辑视图">
          {(
            [
              ['edit', '编辑', PencilLine],
              ['split', '分栏预览', Columns2],
              ['preview', '预览', Eye],
            ] as const
          ).map(([id, label, Icon]) => (
            <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </div>
      {view !== 'preview' && <small className="source-hint">{guidance[type]}</small>}
      <div
        className={
          'source-space ' + (planning ? 'source-plan' : view === 'split' ? 'typed-pair' : 'typed-single')
        }
      >
        {planning && (
          <nav aria-label="文档章节" className="source-outline">
            {!!titles.length && (
              <>
                <b>文档目录</b>
                {titles.map(({ title, offset, depth }) => (
                  <button
                    type="button"
                    key={offset}
                    title={title}
                    style={{ paddingLeft: 8 + Math.min(depth - 1, 3) * 10 }}
                    onClick={() => focus(offset, offset, true)}
                  >
                    {title}
                  </button>
                ))}
              </>
            )}
            {!!suggestions.length && (
              <>
                <b>添加章节</b>
                {suggestions.map(({ title }) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => append(title)}
                    aria-label={'添加章节 ' + title}
                  >
                    <Plus size={14} />
                    {title}
                  </button>
                ))}
              </>
            )}
          </nav>
        )}
        <FormArea
          aria-label={heading}
          value={value}
          rows={13}
          hidden={view === 'preview'}
          className={formatSource ? 'format-source' : ''}
          spellCheck={false}
          placeholder={
            type === '03.05' ? '输入接口说明、OpenAPI JSON 或 YAML' : '输入正文，或使用上方模板开始编写'
          }
          onKeyDown={(e) => {
            if (
              markdown &&
              (e.ctrlKey || e.metaKey) &&
              !e.nativeEvent.isComposing &&
              ['b', 'i'].includes(e.key.toLowerCase())
            ) {
              e.preventDefault()
              const sign = e.key.toLowerCase() === 'b' ? '**' : '*'
              format(sign, sign)
            }
          }}
          onChange={(e) => onChange(e.target.value)}
        />
        {view !== 'edit' && (
          <section className="source-preview" aria-label="实时预览">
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
