import { useMemo, useSyncExternalStore } from 'react'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table'
import {
  Bot,
  CircleCheck,
  CircleDashed,
  CircleAlert,
  Layers,
  RefreshCw,
  Server,
  type LucideIcon,
} from 'lucide-react'
import { readiness, type Ready } from '@/health'
import { PageHeader } from '@/shared/ui'
import { Button } from './ui/button'

type Service = {
  name: string
  icon: LucideIcon
  state: string
  info: string
  kind: 'ok' | 'idle' | 'warning'
}

function services(health: Ready | undefined, offline: boolean, identity: boolean): Service[] {
  const checking = offline ? '待确认' : '正在检查'
  const pending = offline ? '连接恢复后重新检查。' : '等待服务响应。'
  const ready = health?.status === 'UP'
  const agent = health?.assistant === 'AVAILABLE'
  return [
    {
      name: '工作台服务',
      icon: Server,
      state: offline ? '连接失败' : health ? '已连接' : checking,
      info: offline ? '无法连接后端，请检查服务后重试。' : health ? '服务可以响应请求。' : pending,
      kind: offline ? 'warning' : health ? 'ok' : 'idle',
    },
    {
      name: identity ? '开发依赖探针' : '数据与缓存',
      icon: Layers,
      state: !health ? checking : ready ? '已就绪' : health.status === 'DOWN' ? '连接异常' : '未配置',
      info: !health
        ? pending
        : ready
          ? '数据库和缓存均可访问。'
          : health.status === 'DOWN'
            ? '数据库或缓存暂不可用，请检查本地依赖。'
            : identity
              ? '当前使用独立账号库，未启用开发环境的数据库和缓存探针。'
              : '当前未启用本地依赖配置。',
      kind: ready ? 'ok' : health?.status === 'DOWN' ? 'warning' : 'idle',
    },
    {
      name: '智能助手',
      icon: Bot,
      state: health ? (agent ? '已接入' : '未接入') : checking,
      info: !health ? pending : agent ? '智能体运行环境可用。' : '智能体运行环境尚未接入。',
      kind: agent ? 'ok' : 'idle',
    },
  ]
}

const column = createColumnHelper<Service>()
const columns = [
  column.accessor('name', {
    header: '服务',
    cell: ({ row }) => {
      const Icon = row.original.icon
      return (
        <span className="service-name">
          <Icon aria-hidden size={19} />
          {row.original.name}
        </span>
      )
    },
  }),
  column.accessor('state', {
    header: '状态',
    cell: ({ row }) => {
      const { state, kind } = row.original
      const Icon = kind === 'ok' ? CircleCheck : kind === 'warning' ? CircleAlert : CircleDashed
      return (
        <span className={'state ' + kind}>
          <Icon aria-hidden size={16} />
          {state}
        </span>
      )
    },
  }),
  column.accessor('info', { header: '说明' }),
]

const subscribe = (notify: () => void) => onlineManager.subscribe(notify)
const online = () => onlineManager.isOnline() && navigator.onLine

export function ServiceStatus({
  embedded = false,
  identity = false,
}: { embedded?: boolean; identity?: boolean } = {}) {
  const query = useQuery(readiness)
  const connected = useSyncExternalStore(subscribe, online)
  const offline = !connected || query.isPaused || query.isError
  const data = useMemo(
    () => services(offline ? undefined : query.data, offline, identity),
    [query.data, offline, identity],
  )
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() })
  const checkedAt = Math.max(query.dataUpdatedAt, query.errorUpdatedAt)
  return (
    <section className="services" aria-label="服务状态检查">
      <PageHeader
        level={embedded ? 2 : 1}
        title="服务状态"
        subtitle={embedded ? undefined : '检查工作台后端及依赖的连接状态。'}
      >
        <div className="flex items-center gap-4">
          {checkedAt > 0 && (
            <span className="text-xs text-muted">
              上次检查　{new Date(checkedAt).toLocaleTimeString('zh-CN', { hour12: false })}
            </span>
          )}
          <Button
            variant="outline"
            disabled={!connected || query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw className={query.isFetching ? 'motion-safe:animate-spin' : ''} />
            {!connected ? '浏览器离线' : query.isFetching ? '检查中' : '重新检查'}
          </Button>
        </div>
      </PageHeader>
      <div className="panel table-list" aria-live="polite" aria-busy={query.isFetching}>
        <table aria-label="服务状态">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((h) => (
                  <th key={h.id} scope="col">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
