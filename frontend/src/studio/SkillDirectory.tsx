import { useState } from 'react'
import { FolderOpen, FileText, Plus, Trash2 } from 'lucide-react'
import { FormArea, FormInput } from '@/components/ui/form'
import { useConfirm } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { validFile } from './entries'
import type { FileEntry } from './model'
import './editor.css'

export function SkillPreview({
  text,
  files,
  pick,
}: {
  text: string
  files: FileEntry[]
  pick: (path: string) => void
}) {
  function inline(line: string) {
    return line.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g).map((s, i) => {
      const link = s.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (link && files.some((f) => f.path === link[2]))
        return (
          <button className="link" type="button" key={i} onClick={() => pick(link[2]!)}>
            {link[1]}
          </button>
        )
      if (s.startsWith('**') && s.endsWith('**')) return <strong key={i}>{s.slice(2, -2)}</strong>
      if (s.startsWith('`') && s.endsWith('`')) return <code key={i}>{s.slice(1, -1)}</code>
      return s
    })
  }
  const blocks: React.ReactNode[] = []
  const lines = text.split('\n')
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim())
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.startsWith('```')) {
      const code = []
      while (++i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i])
      blocks.push(<pre key={i}>{code.join('\n')}</pre>)
    } else if (line.includes('|') && /^\s*\|?[ :|-]*-{3}[ :|-]*$/.test(lines[i + 1] ?? '')) {
      const head = cells(line),
        rows: string[][] = []
      i++
      while (lines[i + 1]?.trim().startsWith('|')) rows.push(cells(lines[++i]!))
      blocks.push(
        <table key={i}>
          <thead>
            <tr>
              {head.map((col, n) => (
                <th key={n}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, k) => (
              <tr key={k}>
                {row.map((col, n) => (
                  <td key={n}>{inline(col)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      )
    } else if (line.startsWith('# ')) blocks.push(<h2 key={i}>{inline(line.slice(2))}</h2>)
    else if (/^#{2,6} /.test(line)) blocks.push(<h3 key={i}>{inline(line.replace(/^#+ /, ''))}</h3>)
    else blocks.push(<div key={i}>{inline(line.replace(/^[-*] /, '• ') || ' ')}</div>)
  }
  return <article className="skill-preview">{blocks}</article>
}
export function SkillDirectory({
  files,
  change,
  original = [],
  readonly = false,
}: {
  files: FileEntry[]
  change: (next: FileEntry[]) => void
  original?: FileEntry[]
  readonly?: boolean
}) {
  const [active, pick] = useState('SKILL.md'),
    [path, setPath] = useState(''),
    [error, fail] = useState('')
  const [mode, select] = useState('分栏')
  const ask = useConfirm()
  const file = files.find((f) => f.path === active) ?? files[0]
  const folders = [...new Set(files.map((f) => f.path.split('/').slice(0, -1).join('/')))].sort()
  const changed = [...new Set([...files, ...original].map((x) => x.path))].filter(
    (p) => original.find((f) => f.path === p)?.body !== files.find((f) => f.path === p)?.body,
  )
  async function load(list: FileList | null) {
    if (!list?.length) return
    const next: FileEntry[] = []
    try {
      if (Array.from(list).reduce((n, f) => n + f.size, 0) > 4 * 1024 * 1024)
        throw Error('请选取 4 MiB 以内的文本技能目录')
      for (const f of Array.from(list)) {
        const p = f.webkitRelativePath.split('/').slice(1).join('/') || f.name
        const text = new TextDecoder('utf8', { fatal: true }).decode(await f.arrayBuffer())
        if (!validFile(p) || !text.trim() || text.includes('\0') || next.some((x) => x.path === p))
          throw Error('请核对文件路径和内容 · ' + p)
        next.push({ fileId: crypto.randomUUID(), path: p, body: text })
      }
      if (!next.some((f) => f.path === 'SKILL.md')) throw Error('所选目录的根部缺少 SKILL.md')
      if (
        files.length &&
        !(await ask({
          title: '替换当前目录草稿？',
          detail: '当前文件和未保存的编辑将被导入目录替换，历史修订保留。',
          action: '导入目录',
        }))
      )
        return
      change(next)
      pick('SKILL.md')
      fail('')
    } catch (e) {
      fail(e instanceof TypeError ? '仅支持 UTF-8 文本文件，请检查目录。' : (e as Error).message)
    }
  }
  return (
    <div className="skill-dir">
      <div className="line">
        <b>技能目录 · {files.length} 个文件</b>
        {!readonly && (
          <label className="link">
            <FolderOpen size={15} />
            导入目录
            <input
              hidden
              aria-label="导入技能目录"
              type="file"
              multiple
              {...{ webkitdirectory: '' }}
              onChange={(ev) => {
                void load(ev.target.files)
                ev.target.value = ''
              }}
            />
          </label>
        )}
        <div className="switch">
          {['编辑', '分栏', '预览'].map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => select(m)}>
              {m}
            </button>
          ))}
        </div>
      </div>
      <div className="skill-layout">
        <div className="skill-paths">
          {folders.map((folder) => (
            <div className="skill-folder" key={folder}>
              {folder && (
                <b>
                  <FolderOpen size={14} />
                  {folder}
                </b>
              )}
              {files
                .filter((f) => f.path.split('/').slice(0, -1).join('/') === folder)
                .map((f) => (
                  <button
                    aria-label={f.path}
                    key={f.path}
                    type="button"
                    aria-pressed={file === f}
                    onClick={() => pick(f.path)}
                  >
                    <FileText size={14} />
                    {f.path.split('/').at(-1)}
                  </button>
                ))}
            </div>
          ))}
          {!readonly && (
            <>
              <FormInput
                aria-label="新增文件路径"
                placeholder="scripts/check.py"
                value={path}
                onChange={(e) => setPath(e.target.value)}
              />
              <button
                className="link"
                type="button"
                onClick={() => {
                  const name = path.trim() || (!file ? 'SKILL.md' : '')
                  if (!file && name !== 'SKILL.md') return fail('请先新建根目录的 SKILL.md')
                  if (!validFile(name) || files.some((f) => f.path === name))
                    return fail('请输入不重复的相对路径')
                  change([...files, { path: name, body: '', fileId: crypto.randomUUID() }])
                  pick(name)
                  setPath('')
                  fail('')
                }}
              >
                <Plus size={14} />
                新建文件
              </button>
            </>
          )}
        </div>
        <div className="skill-main">
          {file ? (
            <>
              <div className="line">
                <b>{file.path}</b>
                {!readonly && file.path !== 'SKILL.md' && (
                  <button
                    className="tool"
                    type="button"
                    aria-label="移除文件"
                    onClick={async () => {
                      if (
                        await ask({
                          title: '移除 ' + file.path + '？',
                          detail: '请同步核对引用此文件的位置。',
                          action: '移除',
                        })
                      ) {
                        change(files.filter((f) => f !== file))
                        pick('SKILL.md')
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className="skill-split">
                {mode !== '预览' && (
                  <FormArea
                    aria-label={'编辑 ' + file.path}
                    readOnly={readonly}
                    value={file.body}
                    onChange={(ev) =>
                      change(files.map((f) => (f === file ? { ...f, body: ev.target.value } : f)))
                    }
                  />
                )}
                {mode !== '编辑' && <SkillPreview text={file.body} files={files} pick={pick} />}
              </div>
            </>
          ) : (
            <p>从 SKILL.md 开始，或导入已有的技能目录。</p>
          )}
        </div>
      </div>
      {error && <Feedback>{error}</Feedback>}
      {changed.length > 0 && (
        <details>
          <summary>文件变更 · {changed.length}</summary>
          {changed.map((p) => (
            <div key={p}>
              <b>{p}</b>
              <div className="skill-split">
                <pre>{original.find((f) => f.path === p)?.body ?? '新增文件'}</pre>
                <pre>{files.find((f) => f.path === p)?.body ?? '已移除'}</pre>
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
