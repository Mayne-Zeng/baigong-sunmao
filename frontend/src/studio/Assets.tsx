import { ObjectBar, TaskDialog } from '@/components/ui/workspace'
import { Field } from '@/components/ui/field'
import { fileImpact } from './library/impact'
import type { Level } from '@/shared/version'
import { Versions, VersionFacts, AssetTabs, VersionSuggestion, labelOf } from './library/Versions'
import { History, Paperclip, Pencil } from 'lucide-react'
import { useAssetReturn } from '@/shared/HistoryView'
import { RevisionCompare } from './RevisionCompare'
import { TypedReader } from './typed'
import './library/library.css'
import { EntryView } from './EntryEditor'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { useConfirm } from '@/components/ui/confirm'
import { FormArea, FormInput } from '@/components/ui/form'
import { PageHeader, Search } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { RunStatus, Usage } from './RunStatus'
import { Attachments, changed, mergeAttachments, attachmentConflict, type AttachmentInput } from './Attachments'
import { Author } from './Author'
import { Settings2, Sparkles, ArrowUpRight, FileText, ArrowLeft } from 'lucide-react'
import { useTools } from '@/shared/Workspace'
import { useBlocker, useLocation, useNavigate } from '@tanstack/react-router'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Failure, useLookup, useRead, useWire } from '@/shared/api'
import { Panel, State } from '@/shared/ui'
import { Act, CommandForm, Input } from '@/work/Forms'
import { useAction, useWork } from '@/work/Session'
import { kinds, type Directory, type Product } from '@/product/model'
import type { Original, Assistant } from './model'

