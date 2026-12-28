import { Search } from '@/shared/ui'
import { useState } from 'react'
import { useWork } from '@/work/Session'
import { Panel, State } from '@/shared/ui'
import { useWire } from '@/shared/api'
import type { Row } from '@/shared/wire'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'

const names: Record<string, string> = {
  createAccount: '创建个人账号',
  manageAccount: '调整账号状态或密码',
  grantRole: '授权',
  restrict: '收回协作权限',
  editAccount: '编辑账号',
  deleteAccount: '删除账号',
  setReviewer: '调整独立核验',
  syncDirectory: '同步企业目录',
  login: '登录',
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
  ACCESS_DENIED: '未获授权',
  INVALID_INPUT: '输入有误',
  DUPLICATE: '记录重复',
  VERSION_CHANGED: '版本已更新',
  SESSION_REQUIRED: '需重新登录',
}
export function Logs({ personal = false }: { personal?: boolean }) {
  const { w, a } = useWork()
  const [query, filter] = useState('')
  const logs = personal ? w.log.filter((entry) => entry.actor === a.id) : w.log
  const entries = logs.filter((l) =>
    [names[l.op] ?? l.op, l.actor, l.target, outcomes[l.result] ?? l.result]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  )
  const [receipt, open] = useState('')
  const [page, turn] = useState(firstPage)
  const { rows, info } = paginate(entries, page, 8)
  const audit = useWire<Row>(receipt ? 'audit/' + encodeURIComponent(receipt) : undefined)
  return (
    <Panel title="操作记录与回执" action={<small>共 {entries.length} 条</small>}>
      {!!logs.length && (
        <div className="history-search">
          <Search
            icon
            label="查找操作记录"
            placeholder="查操作、对象、账号或结果"
            value={query}
            onChange={(next) => {
              filter(next)
              turn(firstPage)
              open('')
            }}
          />
          {query && (
            <button
              type="button"
              className="link"
              onClick={() => {
                filter('')
                turn(firstPage)
                open('')
              }}
            >
              清空搜索
            </button>
          )}
        </div>
      )}
      {rows.length ? (
        <div className="history-items">
          {rows.map((l, i) => (
            <div key={l.when + i} className="history-item">
              <div>
                <b>{names[l.op] ?? l.op}</b>
                <small>
                  {l.actor || '未登录'}
                  {l.target ? ' · ' + l.target : ''}
                </small>
              </div>
              <span>{outcomes[l.result] ?? l.result}</span>
              <time dateTime={l.when}>{new Date(l.when).toLocaleString('zh-CN', { hour12: false })}</time>
              {l.actor === a.id && l.key && (
                <button type="button" className="link" onClick={() => open(receipt === l.key ? '' : l.key)}>
                  {receipt === l.key ? '收起核对' : '核对操作'}
                </button>
              )}
              {receipt && receipt === l.key && (
                <div className="receipt-readout">
                  {audit.data?.id === receipt
                    ? '已留存 · ' + audit.data.label
                    : audit.error
                      ? '暂不可核实'
                      : '正在核对…'}
                  <small>操作标识　{l.key}</small>
                </div>
              )}
            </div>
          ))}
          {info.pages > 1 && <Pagination info={info} change={turn} />}
        </div>
      ) : (
        <State>暂无记录</State>
      )}
    </Panel>
  )
}
