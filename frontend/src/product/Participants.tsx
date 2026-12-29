import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { UserPlus, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/ui/confirm'
import { useWire } from '@/shared/api'
import { State } from '@/shared/ui'
import { useAction, useWork } from '@/work/Session'
import { CommandForm, ProductManagement } from '@/work/Forms'
import type { Product } from './model'
import './participants.css'

const roles = { none: '未加入', member: '产品成员', editor: '协作者' }
type Member = { name: string; id: string; role: keyof typeof roles; eligible: boolean; active: boolean }
type People = { seq: number; items: Member[]; transfers: string[] }

function MemberRow({ member, product, edit, stale }: {
  member: Member
  product: Product
  edit: () => void
  stale: boolean
}) {
  const ask = useConfirm()
  const { run, notice, button, busy } = useAction()
  async function remove() {
    if (await ask({
      title: '从产品中移出「' + member.name + '」？',
      detail: '该成员将失去在「' + product.name + '」中的参与权限。已保存的工作和账号会保留。',
      action: '确认移出',
    })) await run('setMember', {
      productId: product.id, seq: String(product.seq), person: member.id, role: 'none', confirmed: 'yes',
    })
  }
  return (
    <>
      <tr>
        <td><div className="team-name">
          <span aria-hidden>{[...member.name][0]}</span>
          <b>{member.name}{!member.active && '（已停用）'}</b>
        </div></td>
        <td><span className="team-role" data-role={member.role}>{roles[member.role]}</span></td>
        <td><div className="team-row-actions" data-fn>
          <button type="button" className="link" disabled={!member.active || busy || stale} onClick={edit}>
            调整权限
          </button>
          <Button {...button} type="button" variant="subtle" size="compact" className="team-remove"
            disabled={busy || stale} onClick={remove}>移出</Button>
        </div></td>
      </tr>
      {notice && <tr><td colSpan={3}>{notice}</td></tr>}
    </>
  )
}

export function Participants({ product: p }: { product: Product }) {
  const [open, show] = useState(false)
  const [editing, edit] = useState<Member | 'new'>()
  const { suspended, a } = useWork()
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
  const members = people?.items.filter((x) => x.role !== 'none') ?? []
  const available = people?.items.filter((x) => x.role === 'none' && x.active) ?? []
  const current = editing && editing !== 'new' ? members.find((x) => x.id === editing.id) : undefined
  const candidates = people?.items.filter((x) => x.eligible).map((x) => ({ id: x.id, displayName: x.name }))
  const stale = people?.seq !== p.seq
  const finish = () => edit(undefined)
  return (
    <>
      <Dialog.Root open={open && !suspended} onOpenChange={(next) => {
        show(next)
        finish()
      }}>
        <Dialog.Trigger className="action-icon" aria-label="管理产品成员" data-fn-tip="管理成员与协作者">
          <Users size={15} />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog product-info product-info-drawer team-drawer">
            <div className="team-heading">
              <Dialog.Title>管理产品成员</Dialog.Title>
              <Dialog.Close className="tool" aria-label="关闭"><X /></Dialog.Close>
            </div>
            <Dialog.Description>{p.name} · 负责人　{a.displayName}</Dialog.Description>
            {!people ? <State error={q.error} retry={() => void q.refetch()} /> : (
              <div className="team-content">
                <div className="team-heading" data-fn>
                  <h3>当前成员 <span className="count">{members.length}</span></h3>
                  <Button size="compact" disabled={busy || stale || !available.length || !!editing}
                    data-fn-tip={available.length ? '将工作台账号加入本产品' : '暂无可添加的账号'}
                    onClick={() => edit('new')}><UserPlus />添加成员</Button>
                </div>
                {editing && (
                  <div className="team-edit">
                    <CommandForm key={current?.id ?? 'new'} op="setMember" label="保存权限"
                      data={{ ...data, person: current?.id ?? '', confirmed: 'yes' }}
                      disabled={stale || (editing !== 'new' && !current?.active)}
                      confirm={() => current?.role === 'editor'
                        ? ask({ title: '调整「' + current.name + '」的产品权限？', detail: '调整后将失去草稿访问权限，未保存的内容将不能提交。', action: '确认调整' })
                        : Promise.resolve(true)}
                      cancel={finish} onSaved={finish}>
                      <div className="team-fields">
                        {editing === 'new' ? (
                          <Select field name="person" aria-label="选择成员" defaultValue="" required>
                            <option value="">请选择成员</option>
                            {available.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </Select>
                        ) : <div><small>调整成员</small><b>{editing.name}</b></div>}
                        <Select field name="role" aria-label="产品权限" defaultValue="" required>
                          <option value="">请选择产品权限</option>
                          {current?.role !== 'member' && <option value="member">产品成员</option>}
                          {current?.role !== 'editor' && <option value="editor">协作者</option>}
                        </Select>
                      </div>
                    </CommandForm>
                  </div>
                )}
                <table aria-label="产品成员" className="team-table">
                  <thead><tr><th>成员</th><th>权限</th><th>操作</th></tr></thead>
                  <tbody>
                    {members.map((x) => <MemberRow key={x.id} member={x} product={p}
                      edit={() => edit(x)} stale={stale || !!editing} />)}
                    {!members.length && <tr><td colSpan={3}>暂未添加成员</td></tr>}
                  </tbody>
                </table>
                <div className="team-guidance">
                  <p><b>产品成员</b>可查看产品基本信息和已发布版本。</p>
                  <p><b>协作者</b>还可编辑基本信息、功能和版本草稿。</p>
                </div>
                {!!people.transfers.length && <h3>交接记录</h3>}
                {people.transfers.map((text, i) => <p key={i}>{text}</p>)}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {people?.seq === p.seq && <ProductManagement p={p} candidates={candidates} />}
    </>
  )
}
