import { projectsForRelease } from '@/shared/navigation'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import {
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Folder,
  Layers,
  Package,
} from 'lucide-react'
import { useNavigation, type ProjectSummary } from '@/shared/navigation'
import { useInventory } from './inventory'
import { glyphs, kindNames } from './views'
import { Globe2 } from 'lucide-react'
import { Feedback } from '@/components/ui/feedback'
import { categories, kinds } from './model'
import { changes } from './changes'
import { State } from '@/shared/ui'
import { useManifest } from './useManifest'
import { domainIcons, projectEdition, type Props, type Tab } from './views'

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const [expanded, set] = useState(true)
  return (
    <section className="panel board-block">
      <div className="bar" data-fn>
        <h2>
          <button className="fold" aria-expanded={expanded} onClick={() => set(!expanded)}>
            {title}
            <ChevronDown size={15} />
          </button>
        </h2>
        {action}
      </div>
      {expanded && children}
    </section>
  )
}
export function RelatedProjects({ projects }: { projects?: ProjectSummary[] }) {
  if (!projects) return <p className="empty">项目采用情况待核</p>
  if (!projects.length) return <p className="empty">暂无采用本版的项目</p>
  return (
    <>
      {projects.map((x) => (
        <Link key={x.id} className="related-row" to="/projects/$projectId" params={{ projectId: x.id }}>
          <span className="tile">
            <Folder />
          </span>
          <div>
            <b>{x.name}</b>
            <small>{[x.owner, x.receipts + ' 份回执'].filter(Boolean).join(' · ')}</small>
          </div>
          <span className={'chip ml-auto ' + (x.pending ? 'warn' : '')}>
            {x.pending ? x.pending + ' 项待处理' : x.receipts ? '已处理' : '暂无回流'}
          </span>
          <ChevronRight size={14} />
        </Link>
      ))}
    </>
  )
}
export function VersionChanges({ view }: { view: Props }) {
  const { edition: e, product: p, dir } = view
  const base = p.releases.find((r) => r.id === e.parentRelease)
  const original = useManifest(p, base?.id, 'comparison')
  const delta = original.data && !original.error ? changes(e, original.data, dir) : []
  const navigation = useNavigation()
  const { releaseId } = useParams({ strict: false })
  const activeRelease = navigation.data?.products
    .find((x) => x.id === p.id)
    ?.releases.find((x) => x.id === releaseId)
  const previousPublic = navigation.data?.products
    .find((x) => x.id === p.id)
    ?.releases.find((r) => r.id === e.parentRelease)?.publicAssets
  if (previousPublic && view.publicAssets) {
    const label = (id: string) => dir.assets.find((x) => x.id === id)?.name ?? '原件'
    const added = view.publicAssets.filter((id) => !previousPublic.includes(id)).map(label)
    const removed = previousPublic.filter((id) => !view.publicAssets!.includes(id)).map(label)
    if (added.length || removed.length) delta.push({ label: '公共范围', added, removed, updated: [] })
  }
  if (view.draft?.dependencyChanged ?? activeRelease?.dependencyChanged)
    delta.push({ label: '运行依赖', added: [], removed: [], updated: ['按需项要求'] })
  return (
    <Section
      title="版本变化"
      action={
        base && (
          <Link
            className="link"
            to="/products/$productId/releases/$releaseId"
            params={{ productId: p.id, releaseId: base.id }}
          >
            查看来源版 {base.label} <ArrowRight />
          </Link>
        )
      }
    >
      {base && (original.error || !original.data) ? (
        <State error={original.error} retry={original.error ? () => void original.refetch() : undefined}>
          正在核对来源版…
        </State>
      ) : (
        <div className="change-lines">
          <p>
            <b>{e.version}</b>
            {' · '}
            {base
              ? delta
                  .flatMap((d) =>
                    d.added.length || d.updated.length || d.removed.length
                      ? [d.label + '变化 ' + (d.added.length + d.updated.length + d.removed.length) + ' 项']
                      : [],
                  )
                  .join('，') || '能力、资产引用和仓库与来源版一致。'
              : e.parentRelease
                ? '来源版待核'
                : view.draft
                  ? '首版准备中，暂无来源版。'
                  : '首次发布，暂无来源版。'}
          </p>
          {delta.map((d) => (
            <details key={d.label}>
              <summary>
                <b>{d.label}</b>
                {[
                  d.added.length && '新增 ' + d.added.length,
                  d.updated.length && '调整 ' + d.updated.length,
                  d.removed.length && '移除 ' + d.removed.length,
                ]
                  .filter(Boolean)
                  .join('　·　') || '无变化'}
                <ChevronDown size={14} />
              </summary>
              {d.added.length > 0 && <p>新增　{d.added.join('、')}</p>}
              {d.updated.length > 0 && <p>调整　{d.updated.join('、')}</p>}
              {d.removed.length > 0 && <p>移除　{d.removed.join('、')}</p>}
            </details>
          ))}
        </div>
      )}
    </Section>
  )
}
export function Board({ view }: { view: Props }) {
  if (view.product.capabilityOnly && view.product.assetsEnabled)
    return <LocalBoard key={view.product.id} view={view} />
  return <ProductBoard view={view} />
}

