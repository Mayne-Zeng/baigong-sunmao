import { Search, PageHeader, State } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { useView } from '@/shared/HistoryView'
import { Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { currentVersion, useDestination, modeNames, useNavigation } from '@/shared/navigation'
import { ProductIcon } from '@/shared/Workspace'
import { useWork } from '@/work/Session'
import { canOwnProduct } from '@/work/types'
import type { Row } from './model'
import './products.css'

const scopes = [
  ['', '全部产品'],
  ['mine', '我负责的'],
] as const

export function Products({ rows }: { rows: Row[] }) {
  const { a, s } = useWork()
  const destination = useDestination()
  const { data, error, refetch } = useNavigation()
  const [filter, set] = useView('list-set', '')
  const [scope, setScope] = useView('list-scope', '')
  const [mode, classify] = useView('list-classify', '')
  const [state, choose] = useView('list-choose', '')
  if (error || !data) return <State error={error} retry={error ? () => void refetch() : undefined} />
  const all = data.products.filter((p) => rows.some((row) => row.id === p.id))
  const mine = all.filter((p) => p.ownerRef === a.id)
  const base = scope === 'mine' ? mine : all
  const term = filter.trim().toLowerCase()
  const items = base.filter(
    (p) =>
      (!mode || p.mode === mode) &&
      (!state || (state === 'published' ? p.releases.length : !p.releases.length)) &&
      [p.name, p.owner, p.department, p.team].filter(Boolean).join(' ').toLowerCase().includes(term),
  )
  const clear = () => {
    set('')
    setScope('')
    classify('')
    choose('')
  }
  const active = filter.trim() || scope || mode || state
  const canCreate = canOwnProduct(a, s.presetEnabled)
  const empty = all.length
    ? base.length
      ? '没有匹配的产品。'
      : scope === 'mine'
        ? '你还不是任何产品的负责人。'
        : '暂无可查看的产品'
    : '暂无可查看的产品'
  return (
    <div className="product-catalog">
      <PageHeader
        title="产品管理"
        subtitle="选择产品进入详情，或直接打开某个版本套餐。"
        accessibleTitle="产品标准与资产工作台"
      >
        {canCreate && (
          <Button asChild>
            <Link to="/products/new">
              <Plus />
              新建产品
            </Link>
          </Button>
        )}
      </PageHeader>
      <div className="filters product-filters">
        <Search
          icon

          label="搜索产品"
          placeholder="搜索产品、部门或负责人"
          value={filter}
          onChange={(text) => set(text)}
        />
        <div className="segmented" role="group" aria-label="产品范围">
          {scopes.map(([value, label]) => (
            <button type="button" key={value} aria-pressed={scope === value} onClick={() => setScope(value)}>
              {label}
              <span className="count">{value ? mine.length : all.length}</span>
            </button>
          ))}
        </div>
        <Select aria-label="产品分型" value={mode} onValueChange={(next) => classify(next)}>
          <option value="">全部分型</option>
          {Object.entries(modeNames).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </Select>
        <Select aria-label="发布状态" value={state} onValueChange={(next) => choose(next)}>
          <option value="">全部状态</option>
          <option value="published">已发布</option>
          <option value="draft">草稿</option>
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
        {items.map((p) => {
          // Figures describe the current published package only; drafts never mix in.
          const current = currentVersion(p) ?? p.releases[0]
          const assets = current ? new Set(current.pins.map((x) => x.id)).size : 0
          const adopters = current
            ? data.projects.filter((x) =>
                x.bindings.some((b) => b.productId === p.id && b.releaseId === current.id),
              ).length
            : 0
          const draft = p.drafts[0]
          return (
            <div className="catalog-row" key={p.id}>
              <Link {...destination(p)} className="catalog-identity">
                <ProductIcon index={all.indexOf(p)} />
                <div className="catalog-title">
                  <h2>{p.name}</h2>
                  <span className="chip">{modeNames[p.mode]}</span>
                  <span className={'chip ' + (current ? 'green' : '')}>{current ? '已发布' : '草稿'}</span>
                </div>
                {p.scope && <p className="catalog-scope">{p.scope}</p>}
                <dl className="catalog-facts">
                  <div>
                    <dt>归属部门</dt>
                    <dd>{p.department || '待补充'}</dd>
                  </div>
                  <div>
                    <dt>产品负责人</dt>
                    <dd>{p.owner || '待核实'}</dd>
                  </div>
                  {p.team && (
                    <div>
                      <dt>维护团队</dt>
                      <dd>{p.team}</dd>
                    </div>
                  )}
                </dl>
              </Link>
              <div className="catalog-release">
                {current ? (
                  <dl className="catalog-stats" aria-label={'当前套餐 ' + current.label}>
                    <div>
                      <dt>产品能力</dt>
                      <dd>
                        {current.capabilities.length}
                        <small>项</small>
                      </dd>
                    </div>
                    {p.canEdit === undefined && <>
                    <div>
                      <dt>产品资产</dt>
                      <dd>
                        {assets}
                        <small>份</small>
                      </dd>
                    </div>
                    <div>
                      <dt>代码仓库</dt>
                      <dd>
                        {current.repositories.length}
                        <small>个</small>
                      </dd>
                    </div>
                    <div>
                      <dt>采用项目</dt>
                      <dd>
                        {adopters}
                        <small>个</small>
                      </dd>
                    </div>
                    </>}
                  </dl>
                ) : (
                  <p className="catalog-empty-release">暂无已发布套餐{draft ? '，可继续建设工作稿' : ''}</p>
                )}
                <div className="catalog-actions">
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
                  {!p.releases.length && draft && (
                    <Link className="pick" to="/editions/$draftId" params={{ draftId: draft.id }}>
                      {draft.label} · 工作稿
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )
        })}
        {!items.length && (
          <State>
            {all.length ? (
              <>
                <span>{empty}</span>
                {base.length && (
                  <button className="link" onClick={clear}>
                    清除筛选
                  </button>
                )}
              </>
            ) : (
              empty
            )}
          </State>
        )}
      </div>
    </div>
  )
}
