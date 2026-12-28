import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { Select } from '@/components/ui/select'
import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import type { ImportStatus, CheckSnapshot } from '@/shared/wire'
import { CommandForm, Input } from '@/work/Forms'
import { useAction, useWork } from '@/work/Session'
import type { PackageView } from './model'
import { topics } from '@/product/model'

export function BatchReview({
  view,
  batchId,
  importing,
  openCapabilities,
}: {
  view: PackageView
  batchId: string
  importing: boolean
  openCapabilities: () => void
}) {
  const { a, w } = useWork()
  const { button, notice, run, busy } = useAction()
  const ask = useConfirm()
  const state = useRead<ImportStatus>('imports/' + batchId)
  const first = useRead<CheckSnapshot>('imports/' + batchId + '/result')
  const { review: r, owner, edition: e } = view
  if (state.error || !state.data || state.data.id !== batchId)
    return <State error={state.error} retry={() => void state.refetch()} />
  const batch = state.data
  const candidateCount = w.proposals.filter(
    (p) => p.productId === e.productId && p.source && r.sources.some((s) => s.sourceId === p.source),
  ).length
  return (
    <div>
      <div className="line" data-fn>
        <b>来源明细 · {batch.state === 'withdrawn' ? 0 : batch.materials.length} 份</b>
        <small>首批 {first.data?.items.length ?? '待核'} 份</small>
        {a.id === owner && batch.state !== 'withdrawn' && (
          <Button
            type="button"
            variant="subtle"
            {...button}
            data-fn-tip={importing ? '资料正在处理中，请完成后再撤回' : '撤回本批资料及补件'}
            disabled={busy || importing}
            onClick={async () => {
              if (
                await ask({
                  title: '撤回整批资料及补件？',
                  detail:
                    '本批资料和补件将一并撤回。相关条款会恢复到各自首次导入前的内容，之后已保存的修改也会撤销。导入前的复测记录保留，发布前需重新核验。',
                  action: '确认撤回',
                })
              )
                void run('withdrawImport', { batchId, seq: String(batch.seq) })
            }}
          >
            撤回整批资料
          </Button>
        )}
      </div>
      {notice}
      {r.sources.map((src, i) => (
        <details key={src.sourceId ?? i} className="review-source">
          <summary>
            {src.name}　{topics[src.topic ?? 0]}　
            <span className="chip">{src.withdrawn ? '已撤回' : src.allowed ? '允许模型使用' : '仅人工'}</span>
          </summary>
          {!src.withdrawn && (
            <>
              <p>原件修订　{src.revision}</p>
              <pre>{src.rows?.map((row) => row.position + '　' + row.text).join('\n')}</pre>
            </>
          )}
        </details>
      ))}
      {!!candidateCount && (
        <button type="button" className="link" onClick={openCapabilities}>
          核对 {candidateCount} 项能力草稿 →
        </button>
      )}
      {r.conflicts?.map((item) => (
        <Conflict key={item.id} item={item} view={view} />
      ))}
    </div>
  )
}

export function Conflict({
  item,
  view,
}: {
  item: NonNullable<PackageView['review']['conflicts']>[number]
  view: PackageView
}) {
  const { review: r, owner } = view
  const { a, w } = useWork()
  const issue = useRead<import('@/shared/wire').Issue>('issues/' + item.id)
  if (issue.error || !issue.data || issue.data.id !== item.id || issue.data.seq !== item.seq)
    return (
      <State error={issue.error} retry={() => void issue.refetch()}>
        正在核对争议版本…
      </State>
    )
  const data = { issueId: item.id, seq: String(issue.data.seq) }
  return (
    <div key={item.id} className="review-source">
      <div className="line">
        <h3>{item.key}</h3>
        <span className="chip warn">
          {item.resolution ? '已裁定' : item.deferred ? '已暂缓' : '存在分歧'}
        </span>
      </div>
      {item.values.map((value) => (
        <p key={value}>
          {value}　
          {r.sources
            .filter((s) => !s.withdrawn && s.body.includes(value))
            .map((s) => s.name)
            .join('、')}
        </p>
      ))}
      {item.recipient && <p>核实人　{w.people.find((x) => x.id === item.recipient)?.displayName}</p>}
      {item.deferred && <p>暂缓原因　{item.deferred}</p>}
      {item.resolution && <p>采用口径　{item.resolution}</p>}
      {(owner === a.id || a.id === item.recipient) && (
        <>
          <CommandForm op="resolveIssue" label="确认采用" data={data}>
            <Select field name="resolution" aria-label={item.key + ' 采用口径'}>
              {item.values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Select>
          </CommandForm>
          <details>
            <summary>暂缓或转交核实</summary>
            <CommandForm op="resolveIssue" label="暂缓" data={{ ...data, action: 'defer' }}>
              <Input name="reason" label="暂缓原因" />
            </CommandForm>
            {owner === a.id && (
              <CommandForm op="resolveIssue" label="转交" data={{ ...data, action: 'transfer' }}>
                <Select field name="delegate" aria-label="核实人">
                  {w.people
                    .filter((x) => x.enabled && x.writer)
                    .map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                </Select>
              </CommandForm>
            )}
          </details>
        </>
      )}
    </div>
  )
}
