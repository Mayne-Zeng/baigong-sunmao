import { inputFormat } from '../typed/writing'
import { SourceEditor } from '../typed/Source'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FileInput, FolderUp, Upload, Archive, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { useConfirm } from '@/components/ui/confirm'
import { FormArea, FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { TypedEditor, TypedImport } from '../typed'
import { TaskDialog } from '@/components/ui/workspace'
import { Field } from '@/components/ui/field'
import { importFormats } from '../typed/sheets'
import { Sources } from './Library'
import { FileList } from './Views'
import {
  base64,
  bytes,
  explain,
  getSource,
  useSourceAccess,
  type Original,
  initial,
  useWrite,
  type Content,
  type Entry,
  type Raw,
  type Receipt,
} from './service'

type Mode = 'write' | 'upload' | 'import'
type Props = {
  remember: (source: Original) => void
  warningPanel?: ReactNode
  tools: ReactNode
  validation: number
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

export function FilesEditor({
  warningPanel,
  remember,
  tools,
  validation,
  modelFields,
  type,
  value,
  update,
  status,
  autoName,
  sourceId,
}: Props) {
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
  const [restored, setRestored] = useState<Raw>()
  const [fromLibrary, setFromLibrary] = useState(!!sourceId)
  const [dragging, markDrag] = useState(false)
  const access = useSourceAccess(!!warningPanel)
  async function read(signal: AbortSignal, id: string, unpack = false) {
    const source = await getSource(id, signal, unpack)
    signal.throwIfAborted()
    const { path, origin, received, size, sha, uploader } = source
    remember({ id, path, origin, received, size, sha, uploader })
    return source
  }
  useEffect(() => {
    if (!sourceId || !fromLibrary) return
    const signal = access.current?.signal
    if (!signal) return
    let current = true
    busy(true)
    void read(signal, sourceId)
      .then((file) => {
        if (current && !signal.aborted) {
          if (file.path.toLowerCase().endsWith('.zip')) {
            choose('upload')
            openZip(file)
          } else setRestored(file)
        }
      })
      .catch((e) => {
        if (current) fail(signal.aborted ? '读取已暂停，请重新选择原件。' : explain(e))
      })
      .finally(() => {
        if (current) busy(false)
      })
    return () => {
      current = false
    }
  }, [sourceId, fromLibrary])
  useEffect(() => {
    if (!notice) return
    const handle = window.setTimeout(() => info(''), 5000)
    return () => window.clearTimeout(handle)
  }, [notice])
  useEffect(() => {
    if (validation) select(value.entry)
  }, [validation, value.entry])
  const [replace, setReplace] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const { send, pending, lookup, retry } = useWrite()
  useEffect(() => status(loading || pending || mode !== 'write'), [loading, pending, mode, status])
  useEffect(() => () => status(false), [status])
  const active = value.files.find((f) => f.path === selected) ?? value.files[0]
  const format =
    active?.kind === 'text' ? inputFormat(type, active.path, active.path === value.entry) : undefined
  function selectMode(next: Mode) {
    choose(next)
    fail('')
    info('')
    preview(undefined)
    openZip(undefined)
    toggle(false)
    setReplace('')
    setFromLibrary(false)
    setRestored(undefined)
    markDrag(false)
  }
  async function guard(action: (signal: AbortSignal) => Promise<void>) {
    const signal = access.current?.signal
    if (!signal || loading || warningPanel) return
    busy(true)
    fail('')
    try {
      await action(signal)
    } catch (e) {
      fail((signal.aborted ? '操作已暂停，请重新核对。' : explain(e)) + ' 已接收的文件可从原始资料重新选用。')
    } finally {
      busy(false)
    }
  }
  async function addFiles(signal: AbortSignal, entries: Entry[], replacement = '') {
    signal.throwIfAborted()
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
    signal.throwIfAborted()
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
  async function useOriginal(signal: AbortSignal, id: string, action: Mode = mode, replacement = '') {
    const raw = await read(signal, id)
    signal.throwIfAborted()
    setFromLibrary(false)
    setRestored(undefined)
    toggle(false)
    if (action === 'import') {
      choose('import')
      preview({ id, name: raw.path, data: bytes(raw.content) })
    } else if (!replacement && raw.path.toLowerCase().endsWith('.zip')) {
      openZip(raw)
      choose('upload')
    } else await addFiles(signal, decoded(raw), replacement)
  }
  async function accept(signal: AbortSignal, files: File[], action: Mode, replacement = '') {
    if (!files.length) return
    if (files.length > 100 || files.reduce((sum, f) => sum + f.size, 0) > 24 * 1024 * 1024)
      throw Error('每批最多 100 个文件，合计不超过 24 MiB。')
    if (files.some((f) => f.size > 12 * 1024 * 1024)) throw Error('单个原件不能超过 12 MiB。')
    const prepared: Entry[] = []
    for (const file of files) {
      const path = file.webkitRelativePath || file.name
      const raw = new Uint8Array(await file.arrayBuffer())
      signal.throwIfAborted()
      const receipt = await send('receiveSource', 'library/sources', {
        path,
        origin: origin.trim() || '本地上传',
        content: base64(raw),
      })
      if (files.length === 1 && !file.webkitRelativePath)
        return useOriginal(signal, receipt.id, action, replacement)
      prepared.push(...decoded(await read(signal, receipt.id)))
      signal.throwIfAborted()
    }
    await addFiles(signal, prepared)
  }
  const upload = (files: FileList | null, action: Mode, replace = '') => {
    if (loading || pending) return
    const list = Array.from(files ?? [])
    if (list.length > 1 && action === 'import') {
      fail('请一次选择一个待导入文件。')
      return
    }
    if (list.length) void guard((signal) => accept(signal, list, action, replace))
  }
  const lock = loading || pending
  const formats = importFormats(type)
  const supported = restored && formats.includes(restored.path.split('.').at(-1)!.toLowerCase())
  const current = value.files.find((f) => f.kind === 'typed')?.body ?? initial(type).files[0]!.body
  const change = (body: string) =>
    update({ ...value, files: value.files.map((x) => (x === active ? { ...x, body } : x)) })
  const resume = (fn: () => Promise<Receipt>) =>
    void guard(async (signal) => useOriginal(signal, (await fn()).id, mode, replace))
  const issue = (
    <>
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
    </>
  )
  const cancel = () => {
    if (!lock) selectMode('write')
  }
  return (
    <section className="panel lib-files">
      <div className="bar" data-fn>
        <h2>资产内容</h2>
        <div className="actions">
          {tools}
          <span className="object-divider" />
          <Button
            type="button"
            variant="subtle"
            size="compact"
            disabled={lock}
            onClick={() => selectMode('upload')}
            data-fn-tip="保留原始文件、目录或压缩包"
          >
            <Upload />
            上传文件
          </Button>
          <Button
            type="button"
            variant="outline"
            size="compact"
            disabled={lock}
            onClick={() => selectMode('import')}
            data-fn-tip="核对导入结果后写入编辑稿"
          >
            <FileInput />
            导入内容
          </Button>
        </div>
      </div>
      <div className="lib-body">
        {notice && <Feedback tone="success">{notice}</Feedback>}
        {mode === 'write' && issue}
        {mode === 'write' && loading && <Feedback tone="info">正在接收替换文件，完成后可继续编辑。</Feedback>}
        {mode === 'write' && (
          <>
            {' '}
            <input
              type="file"
              ref={picker}
              multiple={false}
              aria-label={replace ? '选择替换文件' : '选择本地文件'}
              hidden
              onChange={(e) => {
                upload(e.target.files, mode, replace)
                e.target.value = ''
              }}
            />
          </>
        )}
        {mode !== 'write' && (
          <TaskDialog
            blocked={warningPanel}
            title={restored ? '使用原始资料' : mode === 'upload' ? '上传文件' : '导入内容'}
            wide={!!incoming || showSources}
            busy={lock}
            onClose={cancel}
            description={
              restored
                ? restored.path
                : mode === 'upload'
                  ? '保留原件和目录层级。单个文件最多 12 MiB。'
                  : '核对预览后，仅更新当前编辑稿。'
            }
          >
            <div className="library lib-stack">
              {issue}
              {restored ? (
                <div className="lib-choices">
                  <Button
                    variant="outline"
                    type="button"
                    disabled={lock}
                    onClick={() => void guard((signal) => useOriginal(signal, restored.id, 'upload'))}
                  >
                    <Archive />
                    用作原文件
                  </Button>
                  {supported ? (
                    <Button
                      type="button"
                      disabled={lock}
                      onClick={() => void guard((signal) => useOriginal(signal, restored.id, 'import'))}
                    >
                      <FileInput />
                      预览导入内容
                    </Button>
                  ) : (
                    <small>此格式适合原件留存。当前类型可导入 {formats.join('、').toUpperCase()}。</small>
                  )}
                </div>
              ) : (
                !incoming &&
                !zip && (
                  <>
                    <div className="lib-switch">
                      <button
                        type="button"
                        disabled={lock}
                        aria-pressed={!showSources}
                        onClick={() => toggle(false)}
                      >
                        本地文件
                      </button>
                      <button
                        type="button"
                        disabled={lock}
                        aria-pressed={showSources}
                        onClick={() => toggle(true)}
                      >
                        从原始资料选择
                      </button>
                    </div>
                    {showSources ? (
                      <Sources
                        disabled={lock}
                        onUse={(item) => void guard((signal) => useOriginal(signal, item.id))}
                      />
                    ) : (
                      <>
                        <div
                          className="lib-drop"
                          data-dragging={dragging}
                          onDragOver={(e) => {
                            e.preventDefault()
                            if (!lock) markDrag(true)
                          }}
                          onDragLeave={() => markDrag(false)}
                          onDrop={(e) => {
                            e.preventDefault()
                            markDrag(false)
                            if (!lock) upload(e.dataTransfer.files, mode)
                          }}
                        >
                          <Upload size={26} />
                          <strong>
                            {mode === 'upload' ? '拖入文件，或从本机选择' : '选择一份原件进行解析'}
                          </strong>
                          <p>
                            {mode === 'upload'
                              ? '支持多文件和 ZIP，二进制文件只可重新上传替换。'
                              : '支持 ' + formats.join('、').toUpperCase() + '，原件会单独留存。'}
                          </p>
                          <div className="lib-choices">
                            <Button
                              type="button"
                              disabled={lock}
                              loading={loading}
                              onClick={() => picker.current?.click()}
                            >
                              选择文件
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
                                  ref={(node) => node?.setAttribute('webkitdirectory', '')}
                                  onChange={(e) => {
                                    upload(e.target.files, 'upload')
                                    e.target.value = ''
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        </div>
                        <Field caption="来源说明" optional>
                          {(id) => (
                            <FormInput
                              id={id}
                              value={origin}
                              disabled={lock}
                              maxLength={240}
                              placeholder="本地上传"
                              onChange={(e) => setOrigin(e.target.value)}
                            />
                          )}
                        </Field>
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
                      </>
                    )}
                  </>
                )
              )}
              {(incoming || zip) && (
                <button className="link" type="button" disabled={lock} onClick={() => selectMode(mode)}>
                  重新选择文件
                </button>
              )}
              {zip && (
                <div className="lib-zip">
                  <strong>{zip.path}</strong>
                  <Button
                    type="button"
                    disabled={lock}
                    onClick={() =>
                      void guard(async (signal) =>
                        addFiles(signal, decoded(await read(signal, zip.id, true))),
                      )
                    }
                  >
                    解包并预览目录
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={lock}
                    onClick={() => void guard((signal) => addFiles(signal, decoded(zip)))}
                  >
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
                    const signal = access.current?.signal
                    if (!signal) return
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
                    if (signal.aborted) return
                    prepared.files[0]!.body = body
                    const attachments = value.files.filter(
                      (f) => f.kind !== 'typed' && f.path !== prepared.entry,
                    )
                    update({
                      ...prepared,
                      files: [...prepared.files, ...attachments],
                      imports: [...value.imports, { source: incoming.id, mapping: mapping || '已确认导入' }],
                    })
                    autoName(incoming.name)
                    select(prepared.entry)
                    selectMode('write')
                    info('导入结果已放入编辑稿，保存后可回查原始资料。')
                  }}
                />
              )}
            </div>
          </TaskDialog>
        )}
        {mode === 'write' && value.files.length > 1 && (
          <Select
            searchable
            aria-label="默认入口"
            disabled={lock}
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

        {active && (
          <fieldset
            disabled={lock}
            inert={lock}
            aria-busy={lock}
            className={value.files.length > 1 ? 'lib-with-tree' : ''}
          >
            {value.files.length > 1 && (
              <FileList files={value.files} entry={value.entry} selected={active.path} onSelect={select} />
            )}
            <div className="lib-article">
              {active.kind === 'typed' ? (
                <TypedEditor
                  modelFields={modelFields}
                  validation={validation}
                  key={value.imports.length + ':' + active.path}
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
                  ) : format ? (
                    <SourceEditor
                      key={active.path}
                      type={format}
                      fileLabel={'编辑 ' + active.path}
                      value={active.body}
                      onChange={change}
                      validation={active.path === value.entry ? validation : 0}
                    />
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
          </fieldset>
        )}
      </div>
    </section>
  )
}
