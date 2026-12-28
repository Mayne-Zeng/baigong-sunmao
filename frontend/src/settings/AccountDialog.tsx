import { useSettingsDraft } from './useSettingsDraft'
import { useState } from 'react'
import { useWork } from '@/work/Session'
import { useConfirm } from '@/components/ui/confirm'
import { identityPassword, roles, type Person } from '@/work/types'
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
  close: () => void
  change: (mode: Mode) => void
  created: () => void
}
export function AccountDialog({ mode, person: original, close, change, created }: Props) {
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
            owner: (value) =>
              /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(value)
                ? undefined
                : '以字母或数字开头，最多 160 位，可用点、下划线或短横线。',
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
          {w.identity ? (
            <>
              <Input {...field('owner')} label="责任人编号" />
              <Select field {...field('kind', 'personal')} aria-label="登录入口">
                <option value="personal">个人账号</option>
                <option value="preset">预置账号</option>
              </Select>
            </>
          ) : (
            <Select field {...field('alias')} aria-label="人员归属">
              <option value="">新人员</option>
              {w.people
                .filter((x) => x.enabled && x.source === 'personal')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    同一人员 · {x.displayName}（{x.id}）
                  </option>
                ))}
            </Select>
          )}
          <small>
            同一人员的多个账号不能互相核验。临时密码至少 8 位。{!w.identity && '仅填写演示数据。'}
          </small>
        </CommandForm>
      </Modal>
    )
  const p = w.people.find((item) => item.id === original?.id)
  if (!p || (p.seq !== original?.seq && !['edit', 'detail'].includes(mode)))
    return (
      <Modal title={titles[mode]} detail="账号已变更，请关闭后重新核对。" close={close}>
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
  if (mode === 'access') return <Access person={p} detail={detail} close={close} />
  const target = { data, onSaved: close, cancel: close }
  const status = p.enabled ? '停用' : '启用'
  const title = mode === 'status' ? status + '账号' : titles[mode]
  return (
    <Modal title={title} close={close} detail={detail}>
      {mode === 'detail' && (
        <>
          <div className="account-detail">
            <Avatar person={p} />
            <b>{p.displayName}</b>
            <span className="chip">{roles[p.role]}</span>
          </div>
          <dl>
            <dt>登录名</dt>
            <dd>{p.loginName ?? p.id}</dd>
            {p.ownerRef && (
              <>
                <dt>责任人编号</dt>
                <dd>{p.ownerRef}</dd>
              </>
            )}
            <dt>账号来源</dt>
            <dd>{enterprise ? '企业目录（LDAP 演示）' : '个人账号'}</dd>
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
            <dt>当前权限</dt>
            <dd>
              {[
                p.admin && '系统管理',
                (p.writer || p.writerBasis) && '产品协作',
                (p.approver || p.reviewerBasis) && '独立核验',
              ]
                .filter(Boolean)
                .join('、') || (w.identity ? '个人中心' : '仅个人稿')}
            </dd>
          </dl>
          {enterprise && <DirectoryHint />}
          <div className="modal-footer">
            {!p.held && !enterprise && (
              <button className="link" onClick={() => change('edit')}>
                编辑资料
              </button>
            )}
            {!p.held && a.id !== p.id && p.enabled && (
              <button className="link" onClick={() => change('access')}>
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
          <Input {...field('basis')} label="审批依据" />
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
      姓名、登录名、密码和启停状态由企业目录维护。这里只能调整工作区授权。企业登录尚未开放。
    </Feedback>
  )
}
function Access({ person: p, close, detail }: { person: Person; close: () => void; detail: string }) {
  const { busy, active, w } = useWork()
  const confirmWithdrawal = useConfirm()
  const [basis, setBasis] = useState('')
  const [mode, select] = useState('产品协作')
  const [role, choose] = useState<string>(p.role)
  const permissions = [
    '产品协作',
    ...(p.writer || p.writerBasis ? ['独立核验'] : []),
    ...(p.source === 'personal' && !Object.hasOwn(roles, p.id) ? ['系统角色'] : []),
  ]
  const reviewer = mode === '独立核验',
    main = mode === '系统角色'
  const remove = !main && (reviewer ? p.approver || p.reviewerBasis : p.writer || p.writerBasis)
  const label = main
    ? '更新角色'
    : (remove ? '收回' : '授权') + (reviewer ? '独立核验' : '产品协作') + (remove ? '权限' : '')
  return (
    <Modal title={titles.access} detail={detail} close={close}>
      {p.source === 'ldap' && <DirectoryHint />}
      {permissions.length === 1 ? (
        <h3 className="access-title">产品协作</h3>
      ) : (
        <div className="permission-tabs">
          {permissions.map((tab) => (
            <button
              type="button"
              key={tab}
              disabled={busy}
              onClick={() => {
                if (tab !== mode) {
                  active?.clear()
                  setBasis('')
                }
                select(tab)
              }}
              aria-pressed={tab === mode}
            >
              {tab}
            </button>
          ))}
        </div>
      )}
      <CommandForm
        key={mode}
        op={main ? 'grantRole' : reviewer ? 'setReviewer' : remove ? 'restrict' : 'grantRole'}
        label={label}
        data={{ id: p.id, accountSeq: String(p.seq) }}
        onSaved={close}
        cancel={close}
        disabled={main && role === p.role}
        danger={!!remove && !!w.identity}
        confirm={
          w.identity && remove
            ? async (values) => {
                const accepted = await confirmWithdrawal({
                  title: '收回' + p.displayName + '的' + (reviewer ? '独立核验职责' : '产品协作权限') + '？',
                  detail: reviewer
                    ? '收回后不能再进行独立核验，保留产品协作权限。'
                    : '同时收回独立核验职责，保留个人账号。',
                  action: '确认收回',
                })
                if (accepted) values.confirmed = 'yes'
                return accepted
              }
            : undefined
        }
      >
        {main && (
          <Select field aria-label="系统角色" name="role" disabled={busy} value={role} onValueChange={choose}>
            {Object.entries(roles)
              .filter(([key]) => !w.identity || p.kind !== 'preset' || key !== 'admin')
              .map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
          </Select>
        )}
        <p className="permission-explanation">
          {main
            ? '系统管理员可以管理账号和模型。角色调整不改变已有协作权限、产品归属或项目绑定。'
            : reviewer
              ? '独立核验仍需检查人员归属，不能核验自己提交的内容。'
              : remove
                ? '收回协作权限后同时收回独立核验职责，保留个人稿。'
                : '授予后可以参与产品、资产和项目协作。具体的维护操作仍按对象归属核对。'}
        </p>
        <Input name="basis" label="授权依据" disabled={busy} value={basis} onValueChange={setBasis} />
      </CommandForm>
    </Modal>
  )
}
