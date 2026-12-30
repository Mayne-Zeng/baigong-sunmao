import Markdown from 'react-markdown'
import gfm from 'remark-gfm'

import type { ReactNode } from 'react'
import './markdown.css'

export function MarkdownBody({
  text,
  memo = false,
  children,
}: {
  text: string
  memo?: boolean
  children?: ReactNode
}) {
  return (
    <article
      className={'markdown-body ' + (memo ? 'memo-preview' : 'typed-prose')}
      aria-label="Markdown 预览"
    >
      {children}
      <Markdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          // Viewing a private note must never contact an image host.
          img: ({ alt }) => <span>〔图片 · {alt || (memo ? '无描述' : '请查看原件')}〕</span>,
          a: ({ href, children }) =>
            memo && href && /^https?:\/\//i.test(href) ? (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </article>
  )
}
