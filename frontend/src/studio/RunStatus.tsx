import { Feedback } from '@/components/ui/feedback'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRead } from '@/shared/api'
import type { Job } from './model'
import type { ChatSnapshot, Progress, StreamData, Run, UsageStats } from '@/shared/wire'

export function RunStatus({ job: j }: { job: Job }) {
  const client = useQueryClient()
  const [recovery, retry] = useState(0)
  const { data: snapshot } = useRead<ChatSnapshot>('conversations/' + j.id)
  const { data: status } = useRead<Progress>('requests/' + j.requestId)
  const { data: run } = useRead<Run>('runs/' + j.runId)
  const active = !['已完成', '已停止'].includes(j.state)
  useEffect(() => {
    if (!active) return
    let closed = false
    const source = new EventSource('/api/v1/conversations/' + j.id + '/events?cursor=' + String(j.change ?? 1))
    const refresh = () => {
      if (closed) return
      source.close()
      void client.invalidateQueries({ queryKey: ['workspace', 'assistant'] })
      for (const path of ['conversations/' + j.id, 'requests/' + j.requestId, 'runs/' + j.runId])
        void client.invalidateQueries({ queryKey: ['workspace', path] })
    }
    let timer: number | undefined
    const recover = () => {
      refresh()
      if (!closed) timer = window.setTimeout(() => retry((n) => n + 1), 1500)
    }
    source.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data) as StreamData
        if (data.conversationId !== j.id || data.kind !== 'entry' || Number(data.cursor) !== (j.change ?? 1) + 1)
          recover()
        else refresh()
      } catch {
        recover()
      }
    }
    source.onerror = recover
    return () => {
      window.clearTimeout(timer)
      closed = true
      source.close()
    }
  }, [client, j.id, j.change, j.requestId, j.runId, active, recovery])
  if (
    (snapshot && snapshot.conversationId !== j.id) ||
    (run && run.requestId !== j.requestId) ||
    (status && status.requestId !== j.requestId)
  )
    return <Feedback tone="warning">运行依据有变，请重新读取。</Feedback>
  return (
    <p>
      事件位置 {j.cursor} · {j.turns.length} 轮历史 · {j.compressed ? '已压缩上下文' : '完整上下文'}
      {active && !j.manual ? ' · 正在接收进度' : ''}
    </p>
  )
}
export function Usage() {
  const { data } = useRead<UsageStats>('models/usage')
  if (!data) return null
  return <p>本人发起 {data.items.reduce((n, x) => n + x.callCount, 0)} 次调用　·　未接入真实模型，令牌用量未知</p>
}
