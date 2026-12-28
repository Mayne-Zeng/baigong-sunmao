import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/ui/confirm'
import { useWire } from '@/shared/api'
import { State } from '@/shared/ui'
import { useAction, useWork } from '@/work/Session'
import { CommandForm, ProductManagement } from '@/work/Forms'
import type { Product } from './model'

const roles = { none: '未加入', member: '产品成员', editor: '协作者' }
type Member = { name: string; id: string; role: keyof typeof roles; eligible: boolean; active: boolean }
type People = { seq: number; items: Member[]; transfers: string[] }

export function Participants({ product: p }: { product: Product }) {
  const [open, show] = useState(false)
  const [person, select] = useState('')
  const { suspended } = useWork()
  const { run, notice, button, busy } = useAction()
  const ask = useConfirm()
  const q = useWire<People>(p.canManage ? 'products/' + p.id + '/members' : undefined)
  const data = { productId: p.id, seq: String(p.seq) }
  if (!p.canManage) {
    if (!p.membership || p.membership === 'none') return null
    return (
      <>
        <Button {...button} variant="outline" disabled={busy} onClick={async () => {
          if (await ask({ title: '退出「' + p.name + '」？', detail: '退出后将失去在本产品的参与权限。', action: '确认退出' }))
            await run('leaveProduct', { ...data, confirmed: 'yes' })
        }}>退出产品</Button>
        {notice}
      </>
    )
  }
  const people = q.error ? undefined : q.data
  const current = people?.items.find((x) => x.id === person)
  const candidates = people?.items.filter((x) => x.eligible).map((x) => ({ id: x.id, displayName: x.name }))
  return (
    <>
      <Dialog.Root open={open && !suspended} onOpenChange={(next) => {
        if (!busy) { show(next); select('') }
      }}>
        <Dialog.Trigger className="action-icon" aria-label="管理产品成员" data-fn-tip="管理成员与协作者">
          <Users size={15} />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog product-info product-info-drawer product-admin">
            <Dialog.Title>管理产品成员</Dialog.Title>
            <Dialog.Description>{p.name} · 协作者可以维护产品资料和版本草稿。产品成员不能查看草稿。</Dialog.Description>
            <Dialog.Close className="tool" disabled={busy} aria-label="关闭"><X /></Dialog.Close>
            {!people ? <State error={q.error} retry={() => void q.refetch()} /> : (
              <>
                <CommandForm op="setMember" label="保存权限" data={{ ...data, confirmed: 'yes' }}
                  disabled={people.seq !== p.seq}
                  confirm={(f) => f.role === 'none' || current?.role === 'editor'
                    ? ask({ title: '调整「' + current?.name + '」的产品权限？', detail: '收回的权限立即失效，未保存的草稿内容将不能提交。', action: '确认调整' })
                    : Promise.resolve(true)}
                  cancel={() => show(false)} onSaved={() => show(false)}>
                  <Select field name="person" aria-label="选择成员" value={person} onValueChange={select} required>
                    <option value="">请选择成员</option>
                    {people.items.map((x) => <option key={x.id} value={x.id}>{x.name} · {roles[x.role]}</option>)}
                  </Select>
                  <Select field key={person} name="role" aria-label="产品权限" defaultValue="" required>
                    <option value="">请选择产品权限</option>
                    {current?.active && current.role !== 'member' && <option value="member">产品成员</option>}
                    {current?.active && current.role !== 'editor' && <option value="editor">协作者</option>}
                    {current && current.role !== 'none' && <option value="none">移出产品</option>}
                  </Select>
                </CommandForm>
                <h3>当前成员</h3>
                {!people.items.some((x) => x.role !== 'none') && <p>暂未指定成员。</p>}
                {people.items.filter((x) => x.role !== 'none').map((x) => (
                  <div className="line" key={x.id}><b>{x.name}</b><span>{roles[x.role]}</span></div>
                ))}
                {!!people.transfers.length && <h3>交接记录</h3>}
                {people.transfers.map((text, i) => <p key={i}>{text}</p>)}
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {people?.seq === p.seq && <ProductManagement p={p} candidates={candidates} />}
    </>
  )
}
