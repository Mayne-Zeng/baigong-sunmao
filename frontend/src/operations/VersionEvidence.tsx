import { essential } from '@/product/daily'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { selectEvidence, type Inbox } from './model'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { State } from '@/shared/ui'
import { useRead } from '@/shared/api'
import { useManifest } from '@/product/useManifest'
import { categories, kinds, type Product, type Directory, type Edition } from '@/product/model'
import type { ProductSummary } from '@/shared/navigation'

type Props = { data: Inbox; product: ProductSummary; initial: string; mode: '能力齐备' | '资产复用' }
export function VersionEvidence({ product, initial, mode, data }: Props) {
  const [selected, choose] = useState(initial)
  const detail = useRead<Product>('products/' + product.id)
  const dir = useRead<Directory>('directory')
  const matches = detail.data?.id === product.id && detail.data.releases.some((r) => r.id === selected)
  const manifest = useManifest(matches ? detail.data : undefined, selected)
  const failure = detail.error || dir.error || manifest.error
  const outOfDate = !!detail.data && !matches
  return (
    <section className="version-evidence" aria-label={mode + '明细'}>
      <div className="line">
        <h3>
          {product.name} · {mode}
        </h3>
        <div className="actions">
          <Select aria-label="核对版本" value={selected} onValueChange={choose}>
            {product.releases.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
          <Link
            className="link"
            to="/products/$productId/releases/$releaseId"
            params={{ productId: product.id, releaseId: selected }}
          >
            打开本版 <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
      {failure || !manifest.data || !dir.data || !matches ? (
        <State
          error={failure}
          retry={
            failure || outOfDate
              ? () => {
                  void detail.refetch()
                  void dir.refetch()
                  if (matches) void manifest.refetch()
                }
              : undefined
          }
        >
          {outOfDate ? '版本已变化，请重新核对。' : '正在核对本版清单…'}
        </State>
      ) : mode === '能力齐备' ? (
        <CapabilityEvidence edition={manifest.data} dir={dir.data} />
      ) : (
        <ReuseEvidence key={selected} data={data} edition={manifest.data} dir={dir.data} />
      )}
    </section>
  )
}
function CapabilityEvidence({ edition, dir }: { edition: Edition; dir: Directory }) {
  const list = edition.capabilities
    .map((c) => {
      const definition = dir.definitions.find((d) => d.id === c.definitionRef)
      const pending = categories
        .filter(
          (category) =>
            essential.includes(category) ||
            edition.pins.some((pin) =>
              pin.uses.some((u) => u.capabilityId === c.capabilityId && u.purpose === category),
            ),
        )
        .filter(
          (category) =>
            !c.checks.some(
              (check) =>
                check.category === category &&
                (check.kind === 'na' || (check.kind === 'required' && check.evidenceRefs.length)),
            ),
        )
      return { id: c.capabilityId, name: definition?.name ?? c.capabilityId, pending, checks: c.checks }
    })
    .sort((a, b) => b.pending.length - a.pending.length)
  if (!list.length) return <State>本版没有固定能力。</State>
  return (
    <div className="panel evidence-list">
      {list.map((item) => (
        <details key={item.id}>
          <summary>
            {item.name}　
            <small>
              {item.pending.length
                ? '待核　' + item.pending.map((k) => kinds[k]).join('、')
                : '所需资产已核对'}
            </small>
          </summary>
          <div className="evidence-grid">
            {item.checks.map((c) => (
              <div key={c.category}>
                <b>{kinds[c.category]}</b>
                <small>
                  {c.kind === 'required'
                    ? c.evidenceRefs.join('、') || '待补依据'
                    : c.kind === 'na'
                      ? '不适用 · ' + c.reason
                      : '待核对'}
                </small>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
function ReuseEvidence({ data, edition, dir }: { data: Inbox; edition: Edition; dir: Directory }) {
  const [scope, filter] = useState('全部')
  const [paging, turn] = useState(firstPage)
  const list = edition.pins.map((pin) => ({
    ...pin,
    name: dir.assets.find((a) => a.id === pin.assetId)?.name ?? pin.assetId,
    ...selectEvidence(data.qualifications, pin.assetId, pin.revision),
  }))
  const { rows, info } = paginate(
    list.filter((x) => scope === '全部' || scope === x.state),
    paging,
    6,
  )
  return (
    <>
      <div className="range">
        {['全部', '已验证复用', '有记录待核实', '暂无记录'].map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={scope === s}
            onClick={() => {
              filter(s)
              turn(firstPage)
            }}
          >
            {s} {s === '全部' ? list.length : list.filter((x) => x.state === s).length}
          </button>
        ))}
      </div>
      <p>仅统计本版固定修订的独立验收。许可和已撤回的验收单独列示。</p>
      <div className="panel evidence-list">
        {rows.map((row) => (
          <div className="line" key={row.assetId}>
            <Link
              className="link"
              to="/assets/$assetId/$revision"
              params={{ assetId: row.assetId, revision: row.revision }}
            >
              {row.name} · {row.revision}
              <ArrowUpRight size={14} />
            </Link>
            <span
              className={
                'chip ' + (row.state === '已验证复用' ? 'green' : row.state === '有记录待核实' ? 'warn' : '')
              }
            >
              {row.state}
            </span>
            {row.record && (
              <details>
                <summary>核对记录</summary>
                {row.record.permits.map((t) => (
                  <p key={t.id ?? t.project}>
                    {t.project} · 具名试用许可 · {t.scope}
                  </p>
                ))}
                {row.record.uses.map((u) => (
                  <p key={u.project + ':' + u.task}>
                    {u.project} · {u.task} · {u.active ? '有效' : '已撤回'} · {u.proof}
                  </p>
                ))}
              </details>
            )}
          </div>
        ))}
        {rows.length ? <Pagination info={info} change={turn} /> : <State>当前范围没有修订记录。</State>}
      </div>
    </>
  )
}
