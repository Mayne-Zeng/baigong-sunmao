import { useEffect, useRef, useState } from 'react'
import { FileInput, FolderUp, Upload, Archive, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { useConfirm } from '@/components/ui/confirm'
import { FormArea, FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { TypedEditor, TypedImport } from '../typed'
import { Sources } from './Library'
import { FileList } from './Views'
import {
  base64,
  bytes,
  explain,
  getSource,
  initial,
  useWrite,
  type Content,
  type Entry,
  type Raw,
  type Receipt,
} from './service'

type Mode = 'write' | 'upload' | 'import'
type Props = {
  modelFields?: string[]
  type: string
  value: Content
  update: (x: Content) => void
  status: (busy: boolean) => void
  autoName: (name: string) => void
  sourceId?: string
}
type Choice = { name: string; id: string; data: Uint8Array }

function decoded(raw: Raw) {
  return (raw.entries ?? [raw]).map(
    (x): Entry => ({
      path: x.path,
      kind: x.text ? 'text' : 'binary',
      member: raw.entries ? x.path : '',
      source: raw.id,
      body: x.text ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes(x.content)) : '',
    }),
  )
}

export function FilesEditor({ modelFields, type, value, update, status, autoName, sourceId }: Props) {
  const [mode, choose] = useState<Mode>(sourceId ? 'import' : 'write')
  const [showSources, toggle] = useState(false)
  const [origin, setOrigin] = useState('')
  const [error, fail] = useState(''),
    [notice, info] = useState('')
  const [loading, busy] = useState(false)
  const ask = useConfirm()
  const [selected, select] = useState(value.entry)
  const [incoming, preview] = useState<Choice>()
  const [zip, openZip] = useState<Raw>()
  const [restore, restoreSource] = useState(sourceId)
  const [replace, setReplace] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const { send, pending, lookup, retry } = useWrite()
  useEffect(() => status(loading || pending), [loading, pending, status])
  const active = value.files.find((f) => f.path === selected) ?? value.files[0]
  function selectMode(next: Mode) {
    choose(next)
    fail('')
    info('')
    preview(undefined)
    openZip(undefined)
    toggle(false)
    setReplace('')
  }
  async function guard(action: () => Promise<void>) {
    busy(true)

    fail('')
    try {
      await action()
    } catch (e) {
      fail(explain(e) + ' 已接收的文件可从原始资料重新选用。')
    } finally {
      busy(false)
    }
  }
  async function addFiles(entries: Entry[], replacement = '') {
    const all = new Map(value.files.map((f) => [f.path, f]))
    const blank = initial(type)
    if (
      type !== '08.01' &&
      value.files.length === 1 &&
      JSON.stringify(value.files[0]) === JSON.stringify(blank.files[0])
    )
      all.clear()
    const norm = (path: string) => path.normalize('NFC').toLowerCase()
    if (replacement && entries.length !== 1) throw Error('请选择一个替换文件。')
    const incoming = replacement ? [{ ...entries[0]!, path: replacement }] : entries
    const proposed = new Set<string>()
    const existing = new Map(Array.from(all.keys(), (name) => [norm(name), name]))
    const duplicates: string[] = []
    for (const file of incoming) {
      const key = norm(file.path)
      if (proposed.has(key)) throw Error('同批文件存在重名「' + file.path + '」，请分别上传或改名。')
      proposed.add(key)
      const other = existing.get(key)
      if (other && other !== file.path) throw Error('与目录中的「' + other + '」重名，请明确替换或重命名。')
      if (other) duplicates.push(other)
      if (type === '08.01' && all.get(file.path)?.kind === 'typed')
        throw Error('请使用导入内容，或改名后作为附件。')
    }
    if (
      duplicates.length &&
      !(await ask({
        title: '替换编辑中的文件？',
        detail: '将替换「' + duplicates.join('、') + '」。原始资料和已保存的版本会保留。',
        action: '替换',
      }))
    )
      return
    for (const file of incoming) all.set(file.path, file)
    for (const path of all.keys()) {
      const parts = norm(path).split('/')
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join('/')
        if (existing.has(parent) || proposed.has(parent))
          throw Error('文件和目录路径冲突「' + parent + '」。')
      }
    }
    const files = Array.from(all.values())
    if (files.length > 100) throw Error('同一份资产最多包含 100 个文件。')
    const entry = all.has(value.entry)
      ? value.entry
      : (files.find((f) => f.path.split('/').at(-1) === (type === '05.03' ? 'SKILL.md' : 'index.md'))?.path ??
        files[0]!.path)
    update({ ...value, entry, files })
    select(entry)
    selectMode('write')
    autoName(entry)
    info('已保留原件。请核对文件目录和默认入口。')
  }
  async function useOriginal(id: string, action: Mode = mode, replacement = '') {
    const raw = await getSource(id)
    restoreSource(undefined)
    toggle(false)
    autoName(raw.path)
    if (action === 'import') {
      choose('import')
      preview({ id, name: raw.path, data: bytes(raw.content) })
    } else if (!replacement && raw.path.toLowerCase().endsWith('.zip')) {
      openZip(raw)
      choose('upload')
    } else await addFiles(decoded(raw), replacement)
  }
  async function accept(files: File[], action: Mode, replacement = '') {
    if (!files.length) return
    if (files.length > 100 || files.reduce((sum, f) => sum + f.size, 0) > 24 * 1024 * 1024)
      throw Error('每批最多 100 个文件，合计不超过 24 MiB。')
    if (files.some((f) => f.size > 12 * 1024 * 1024)) throw Error('单个原件不能超过 12 MiB。')
    const prepared: Entry[] = []
    for (const file of files) {
      const path = file.webkitRelativePath || file.name
      const raw = new Uint8Array(await file.arrayBuffer())
      const receipt = await send('receiveSource', 'library/sources', {
        path,
        origin: origin.trim() || '本地上传',
        content: base64(raw),
      })
      if (files.length === 1 && !file.webkitRelativePath) return useOriginal(receipt.id, action, replacement)
      prepared.push(...decoded(await getSource(receipt.id)))
    }
    await addFiles(prepared)
  }
  const upload = (files: FileList | null, action: Mode, replace = '') => {
    const list = Array.from(files ?? [])
    if (list.length) void guard(() => accept(list, action, replace))
  }
  const lock = loading || pending
  const current = value.files.find((f) => f.kind === 'typed')?.body ?? initial(type).files[0]!.body
  const change = (body: string) =>
    update({ ...value, files: value.files.map((x) => (x === active ? { ...x, body } : x)) })
  const resume = (fn: () => Promise<Receipt>) =>
    void guard(async () => useOriginal((await fn()).id, mode, replace))
  return (
    <section className="panel lib-files">
      <div className="bar" data-fn>
        <div className="lib-switch">
          {(['write', 'upload', 'import'] as const).map((id, i) => (
            <button
              type="button"
              key={id}
              disabled={lock}
              aria-pressed={mode === id}
              onClick={() => selectMode(id)}
            >
              {['编写内容', '上传文件', '导入内容'][i]}
            </button>
          ))}
        </div>
        {mode === 'write' && value.files.length > 1 && (
          <Select
            aria-label="默认入口"
            value={value.entry}
            onValueChange={(path) => {
              select(path)
              update({ ...value, entry: path })
            }}
          >
            {value.files
              .filter((f) => !value.files.some((x) => x.kind === 'typed') || f.kind === 'typed')
              .map((f) => (
                <option value={f.path} key={f.path}>
                  {'入口 · ' + f.path}
                </option>
              ))}
          </Select>
        )}
      </div>
      <div className="content">
        {notice && <Feedback tone="success">{notice}</Feedback>}
        {error && (
          <Feedback
            actions={
              pending ? (
                <div className="actions">
                  <Button size="compact" type="button" onClick={() => resume(lookup)}>
                    核对接收结果
                  </Button>
                  <Button size="compact" type="button" onClick={() => resume(retry)}>
                    重试原请求
                  </Button>
                </div>
              ) : undefined
            }
          >
            {error}
          </Feedback>
        )}
        {mode !== 'write' && (
          <div className="lib-drop">
            <div>
              <strong>{mode === 'import' ? '提取可维护内容' : '保留文件和目录结构'}</strong>
              <p>
                {mode === 'import'
                  ? '先保留原件，预览后确认导入到编辑稿。'
                  : '单个文件不超过 12 MiB，支持文件夹和 ZIP。二进制仅可替换。'}
              </p>
            </div>
            <label>
              来源说明
              <FormInput
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                maxLength={240}
                placeholder="本地上传"
              />
            </label>
            <div className="actions" data-fn>
              <Button type="button" loading={loading} disabled={lock} onClick={() => picker.current?.click()}>
                {mode === 'upload' ? <Upload /> : <FileInput />}选择文件
              </Button>
              {mode === 'upload' && (
                <label className="lib-folder">
                  <FolderUp size={16} />
                  上传目录
                  <input
                    type="file"
                    aria-label="上传目录"
                    multiple
                    disabled={lock}
                    ref={(node) => {
                      node?.setAttribute('webkitdirectory', '')
                    }}
                    onChange={(e) => {
                      upload(e.target.files, 'upload')
                      e.target.value = ''
                    }}
                  />
                </label>
              )}
              <Button variant="outline" type="button" disabled={lock} onClick={() => toggle(!showSources)}>
                <Archive />
                {showSources ? '收起资料' : '从原始资料选择'}
              </Button>
            </div>
          </div>
        )}
        <input
          type="file"
          ref={picker}
          multiple={mode === 'upload' && !replace}
          aria-label={replace ? '选择替换文件' : '选择本地文件'}
          hidden
          onChange={(e) => {
            upload(e.target.files, mode, replace)
            e.target.value = ''
          }}
        />
        {restore && mode !== 'write' && (
          <Button type="button" onClick={() => void guard(() => useOriginal(restore))}>
            使用刚才选择的原件
          </Button>
        )}
        {showSources && <Sources onUse={(item) => void guard(() => useOriginal(item.id))} />}
        {zip && (
          <div className="lib-tools">
            <strong>{zip.path}</strong>
            <Button
              type="button"
              onClick={() => void guard(async () => addFiles(decoded(await getSource(zip.id, true))))}
            >
              解包并预览目录
            </Button>
            <Button type="button" variant="outline" onClick={() => void guard(() => addFiles(decoded(zip)))}>
              保留为单个文件
            </Button>
          </div>
        )}
        {incoming && (
          <TypedImport
            key={incoming.id}
            type={type}
            filename={incoming.name}
            bytes={incoming.data}
            current={current}
            onCancel={() => selectMode('write')}
            onApply={async (body, mapping) => {
              const prepared = initial(type)
              if (
                value.files.some((f) => f.kind !== 'typed' && f.path === prepared.entry) &&
                !(await ask({
                  title: '替换同名入口文件？',
                  detail: '已保存版本和接收原件保留。编辑中的同名内容将被导入结果替换。',
                  action: '确认替换',
                }))
              )
                return
              prepared.files[0]!.body = body
              const attachments = value.files.filter((f) => f.kind !== 'typed' && f.path !== prepared.entry)
              update({
                ...prepared,
                files: [...prepared.files, ...attachments],
                imports: [...value.imports, { source: incoming.id, mapping: mapping || '已确认导入' }],
              })
              select(prepared.entry)
              selectMode('write')
              info('导入结果已放入编辑稿，保存后可回查原始资料。')
            }}
          />
        )}
        {mode === 'write' && active && (
          <div className={value.files.length > 1 ? 'lib-with-tree' : ''}>
            {value.files.length > 1 && (
              <FileList files={value.files} entry={value.entry} selected={active.path} onSelect={select} />
            )}
            <div className="lib-article">
              {active.kind === 'typed' ? (
                <TypedEditor
                  modelFields={modelFields}
                  key={active.path}
                  type={type}
                  value={active.body}
                  onChange={change}
                />
              ) : (
                <>
                  <div className="lib-tools">
                    <strong>{active.path}</strong>
                    <Button
                      disabled={lock}
                      type="button"
                      variant="outline"
                      size="compact"
                      onClick={() => {
                        setReplace(active.path)
                        if (picker.current) {
                          picker.current.multiple = false
                          picker.current.click()
                        }
                      }}
                    >
                      <Upload />
                      上传替换
                    </Button>
                    {active.path !== value.entry && (
                      <Button
                        type="button"
                        variant="outline"
                        size="compact"
                        onClick={() => {
                          update({ ...value, files: value.files.filter((f) => f !== active) })
                          select(value.entry)
                        }}
                      >
                        <X />
                        移出编辑稿
                      </Button>
                    )}
                  </div>
                  {active.kind === 'binary' ? (
                    <p className="lib-note">此文件只能重新上传替换，原始文件与旧版本会保留。</p>
                  ) : (
                    <FormArea
                      className="lib-code"
                      aria-label={'编辑 ' + active.path}
                      value={active.body}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
