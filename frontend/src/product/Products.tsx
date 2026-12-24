import { PageHeader } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { useView } from '@/shared/HistoryView'
import { Link } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { State } from '@/shared/ui'
import { useDestination, modeNames, useNavigation } from '@/shared/navigation'
import { ProductIcon } from '@/shared/Workspace'
import type { Row } from './model'

export function Products({ rows }: { rows: Row[] }) {
  const destination = useDestination()
  const { data, error, refetch } = useNavigation()
  const [filter, set] = useView('list-set', '')
  const [mode, classify] = useView('list-classify', '')
  const [domain, group] = useView('list-group', '')
  const [state, choose] = useView('list-choose', '')
  if (error || !data) return <State error={error} retry={error ? () => void refetch() : undefined} />
  const all = data.products.filter((p) => rows.some((row) => row.id === p.id))
  const domains = [...new Set(all.flatMap((p) => p.domains))]
  const items = all.filter(
    (p) =>
      (!mode || p.mode === mode) &&
      (!domain || p.domains.includes(domain)) &&
      (!state || (state === 'published' ? p.releases.length : !p.releases.length)) &&
      [p.name, p.owner, p.department, p.team].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const clear = () => {
    set('')
    classify('')
    group('')
    choose('')
  }
  const active = filter.trim() || mode || domain || state
  return (
    <>
      <PageHeader
        title="产品"
        subtitle="选择产品进入首页，或直接打开某个版本套餐。"
        accessibleTitle="产品标准与资产工作台"
      >
        <Button asChild>
          <Link to="/work" hash="idea">
            <Plus />
            新建产品
          </Link>
        </Button>
      </PageHeader>
      <div className="filters product-filters">
        <label className="field-search">
          <Search />
          <input
            type="search"
            aria-label="搜索产品"
            placeholder="搜索产品、部门或负责人"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <Select aria-label="产品分型" value={mode} onValueChange={(next) => classify(next)}>
          <option value="">全部分型</option>
          {Object.entries(modeNames).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </Select>
        <Select aria-label="业务域" value={domain} onValueChange={(next) => group(next)}>
          <option value="">全部业务域</option>
          {domains.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </Select>
        <Select aria-label="发布状态" value={state} onValueChange={(next) => choose(next)}>
          <option value="">全部状态</option>
          <option value="published">已发布</option>
          <option value="draft">暂无发布</option>
        </Select>
        {active && !!items.length && (
          <button className="link" onClick={clear}>
            清除筛选
          </button>
        )}
        <small className="ml-auto" aria-live="polite">
          {items.length} 款产品
        </small>
      </div>
      <div className="panel directory-list">
        {items.map((p) => (
          <div className="product-row" key={p.id}>
            <Link {...destination(p)} className="identity">
              <ProductIcon index={all.indexOf(p)} />
              <div>
                <h2>{p.name}</h2>
                <small>
                  {[p.department, p.owner, modeNames[p.mode], p.releases.length ? '已发布' : '暂无发布版本']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            </Link>
            <div className="actions">
              <Link className="link" to="/products/$productId" params={{ productId: p.id }}>
                维护产品
              </Link>
              {p.releases.slice(0, 2).map((r) => (
                <Button asChild key={r.id} variant={r.state === 'current' ? 'primary' : 'outline'}>
                  <Link
                    to="/products/$productId/releases/$releaseId"
                    params={{ productId: p.id, releaseId: r.id }}
                  >
                    {r.label} · {r.state === 'current' ? '当前发布' : '历史发布'}
                  </Link>
                </Button>
              ))}
              {!p.releases.length && p.drafts[0] && (
                <Link className="pick" to="/editions/$draftId" params={{ draftId: p.drafts[0].id }}>
                  {p.drafts[0].label} · 工作稿
                </Link>
              )}
            </div>
          </div>
        ))}
        {!items.length && (
          <State>
            {all.length ? (
              <>
                <span>没有匹配的产品。</span>
                <button className="link" onClick={clear}>
                  清除筛选
                </button>
              </>
            ) : (
              '暂无可查看的产品'
            )}
          </State>
        )}
      </div>
    </>
  )
}
