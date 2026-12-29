import { lazy, Suspense, useLayoutEffect, useRef } from 'react'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { Bold, Code, Heading2, Italic, Link2, List, ListChecks, Quote } from 'lucide-react'

const MemoPreview = lazy(() => import('./MemoPreview'))

function wrap(view: EditorView, before: string, after = '') {
  const { from, to } = view.state.selection.main
  const content = view.state.sliceDoc(from, to)
  const start = from + before.length
  view.dispatch({
    changes: { from, to, insert: before + content + after },
    selection: { anchor: start, head: start + content.length },
    scrollIntoView: true,
  })
  view.focus()
  return true
}

function prefix(view: EditorView, token: string) {
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
  const start = doc.lineAt(from).from
  const end = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to).to
  const lines = view.state.sliceDoc(start, end).split('\n')
  const remove = lines.every((line) => line.startsWith(token))
  const replacement = lines.map((line) => remove ? line.slice(token.length) : token + line).join('\n')
  view.dispatch({
    changes: { from: start, to: end, insert: replacement },
    selection: { anchor: start + replacement.length },
    scrollIntoView: true,
  })
  view.focus()
}

const tools = [
  { icon: Heading2, label: '二级标题', run: (view: EditorView) => prefix(view, '## ') },
  { icon: Bold, label: '加粗', run: (view: EditorView) => wrap(view, '**', '**') },
  { icon: Italic, label: '斜体', run: (view: EditorView) => wrap(view, '*', '*') },
  { icon: List, label: '无序列表', run: (view: EditorView) => prefix(view, '- ') },
  { icon: ListChecks, label: '任务列表', run: (view: EditorView) => prefix(view, '- [ ] ') },
  { icon: Quote, label: '引用', run: (view: EditorView) => prefix(view, '> ') },
  { icon: Code, label: '行内代码', run: (view: EditorView) => wrap(view, '`', '`') },
  { icon: Link2, label: '链接', run: (view: EditorView) => wrap(view, '[', '](https://)') },
]

export default function MemoEditor({ text, change, label, preview }: {
  preview: boolean
  text: string
  change: (text: string) => void
  label: string
}) {
  const mount = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const latest = useRef({ text, change })
  useLayoutEffect(() => { latest.current = { text, change } })
  useLayoutEffect(() => {
    const view = new EditorView({
      parent: mount.current!,
      state: EditorState.create({
        doc: latest.current.text,
        extensions: [
          markdown(), syntaxHighlighting(defaultHighlightStyle), history(), EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', spellcheck: 'false' }),
          placeholder('写下想法，或用 # 开始一个标题…'),
          keymap.of([
            { key: 'Mod-b', run: (v) => wrap(v, '**', '**') },
            { key: 'Mod-i', run: (v) => wrap(v, '*', '*') },
            ...defaultKeymap, ...historyKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && update.state.doc.toString() !== latest.current.text)
              latest.current.change(update.state.doc.toString())
          }),
        ],
      }),
    })
    editor.current = view
    return () => { view.destroy(); editor.current = null }
  }, [label])
  useLayoutEffect(() => {
    if (!preview) editor.current?.focus()
  }, [preview])
  useLayoutEffect(() => {
    const view = editor.current
    if (view && view.state.doc.toString() !== text)
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, annotations: Transaction.addToHistory.of(false) })
  }, [text])

  return (
    <div className="memo-writing">
      {!preview && <div className="memo-tools">
        <div role="group" aria-label="Markdown 格式" data-fn>
          {tools.map(({ icon: Icon, label, run }) => (
            <button key={label} className="tool" type="button" aria-label={label}
              onMouseDown={(event) => event.preventDefault()} onClick={() => editor.current && run(editor.current)}>
              <Icon size={16} />
            </button>
          ))}
        </div>
      </div>}
      <div className="memo-source" hidden={preview} ref={mount} />
      {preview && <Suspense fallback={<p className="memo-muted">正在排版…</p>}>
        {text.trim() ? <MemoPreview text={text} /> : <p className="memo-muted">暂无可预览的内容</p>}
      </Suspense>}
    </div>
  )
}
