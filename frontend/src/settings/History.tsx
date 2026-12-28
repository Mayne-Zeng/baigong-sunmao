import { useNavigate } from '@tanstack/react-router'
import { Select } from '@/components/ui/select'
import './history.css'
import { Fragment, useState } from 'react'
import { useWork } from '@/work/Session'
import { PageHeader, Search, State } from '@/shared/ui'
import { useWire } from '@/shared/api'
import type { Row } from '@/shared/wire'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'

const names: Record<string, string> = {
  createAccount: '创建个人账号',
  manageAccount: '调整账号状态或密码',
  grantRole: '调整角色',
  setRoles: '调整角色',
  restrict: '收回授权',
  editAccount: '编辑账号',
  deleteAccount: '删除账号',
  setReviewer: '历史角色调整',
  syncDirectory: '同步企业目录',
  login: '登录',
  resolveHold: '限制复核',
  authenticate: '核对会话',
  bootstrap: '首次开通管理员',
  changePassword: '修改密码',
  issueSession: '签发会话',
  logout: '退出登录',
  decide: '登记授权依据',
  setPolicy: '调整预置入口',
  saveAgent: '调整智能体配置',
  addModel: '添加模型',
  setDefaultModel: '设置默认模型',
  workspaceConfig: '修改工作台配置',
  saveProvider: '保存供应商',
  providerStatus: '调整供应商状态',
  removeProvider: '移除供应商',
  modelStatus: '调整模型状态',
  editModel: '修改模型参数',
  remember: '保存偏好',
  editMemory: '更新偏好',
  forget: '删除偏好',
  startIntake: '保存个人稿',
  editIntake: '修改个人稿',
  createProduct: '创建产品草稿',
  editProduct: '编辑产品信息',
  publish: '发布产品版本',
  createEdition: '新建版本套餐',
  registerProject: '登记项目',
  registerAsset: '登记资产',
}
const outcomes: Record<string, string> = {
  TEMPORARY: '服务暂不可用',
  RESULT_UNKNOWN: '结果待核',
  NOT_FOUND: '当前无法访问',
  CREDENTIAL_CHANGED: '凭据已变化',
  HOLD_REQUIRED: '限制待核',
  AUDIT_UNAVAILABLE: '审计未完成',
  ENTRY_CLOSED: '入口已关闭',
  CSRF_INVALID: '操作凭证失效',
  KEY_CONFLICT: '请求内容不一致',
  IF_MATCH_REQUIRED: '缺少版本',
  BASIS_CHANGED: '授权依据已变化',
  ACCESS_DENIED: '未获授权',
  INVALID_INPUT: '输入有误',
  DUPLICATE: '记录重复',
  VERSION_CHANGED: '版本已更新',
  SESSION_REQUIRED: '需重新登录',
}
export function Logs({
  personal = false,
  initialMine = false,
}: {
  personal?: boolean
  initialMine?: boolean
}) {
  const { w, a } = useWork()
  const [query, filter] = useState('')
  const navigate = useNavigate()
  const [receipt, open] = useState('')
  const [page, turn] = useState(firstPage)
  const own = personal || !a.admin || initialMine
  const labels = new Map(w.people.map((p) => [p.id, p.displayName]))
  const who = (id: string) => labels.get(id) ?? (w.identity && /^[0-9a-f-]{36}$/.test(id) ? '历史账号' : id)
  const logs = !own
    ? w.log
    : a.admin && w.identity
      ? (w.personalLog ?? [])
      : w.log.filter((l) => l.actor === a.id)
  const entries = logs.filter((l) =>
    [
      names[l.op] ?? l.op,
      l.actor,
      l.target,
      who(l.actor),
      who(l.target ?? ''),
      outcomes[l.result] ?? l.result,
    ]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  )
  const { rows, info } = paginate(entries, page, 10)
  const expanded = rows.some((l) => l.key && l.key === receipt) ? receipt : ''
  const audit = useWire<Row>(expanded ? 'audit/' + encodeURIComponent(expanded) : undefined)
  function search(value: string) {
    filter(value)
    turn(firstPage)
    open('')
  }
  return (
    <section className="activity-list" aria-label="操作记录与回执">
      <PageHeader
        level={2}
        title={own ? '我的操作记录' : '全部操作记录'}
        subtitle={w.identity && logs.length === 200 ? '显示最近 200 条记录' : undefined}
      />
      <div className="filters history-search">
        <Search
          icon
          label="查找操作记录"
          placeholder={own ? '搜索操作、对象或结果' : '搜索操作、对象、账号或结果'}
          value={query}
          onChange={search}
        />
        {!personal && a.admin && (
          <Select
            aria-label="记录范围"
            value={initialMine ? 'mine' : 'all'}
            onValueChange={(value) => {
              void navigate({
                to: '/settings/$area',
                params: { area: 'audit' },
                hash: value === 'mine' ? 'mine' : '',
              })
              search('')
            }}
          >
            <option value="all">全部成员</option>
            <option value="mine">仅看本人</option>
          </Select>
        )}
        {query && (
          <button type="button" className="link" onClick={() => search('')}>
            清空搜索
          </button>
        )}
        <small className="ml-auto" aria-live="polite">
          共 {entries.length} 条
        </small>
      </div>
      <div className="panel table-list history-items">
        <table aria-label={own ? '本人操作记录' : '全部操作记录'}>
          <thead>
            <tr>
              <th>操作</th>
              {!own && <th>操作人</th>}
              <th>对象</th>
              <th>结果</th>
              <th>时间</th>
              <th>回执</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item, i) => {
              const isOpen = !!expanded && expanded === item.key
              const target = item.target
              const object =
                !target || target === 'identity'
                  ? '—'
                  : target === item.actor
                    ? '本人'
                    : target.startsWith('collection.')
                      ? (names[target.slice(11)] ?? '工作台')
                      : target === 'policy'
                        ? '登录入口'
                        : who(target)
              return (
                <Fragment key={item.key + item.when + i}>
                  <tr className="history-item">
                    <td>{names[item.op] ?? item.op}</td>
                    {!own && <td>{who(item.actor) || '未登录'}</td>}
                    <td>{object}</td>
                    <td>{outcomes[item.result] ?? item.result}</td>
                    <td>
                      <time dateTime={item.when}>
                        {new Date(item.when).toLocaleString('zh-CN', { hour12: false })}
                      </time>
                    </td>
                    <td>
                      {item.key ? (
                        <button
                          type="button"
                          className="link"
                          aria-expanded={isOpen}
                          onClick={() => open(isOpen ? '' : item.key)}
                        >
                          {isOpen ? '收起回执' : '查看回执'}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="receipt-readout">
                      <td colSpan={own ? 5 : 6}>
                        {audit.data?.id === expanded ? (
                          <>
                            <strong>已留存 · {names[item.op] ?? item.op}</strong>
                            <small>操作标识　{expanded}</small>
                            <details>
                              <summary>技术明细</summary>
                              <small>{audit.data.label}</small>
                            </details>
                          </>
                        ) : (
                          <State
                            error={audit.error}
                            retry={audit.error ? () => void audit.refetch() : undefined}
                          >
                            正在读取回执…
                          </State>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {!rows.length && <State>{query ? '没有匹配的操作记录' : '暂无操作记录'}</State>}
        {info.pages > 1 && (
          <Pagination
            info={info}
            change={(value) => {
              open('')
              turn(value)
            }}
          />
        )}
      </div>
    </section>
  )
}
