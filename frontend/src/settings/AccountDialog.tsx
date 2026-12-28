import { useSettingsDraft } from './useSettingsDraft'
import { useState } from 'react'
import { useWork } from '@/work/Session'
import { useConfirm } from '@/components/ui/confirm'
import { businessLabel, identityPassword, responsibilities, roles, type Person } from '@/work/types'
import { CommandForm, Input } from '@/work/Forms'
import { Select } from '@/components/ui/select'
import { FormInput } from '@/components/ui/form'
import { Feedback } from '@/components/ui/feedback'
import { Avatar } from '@/shared/UserCard'
import { Modal } from './Modal'
import { directorySample } from './model'

const titles = {
  create: '新增个人账号',
  directory: '企业目录同步',
  detail: '账号详情',
  edit: '编辑个人账号',
  access: '账号赋权',
  reset: '重置密码',
  status: '账号状态',
  remove: '删除账号',
}
export type Mode = keyof typeof titles
type Props = {
  mode: Mode
  person?: Person
  returnFocus?: Element | null
  close: () => void
  change: (mode: Mode) => void
  created: () => void
}
export function AccountDialog({ mode, person: original, close, change, created, returnFocus }: Props) {
  const { w, a, busy } = useWork()
  // The portal closes during session verification. Keep non-sensitive fields above it.
  const { field } = useSettingsDraft()
  if (mode === 'directory')
    return (
      <Modal
        title="企业目录同步"
        detail="LDAP 尚未接入。以下仅演练目录同步与本地授权，不会连接外部目录或开放企业登录。"
        close={close}
      >
        <CommandForm op="syncDirectory" label="同步演示账号" onSaved={created} cancel={close}>
          <div className="directory-preview">
            {directorySample.map((user) => (
              <div className="line" key={user.id}>
                <b>{user.name}</b>
                <small>
                  {user.department} · {user.id}
                </small>
                <span className="chip">{w.people.some((x) => x.id === user.id) ? '已同步' : '待添加'}</span>
              </div>
            ))}
          </div>
          <label>
            <FormInput name="confirm" type="checkbox" disabled={busy} required />
            已核对演示账号，仅导入身份，不授予协作权限
          </label>
        </CommandForm>
      </Modal>
    )
  if (mode === 'create')
    return (
      <Modal
        title={titles.create}
        close={close}
        detail="创建后需在首次登录时更改密码。新账号默认为普通成员，可在列表中单独赋权。"
      >
        <CommandForm
          op="createAccount"
          label="创建账号"
          onSaved={created}
          cancel={close}
          checks={{
            password: w.identity ? identityPassword : undefined,
            id: (value) =>
              value.toLowerCase().startsWith('ldap-')
                ? '此名称前缀保留给企业目录。'
                : w.people.some((x) => (x.loginName ?? x.id) === value)
                  ? '该登录名已被使用。'
                  : undefined,
            name: (v) => (v.length > 48 ? '显示名称最多 48 个字符。' : undefined),
          }}
        >
          <Input
            {...field('id')}
            label="登录名"
            pattern="[A-Za-z][A-Za-z0-9_\-]{1,32}"
            formatHint="以字母开头，2 至 33 位，可用字母、数字、下划线或短横线。"
          />
          <Input {...field('name')} label="显示名称" />
          <Input name="password" type="password" disabled={busy} label="临时密码" />
          <Select field {...field('alias')} aria-label="人员归属">
            <option value="">新人员</option>
            {w.people
              .filter((x) => x.enabled && !x.held && !x.roleHeld && x.source === 'personal')
              .map((x) => (
                <option key={x.id} value={x.id}>
                  已有人员 · {x.displayName}（{x.loginName ?? x.id}）
                </option>
              ))}
          </Select>
          {w.identity && (
            <Select field {...field('kind', 'personal')} aria-label="登录入口">
              <option value="personal">个人账号</option>
              <option value="preset">预置账号</option>
            </Select>
          )}
          <small>
            首次为该人员创建账号时选择「新人员」。临时密码至少 8 位。{!w.identity && '仅填写演示数据。'}
          </small>
        </CommandForm>
      </Modal>
    )
  const p = w.people.find((item) => item.id === original?.id)
  if (!p || (p.seq !== original?.seq && !['edit', 'detail'].includes(mode)))
    return (
      <Modal
        title={titles[mode]}
        detail="账号已变更，请关闭后重新核对。"
        close={close}
        drawer={mode === 'detail'}
        returnFocus={returnFocus}
      >
        {mode === 'detail' && <Feedback>账号已变更，请关闭后重新核对。</Feedback>}
        <button type="button" className="link" onClick={close}>
          返回账号列表
        </button>
      </Modal>
    )
  const data = { id: p.id, accountSeq: String(p.seq) }
  const enterprise = p.source === 'ldap'
  const detail =
    p.displayName +
    ' · ' +
    (p.loginName ?? p.id) +
    '　/　' +
    (enterprise ? '企业账号 · LDAP' : p.kind === 'preset' ? '预置账号' : '个人账号')
  if (mode === 'access') return <Access person={p} detail={detail} close={close} returnFocus={returnFocus} />
  const target = { data, onSaved: close, cancel: close }
  const status = p.enabled ? '停用' : '启用'
  const title = mode === 'status' ? status + '账号' : titles[mode]
  return (
    <Modal title={title} close={close} detail={detail} returnFocus={returnFocus} drawer={mode === 'detail'}>
      {mode === 'detail' && (
        <>
          <div className="account-detail">
            <Avatar person={p} />
            <b>{p.displayName}</b>
            <span className="chip">
              {enterprise ? '企业账号' : p.kind === 'preset' ? '预置账号' : '个人账号'}
            </span>
          </div>
          <dl>
            <dt>登录名</dt>
            <dd>{p.loginName ?? p.id}</dd>
            <dt>账号使用人</dt>
            <dd>{p.personName ?? p.displayName}</dd>
            <dt>账号来源</dt>
            <dd>{enterprise ? '企业目录（LDAP 演示）' : '本地账号'}</dd>
            <dt>状态</dt>
            <dd>
              {p.held
                ? '限制待核，已暂停访问'
                : !p.enabled
                  ? '已停用'
                  : p.mustChange
                    ? '首次登录需改密'
                    : '已启用'}
            </dd>
            <dt>系统角色</dt>
            <dd>{roles[p.role]}</dd>
            <dt>业务角色</dt>
            <dd>{businessLabel(p)}</dd>
            {p.roleHeld && (
              <>
                <dt>角色状态</dt>
                <dd>限制待核，暂停赋权</dd>
              </>
            )}
          </dl>
          {enterprise && <DirectoryHint />}
          <div className="modal-footer">
            {!p.held && !enterprise && (
              <button type="button" className="link" disabled={busy} onClick={() => change('edit')}>
                编辑资料
              </button>
            )}
            {!p.held &&
              !p.roleHeld &&
              !p.samePerson &&
              a.id !== p.id &&
              (p.enabled || p.admin || !!p.businessRoles?.length) && (
                <button type="button" className="link" disabled={busy} onClick={() => change('access')}>
                  调整授权
                </button>
              )}
          </div>
        </>
      )}
      {mode === 'edit' && !enterprise && (
        <CommandForm
          {...target}
          label="保存修改"
          op="editAccount"
          checks={{ name: (v) => (v.length > 48 ? '显示名称最多 48 个字符。' : undefined) }}
        >
          <Input {...field('name', p.displayName)} label="显示名称" />
          <small>登录名和人员归属保持不变，历史记录仍归属原账号。</small>
        </CommandForm>
      )}
      {mode === 'reset' && !enterprise && (
        <CommandForm
          {...target}
          label="重置密码"
          checks={w.identity ? { password: identityPassword } : undefined}
          op="manageAccount"
          data={{ ...data, action: 'reset' }}
        >
          <Input name="password" type="password" disabled={busy} label="新临时密码" />
          <Input {...field('basis')} label="重置依据" />
          <small>旧密码将失效。下次登录时需要重新设置密码。</small>
        </CommandForm>
      )}
      {mode === 'status' && !enterprise && (
        <CommandForm {...target} label={status} op="manageAccount" danger={p.enabled}>
          <Feedback tone={p.enabled ? 'warning' : 'info'}>
            {p.enabled ? '停用后此账号将无法登录，保留原有资料和授权。' : '启用后此账号可以重新登录。'}
          </Feedback>
          <Input {...field('basis')} label="操作依据" />
        </CommandForm>
      )}
      {mode === 'remove' && !enterprise && (
        <CommandForm {...target} label="确认删除" op="deleteAccount" danger>
          <Feedback tone="warning">
            {w.identity && '请先收回授权、设为普通成员并停用账号。'}
            删除后停止登录和授权，账号将从列表移除。历史归属和操作记录保留，登录名不可复用。
          </Feedback>
          <Input {...field('basis')} label="删除依据" />
          <label>
            <FormInput type="checkbox" name="confirm" disabled={busy} required />
            已核对账号及维护责任，确认删除
          </label>
        </CommandForm>
      )}
    </Modal>
  )
}
function DirectoryHint() {
  return (
    <Feedback tone="info">
      姓名、登录名、密码和启停状态由企业目录维护。这里只能调整业务角色。企业登录尚未开放。
    </Feedback>
  )
}
function Access({
  person: p,
  close,
  detail,
  returnFocus,
}: { person: Person; detail: string } & Pick<Props, 'close' | 'returnFocus'>) {
  const { busy } = useWork()
  const ask = useConfirm()
  const { field } = useSettingsDraft()
  const [manager, setManager] = useState(p.admin)
  const [selected, setSelected] = useState(p.businessRoles ?? [])
  const before = p.businessRoles ?? []
  const removed = [
    ...(p.admin && !manager ? [roles.admin] : []),
    ...before.filter((key) => !selected.includes(key)).map((key) => roles[key]),
  ]
  const changed =
    manager !== p.admin || responsibilities.some((key) => selected.includes(key) !== before.includes(key))
  const systemLocked = p.kind === 'preset' || p.source === 'ldap' || (!p.enabled && !p.admin)
  return (
    <Modal title={titles.access} detail={detail} close={close} returnFocus={returnFocus}>
      {p.source === 'ldap' && <DirectoryHint />}
      {!p.enabled && <Feedback tone="info">账号保持停用，仅可收回已分配的角色。</Feedback>}
      <CommandForm
        op="setRoles"
        data={{
          id: p.id,
          accountSeq: String(p.seq),
          system: manager ? 'admin' : 'member',
          product: String(selected.includes('product')),
          project: String(selected.includes('project')),
        }}
        label="保存角色"
        disabled={!changed || !!p.roleHeld}
        cancel={close}
        onSaved={close}
        confirm={async (values) => {
          if (!removed.length) return true
          const accepted = await ask({
            title: '收回' + p.displayName + '的角色？',
            detail: '将收回' + removed.join('、') + '，保存后对应权限立即失效。',
            action: '确认收回',
          })
          if (accepted) values.confirmed = 'yes'
          return accepted
        }}
      >
        <Select
          field
          aria-label="系统角色"
          disabled={busy || systemLocked}
          value={manager ? 'admin' : 'member'}
          onValueChange={(value) => setManager(value === 'admin')}
        >
          <option value="member">普通成员</option>
          <option value="admin">系统管理员</option>
        </Select>
        <fieldset className="business-roles" disabled={busy}>
          <legend>
            业务角色 <small>可多选</small>
          </legend>
          <div>
            {responsibilities.map((key) => (
              <label key={key}>
                <FormInput
                  type="checkbox"
                  disabled={!p.enabled && !before.includes(key)}
                  checked={selected.includes(key)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, key] : selected.filter((r) => r !== key))
                  }
                />
                {roles[key]}
              </label>
            ))}
          </div>
          <small>未勾选时为普通成员。产品协作权限由对应产品的负责人分配。</small>
        </fieldset>
        <Input {...field('basis')} label="授权依据" />
      </CommandForm>
    </Modal>
  )
}
