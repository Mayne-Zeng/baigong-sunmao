import { Select } from '@/components/ui/select'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Folder,
  Grid2x2,
  Layers,
  Package,
} from 'lucide-react'
import { useNavigation, type ProjectSummary } from '@/shared/navigation'
import { categories, kinds } from './model'
import { changes } from './changes'
import { State } from '@/shared/ui'
import { useManifest } from './useManifest'
import { scopes, domainIcons, projectEdition, type Props, type Tab } from './views'

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const [expanded, set] = useState(true)
  return (
    <section className="panel board-block">
      <div className="bar">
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
                  .join('，') || '能力、标准、资产引用和仓库与来源版一致。'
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
export function Board({ view, standards }: { view: Props; standards: ReactNode }) {
  const { product: p, edition: e, go, selectCap, setKind, setScope, setFilter } = view
  const { caps, pins, domains } = projectEdition(view)
  const { releaseId } = useParams({ strict: false })
  const nav = useNavigation()
  const data = nav.error ? undefined : nav.data
  const summary = data?.products.find((s) => s.id === p.id)
  const projectsFor = (id?: string) =>
    data?.projects.filter((x) => x.bindings.some((b) => b.productId === p.id && b.releaseId === id))
  const projects = projectsFor(releaseId)
  const pending = projects?.reduce((n, x) => n + x.pending, 0)
  const parent = summary?.releases.find((r) => r.id === e.parentRelease)
  const [byType, changeType] = useState(false)
  const [byStandard, setStandard] = useState(false)
  const colors = ['#126e5a', '#69a797', '#b2cbe1', '#d69f6e', '#748c8a', '#738ebc', '#b48979', '#a4c26d']
  let offset = 0
  const portions = (byType ? categories : scopes).map((key, i) => {
    const count = pins.filter((x) => (byType ? x.asset?.category : x.scope) === key).length
    const from = offset
    offset += (count * 100) / (pins.length || 1)
    return {
      key,
      label: byType ? kinds[key as keyof typeof kinds] : key,
      count,
      segment: colors[i] + ' ' + from + '% ' + offset + '%',
    }
  })
  function assets(scope = '', kind = '', inclusion = 'included') {
    view.setTable({ page: 0, all: false, matrix: false, inclusion })
    setKind(kind)
    setFilter('')
    setScope(scope)
    go('产品资产')
  }
  const metrics: { name: string; icon: typeof Box; n?: number; unit: string; tab: Tab; prior?: number }[] = [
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
                {!!todo && <em>{todo} 待办</em>}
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
        {view.draft && (
          <div className="draft-guidance">
            <span>
              {view.draft.blockers.length ? view.draft.blockers[0] : '已通过检查，可预览整版并确认发布。'}
            </span>
            <button type="button" className="link" onClick={() => go('整版清单')}>
              查看整版清单 <ChevronRight size={15} />
            </button>
          </div>
        )}
        <div className="metrics">
          {metrics.map(({ name, icon: Icon, n, unit, tab, prior }) => (
            <button key={name} onClick={() => (tab === '产品资产' ? assets() : go(tab))}>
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
      <button className="standards-jump" onClick={() => go('产品标准')}>
        <BookOpen size={18} />
        <b>六项公共标准</b>
        <small>
          {view.draft
            ? view.draft.review.clauses.filter((c) => c.approved).length + ' / 6 已确认'
            : caps.length + ' 项能力 · 标准随版本固定'}
        </small>
        <span className="ml-auto">查看标准</span>
        <ChevronRight size={16} />
      </button>
      <div className="columns">
        <div className="stack">
          <Section
            title="能力全景"
            action={
              <div className="switch">
                {['按能力', '按标准'].map((s, i) => (
                  <button key={s} aria-pressed={byStandard === !!i} onClick={() => setStandard(!!i)}>
                    {s}
                  </button>
                ))}
              </div>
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
            <div className="domain-list">
              {byStandard
                ? standards
                : domains.map((domain, i) => {
                    const Icon = domainIcons[i % 3] ?? Box
                    const members = caps.filter((c) => (c.domain ?? '未分组') === domain)
                    const added =
                      parent && members.every((c) => !parent.capabilities.includes(c.capabilityId))
                    return (
                      <div className="domain" key={domain}>
                        <span className="actions">
                          <span className={'tile hue-' + (i % 3)}>
                            <Icon />
                          </span>
                          <span>
                            {domain}
                            <small>{added ? '本版新增' : members.length + ' 项能力'}</small>
                          </span>
                        </span>
                        <div>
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
                                <small>
                                  {
                                    pins.filter((pin) =>
                                      pin.uses.some((u) => u.capabilityId === c.capabilityId),
                                    ).length
                                  }{' '}
                                  份资产
                                </small>
                              </div>
                              <ChevronRight size={15} />
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
            </div>
            <div className="board-foot">
              <button className="link" onClick={() => go('能力与资产')}>
                产品能力目录 <ArrowRight size={15} />
              </button>
              <button className="link" onClick={() => go('能力与资产')}>
                <Grid2x2 size={15} />
                八类核对
              </button>
            </div>
          </Section>
          <VersionChanges view={view} />
        </div>
        <div className="stack">
          <Section
            title="资产构成"
            action={
              <Select
                aria-label="资产构成口径"
                value={byType ? 'type' : 'scope'}
                onValueChange={(next) => changeType(next === 'type')}
              >
                <option value="scope">引用范围</option>
                <option value="type">八类用途</option>
              </Select>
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
                  <button key={key} onClick={() => assets(byType ? '' : key, byType ? key : '')}>
                    <i style={{ background: colors[i] }} />
                    {label}
                    <b>{count}</b>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
            <div className="board-foot">
              <small>同版引用只计一份</small>
              <button className="link" onClick={() => assets('产品公共', '', 'all')}>
                查看公共资产 <ArrowRight size={15} />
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
                <div className="board-foot">
                  <b>本版待办</b>
                  <span className="count">{pending ?? '待核'}</span>
                </div>
                {pending ? (
                  projects?.flatMap((project) =>
                    project.pendingIds.map((id, i) => (
                      <Link
                        key={id}
                        to="/operations/$receiptId"
                        params={{ receiptId: id }}
                        className="link pending-link"
                      >
                        核对回流差异 {pending > 1 ? project.name + ' · ' + (i + 1) : ''}
                        <ArrowRight size={15} />
                      </Link>
                    )),
                  )
                ) : (
                  <small className="pending-link">
                    {pending === 0 ? '当前版本没有待处理事项。' : '待办读取中…'}
                  </small>
                )}
              </>
            )}
          </Section>
        </div>
      </div>
    </div>
  )
}
