import { useMemo, useSyncExternalStore } from 'react'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { Bot, CircleAlert, CircleCheck, CircleDashed, Layers, Server, type LucideIcon } from 'lucide-react'
import { readiness, type Ready } from '@/health'

export type Service = {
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

const subscribe = (notify: () => void) => onlineManager.subscribe(notify)
const online = () => onlineManager.isOnline() && navigator.onLine

export function useServiceHealth(identity: boolean, checkOnOpen = false) {
  const query = useQuery({ ...readiness, refetchOnMount: checkOnOpen ? 'always' : true })
  const connected = useSyncExternalStore(subscribe, online)
  // During a retry the cache can contain both an older success and the last error.
  const offline = !connected || query.isPaused || (query.isError && !query.isFetching)
  const health = offline || query.isError || (checkOnOpen && query.isFetching) ? undefined : query.data
  const data = useMemo(() => services(health, offline, identity), [health, offline, identity])
  const checkedAt = Math.max(query.dataUpdatedAt, query.errorUpdatedAt)
  return { data, checkedAt, connected, checking: query.isFetching, refresh: query.refetch }
}

export function ServiceName({ service }: { service: Service }) {
  const Icon = service.icon
  return (
    <span className="service-name">
      <Icon aria-hidden size={19} />
      {service.name}
    </span>
  )
}

export function ServiceState({ service }: { service: Service }) {
  const Icon = service.kind === 'ok' ? CircleCheck : service.kind === 'warning' ? CircleAlert : CircleDashed
  return (
    <span className={'state ' + service.kind}>
      <Icon aria-hidden size={16} />
      {service.state}
    </span>
  )
}

export function LastCheck({ time }: { time: number }) {
  return time > 0 ? (
    <span className="text-xs text-muted">
      上次检查　{new Date(time).toLocaleTimeString('zh-CN', { hour12: false })}
    </span>
  ) : null
}
