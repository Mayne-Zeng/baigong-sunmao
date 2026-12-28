import { Feedback } from '@/components/ui/feedback'
import { useState } from 'react'
import { useLookup, useWire } from '@/shared/api'
import type * as W from '@/shared/wire'
import { useWork } from '@/work/Session'
import type { Inbox } from './model'

export function FindingTrace({ item }: { item: Inbox['items'][number] }) {
  const [show, set] = useState(false)
  const listing = useWire<W.Page>(
    show ? 'projects/' + item.projectId + '/receipts/' + encodeURIComponent(item.receipt) + '/findings' : undefined,
  )
  const work = useWire<W.CheckSnapshot>(show ? 'work-items/' + item.id : undefined)
  const row = useWire<W.Finding>(show ? 'findings/' + item.id : undefined)
  const verified =
    listing.data?.items.some((x) => x.id === item.id) &&
    work.data?.seq === item.seq &&
    row.data?.receiptId === item.id
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>核对处理依据</summary>
      {show && verified && item.firstAnalysis && (
        <div className="initial-outline">
          <h3>首次分析 · {item.receipt}</h3>
          <small>{new Date(item.firstAnalysis.time).toLocaleString()} · 本机模拟</small>
          <p>
            执行版 {item.firstAnalysis.actual} · 修订 {item.firstAnalysis.source} → 目标版{' '}
            {item.firstAnalysis.target} · 修订 {item.firstAnalysis.revision}
          </p>
          <p>
            {
              { proposed: '建议提炼', existing: '目标已包含', review: '适用条件待核实', pending: '目标未定' }[
                item.firstAnalysis.match
              ]
            }
          </p>
          {item.firstAnalysis.suggestion && <pre>{item.firstAnalysis.suggestion}</pre>}
        </div>
      )}
      {show &&
        (verified ? (
          <>
            <p>
              回执编号　{item.id}　·　{work.data?.items[0]?.id} 负责
            </p>
            {row.data?.comparisons.length ? (
              row.data.comparisons.map((x) => (
                <p key={x.id}>
                  {x.state === 'execution' ? '原执行' : '目标版'}　{x.label}　·　原件修订 {x.revision}
                </p>
              ))
            ) : (
              <p>保留原执行记录，确认共享时分别记录原执行版和目标版差异。</p>
            )}
          </>
        ) : (
          <p>{listing.error || work.error || row.error ? '当前无法核对原记录' : '正在读取依据…'}</p>
        ))}
    </details>
  )
}

export function FirstMetric({ period }: { period: string }) {
  const { s } = useWork()
  const query = period
    ? ({ periodId: period, scopeRef: 'workspace', metric: 'first_pass' } satisfies W.MetricsQuery)
    : undefined
  const metric = useLookup<W.Metric>('reports/metrics', s.csrfToken, query)
  const evidence = useLookup<W.Trace>('reports/evidence', s.csrfToken, query)
  if (!period) return <p>批次未知，待选择</p>
  if (metric.error || evidence.error)
    return <Feedback tone="warning">暂时无法核对原批次，不能估算通过率。</Feedback>
  const x = metric.data
  if (!x || x.periodId !== period || evidence.data?.periodId !== period) return <p>正在核对原批次…</p>
  if (x.state === 'not_applicable') return <p>原批次分母为零，不适用</p>
  if (!('denominator' in x) || evidence.data.details.length !== x.denominator)
    return <p>原批次证据不齐，暂不计算。</p>
  const waiting = evidence.data.details.filter((y) => y.state === 'pending').length
  const cancelled = evidence.data.details.filter((y) => y.state === 'withdrawn').length
  return (
    <>
      <p>
        {x.numerator +
          ' / ' +
          x.denominator +
          ' · ' +
          ((x.numerator * 100) / x.denominator).toFixed(1) +
          '%' +
          (waiting ? ' 暂值 · 待验 ' + waiting : '')}
      </p>
      {cancelled > 0 && <small>已撤回 {cancelled} 项，保留在首次提交批次的分母中。</small>}
    </>
  )
}

export function ReuseTrace({ period }: { period: string }) {
  const { s } = useWork()
  const input = { metric: 'reuse', periodId: period, scopeRef: 'workspace' } satisfies W.MetricsQuery
  const score = useLookup<W.Metric>('reports/metrics', s.csrfToken, input)
  const trace = useLookup<W.Trace>('reports/evidence', s.csrfToken, input)
  if (
    !score.data ||
    !('count' in score.data) ||
    score.error ||
    trace.error ||
    trace.data?.details.length !== score.data.count
  )
    return <small>新增反例执行证据待核</small>
  return (
    <details>
      <summary>新增反例实际执行　{score.data.count} 次</summary>
      <p>仅统计本人有权查看、已由其他项目实际执行并通过独立核证的反例。只接收、装载或撤回的记录不计。</p>
      {trace.data.details.map((x) => (
        <p key={x.id}>
          {x.label}　修订 {x.revision}
        </p>
      ))}
    </details>
  )
}
