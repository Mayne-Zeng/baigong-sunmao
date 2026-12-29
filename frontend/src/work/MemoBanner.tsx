import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import * as Popover from '@radix-ui/react-popover'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { useWire } from '@/shared/api'
import { useNavigation } from '@/shared/navigation'
import { useWork } from './Session'
import { canOwnProduct, type Note } from './types'

export function MemoBanner({ note, dirty, busy }: { note: Note; dirty: boolean; busy: boolean }) {
  const { a, s, w } = useWork()
  const client = useQueryClient()
  const nav = useNavigation()
  // Keep product permissions and links out of the long-lived private editor snapshot.
  const detail = useWire<Note>(w.identity ? 'intakes/' + note.id : undefined)
  const [target, select] = useState('')
  const saved = w.identity ? detail.data : note
  if (dirty) return (
    <Feedback tone="info" className="action-feedback" actions={
      <Button variant="outline" size="compact" disabled>转为产品能力<ChevronDown /></Button>
    }>请先保存修改，再转入产品。已关联的能力不会随备忘修改。</Feedback>
  )
  if (nav.error || detail.error || (saved && (saved.id !== note.id || saved.owner !== a.id))) {
    return (
      <Feedback tone="warning" className="action-feedback" actions={
        <Button variant="outline" size="compact" onClick={() => {
          void nav.refetch()
          if (w.identity) void detail.refetch()
        }}>重试</Button>
      }>暂时无法读取关联产品。</Feedback>
    )
  }
  if (!saved || !nav.data) return null
  if (saved.seq !== note.seq) return (
    <Feedback tone="info" className="action-feedback" actions={
      <Button variant="outline" size="compact" disabled={busy}
        onClick={() => void client.invalidateQueries({ queryKey: ['workspace', 'work'] })}>刷新备忘</Button>
    }>备忘已在其他窗口修改，请刷新后再转入产品。</Feedback>
  )

  const products = nav.data.products
  const canCreate = canOwnProduct(a, s.presetEnabled)
  const links = (saved.links ?? []).flatMap((link) => {
    const product = products.find((p) => p.id === link.productId)
    const release = product?.releases.find((r) => r.id === link.editionId && r.capabilities.includes(link.capabilityId))
    const draft = product?.drafts.find((d) => d.id === link.editionId)
    if (!product || (link.editing ? !draft : !release)) return []
    const version = draft ? draft.label + ' 工作稿' : release!.label
    const title = [release?.info?.name ?? product.name, version, link.name].join(' · ')
    const state = { memoTarget: { product: product.id, edition: link.editionId, cap: link.capabilityId } }
    const key = link.editionId + '/' + link.capabilityId
    return draft
      ? <Link key={key} to="/editions/$draftId" params={{ draftId: draft.id }} state={state}>{title}</Link>
      : <Link key={key} to="/products/$productId/releases/$releaseId"
          params={{ productId: product.id, releaseId: link.editionId }} state={state}>{title}</Link>
  })
  const drafts = products.filter((p) => p.canEdit ?? (p.ownerRef === a.id)).flatMap((product) =>
    product.drafts.filter((d) => !saved.links?.some((l) => l.editionId === d.id))
      .map((draft) => ({ product, draft })))
  const selected = drafts.find(({ draft }) => draft.id === target)
  const idea = { id: note.id, seq: note.seq }
  const action = (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button type="button" size="compact" variant="outline" disabled={busy}>
          {links.length ? '用于其他产品' : '转为产品能力'}<ChevronDown />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" side="top" sideOffset={8} className="memo-use" aria-label="转为产品能力">
          {drafts.length ? (
            <>
              <p>先核对内容，删去私人信息。确认加入工作稿后，产品负责人和协作者可见。</p>
              <Select value={selected ? target : ''} onValueChange={select} aria-label="选择产品工作稿">
                <option value="">选择已有产品的工作稿</option>
                {drafts.map(({ product, draft }) => (
                  <option key={draft.id} value={draft.id}>{product.name} · {draft.label}</option>
                ))}
              </Select>
              {selected && (
                <Button asChild>
                  <Link to="/editions/$draftId" params={{ draftId: target }}
                    state={{ draftFocus: { id: target, product: selected.product.id, focus: { task: '新建能力', category: 'knowledge', idea } } }}>
                    核对功能草稿
                  </Link>
                </Button>
              )}
            </>
          ) : (
            <p>{products.some((p) => p.canEdit ?? (p.ownerRef === a.id))
              ? '暂无可转入的工作稿。请在产品中建立工作稿，已关联的版本无需重复转入。'
              : '暂无可转入的工作稿。请联系产品负责人，在「管理产品成员」中将你设为协作者。'}</p>
          )}
          {canCreate && <>
            <p>也可以带入新产品的业务范围。创建后全员可见，请先核对内容。</p>
            <Button asChild variant="outline"><Link to="/products/new" state={{ idea }}>带入新产品</Link></Button>
          </>}
          {!drafts.length && !canCreate && (w.identity || a.writer) &&
            <Button asChild variant="outline"><Link to="/products">查看产品</Link></Button>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
  return (
    <Feedback tone={links.length ? 'success' : 'info'} className="action-feedback"
      actions={(!links.length || drafts.length > 0 || canCreate) && action}>
      {links.length ? (
        <>
          <strong>已关联产品能力</strong>
          {saved.links?.some((l) => l.intakeSeq !== note.seq) && ' · 备忘修改不会同步到已转入的能力'}
          <div className="memo-links">{links}</div>
        </>
      ) : <span>待确认　{note.question || '这项要求适用于哪些业务场景，有哪些例外？'}</span>}
    </Feedback>
  )
}