export { Assets } from './Catalog'
export function OriginalPage({
  id,
  revision,
  history = false,
}: {
  id: string
  revision: string
  history?: boolean
}) {
  const [editing, edit] = useState(false)
  const previousMode = useLocation({ select: (l) => l.state.historyMode })
  const previousBase = useLocation({ select: (l) => l.state.historyBase })
  const [details, inspect] = useState(history && previousMode === 'info')
  const [copy, showCopy] = useState(false)
  const [override, setLevel] = useState<Level>()
  const [compare, compareWith] = useState<string | undefined>(previousMode === 'read' ? '' : previousBase)
  const libraryKey = useLocation({ select: (l) => l.state.libraryKey })
  const returnVersion = useLocation({ select: (l) => l.state.libraryReturnVersion })
  const direct = useLocation({ select: (l) => l.state.libraryDirect })
  const libraryPath = useLocation({ select: (l) => l.state.libraryPath ?? '/assets' })
  const moveTo = useNavigate()
  const origin = useAssetReturn()
  const back = origin ? (
    <div className="editor-return">
      <Link
        className="link"
        {...origin.target}
        state={(prev) => ({ ...prev, assetFrom: undefined, restoreView: origin.from })}
      >
        <ArrowLeft size={15} />
        返回产品详情
      </Link>
    </div>
  ) : (
    <Link
      to={libraryPath}
      className="link"
      state={{ restoreView: libraryKey ? { key: libraryKey, path: libraryPath } : undefined }}
    >
      <ArrowLeft size={15} />
      资产目录
    </Link>
  )
  const item = useRead<Original>('assets/' + id + '/revisions/' + encodeURIComponent(revision))
  const { a, active, w } = useWork()
  const local = w.identity
  const locked = !!(local && (active?.saving || active?.pending))
  const [basis, capture] = useState<string>()
  const [reason, setReason] = useState('')
  const save = useAction(),
    restore = useAction()
  const [editedFiles, editFiles] = useState<import('./model').FileEntry[]>()
  const [input, set] = useState<string>()
  const x = item.data
  const [file, changeFile] = useState<AttachmentInput>({ path: '', body: '' })
  const fileDirty = changed(file)
  const canEdit = local ? !!x?.editable && !x.draftUnavailable : a.id === x?.owner
  const stamp = x && !x.draftUnavailable ? [x.revision, x.working?.id, x.working?.seq].join('/') : ''
  const r = x?.revisions.find((y) => y.revision === revision)
  const latest = x?.revision === revision
  const saved = x?.draft ?? r?.body
  // A note is submitted when sealing, not when saving the working copy.
  const draftChanged = fileDirty || !!editedFiles || (input !== undefined && (!latest || input !== saved))
  const dirty = draftChanged || !!reason
  const ask = useConfirm()
  useLayoutEffect(() => {
    if (!local) return
    if (
      (x && !x.editable) ||
      (item.error instanceof Failure && ['NOT_FOUND', 'HOLD_REQUIRED'].includes(item.error.code))
    ) {
      set(undefined)
      editFiles(undefined)
      changeFile({ path: '', body: '' })
      setReason('')
      capture(undefined)
      return
    }
    if (!canEdit || item.error || !r || x?.id !== id || x.revision !== revision) return
    // A reread can converge with the user's text even when they haven't typed again.
    // Drop that local copy before releasing its version, so later reads remain authoritative.
    if (input !== undefined && input === saved) set(undefined)
    if (!draftChanged && !file.open) capture(undefined)
    else if (!basis) capture(stamp)
  }, [local, stamp, basis, draftChanged, canEdit, x, item.error, input, saved, r, id, revision, file.open])
  useBlocker({
    shouldBlockFn: async () =>
      dirty &&
      !(await ask({
        title: '离开原件编辑页？',
        detail: reason
          ? '尚未封存的修订说明和未保存的改动将丢失。'
          : '尚未保存的原文或文件改动将丢失。可以先返回编辑，保存后再离开。',
        cancel: '继续编辑',
        action: '放弃并离开',
      })),
    enableBeforeUnload: dirty,
  })
  const conflict = local && !!stamp && !!basis && basis !== stamp && draftChanged
  const review = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (conflict) review.current?.focus()
  }, [conflict])
  if (item.error || !x || x.id !== id || !r)
    return (
      <div className="stack original-page">
        {back}
        <State error={item.error} retry={() => void item.refetch()}>
          {x ? '原件不可用，不能用摘要代替' : '正在读取…'}
        </State>
      </div>
    )
  const archivedInput = local && !latest && dirty
  const hasAttachments = local && x.category !== 'skill'
  const savedFiles = (latest ? x.draftFiles : undefined) ?? r.files ?? []
  const files =
    hasAttachments && editedFiles ? mergeAttachments(savedFiles, editedFiles) : (editedFiles ?? savedFiles)
  const data = {
    ...(local
      ? {
          category: x.category,
          draftDigest: x.draftDigest ?? '',
          productId: x.productIds![0]!,
          baseRev: x.working?.baseRev ?? revision,
          reason,
          contentRef: x.working?.contentRef ?? '',
          digest: r.digest ?? '',
          previous: JSON.stringify(x.savedFiles),
        }
      : {}),
    id,
    revision,
    seq: String(x.seq ?? 1),
    draftId: x.working?.id ?? '',
    draftSeq: String(x.working?.seq ?? 1),
    point: x.working?.points[0]?.id ?? '',
    saved: x.draft ?? r.body,
    files: JSON.stringify(files),
  }
  const body = input ?? x.draft ?? r.body
  const impact = fileImpact(
    (r.files ?? []).map((f) => f.path),
    files.map((f) => f.path),
  ) ?? { level: 'patch' as const, message: '修订了原件内容' }
  const dependencies = r.dependencies?.map((dep, i) => (
    <div key={dep.assetId + i}>
      {dep.kind ?? '运行必需'} ·{' '}
      <Link
        className="link"
        to="/assets/$assetId/$revision"
        params={dep}
        state={(prev) => ({ ...prev, assetFrom: origin?.from })}
      >
        {dep.versionLabel ?? dep.revision} →
      </Link>
    </div>
  ))
  const facts = (
    <div className="lib-evidence">
      <VersionFacts
        label={labelOf(r)}
        author={r.author}
        saved={r.created}
        reason={r.reason}
        files={1 + (r.files?.length ?? 0)}
        links={r.dependencies?.length ?? 0}
      />
      {!!dependencies?.length && (
        <section>
          <h3>固定引用</h3>
          {dependencies}
        </section>
      )}
      {!history && (
        <section>
          <div className="lib-tools">
            <h3>产品可见范围</h3>
            <span>{x.shared ? '公共资产' : '产品内'}</span>
            {latest && x.canList && <PublicListing item={x} />}
          </div>
          {!!x.listings?.length && (
            <details>
              <summary>公共登记历史</summary>
              {x.listings.map((event) => (
                <p key={event.seq}>
                  {event.actor} · {new Date(event.time).toLocaleString('zh-CN')} ·{' '}
                  {event.listed ? '登记为公共资产' : '取消公共登记'}
                </p>
              ))}
            </details>
          )}
        </section>
      )}
    </div>
  )
  const sealed = (
    <>
      <EntryView kind={x.category} value={r.body}>
        {local ? <TypedReader type="01.01" value={r.body} /> : <pre>{r.body}</pre>}
      </EntryView>
      {!local && r.created && (
        <small>
          {r.author} · {new Date(r.created).toLocaleString('zh-CN')} · {r.reason}
        </small>
      )}
      {!local &&
        r.dependencies?.map((d, i) => (
          <Link
            key={d.assetId + '-' + i}
            className="link"
            to="/assets/$assetId/$revision"
            params={d}
            state={(prev) => ({ ...prev, assetFrom: origin?.from })}
          >
            {d.kind ?? '运行必需'} · {d.revision} →
          </Link>
        ))}
      {r.files?.map((x) => (
        <details key={x.path}>
          <summary>
            {x.path}
            {!local && ' · ' + x.fileId}
          </summary>
          <pre>{x.body}</pre>
        </details>
      ))}

      {!latest && r.external && !local && (
        <p>
          {r.external} · {r.offline ? '位置失联' : '同版同文'}
        </p>
      )}
    </>
  )
  const modifying = !!(local && latest && canEdit && (editing || origin))
  const location = { libraryKey, libraryPath, assetFrom: origin?.from }
  if (history && local) {
    const initialRevision = returnVersion ?? revision
    const versions = [...x.revisions].sort((a, b) => Number(b.revision) - Number(a.revision))
    const other = compare ?? versions.find((v) => v.revision !== revision)?.revision
    return (
      <div className="library">
        <ObjectBar
          icon={<History />}
          title="版本历史"
          status={<span className="object-state">{versions.length} 个版本</span>}
          meta={
            <>
              <span>{x.name}</span>
              <span>产品原件</span>
            </>
          }
          actions={
            direct ? (
              back
            ) : (
              <Link
                to="/assets/$assetId/$revision"
                className="lib-back"
                params={{ assetId: id, revision: initialRevision }}
                state={location}
              >
                <ArrowLeft size={15} />
                返回资产
              </Link>
            )
          }
        />
        <Versions
          active={revision}
          base={other}
          details={details}
          inspect={() => inspect(true)}
          compare={(v) => {
            compareWith(v)
            inspect(false)
          }}
          items={versions.map((v) => ({
            version: v.revision,
            versionLabel: v.versionLabel,
            reason: v.reason,
            saved: v.created,
            author: v.author,
          }))}
          choose={(v) =>
            void moveTo({
              to: '/assets/$assetId/$revision/history',
              params: { assetId: id, revision: v },
              state: {
                ...location,
                libraryDirect: direct,
                libraryReturnVersion: initialRevision,
                historyMode: details ? 'info' : other ? 'comparison' : 'read',
                historyBase: other === v ? revision : other,
              },
              replace: true,
            })
          }
          actions={
            <Button asChild variant="outline" size="compact">
              <Link to="/assets/$assetId/$revision" params={{ assetId: id, revision }} state={location}>
                查看此版
              </Link>
            </Button>
          }
        >
          {details ? facts : other ? <RevisionCompare id={id} previous={other} current={r} /> : sealed}
        </Versions>
      </div>
    )
  }
  return (
    <div className={'stack original-page' + (local ? ' library legacy-object' : '')}>
      {local ? (
        <>
          <ObjectBar
            icon={modifying ? <Pencil /> : <FileText />}
            title={x.name}
            sticky={modifying}
            status={
              <span className="object-state">
                {labelOf(r)}
                {modifying ? ' · 编辑中' : ''}
              </span>
            }
            meta={
              <>
                <span>{kinds[x.category]} · 产品原件</span>
                <span>{latest ? '当前版本' : '历史版本'}</span>
                {!latest && (
                  <Link
                    className="link"
                    to="/assets/$assetId/$revision"
                    params={{ assetId: id, revision: x.revision }}
                    state={location}
                  >
                    查看当前版本 {labelOf(x)}
                  </Link>
                )}
              </>
            }
            actions={
              <>
                {back}
                <Button asChild variant="outline">
                  <Link
                    to="/assets/$assetId/$revision/history"
                    params={{ assetId: id, revision }}
                    state={{ ...location, libraryReturnVersion: revision }}
                  >
                    <History />
                    版本历史
                  </Link>
                </Button>
                {!modifying && canEdit && latest && (
                  <Button onClick={() => edit(true)}>
                    <Pencil />
                    {x.working ? '继续编辑草稿' : '编辑产品原件'}
                  </Button>
                )}
                {modifying && !origin && (
                  <Button
                    variant="outline"
                    disabled={locked}
                    onClick={async () => {
                      if (
                        dirty &&
                        !(await ask({
                          title: '返回阅读？',
                          detail: '未保存的修改将丢失。',
                          action: '放弃修改',
                        }))
                      )
                        return
                      set(undefined)
                      editFiles(undefined)
                      setReason('')
                      changeFile({ path: '', body: '' })
                      edit(false)
                    }}
                  >
                    返回阅读
                  </Button>
                )}
              </>
            }
          />
          {!modifying && (
            <>
              <AssetTabs
                details={details}
                change={inspect}
                actions={
                  details && canEdit && latest && (x.canCopy || r.localBackup) ? (
                    <Button type="button" size="compact" variant="subtle" onClick={() => showCopy(true)}>
                      副本管理
                    </Button>
                  ) : undefined
                }
              />
              <article className="panel lib-reading">
                <div className="lib-article">{details ? facts : sealed}</div>
              </article>
              {copy && canEdit && latest && (
                <TaskDialog
                  title="副本管理"
                  description={x.name + ' · ' + labelOf(r)}
                  busy={locked}
                  onClose={() => showCopy(false)}
                >
                  <div className="library lib-stack">
                    <LocalLocations item={x} data={data} linked={!!r.localBackup} />
                  </div>
                </TaskDialog>
              )}
            </>
          )}
        </>
      ) : (
        <>
          {back}
          <div className="product-head">
            <span className="tile">
              <FileText />
            </span>
            <div className="headline">
              <div className="actions">
                <h1>{x.name}</h1>
                <span className="chip green">{revision}</span>
              </div>
              <p>
                {kinds[x.category]} · {latest ? '最新封存' : '历史修订'} · 共 {x.revisions.length} 份修订
              </p>
            </div>
          </div>
          {!modifying && (
            <Panel
              title={kinds[x.category] + ' · 封存原件'}
              action={
                <div className="actions">
                  {x.revisions.map((v) => (
                    <Link
                      className="link"
                      key={v.revision}
                      disabled={!latest && active?.saving}
                      to="/assets/$assetId/$revision"
                      params={{ assetId: id, revision: v.revision }}
                      state={(prev) => ({ ...prev, assetFrom: origin?.from })}
                    >
                      {v.revision}
                      {v.revision === x.revision ? ' 最新' : ''}
                    </Link>
                  ))}
                </div>
              }
            >
              {origin && latest && canEdit ? (
                <details>
                  <summary>查看封存原件 · {revision}</summary>
                  {sealed}
                </details>
              ) : (
                sealed
              )}
            </Panel>
          )}
        </>
      )}
      {x.draftUnavailable && (
        <Feedback tone="warning" actions={<button onClick={() => void item.refetch()}>重新读取</button>}>
          暂时无法核实工作稿，仍可阅读已封存的修订。
        </Feedback>
      )}
      {canEdit && archivedInput && (
        <Feedback tone="warning">
          <b>另一窗口已封存新修订。请先复制未提交的内容，再打开最新修订。</b>
          {reason && (
            <>
              <p>未提交的修订说明</p>
              <pre>{reason}</pre>
            </>
          )}
          {input !== undefined && (
            <>
              <p>未保存的正文</p>
              <pre>{input}</pre>
            </>
          )}
          {editedFiles?.map((f) => (
            <pre key={f.path}>
              {f.path} · {f.body}
            </pre>
          ))}
          {fileDirty && (
            <pre>
              {file.path} · {file.body}
            </pre>
          )}
        </Feedback>
      )}
      {canEdit && latest && conflict && (
        <Feedback
          tone="warning"
          actions={
            <button
              ref={review}
              type="button"
              onClick={async () => {
                const detail = hasAttachments && editedFiles && attachmentConflict(savedFiles, editedFiles)
                if (
                  detail &&
                  !(await ask({
                    title: '保留我的附件修改？',
                    detail,
                    action: '保留我的修改',
                    cancel: '返回核对',
                  }))
                )
                  return
                capture(stamp)
              }}
            >
              核对后继续编辑
            </button>
          }
        >
          <b>另一窗口已更新，请先核对已保存内容。</b>
          <pre>{x.draft ?? r.body}</pre>
          {x.draftFiles?.map((f) => (
            <details key={f.path}>
              <summary>{f.path}</summary>
              <pre>{f.body}</pre>
            </details>
          ))}
        </Feedback>
      )}
      {canEdit &&
        (!local || modifying || !latest) &&
        (latest ? (
          <>
            <Panel
              title={local ? '原件内容' : '编辑工作稿'}
              action={
                draftChanged ? (
                  <small>输入尚未保存</small>
                ) : (
                  <small>
                    {x.draft ? '已保存草稿' : '与原件一致'}
                    {reason && ' · 修订说明待封存'}
                  </small>
                )
              }
            >
              <Author
                compact={!!local}
                locked={locked}
                key={id}
                kind={x.category}
                files={files}
                attachments={
                  !local ? (
                    <button
                      type="button"
                      className="link"
                      aria-label="附件"
                      aria-expanded={!!file.open}
                      onClick={() => changeFile({ ...file, open: !file.open })}
                    >
                      <Paperclip size={15} /> 附件{files.length ? ' (' + files.length + ')' : ''}
                    </button>
                  ) : (
                    hasAttachments && (
                      <Attachments
                        saved={savedFiles}
                        files={files}
                        edits={editedFiles ?? []}
                        apply={(changes) => {
                          save.clear?.()
                          restore.clear?.()
                          editFiles(changes)
                        }}
                        input={file}
                        change={changeFile}
                        locked={locked}
                      />
                    )
                  )
                }
                original={r.files}
                changeFiles={editFiles}
                value={body}
                change={(next) => {
                  save.clear?.()
                  restore.clear?.()
                  set(local && next === data.saved ? undefined : next)
                }}
              />
              {!local && file.open && (
                <section className="stack" aria-label="文本附件">
                  {(x.draftFiles ?? r.files)?.map((file) => (
                    <div key={file.fileId}>
                      <b>{file.path}</b>
                      <pre>{file.body}</pre>
                    </div>
                  ))}
                  <CommandForm
                    op="saveAssetFile"
                    data={data}
                    label="保存文件"
                    onSaved={(f) =>
                      changeFile((prev) =>
                        prev.path.trim() === f.path && prev.body === f.body
                          ? { path: '', body: '', open: true }
                          : prev,
                      )
                    }
                  >
                    <FormInput
                      disabled={locked}
                      name="path"
                      aria-label="文件相对路径"
                      placeholder="文件相对路径"
                      required
                      value={file.path}
                      onChange={(e) => changeFile({ ...file, path: e.target.value })}
                    />
                    <FormArea
                      disabled={locked}
                      aria-label="文件正文"
                      name="body"
                      required
                      value={file.body}
                      onChange={(e) => changeFile({ ...file, body: e.target.value })}
                    />
                  </CommandForm>
                </section>
              )}
              {local && (
                <>
                  <VersionSuggestion
                    current={labelOf(r)}
                    suggested={impact}
                    explain={
                      body !== r.body ||
                      files.length !== (r.files?.length ?? 0) ||
                      files.some(
                        (file) =>
                          !r.files?.some((source) => source.path === file.path && source.body === file.body),
                      )
                    }
                    override={override}
                    change={setLevel}
                    disabled={locked}
                  />
                  <Field caption="变更说明" optional>
                    {(fieldId) => (
                      <FormInput
                        id={fieldId}
                        disabled={locked}
                        aria-label="变更说明"
                        placeholder={'留空自动记录「' + impact.message + '」'}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    )}
                  </Field>
                </>
              )}
              <div className="actions command" data-fn>
                <Button
                  {...save.button}
                  data-fn-tip={
                    local && x.working && body === data.saved && !editedFiles
                      ? '当前内容已保存'
                      : '保存可恢复的工作稿'
                  }
                  disabled={
                    save.busy || conflict || (local && !editedFiles && body === data.saved && !!x.working)
                  }
                  type="button"
                  variant="subtle"
                  onClick={async () => {
                    await save.run('editAssetDraft', { ...data, body }, () => {
                      capture(undefined)
                      set((current) => (current === body ? undefined : current))
                      editFiles((old) => (old === editedFiles ? undefined : old))
                    })
                  }}
                >
                  保存工作稿
                </Button>
                {(local ? !!x.working?.points.length : x.restore !== undefined) && (
                  <Button
                    {...restore.button}
                    disabled={restore.busy || conflict}
                    type="button"
                    variant="subtle"
                    onClick={async () => {
                      if (
                        (!local && !dirty) ||
                        (await ask({
                          title: '恢复上次保存前的内容？',
                          detail: '尚未保存的输入将被替换，已封存的修订不受影响。',
                          cancel: '继续编辑',
                          action: '放弃并恢复',
                        }))
                      )
                        await restore.run('restore', data, () => {
                          changeFile({ path: '', body: '' })
                          setReason('')
                          set((current) => (current === body ? undefined : current))
                          editFiles(undefined)
                        })
                    }}
                  >
                    恢复上次保存前
                  </Button>
                )}
                {save.notice}
                {restore.notice}
                {fileDirty || editedFiles ? (
                  <>
                    <Button type="button" disabled data-fn-tip="请先保存文件变更">
                      {local ? '保存新版本' : '封存修订'}
                    </Button>
                    <span role="note">
                      {local ? '请先保存工作稿，再保存新版本。' : '文件尚未保存，请先保存文件或清空其输入。'}
                    </span>
                  </>
                ) : local ? (
                  <CommandForm
                    op="revise"
                    label="保存新版本"
                    tip={!x.working || body !== data.saved ? '请先保存工作稿' : '生成新的完整版本'}
                    data={{
                      ...data,
                      body,
                      changeKind: override ?? impact.level,
                      reason: reason.trim() || impact.message,
                    }}
                    disabled={!!conflict || !x.working || body !== data.saved}
                    onSaved={() => {
                      setReason('')
                      set(undefined)
                    }}
                  />
                ) : (
                  <Act op="revise" data={{ ...data, body }}>
                    封存修订
                  </Act>
                )}
              </div>
            </Panel>
            {!local && (
              <Panel title="登记与存放" action={<PublicListing item={x} />}>
                {local ? (
                  <LocalLocations item={x} data={data} linked={!!r.localBackup} />
                ) : r.external ? (
                  <div className="line">
                    {r.external} · {r.offline ? '位置失联' : '同版同文'}
                    <Act op="lookupExternal" data={data}>
                      {r.offline ? '恢复回查' : '模拟失联'}
                    </Act>
                  </div>
                ) : (
                  <CommandForm op="addLocation" data={data} label="核对第二位置">
                    <Input name="ref" label="外部位置标识" />
                    <FormArea name="body" aria-label="回查原文" placeholder="粘贴外部回查原文" required />
                  </CommandForm>
                )}
              </Panel>
            )}
          </>
        ) : archivedInput ? null : local && x.hasDraft ? (
          <Feedback tone="info">已有未完成的工作稿，请从最新修订进入核对。</Feedback>
        ) : (
          <Act op="newAssetDraft" data={{ ...data, body: r.body }}>
            从此修订恢复到工作稿
          </Act>
        ))}
    </div>
  )
}
function LocalLocations({
  item,
  data,
  linked,
}: {
  item: Original
  data: Record<string, string>
  linked: boolean
}) {
  return (
    <>
      {linked ? (
        <ReplicaStatus item={item} revision={item.revision} />
      ) : item.canCopy ? (
        <CommandForm
          op="addLocation"
          data={data}
          label="建立本地第二位置"
          tip="将当前封存修订复制到已配置的独立卷，核实后登记"
        />
      ) : (
        <small>未配置第二存储卷</small>
      )}
    </>
  )
}
function ReplicaStatus({ item, revision }: { item: Original; revision: string }) {
  const { s } = useWork()
  const state = useLookup<{ available: boolean; id: string; revision: string }>(
    'external-assets/resolve',
    s.csrfToken,
    { assetId: item.id, revision },
  )
  return (
    <div className="line">
      <span>
        本地第二位置 ·{' '}
        {state.isFetching
          ? '正在核对'
          : state.error ||
              !state.data?.available ||
              state.data.id !== item.id ||
              state.data.revision !== revision
            ? '无法核实，暂停取件'
            : '同版同文'}
      </span>
      <Button variant="outline" disabled={state.isFetching} onClick={() => void state.refetch()}>
        重新核对
      </Button>
    </div>
  )
}
function PublicListing({ item }: { item: Original }) {
  const { a, w } = useWork()
  const ask = useConfirm()
  const [id, choose] = useState('')
  const { data, error, refetch } = useRead<import('@/shared/wire').Page>('products')
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  const options = data.items.filter((p) => !w.identity || item.productIds?.includes(p.id))
  const product = options.find((p) => p.id === id) ?? options[0]
  if (!product || (w.identity ? !item.canList : item.owner !== a.id)) return null
  const listed = item.listedIn?.includes(product.id)
  return (
    <div className="actions">
      {w.identity && options.length === 1 ? (
        <span>{product.label}</span>
      ) : (
        <Select aria-label="公共登记产品" value={product.id} onValueChange={(next) => choose(next)}>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
      )}
      <CommandForm
        op="listPublic"
        label={listed ? '取消公共登记' : '登记为公共资产'}
        confirm={
          w.identity && listed
            ? () =>
                ask({
                  title: '取消「' + item.name + '」的公共登记？',
                  detail: '保留原件、修订和已有引用。',
                  action: '取消公共登记',
                })
            : undefined
        }
        data={{
          id: item.id,
          productId: product.id,
          productSeq: String(product.seq),
          listed: String(!listed),
        }}
      />
    </div>
  )
}
function ModelSettings({ data }: { data: Assistant }) {
  const { a } = useWork()
  return (
    <Panel
      title="模型与智能体"
      action={
        a.admin ? (
          <Link className="link" to="/settings/$area" params={{ area: 'policy' }}>
            管理模型配置
          </Link>
        ) : undefined
      }
    >
      <p>
        当前模型　{data.override || data.primary || '未配置'}　·　
        {data.override ? '单独指定' : '继承默认模型'}
        　·　备用模型　{data.backup || '未配置'}
      </p>
      <Usage />
    </Panel>
  )
}
export function AssistantPage() {
  const requested = useLocation({
    select: (l) => l.state.assistantProduct,
  })
  const { data, error, refetch } = useRead<Assistant>('assistant')
  if (error || !data) return <State error={error} retry={error ? () => void refetch() : undefined} />
  return <Conversations data={data} requested={requested} />
}
function Conversations({ data, requested }: { data: Assistant; requested?: string }) {
  const directory = useRead<Directory>('directory')
  const products = useRead<import('@/shared/wire').Page>('products')
  const scope = requested
  const navigate = useNavigate()
  const { setAssistantScope } = useTools()
  const activeId = scope || data?.chats[0]?.productId
  const productId =
    products.data?.items.find((p) => p.id === activeId)?.id ??
    (scope ? '' : (products.data?.items[0]?.id ?? ''))
  const product = useWire<Product>(productId ? 'products/' + productId : undefined)
  const chats = data?.chats.filter((j) => j.productId === productId) ?? []
  const agent = useRead<import('@/shared/wire').AgentView>('agents/workbench')
  const suggestions =
    directory.error || product.error || product.data?.id !== productId
      ? []
      : directory.data?.definitions
          .filter((d) => product.data?.capabilityIds.includes(d.id))
          .filter((d, i, all) => all.findIndex((x) => x.domain === d.domain) === i)
          .slice(0, 3)
          .map((d) => d.name)
  // Unsent text belongs to its product. The keyed form separately resets model consent.
  const [questions, updateQuestions] = useState(new Map<string, string>())
  const question = questions.get(productId) ?? ''
  function write(value: string | ((prev: string) => string)) {
    updateQuestions((previous) => {
      const next = new Map(previous)
      const text = typeof value === 'function' ? value(previous.get(productId) ?? '') : value
      if (text) next.set(productId, text)
      else next.delete(productId)
      return next
    })
  }
  const [config, showConfig] = useState(false)
  const [chat, select] = useState('')
  const [query, search] = useState('')
  const activeProduct = useRef(productId)
  useLayoutEffect(() => {
    activeProduct.current = productId
    setAssistantScope(products.error ? undefined : productId)
    return () => setAssistantScope(undefined)
  }, [productId, products.error, setAssistantScope])
  useLayoutEffect(() => {
    search('')
    select('')
  }, [productId])
  const visible = chats.filter((j) =>
    j.question.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  )
  const ask = useConfirm()
  // The form is keyed by product. Do not expose an editable form under a temporary empty key.
  if (!products.data || products.error)
    return <State error={products.error} retry={products.error ? () => void products.refetch() : undefined} />
  if (scope && !productId) return <State>无法访问所选产品，请核对产品权限。</State>
  if (!productId) return <State>暂无可检索产品，请先核对产品访问权限。</State>
  return (
    <div className="stack assistant-page">
      <PageHeader
        title="智能助手"
        subtitle="完整会话按产品检索，包含不同版本的资料。核对指定版本时，请从产品详情打开智能助手。"
      >
        <button className="pick" onClick={() => showConfig(!config)}>
          <Settings2 size={16} />
          {config ? '收起配置' : '模型与智能体'}
        </button>
      </PageHeader>
      {config && <ModelSettings data={data} />}
      <div className="chat-layout">
        <div className="chat-list">
          <Select
            aria-label="检索产品"
            field
            value={productId}
            onValueChange={(next) => {
              void navigate({ to: '/assistant', state: { assistantProduct: next } })
            }}
          >
            {products.data?.items.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
          <div className="line" data-fn>
            <b>会话记录　{chats.length}</b>
            <button
              type="button"
              className="link"
              data-fn-tip="在当前产品中开始新的提问"
              onClick={async () => {
                if (
                  question.trim() &&
                  !(await ask({
                    title: '新建会话？',
                    detail: '将清空本次未发送的问题。已保存的会话仍可查看。',
                    action: '新建会话',
                    cancel: '继续编辑',
                  }))
                )
                  return
                search('')
                select('new')
                write('')
                document.querySelector<HTMLTextAreaElement>('.question-start textarea')?.focus()
              }}
            >
              新建会话
            </button>
          </div>
          {!!chats.length && (
            <Search label="查找会话" placeholder="按问题查找" value={query} onChange={search} />
          )}
          <div className="chat-history">
            {!visible.length &&
              (query ? (
                <button type="button" className="link" onClick={() => search('')}>
                  没有匹配会话，清空搜索
                </button>
              ) : (
                <small>提问后可在此继续会话</small>
              ))}
            {visible.map((j) => (
              <button
                key={j.id}
                onClick={() => select(j.id)}
                className="thread"
                aria-pressed={j.id === (chat || chats[0]?.id)}
              >
                {j.question}
                <small>
                  {j.model} · {j.state}
                </small>
              </button>
            ))}
          </div>
        </div>
        <div className="stack">
          <div className="question-start">
            <div className="tile">
              <Sparkles />
            </div>
            <h2>从产品资料中查找答案</h2>
            <p>当前模型　{data.override || data.primary || '未配置'} · 本机模拟</p>
            {agent.data?.effective.state === 'denied' && (
              <Feedback tone="warning">当前模型已失权，请改用人工核对。</Feedback>
            )}
            <div className="actions">
              {suggestions?.map((x) => (
                <button key={x} className="pick" onClick={() => write(x + '的业务规则是什么？')}>
                  {x}
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
            <CommandForm
              op="ask"
              key={productId}
              disabled={!productId || !!products.error}
              data={{ productId }}
              label="提交问题"
              onSaved={(f) => {
                if (activeProduct.current === productId) select('')
                write((prev) => (prev.trim() === f.question ? '' : prev))
              }}
              clear
            >
              <FormArea
                name="question"
                required
                placeholder="输入业务域或能力，例如群组成员查询"
                aria-label="问题"
                value={question}
                onChange={(ev) => write(ev.target.value)}
              />
              <label>
                <input name="permission" type="checkbox" /> 允许本次模型使用问题
              </label>
              <label>
                <input name="manual" type="checkbox" /> 逐步演练
              </label>
              <label>
                <input name="fail" type="checkbox" /> 模拟主模型不可用
              </label>
            </CommandForm>
          </div>
          {chats
            .filter((j) => j.id === (chat || chats[0]?.id))
            .map((j) => {
              const target = {
                id: j.id,
                attempt: String(j.attempt),
                version: String(j.version),
                change: String(j.change),
                requestId: j.requestId ?? '',
                runId: j.runId ?? '',
              }
              return (
                <Panel key={j.id} title={j.question} action={<span className="badge">{j.state}</span>}>
                  <p>
                    {j.model}　尝试 {j.attempt}　用量 {j.tokens ?? '未知'}
                  </p>
                  <RunStatus job={j} />
                  {j.turns.length > 0 && (
                    <details>
                      <summary>历史与摘要</summary>
                      <p>{j.compressed}</p>
                      {j.turns.map((t, i) => (
                        <div key={i}>
                          <pre>
                            {t.model} · {t.question}　{t.answer}
                          </pre>
                          {t.citations.map((x, n) => (
                            <Link
                              key={n}
                              className="link"
                              to="/assets/$assetId/$revision"
                              params={{ assetId: x.assetId, revision: x.revision }}
                            >
                              {x.name} · {x.revision}
                            </Link>
                          ))}
                        </div>
                      ))}
                    </details>
                  )}
                  <pre>{j.answer}</pre>
                  {j.citations.map((x, i) => (
                    <Link
                      className="link"
                      key={i}
                      to="/assets/$assetId/$revision"
                      params={{ assetId: x.assetId, revision: x.revision }}
                    >
                      {x.name} · {x.revision}
                    </Link>
                  ))}
                  {j.state === '已完成' && (
                    <CommandForm op="followUp" data={target} label="继续追问" clear>
                      <Input name="question" label="追问内容" />
                      <label>
                        <input type="checkbox" name="permission" /> 允许本次追问
                      </label>
                    </CommandForm>
                  )}
                  {j.manual && j.state === '运行中' && (
                    <Act op="partial" data={{ ...target, cursor: String(j.cursor) }}>
                      接收下一事件
                    </Act>
                  )}
                  {j.state === '停止待确认' && (
                    <Act op="cancelFailed" data={target}>
                      模拟取消失败
                    </Act>
                  )}
                  <div className="actions">
                    {j.state === '已完成' ? (
                      <Act op="rerun" data={target}>
                        重新运行
                      </Act>
                    ) : (
                      j.state !== '已停止' && (
                        <>
                          {j.manual && j.state !== '停止待确认' && (
                            <Act op="run" data={target}>
                              {j.state === '等待补写' ? '接续写回' : '继续运行'}
                            </Act>
                          )}
                          <Act op="stop" data={target}>
                            {j.state === '停止待确认' ? '确认子任务停止' : '停止任务'}
                          </Act>
                        </>
                      )
                    )}
                  </div>
                </Panel>
              )
            })}
        </div>
      </div>
    </div>
  )
}
