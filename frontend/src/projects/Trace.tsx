import { Feedback } from '@/components/ui/feedback'
import { useState } from 'react'
import { useWire } from '@/shared/api'
import type * as W from '@/shared/wire'
import { useWork } from '@/work/Session'
import { exchange, invoke } from './host'
import type { Connection, Receipt, TaskView } from './model'
import { useQuery } from '@tanstack/react-query'

export function RelatedItems({ connection: c, task }: { connection: Connection; task: TaskView }) {
  const { s } = useWork()
  const [show, set] = useState(false)
  const source = c.source
  const query = useQuery({
    queryKey: ['workspace', 'projects/related', c.grantId, c.adviceId],
    enabled: show && !!source && !!c.grantId && c.model,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const h = await exchange({ 'X-CSRF-TOKEN': s.csrfToken, 'Content-Type': 'application/json' }, c.grantId!)
      const ctx = await invoke(h, 'project_context', { hostTaskProof: h.hostTaskProof })
      if (ctx.state !== 'ready' || ctx.taskRef !== task.project.taskRef) throw Error()
      const result = await invoke(h, 'related_project_items', { contextRef: ctx.contextRef, id: source!.sourceId })
      return result.items.flatMap((x) => task.items.filter((t) => t.id === x.id && t.revision === x.revision))
    },
  })
  if (!source || !c.model || !c.grantId) return null
  return (
    <details onToggle={(ev) => set(ev.currentTarget.open)}>
      <summary>查看同一能力的其他依据</summary>
      {query.error ? (
        <Feedback tone="warning">当前无法核对关联依据，请检查工具授权。</Feedback>
      ) : query.data?.length === 0 ? (
        <p>没有其他固定引用。</p>
      ) : (
        query.data?.map((x) => (
          <details key={x.id}>
            <summary>
              {x.name}　{x.revision}
            </summary>
            <pre>{x.body}</pre>
          </details>
        ))
      )}
    </details>
  )
}

export function ReceiptTrace({ receipt: r }: { receipt: Receipt }) {
  const [show, set] = useState(false)
  const path = 'projects/' + r.project + '/receipts/' + encodeURIComponent(r.event)
  const receipt = useWire<W.Receipt>(show ? path : undefined)
  const execution = useWire<W.Execution>(
    show && r.authorityRef
      ? 'projects/' + r.project + '/executions/' + r.id + '?authorityRef=' + r.authorityRef
      : undefined,
  )
  return (
    <details onToggle={(ev) => set(ev.currentTarget.open)}>
      <summary>核对原回执</summary>
      {show &&
        (receipt.error || (receipt.data && receipt.data.receiptId !== r.id) ? (
          <Feedback>回执不一致，需回原任务核对。</Feedback>
        ) : receipt.data ? (
          <p>
            回执编号　{receipt.data.receiptId}　
            {receipt.data.status === 'withdrawn'
              ? '已撤回'
              : receipt.data.status === 'received'
                ? '已收件'
                : r.state}
            {receipt.data.status === 'received' &&
              receipt.data.progress.map((item) => (
                <span key={item.findingId}>
                  　·　
                  {
                    {
                      pending: '待核',
                      local: '本地',
                      evidence: '已核证',
                      candidate: '已生成候选',
                      adopted: '已采纳',
                      recheck: '需重比',
                      included: '已纳入',
                      partial: '部分纳入',
                      excluded: '未纳入',
                    }[item.state]
                  }
                </span>
              ))}
          </p>
        ) : (
          <p>正在核对…</p>
        ))}
      {show && execution.data && (
        <p>
          原执行　{execution.data.state === 'verified' ? '核实通过' : '待核实'}　·　{execution.data.history.length}{' '}
          条记录
        </p>
      )}
    </details>
  )
}
