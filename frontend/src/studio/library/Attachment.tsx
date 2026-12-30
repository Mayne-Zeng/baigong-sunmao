import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { bytes, explain, getSource, useSourceAccess, type Entry, type Original } from './service'

export function Attachment({ file, source }: { file: Entry; source: Original }) {
  const access = useSourceAccess()
  const [image, show] = useState(''),
    [pending, busy] = useState(false),
    [error, fail] = useState('')
  const [lines, setLines] = useState<{ position: string; text: string }[]>([])
  const extension = file.path.split('.').at(-1)?.toLowerCase() ?? ''
  const mime: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  }
  const photo = Object.hasOwn(mime, extension)
  if (!photo && !['docx', 'xlsx', 'pdf'].includes(extension)) return null
  async function preview() {
    const signal = access.current?.signal
    if (!signal) return
    busy(true)
    fail('')
    try {
      const raw = await getSource(source.id, signal, !!file.member)
      const original = file.member ? raw.entries?.find((x) => x.path === file.member)?.content : raw.content
      if (!original) throw Error('文件没有可显示的内容。')
      if (photo) show('data:' + mime[extension] + ';base64,' + original)
      else {
        const { extract } = await import('../extract')
        signal.throwIfAborted()
        const lines = await extract(new File([bytes(original)], file.path))
        if (!signal.aborted) setLines(lines)
      }
    } catch (e) {
      if (!signal.aborted) fail(explain(e))
    } finally {
      busy(false)
    }
  }
  return (
    <div className="lib-attachment">
      {image ? (
        <img
          alt={file.path}
          src={image}
          onError={() => {
            show('')
            fail('图片格式不受支持。')
          }}
        />
      ) : lines.length ? (
        <>
          <p>只读文字摘录，排版以原件为准。</p>
          {lines.map((row, i) => (
            <div key={i}>
              <small>{row.position}</small>
              <p>{row.text}</p>
            </div>
          ))}
        </>
      ) : (
        <Button type="button" variant="outline" loading={pending} onClick={() => void preview()}>
          {photo ? '预览图片' : '查看文字摘录'}
        </Button>
      )}
      {error && <Feedback>{error}</Feedback>}
    </div>
  )
}
