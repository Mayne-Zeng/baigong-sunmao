import { Search } from '@/shared/ui'
import { Affected, PinEditor } from './Draft'
import { Pagination, paginate } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Box, CheckCircle2, ChevronRight, Grid2x2, Layers, Network } from 'lucide-react'
import { State } from '@/shared/ui'
import { categories, kinds } from './model'
import { domainIcons, glyphs, kindNames, scopes, projectEdition, type Pinned, type Props } from './views'

function OriginalLink({ pin }: { pin: Pinned }) {
  const Icon = pin.asset ? glyphs[pin.asset.category] : Box
  return (
    <Link
      className="identity"
      to="/assets/$assetId/$revision"
      params={{ assetId: pin.assetId, revision: pin.revision }}
    >
      <span className="tile">
        <Icon />
      </span>
      <div>
        <b>{pin.asset?.name ?? pin.assetId}</b>
        <small>{pin.asset ? kindNames[pin.asset.category] : '类型待核'}</small>
      </div>
    </Link>
  )
}
function ScopeSwitch({ value, change }: { value: string; change: (v: string) => void }) {
  return (
    <div className="range">
      {['', ...scopes].map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => change(k)}>
          {k || '全部范围'}
        </button>
      ))}
    </div>
  )
}
function Matrix({ view }: { view: Props }) {
  const { caps, pins } = projectEdition(view)
  return (
    <div className="panel data-table">
      <table className="matrix">
        <thead>
          <tr>
            <th>本版能力</th>
            {categories.map((k) => (
              <th key={k}>{kinds[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {caps.map((c) => (
            <tr key={c.capabilityId}>
              <td>
                <button
                  className="link"
                  onClick={() => {
                    view.selectCap(c.capabilityId)
                    view.go('能力与资产')
                  }}
                >
                  {c.name}
                </button>
              </td>
              {categories.map((k) => {
                const refs = pins.filter(
                  (p) => p.asset?.category === k && p.uses.some((u) => u.capabilityId === c.capabilityId),
                )
                return (
                  <td key={k}>
                    {refs.length
                      ? refs.map((r) => (
                          <Link
                            key={r.assetId}
                            title={r.asset?.name}
                            to="/assets/$assetId/$revision"
                            params={{ assetId: r.assetId, revision: r.revision }}
                          >
                            {r.revision}
                          </Link>
                        ))
                      : c.checks.find((ch) => ch.category === k)?.kind === 'na'
                        ? '不适用'
                        : '待核'}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function AssetTable({ view }: { view: Props }) {
  const { filter, setFilter, kind, setKind, scope, setScope, edition: e } = view
  const [editing, edit] = useState('')
  const selectedAsset = view.dir.assets.find((x) => x.id === editing)
  const currentPin =
    view.draft &&
    view.canEdit &&
    selectedAsset &&
    (selectedAsset.listedIn?.includes(view.product.id) ||
      view.edition.pins.some((x) => x.assetId === editing))
  useLayoutEffect(() => {
    if (editing) document.querySelector('.use-editor')?.scrollIntoView({ block: 'center' })
  }, [editing])
  const { caps, pins } = projectEdition(view)
  const { matrix } = view.table
  const toggle = (matrix: boolean) => view.setTable({ ...view.table, matrix })
  const turn = (page: number) => view.setTable({ ...view.table, page })
  const bound = (pin: Pinned) => caps.filter((c) => pin.uses.some((u) => u.capabilityId === c.capabilityId))
  const inclusion = view.table.inclusion ?? 'included'
  const pinned = new Set(pins.map((x) => x.assetId))
  const registered: Pinned[] = view.dir.assets
    .filter((x) => x.listedIn?.includes(view.product.id) && !pinned.has(x.id))
    .map((asset) => ({
      asset,
      assetId: asset.id,
      revision: asset.revision,
      scope: '产品公共',
      uses: [],
    }))
  const inventory =
    inclusion === 'included' ? pins : inclusion === 'available' ? registered : [...pins, ...registered]
  const filtered = inventory.filter(
    (p) =>
      (!scope || p.scope === scope) &&
      (!kind || kind === p.asset?.category) &&
      [p.asset?.name, ...bound(p).map((c) => c.name)]
        .join(' ')
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  )
  const { rows: visible, info } = paginate(filtered, view.table)
  return (
    <div className="stack">
      <div className="line">
        <div className="actions">
          <h2>{e.version} 产品资产</h2>
          <small>本版已纳入 {pins.length} 份</small>
        </div>
        <div className="actions">
          <div className="switch">
            <button aria-pressed={!matrix} onClick={() => toggle(false)}>
              <Layers size={14} />
              按资产
            </button>
            <button aria-pressed={matrix} onClick={() => toggle(true)}>
              <Grid2x2 size={14} />
              按能力
            </button>
          </div>
          <button
            type="button"
            className="link"
            onClick={() => {
              view.setTable({ page: 0, all: false, matrix: false, inclusion: 'all' })
              setScope('产品公共')
              setKind('')
              setFilter('')
            }}
          >
            管理公共资产
          </button>
          <Link to="/assets" className="link">
            资产目录 <ArrowRight size={15} />
          </Link>
        </div>
      </div>
      {currentPin && view.draft && (
        <div className="panel use-editor">
          <div className="line">
            <b>{view.dir.assets.find((a) => a.id === editing)?.name} · 调整本版用途</b>
            <button className="link" onClick={() => edit('')}>
              收起
            </button>
          </div>
          <PinEditor key={editing} id={editing} view={view.draft} />
        </div>
      )}
      {view.draft && view.draft.impact.length > 0 && (
        <details>
          <summary>查看引用与依赖路径</summary>
          {view.draft.impact.map((path, i) => (
            <p key={i}>{path}</p>
          ))}
        </details>
      )}
      {matrix ? (
        <Matrix view={view} />
      ) : (
        <>
          <div className="filters asset-filters">
            <ScopeSwitch
              value={scope}
              change={(x) => {
                turn(0)
                setScope(x)
              }}
            />
            <div className="filter-controls">
              <Select
                aria-label="纳入状态"
                value={inclusion}
                onValueChange={(next) => view.setTable({ ...view.table, page: 0, inclusion: next })}
              >
                <option value="all">全部状态</option>
                <option value="included">已纳入本版</option>
                <option value="available">未纳入本版</option>
              </Select>
              <Select
                aria-label="资产类别"
                value={kind}
                onValueChange={(next) => {
                  turn(0)
                  setKind(next)
                }}
              >
                <option value="">全部八类</option>
                {categories.map((k) => (
                  <option key={k} value={k}>
                    {kinds[k]}
                  </option>
                ))}
              </Select>
              <Search
                icon

                label="搜索资产"
                placeholder="搜索资产、能力或来源"
                value={filter}
                onChange={(text) => {
                  turn(0)
                  setFilter(text)
                }}
              />
            </div>
          </div>
          <div className="panel data-table">
            <table>
              <thead>
                <tr>
                  <th>资产名称 / 修订</th>
                  <th>资产范围</th>
                  <th>{e.version} 状态</th>
                  <th>引用能力</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((pin) => (
                  <tr key={pin.assetId}>
                    <td>
                      <div className="actions">
                        <OriginalLink pin={pin} />
                        <small>{pin.revision}</small>
                      </div>
                    </td>
                    <td>
                      <span className={'chip ' + (pin.scope === '产品公共' ? 'green' : '')}>{pin.scope}</span>
                    </td>
                    <td>
                      {pinned.has(pin.assetId) ? (
                        <span className="ok-label">已纳入</span>
                      ) : (
                        <span className="chip">未纳入</span>
                      )}
                    </td>
                    <td>
                      {bound(pin).map((c) => (
                        <button
                          className="ref-name"
                          key={c.capabilityId}
                          onClick={() => {
                            view.selectCap(c.capabilityId)
                            view.go('能力与资产')
                          }}
                        >
                          {c.name}
                        </button>
                      ))}
                      {!pin.uses.length && (pinned.has(pin.assetId) ? '全版适用' : '暂无本版引用')}
                    </td>
                    <td>
                      <Link
                        className="link"
                        to="/assets/$assetId/$revision"
                        params={{ assetId: pin.assetId, revision: pin.revision }}
                      >
                        查看详情
                      </Link>
                      {view.draft && pinned.has(pin.assetId) && (
                        <Affected id={e.id} assetId={pin.assetId} revision={pin.revision} />
                      )}
                      {view.draft && view.canEdit && e.capabilities.length > 0 && (
                        <button type="button" className="link" onClick={() => edit(pin.assetId)}>
                          {pinned.has(pin.assetId) ? '调整用途' : '选择用途并纳入'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length ? (
              <Pagination info={info} change={(next) => view.setTable({ ...view.table, ...next })} />
            ) : (
              <State>
                {!pins.length && view.draft && !filter && !scope && !kind ? (
                  <button className="link" onClick={() => view.go('能力与资产')}>
                    本版尚无资产，前往能力与资产选择原件
                  </button>
                ) : (
                  <>
                    没有匹配的资产。
                    <button
                      className="link"
                      onClick={() => {
                        setKind('')
                        setScope('')
                        view.setTable({ page: 0, all: false, matrix: false, inclusion: 'all' })
                        setFilter('')
                      }}
                    >
                      清除筛选
                    </button>
                  </>
                )}
              </State>
            )}
          </div>
          <small>未纳入的公共资产显示目录修订，不计入本版清单。多项能力共用时按同一修订计一份。</small>
        </>
      )}
    </div>
  )
}
export function Capabilities({ view }: { view: Props }) {
  const { caps, pins, domains } = projectEdition(view)
  const [query, set] = useState('')
  const [scope, select] = useState('')
  const current = caps.find((c) => c.capabilityId === view.cap) ?? caps[0]
  if (!current) return <State>暂无能力</State>
  const supporting = pins.filter((p) => p.uses.some((u) => u.capabilityId === current.capabilityId))
  const visible = supporting.filter((p) => !scope || p.scope === scope)
  return (
    <div className="panel capabilities">
      <div className="cap-index">
        <h3 className="actions">
          <Box size={18} />
          {view.edition.version} 标准产品套餐
        </h3>
        <p>
          {caps.length} 项能力 · {pins.length} 份资产
        </p>
        <button
          className="pick"
          onClick={() => {
            view.setTable({ page: 0, matrix: false, all: false, inclusion: 'all' })
            view.setScope('产品公共')
            view.setFilter('')
            view.setKind('')
            view.go('产品资产')
          }}
        >
          <BookOpen size={16} />
          产品公共资产 <ChevronRight size={14} />
        </button>
        <div className="line">
          <b>本版能力</b>
          <button className="link" onClick={() => view.go('产品资产')}>
            全部资产
          </button>
        </div>
        <Search
          icon

          value={query}
          label="查找本版能力"
          placeholder="查找本版能力"
          onChange={(text) => set(text)}
        />
        {domains.map((domain, i) => {
          const members = caps.filter((c) => c.domain === domain && c.name?.includes(query.trim()))
          const Icon = domainIcons[i % 3] ?? Box
          return members.length ? (
            <div key={domain} className="cap-group">
              <h3>
                <Icon size={15} />
                {domain}
                <small className="ml-auto">{members.length}</small>
              </h3>
              {members.map((c) => (
                <button
                  key={c.capabilityId}
                  onClick={() => {
                    view.selectCap(c.capabilityId)
                    select('')
                  }}
                  aria-pressed={current === c}
                >
                  {c.name}
                  {current === c && <ChevronRight size={15} />}
                </button>
              ))}
            </div>
          ) : null
        })}
        {!caps.some((c) => c.name?.includes(query.trim())) && <State>无匹配能力</State>}
      </div>
      <div className="cap-body">
        <small>
          {view.edition.version} 套餐　›　{current.domain}　›　能力详情
        </small>
        <div className="line">
          <h2>{current.name}</h2>
          <button className="link" onClick={() => view.go('变更影响')}>
            <Network size={16} />
            关系图与影响分析
          </button>
        </div>
        <div className="definition">
          <b>
            <BookOpen size={16} />
            业务定义
          </b>
          <p>{current.statement}</p>
          <button
            className="link"
            onClick={() => {
              view.selectCap(current.capabilityId)
              view.go('产品标准')
            }}
          >
            本能力的产品标准 <ChevronRight size={14} />
          </button>
        </div>
        <div className="line">
          <h3>
            支撑资产　<span className="count">{supporting.length}</span>
          </h3>
          <details className="checks-menu">
            <summary>八类核对</summary>
            {current.checks.map((c) => (
              <p key={c.category}>
                {kinds[c.category]} ·{' '}
                {c.kind === 'required' && c.evidenceRefs.length
                  ? '有依据'
                  : c.kind === 'na'
                    ? '不适用'
                    : '待核'}
              </p>
            ))}
          </details>
        </div>
        <ScopeSwitch value={scope} change={select} />
        {visible.map((pin) => (
          <div className="line" key={pin.assetId}>
            <OriginalLink pin={pin} />
            <span className="ml-auto muted">{pin.revision}</span>
            <span className="chip">{pin.scope}</span>
            <small className="actions">
              <CheckCircle2 size={14} />
              {pin.uses.find((u) => u.capabilityId === current.capabilityId)?.assertionIds.length
                ? '已核验'
                : '待核'}
            </small>
            <ChevronRight size={14} />
          </div>
        ))}
        {!visible.length && <State>本范围没有固定引用。</State>}
      </div>
    </div>
  )
}
function Connectors() {
  const ref = useRef<SVGSVGElement>(null)
  const [lines, set] = useState<string[]>([])
  useLayoutEffect(() => {
    const node = ref.current
    const parent = node?.parentElement
    const target = parent?.querySelector('a')
    if (!node || !parent || !target) return
    const points = [...parent.querySelectorAll('button')]
    const update = () => {
      const area = node.getBoundingClientRect(),
        center = target.getBoundingClientRect()
      set(
        points.map((point) => {
          const b = point.getBoundingClientRect()
          const before = b.right < center.left
          const x1 = (before ? b.right : b.left) - area.left
          const y1 = b.top + b.height / 2 - area.top
          const x2 = (before ? center.left : center.right) - area.left
          const y2 = center.top + center.height / 2 - area.top
          const middle = (x1 + x2) / 2
          return (
            'M' + x1 + ' ' + y1 + ' C' + middle + ' ' + y1 + ' ' + middle + ' ' + y2 + ' ' + x2 + ' ' + y2
          )
        }),
      )
    }
    const resize = new ResizeObserver(update)
    ;[target, parent, ...points].forEach((el) => resize.observe(el))
    update()
    return () => resize.disconnect()
  }, [])
  return (
    <svg ref={ref} aria-hidden="true" className="relation-lines">
      {lines.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="currentColor" />
      ))}
    </svg>
  )
}
export function Impact({ view }: { view: Props }) {
  const { caps, pins } = projectEdition(view)
  const [id, select] = useState('')
  const current =
    pins.find((p) => p.assetId === id) ??
    pins.find(
      (p) => p.asset?.category === 'model' && (!view.cap || p.uses.some((u) => u.capabilityId === view.cap)),
    ) ??
    pins[0]
  if (!current) return <State>暂无可追溯的引用</State>
  const members = caps.filter((c) => current.uses.some((u) => u.capabilityId === c.capabilityId))
  const related = pins.filter(
    (p) => p !== current && members.some((c) => p.uses.some((u) => u.capabilityId === c.capabilityId)),
  )
  const shown = related
    .filter((p) => p.asset && ['spec', 'rule', 'test'].includes(p.asset.category))
    .slice(0, 4)
  return (
    <div className="stack">
      <div className="line">
        <Select aria-label="追溯资产" value={current.assetId} onValueChange={(next) => select(next)}>
          {pins.map((p) => (
            <option key={p.assetId} value={p.assetId}>
              {p.asset?.name}
            </option>
          ))}
        </Select>
        <small>按 {view.edition.version} 的固定用途展开</small>
      </div>
      <div className="relation-map">
        <Connectors key={current.assetId} />
        <div>
          <h3>产品能力</h3>
          {members.map((c) => (
            <button
              key={c.capabilityId}
              onClick={() => {
                view.selectCap(c.capabilityId)
                view.go('能力与资产')
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div>
          <h3>当前原件</h3>
          <Link
            to="/assets/$assetId/$revision"
            params={{ assetId: current.assetId, revision: current.revision }}
          >
            <BookOpen />
            {current.asset?.name}
            <span>修订 {current.revision}</span>
          </Link>
        </div>
        <div>
          <h3>同能力引用的资产</h3>
          {shown.map((x) => (
            <button key={x.assetId} onClick={() => select(x.assetId)}>
              {x.asset?.name}
            </button>
          ))}
        </div>
      </div>
      <p className="standards-jump">
        共 {members.length} 项能力引用当前原件。关联项仅显示引用关系，变更后需要按用途分别复测。
      </p>
      <h2>按能力分别核对</h2>
      <div className="panel trace-list">
        {members.map((c) => (
          <div key={c.capabilityId} className="line">
            <div>
              <b>{c.name}</b>
              <p>{c.statement}</p>
            </div>
            <button
              className="link"
              onClick={() => {
                view.selectCap(c.capabilityId)
                view.go('能力与资产')
              }}
            >
              查看引用 <ArrowRight size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
