import Markdown from 'react-markdown'
import gfm from 'remark-gfm'

export default function MemoPreview({ text }: { text: string }) {
  return (
    <article className="memo-preview" aria-label="Markdown 预览">
      <Markdown remarkPlugins={[gfm]} skipHtml components={{
        // Viewing a private note must never contact an image host.
        img: ({ alt }) => <span>〔图片 · {alt || '无描述'}〕</span>,
        a: ({ href, children }) => href && /^https?:\/\//i.test(href)
          ? <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
          : <span>{children}</span>,
      }}>{text}</Markdown>
    </article>
  )
}