function LocalBoard({ view }: { view: Props }) {
  const inventory = useInventory(view.product.id)
  return <ProductBoard view={view} inventory={inventory} />
}

function ProductBoard({ view, inventory }: { view: Props; inventory?: ReturnType<typeof useInventory> }) {
  const { product: p, edition: e, go, selectCap, setKind, setScope, setFilter } = view
  const { caps, pins, domains } = projectEdition(view)
  const { releaseId } = useParams({ strict: false })
  const nav = useNavigation()
  const data = nav.error ? undefined : nav.data
  const summary = data?.products.find((s) => s.id === p.id)
  const projectsFor = (id?: string) => projectsForRelease(data?.projects, p.id, id)
  const projects = projectsFor(releaseId)
  const pending = projects?.reduce((n, x) => n + x.pending, 0)
  const parent = summary?.releases.find((r) => r.id === e.parentRelease)
  const [expandedDomain, expandDomain] = useState<string | null>()
  const compact = caps.length > 8
  const activeDomain = expandedDomain === undefined ? domains[0] : expandedDomain
  const [allFeedback, showFeedback] = useState(false)
  const feedback =
    projects?.flatMap((project) =>
      (project.feedback ?? []).map((row) => ({ ...row, project: project.name })),
    ) ?? []

  const colors = ['#126e5a', '#69a797', '#b2cbe1', '#d69f6e', '#748c8a', '#738ebc', '#b48979', '#a4c26d']
  let offset = 0
  const portions = categories.map((key, i) => {
    const count = pins.filter((x) => x.asset?.category === key).length
    const from = offset
    offset += (count * 100) / (pins.length || 1)
    return {
      key,
      label: kinds[key],
      count,
      segment: colors[i] + ' ' + from + '% ' + offset + '%',
    }
  })
  function assets(scope = '', kind = '') {
    setKind(kind)
    setFilter('')
    setScope(scope)
    go('产品资产')
  }
  const metrics: {
    name: string
    icon: typeof Box
    n?: number
    unit: string
    tab: Tab
    prior?: number
    scope?: string
  }[] = [
    {
      name: '本版能力',
      icon: Box,
      n: caps.length,
      unit: '项',
      tab: '能力与资产',
      prior: parent?.capabilities.length,
    },
    {
      name: '产品资产',
      icon: Layers,
      n: pins.length,
      unit: '份',
      tab: '产品资产',
      prior: parent?.pins.length,
    },
    {
      name: '代码仓库',
      icon: CodeXml,
      n: new Set(e.code.map((c) => c.repositoryRef)).size,
      unit: '个',
      tab: '代码与仓库',
      prior: parent && new Set(parent.repositories.map((r) => r.id)).size,
    },
    { name: '采用项目', icon: Folder, n: projects?.length, unit: '个', tab: '项目实例' },
  ]
  const verified = inventory?.ready && !inventory.partial
  const counts: typeof metrics = inventory
    ? [
        metrics[0]!,
        {
          name: '产品原件',
          icon: Layers,
          n: verified ? inventory.all.length : undefined,
          unit: '份',
          tab: '产品资产' as const,
        },
        {
          name: '公共资产',
          scope: '产品公共',
          icon: Globe2,
          n: verified ? inventory.shared.length : undefined,
          unit: '份',
          tab: '产品资产' as const,
        },
      ]
    : metrics.filter((m) => !p.capabilityOnly || m.tab === '能力与资产')
  return (
    <div className="board">
      <div className="panel version-frame">
        <div className="versions">
          <span className="actions">
            <Package size={18} />
            <b>版本套餐</b>
            <small>{p.releases.length + p.drafts.length}</small>
          </span>
          {p.releases.map((r) => {
            const stats = summary?.releases.find((x) => x.id === r.id)
            const todo = projectsFor(r.id)?.reduce((n, x) => n + x.pending, 0)
            return (
              <Link
                key={r.id}
                to="/products/$productId/releases/$releaseId"
                params={{ productId: p.id, releaseId: r.id }}
              >
                <b>{r.label}</b> {r.state === 'current' ? '当前发布' : '历史发布'}
                {stats && <span>{stats.capabilities.length} 项能力</span>}
                {!!todo && <em>{todo} 项回流</em>}
                {r.id === releaseId && <Check size={15} />}
              </Link>
            )
          })}
          {p.drafts.map((d) => (
            <Link className="draft-version" key={d.id} to="/editions/$draftId" params={{ draftId: d.id }}>
              <b>{d.label}</b>
              <em>工作稿</em>
            </Link>
          ))}
          {projects?.length === 1 && projects[0] && (
            <Link className="vfact" to="/projects/$projectId" params={{ projectId: projects[0].id }}>
              <Folder size={15} />
              {projects[0].name}
              <ChevronRight size={14} />
            </Link>
          )}
        </div>
        {view.draft && !p.capabilityOnly && (
          <div className="draft-guidance">
            <span>
              {view.draft.blockers.length ? view.draft.blockers[0] : '已通过检查，可预览整版并确认发布。'}
            </span>
            <button type="button" className="link" onClick={() => go('整版清单')}>
              查看整版清单 <ChevronRight size={15} />
            </button>
          </div>
        )}
        <div className={inventory ? 'metrics inventory-counts' : 'metrics'}>
          {counts.map(({ name, icon: Icon, n, unit, tab, prior, scope }) => (
            <button key={name} onClick={() => (tab === '产品资产' ? assets(scope) : go(tab))}>
              <span className="actions">
                <Icon size={17} />
                {name}
                <ChevronRight size={13} />
              </span>
              <div>
                <strong>{n ?? '待核'}</strong>
                {n !== undefined && unit}
                {n !== undefined && prior !== undefined && parent && (
                  <small>
                    较 {parent.label} {n === prior ? '持平' : (n > prior ? '+' : '') + (n - prior)}
                  </small>
                )}
                {tab === '项目实例' && !view.draft && pending !== undefined && (
                  <small>{pending} 项回流待处理</small>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className={inventory ? 'inventory-board' : p.capabilityOnly ? 'stack' : 'columns'}>
        <div className="stack">
          <Section
            title="能力全景"
            action={
              <button className="link" onClick={() => go('能力与资产')}>
                查看功能清单 <ChevronRight size={15} />
              </button>
            }
          >
            {!caps.length && (
              <div className="empty">
                本版还没有能力。
                {view.canEdit && (
                  <button className="link" onClick={() => go('能力与资产')}>
                    定义或纳入能力
                  </button>
                )}
              </div>
            )}
            <div className="panorama">
              {domains.map((domain, i) => {
                const Icon = domainIcons[i % 3] ?? Box
                const members = caps.filter((c) => (c.domain ?? '未分组') === domain)
                const open = !compact || domain === activeDomain
                return (
                  <div className="domain panorama-domain" key={domain}>
                    <button
                      type="button"
                      className="domain-trigger"
                      aria-expanded={open}
                      onClick={() => {
                        if (compact) expandDomain(open ? null : domain)
                        else {
                          selectCap(members[0]!.capabilityId)
                          go('能力与资产')
                        }
                      }}
                    >
                      <span className={'tile hue-' + (i % 3)}>
                        <Icon size={16} />
                      </span>
                      <b>{domain}</b>
                      <small>{members.length} 项功能</small>
                      {compact && open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                    <div className="domain-features" hidden={!open}>
                      {members.map((c) => (
                        <button
                          className="pick"
                          key={c.capabilityId}
                          onClick={() => {
                            selectCap(c.capabilityId)
                            go('能力与资产')
                          }}
                        >
                          <div>
                            <b>{c.name ?? c.capabilityId}</b>
                            {p.capabilityOnly ? (
                              <small>{c.statement}</small>
                            ) : (
                              <small>
                                {
                                  pins.filter((pin) =>
                                    pin.uses.some((u) => u.capabilityId === c.capabilityId),
                                  ).length
                                }{' '}
                                份资产
                              </small>
                            )}
                          </div>
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </Section>
          {!p.capabilityOnly && <VersionChanges view={view} />}
        </div>
        {inventory && (
          <div className="stack">
            <Section
              title="产品原件分布"
              action={
                <button type="button" className="link" onClick={() => assets()}>
                  查看全部 <ArrowRight size={15} />
                </button>
              }
            >
              {inventory.error || !inventory.ready ? (
                <State error={inventory.error} retry={inventory.retry} />
              ) : inventory.partial ? (
                <Feedback
                  tone="warning"
                  actions={
                    <button
                      type="button"
                      className="link"
                      disabled={inventory.loading}
                      onClick={inventory.retry}
                    >
                      重新核对
                    </button>
                  }
                >
                  部分原件暂时无法核实，统计待核。
                </Feedback>
              ) : !inventory.all.length ? (
                <State>该产品还没有可见原件。</State>
              ) : (
                <div className="inventory-breakdown">
                  {categories.map((kind) => {
                    const count = inventory.all.filter((a) => a.category === kind).length
                    const Icon = glyphs[kind]
                    return count ? (
                      <button key={kind} type="button" onClick={() => assets('', kind)}>
                        <Icon size={16} />
                        <span>{kindNames[kind]}</span>
                        <span className="inventory-bar">
                          <i style={{ width: (100 * count) / inventory.all.length + '%' }} />
                        </span>
                        <strong>{count}</strong>
                        <ChevronRight size={14} />
                      </button>
                    ) : null
                  })}
                </div>
              )}
              <div className="board-foot">
                <small>按产品统计，含公共资产。切换版本不改变原件归属。</small>
              </div>
            </Section>
          </div>
        )}
        {!p.capabilityOnly && (
          <div className="stack">
            <Section
              title="本版资产"
              action={
                <button className="link" onClick={() => assets()}>
                  查看原件 <ArrowRight size={15} />
                </button>
              }
            >
              <div className="chart">
                <div
                  className="asset-ring"
                  style={{
                    background: !pins.length
                      ? 'var(--faint)'
                      : 'conic-gradient(' + portions.map((x) => x.segment).join(',') + ')',
                  }}
                >
                  <div>
                    <strong>{pins.length}</strong>去重资产
                  </div>
                </div>
                <div>
                  {portions.map(({ key, label, count }, i) => (
                    <button key={key} onClick={() => assets('', key)}>
                      <i style={{ background: colors[i] }} />
                      {label}
                      <b>{count}</b>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="board-foot">
                <small>本版交付快照 · 共用原件只计一次</small>
                <button className="link" onClick={() => assets('产品公共')}>
                  公共资产 <span>· {view.publicAssets?.length ?? 0}</span> <ArrowRight size={15} />
                </button>
              </div>
            </Section>
            <Section
              title="本版项目"
              action={
                <button className="link" onClick={() => go('项目实例')}>
                  项目实例 <ArrowRight size={15} />
                </button>
              }
            >
              {view.draft ? (
                <p className="pending-link">发布后项目才可以采用本版。</p>
              ) : (
                <>
                  <RelatedProjects projects={projects} />
                  <div className="feedback-inbox">
                    <div className="feedback-heading">
                      <b>待处理的项目回流</b>
                      <span className="count">{pending ?? '待核'}</span>
                    </div>
                    {feedback.length ? (
                      feedback.slice(0, allFeedback ? feedback.length : 3).map((item) => (
                        <Link
                          className="feedback-row"
                          key={item.id}
                          to="/operations/$receiptId"
                          params={{ receiptId: item.id }}
                          aria-label={'核对回流差异 · ' + item.asset + ' · ' + item.receipt}
                        >
                          <div>
                            <b>{item.asset}</b>
                            <small>
                              {item.project} · {item.receipt}
                            </small>
                          </div>
                          <span>{item.action}</span>
                          <ChevronRight size={15} />
                        </Link>
                      ))
                    ) : (
                      <p>{pending === 0 ? '暂无需要处理的回流' : '正在核对回流记录…'}</p>
                    )}
                    {feedback.length > 3 && (
                      <button className="link" onClick={() => showFeedback(!allFeedback)}>
                        {allFeedback ? '收起回流' : '查看全部 ' + feedback.length + ' 条回流'}{' '}
                        <ChevronDown size={14} />
                      </button>
                    )}
                  </div>
                </>
              )}
            </Section>
          </div>
        )}
      </div>
    </div>
  )
}
