import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowRight, ChevronDown, ChevronRight } from 'lucide-react'
import { ProductIcon } from '@/shared/Workspace'
import { currentVersion, destination, useNavigation } from '@/shared/navigation'
import { State } from '@/shared/ui'
import { selectEvidence, type Inbox } from './model'
import { VersionEvidence } from './VersionEvidence'

function Progress({
  n,
  total,
  name,
  open,
  toggle,
}: {
  n: number
  total: number
  name: string
  open: boolean
  toggle: () => void
}) {
  return total ? (
    <button
      type="button"
      className="op-measure"
      aria-label={name}
      aria-description={n + ' / ' + total}
      aria-expanded={open}
      onClick={toggle}
    >
      <b>
        {n} / {total} <ChevronDown size={14} aria-hidden />
      </b>
      <div>
        <span style={{ width: (100 * n) / total + '%' }} />
      </div>
    </button>
  ) : (
    <small>—</small>
  )
}
export function ProductSummary({ d, visit }: { d: Inbox; visit: (productId: string) => void }) {
  const { data, error, refetch } = useNavigation()
  const [expanded, toggle] = useState('')
  if (error || !data) return <State error={error} retry={() => void refetch()} />
  return (
    <>
      <div className="line">
        <h2>
          产品概览　<small>{data.products.length} 款</small>
        </h2>
        <small>能力和资产取当前发布，项目和回流含历史版本。</small>
      </div>
      <div className="panel table-list">
        <div className="ops-row list-heading">
          <span>产品 / 负责人</span>
          <span>当前发布</span>
          <span>能力齐备</span>
          <span>已复用 / 全部资产</span>
          <span>关联项目</span>
          <span>待处理差异</span>
        </div>
        {data.products.map((p, i) => {
          const active = currentVersion(p)
          const linked = data.projects.filter((x) => x.bindings.some((b) => b.productId === p.id))
          const pending = d.items.filter(
            (item) =>
              item.productId === p.id &&
              !d.candidates.some((c) => c.sources.includes(item.id) && c.state === '已纳入'),
          ).length
          const reused = active?.pins.filter(
            (x) => selectEvidence(d.qualifications, x.id, x.revision).state === '已验证复用',
          ).length
          const coverage = expanded === 'cap:' + p.id
          const reuse = expanded === 'reuse:' + p.id
          return (
            <div className="op-product" key={p.id}>
              <div className="ops-row">
                <Link className="identity" {...destination(p)}>
                  <ProductIcon index={i} />
                  <div>
                    <b>{p.name}</b>
                    <small>{p.owner ?? '待核'}</small>
                  </div>
                </Link>
                <Link className="link" {...destination(p)}>
                  {active?.label ?? '待发布'}
                  <ChevronRight size={14} />
                </Link>
                <Progress
                  name={p.name + '能力齐备明细'}
                  open={coverage}
                  toggle={() => toggle(coverage ? '' : 'cap:' + p.id)}
                  n={active?.ready ?? 0}
                  total={active?.capabilities.length ?? 0}
                />
                <Progress
                  name={p.name + '资产复用明细'}
                  open={reuse}
                  toggle={() => toggle(reuse ? '' : 'reuse:' + p.id)}
                  n={reused ?? 0}
                  total={active?.pins.length ?? 0}
                />
                <button
                  disabled={!linked.length}
                  className="actions"
                  aria-expanded={expanded === p.id}
                  onClick={() => toggle(expanded === p.id ? '' : p.id)}
                >
                  {linked.length} 个{!!linked.length && <ChevronDown size={14} />}
                </button>
                <button disabled={!pending} className="actions" onClick={() => visit(p.id)}>
                  <span className={pending ? 'chip warn' : ''}>{pending} 项</span>
                  {!!pending && <ArrowRight size={14} />}
                </button>
              </div>
              {active && (coverage || reuse) && (
                <VersionEvidence
                  key={expanded}
                  mode={coverage ? '能力齐备' : '资产复用'}
                  initial={active.id}
                  product={p}
                  data={d}
                />
              )}
              {expanded === p.id && (
                <div className="op-projects">
                  {linked.map((x) => (
                    <Link key={x.id} className="line" to="/projects/$projectId" params={{ projectId: x.id }}>
                      {x.name} · {x.bindings.find((b) => b.productId === p.id)?.version}
                      <span>{x.receipts} 份回执 →</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
