import { MarkdownBody } from '@/components/ui/markdown'
import * as Dialog from '@radix-ui/react-dialog'
import { Link, useLocation } from '@tanstack/react-router'
import { ArrowUpRight, Pencil, X } from 'lucide-react'
import { useEffect, useState, type ReactElement } from 'react'
import { Select } from '@/components/ui/select'
import { useRead } from '@/shared/api'
import { useViewKey } from '@/shared/HistoryView'
import { State } from '@/shared/ui'
import { SkillPreview } from '@/studio/SkillDirectory'
import { EntryView } from '@/studio/EntryEditor'
import type { Original, Revision } from '@/studio/model'
import { useWork } from '@/work/Session'
import { glyphs, kindNames } from './views'
import './preview.css'

export function EditOriginal({
  id,
  revision,
  name,
  compact = false,
}: {
  id: string
  revision: string
  name: string
  compact?: boolean
}) {
  const path = useLocation({ select: (l) => l.pathname })
  const key = useViewKey()
  return (
    <Link
      className={compact ? 'action-icon' : 'link preview-edit'}
      aria-label={compact ? '编辑原件 · ' + name : undefined}
      data-fn-tip="到资产中心编辑最新原件"
      to="/assets/$assetId/$revision"
      params={{ assetId: id, revision }}
      state={(prev) => ({ ...prev, assetFrom: { path, key } })}
    >
      {compact ? (
        <Pencil size={15} />
      ) : (
        <>
          到资产中心编辑 <ArrowUpRight size={15} />
        </>
      )}
    </Link>
  )
}

type Source = { id: string; revision: string; fixed?: boolean; editable?: boolean }
export function AssetPreview({ children, ...source }: Source & { children: ReactElement }) {
  const [open, set] = useState(false)
  const { suspended } = useWork()
  const path = useLocation({ select: (l) => l.pathname })
  useEffect(() => set(false), [path, suspended, source.id, source.revision])
  return (
    <Dialog.Root open={open && !suspended} onOpenChange={set}>
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay pale preview-overlay" />
        <Dialog.Content className="asset-preview">
          <PreviewContents {...source} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function PreviewContents({ id, revision, fixed, editable }: Source) {
  const { a, w } = useWork()
  const query = useRead<Original>('assets/' + id + '/revisions/' + encodeURIComponent(revision))
  const asset = !query.error && query.data?.id === id ? query.data : undefined
  const sealed = asset?.revisions.find((r) => r.revision === revision)
  const Icon = asset && glyphs[asset.category]
  const canEdit = editable && (w.identity ? asset?.editable : asset?.owner === a.id) && !!sealed
  return (
    <>
      <div className="preview-header" data-fn>
        {sealed && Icon && (
          <span className="tile">
            <Icon size={20} />
          </span>
        )}
        <div>
          <Dialog.Title>
            {sealed ? (
              <>
                <span className="sr-only">原件预览 · </span>
                {asset?.name}
              </>
            ) : (
              '原件预览'
            )}
          </Dialog.Title>
          <Dialog.Description>
            {asset && sealed && (
              <>
                {kindNames[asset.category]} · 修订 {sealed?.versionLabel??revision} ·{' '}
                {fixed ? '本版固定' : asset.revision === revision ? '最新封存' : '历史封存'} ·{' '}
              </>
            )}
            只读
          </Dialog.Description>
        </div>
        <div className="actions">
          {asset && canEdit && <EditOriginal id={id} revision={asset.revision} name={asset.name} />}
          <Dialog.Close className="tool" aria-label="关闭预览">
            <X />
          </Dialog.Close>
        </div>
      </div>
      {!sealed || !asset ? (
        <State error={query.error} retry={() => void query.refetch()}>
          {query.isLoading ? '正在读取封存原件…' : '无法读取指定修订，请核对访问权限。'}
        </State>
      ) : (
        <>
          {asset.revision !== revision && (
            <p className="preview-notice">
              当前查看修订 {sealed?.versionLabel??revision}，最新封存为 {asset.versionLabel??asset.revision}。{canEdit && '进入资产中心将编辑最新版。'}
            </p>
          )}
          <SealedContent kind={asset.category} sealed={sealed} />
          <p className="preview-footer">
            {canEdit
              ? '在资产中心封存新修订后，已固定的版本引用保持不变。'
              : asset.owner !== a.id
                ? '仅原件维护人可以编辑内容。'
                : '此处仅供查阅。可在资产中心核对你维护的原件。'}
          </p>
        </>
      )}
    </>
  )
}

function SealedContent({ kind, sealed }: { kind: Original['category']; sealed: Revision }) {
  const [selected, choose] = useState('0')
  const [raw, setRaw] = useState(false)
  const skill = kind === 'skill'
  const attachments = sealed.files ?? []
  const root = skill && attachments.find((f) => f.path === 'SKILL.md')
  const files = [
    {
      path: skill && (!root || root.body === sealed.body) ? 'SKILL.md' : '原件正文',
      fileId: '',
      body: sealed.body,
    },
    ...attachments.filter((f) => f !== root || f.body !== sealed.body),
  ]
  const file = files[Number(selected)] ?? files[0]!
  const markdown = skill && file.path.toLowerCase().endsWith('.md')
  return (
    <>
      {(files.length > 1 || skill) && (
        <div className="preview-files" data-fn>
          <b>文件 · {files.length}</b>
          <Select tip="选择封存文件" searchable={!!sealed.versionLabel} aria-label="查看原件文件" value={selected} onValueChange={choose}>
            {files.map((item, index) => (
              <option key={index} value={String(index)}>
                {item.path}
              </option>
            ))}
          </Select>
          {markdown && (
            <button className="link" onClick={() => setRaw(!raw)}>
              {raw ? '查看排版' : '查看原文'}
            </button>
          )}
        </div>
      )}
      <div className="preview-scroll" key={selected} tabIndex={0} aria-label="封存内容">
        {markdown && !raw ? (
          <SkillPreview
            text={file.body}
            files={files}
            pick={(path) => choose(String(files.findIndex((f) => f.path === path)))}
          />
        ) : selected !== '0' || skill ? (
          <pre>{file.body}</pre>
        ) : (
          <EntryView kind={kind} value={sealed.body}>
            {sealed.versionLabel?<MarkdownBody text={sealed.body}/>:<pre>{sealed.body}</pre>}
          </EntryView>
        )}
        {sealed.external && <small>外部位置 · {sealed.offline ? '位置失联' : '同版同文'}</small>}
      </div>
    </>
  )
}
