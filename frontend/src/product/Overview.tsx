import { CapabilityCatalog } from '@/work/Forms'
import {
  ConfirmStandards,
  ClauseEditor,
  Materials,
  BundleCapabilities,
  BundleCode,
  ReleaseCheck,
  CapabilityChecks,
} from './Draft'
import { Select } from '@/components/ui/select'
import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Box,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Download,
  Folder,
  Layers,
} from 'lucide-react'
import { CodeView } from './Code'
import { useRead } from '@/shared/api'
import { Panel, State } from '@/shared/ui'
import { useNavigation } from '@/shared/navigation'
import type { PackageView } from '@/studio/model'
import { Board, RelatedProjects, VersionChanges } from './Board'
import { AssetTable, Capabilities, Impact } from './Explore'
import { type Props, type Tab } from './views'
export { tabs, type Tab } from './views'

function Standards({ view, compact = false }: { view: Props; compact?: boolean }) {
  const { edition: e, dir, cap } = view
  const { releaseId } = useParams({ strict: false })
  const [filter, select] = useState(cap)
  const query = useRead<PackageView>('packages/' + e.id)
  if (query.error || !query.data)
    return <State error={query.error} retry={query.error ? () => void query.refetch() : undefined} />
  const snapshot = query.data
  if (
    snapshot.published !== releaseId ||
    snapshot.edition.manifestRef !== e.manifestRef ||
    snapshot.edition.productId !== e.productId
  )
    return <State>无法核实标准所属版本。</State>
  const archive = snapshot.review
  const selected = e.capabilities.some((c) => c.capabilityId === filter) ? filter : ''
  return (
    <>
      {!compact && (
        <div className="line">
          <h2>六项公共标准</h2>
          <label className="actions">
            查看关联能力
            <Select aria-label="查看关联能力" value={selected} onValueChange={(next) => select(next)}>
              <option value="">整版套餐</option>
              {snapshot.definitions
                .filter((d) => e.capabilities.some((c) => c.definitionRef === d.id))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </Select>
          </label>
        </div>
      )}
      {!compact && view.draft && <Materials view={view.draft} go={view.go} />}
      {archive.approval && !compact && (
        <p>
          发布确认　{archive.approval}　标准确认　{archive.standardBasis}
        </p>
      )}
      <div className={compact ? 'standard-list compact' : 'panel standard-list'}>
        {!e.standards.length && <p>尚未编制标准，可从资料导入或手动填写。</p>}
        {e.standards.map((s, i) => {
          const name = dir.titles.find((t) => t.id === s.standardId)?.name
          const clause = archive.clauses.find((c) => c.revision === s.revision && c.name === name)
          if (selected && !s.capabilityIds.includes(selected)) return null
          return (
            <details key={s.standardId} className={view.draft && !compact ? 'draft-standard' : undefined}>
              <summary>
                <small>{String(i + 1).padStart(2, '0')}</small>
                <b>{name ?? '待核'}</b>
                <span>{clause?.text ?? '待核对标准原文'}</span>
                <em className="chip green">
                  {view.draft ? (clause?.approved ? '已确认' : '待确认') : '随版引用'}
                </em>
                <ChevronDown size={16} />
              </summary>
              <div className="standard-body">
                <p>{clause?.text}</p>
                <p>
                  修订　{s.revision}　依据　{clause?.source ?? '待核'}
                </p>
                <div className="actions">
                  {s.capabilityIds.map((id) => (
                    <button
                      className="link"
                      key={id}
                      onClick={() => {
                        view.selectCap(id)
                        view.go('能力与资产')
                      }}
                    >
                      {dir.definitions.find((d) => d.id === id)?.name}
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </div>
                {view.draft && !compact && <ClauseEditor view={view.draft} dir={dir} index={i} />}
              </div>
            </details>
          )
        })}
      </div>
      {view.draft && !compact && <ConfirmStandards key={view.draft.mode} view={view.draft} />}
      {!compact && archive.history.length > 0 && (
        <details className="panel history-panel">
          <summary>用途复测记录</summary>
          {archive.history.map((h, i) => (
            <div className="line" key={i}>
              <b>
                {h.proof} · {h.result === 'pass' ? '通过' : '未通过'}
              </b>
              <small>
                {h.use} · {h.revision} · {h.actor}
              </small>
              <p>
                预期　{h.expected}　实测　{h.observed}
              </p>
            </div>
          ))}
        </details>
      )}
    </>
  )
}
export function Overview(view: Props) {
  const { product: p, edition: e, tab, go, draft, canEdit, dir } = view
  const { releaseId } = useParams({ strict: false })
  const nav = useNavigation()
  const data = nav.error ? undefined : nav.data
  const summary = data?.products.find((s) => s.id === p.id)
  const projects = data?.projects.filter((x) =>
    x.bindings.some((b) => b.productId === p.id && b.releaseId === releaseId),
  )
  if (tab === '产品首页') return <Board view={view} standards={<Standards view={view} compact />} />
  if (tab === '能力与资产')
    return (
      <div className="stack">
        {draft && canEdit && <CapabilityCatalog p={p} dir={dir} edition={e} />}
        {e.capabilities.length || !draft ? (
          <Capabilities view={view} />
        ) : (
          <State>本版尚未纳入能力。可从产品目录纳入，或在上方起草新能力。</State>
        )}
        {draft && canEdit && e.capabilities.length > 0 && <BundleCapabilities view={draft} dir={dir} />}
      </div>
    )
  if (tab === '产品资产') return <AssetTable view={view} />
  if (tab === '产品标准')
    return (
      <div className="stack">
        <Standards view={view} />
      </div>
    )
  if (tab === '变更影响') return <Impact view={view} />
  if (tab === '代码与仓库')
    return (
      <Panel title="固定代码版本">
        <CodeView edition={e} />
        {draft && canEdit && <BundleCode view={draft} />}
      </Panel>
    )
  if (tab === '项目实例')
    return (
      <Panel
        title="本版项目"
        action={
          <Link className="link" to="/projects">
            所有项目 <ArrowRight size={15} />
          </Link>
        }
      >
        {draft ? <p>工作稿尚未发布，暂无项目采用本版。</p> : <RelatedProjects projects={projects} />}
        {draft && e.parentRelease && (
          <>
            <h3>来源版项目 · {p.releases.find((r) => r.id === e.parentRelease)?.label}</h3>
            <RelatedProjects
              projects={data?.projects.filter((x) =>
                x.bindings.some((b) => b.productId === p.id && b.releaseId === e.parentRelease),
              )}
            />
          </>
        )}
      </Panel>
    )
  if (tab === '版本记录')
    return (
      <div className="stack">
        <div className="line">
          <h2>{e.version} · 版本记录</h2>
          <button className="link" onClick={() => go('整版清单')}>
            查看整版清单 <ArrowRight size={15} />
          </button>
        </div>
        <VersionChanges view={view} />
        {p.drafts.length > 0 && (
          <Panel title="版本工作稿">
            {p.drafts.map((d) => (
              <Link key={d.id} className="line" to="/editions/$draftId" params={{ draftId: d.id }}>
                <b>{d.label}</b>
                {e.id === d.id ? '当前工作稿' : '工作稿'}
                <ChevronRight size={15} />
              </Link>
            ))}
          </Panel>
        )}
        <Panel title="发布记录">
          {!p.releases.length && <p>尚无发布版本。</p>}
          {p.releases.map((r) => (
            <Link
              className="line"
              key={r.id}
              to="/products/$productId/releases/$releaseId"
              params={{ productId: p.id, releaseId: r.id }}
            >
              <b>{r.label}</b>
              {r.state === 'current' ? '当前发布' : '历史发布'}
              <ChevronRight size={15} />
            </Link>
          ))}
        </Panel>
      </div>
    )
  const rows: { tab: Tab; name: string; description: string; icon: typeof Box }[] = [
    {
      tab: '能力与资产',
      name: '能力与标准',
      description: e.capabilities.length + ' 项能力，逐项查看资产和验收依据',
      icon: Box,
    },
    {
      tab: '产品资产',
      name: '产品资产',
      description:
        e.pins.length +
        ' 份去重资产' +
        (view.publicAssets
          ? '，其中产品公共 ' +
            e.pins.filter((x) => view.publicAssets?.includes(x.assetId) || !x.uses.length).length +
            ' 份'
          : ''),
      icon: Layers,
    },
    { tab: '代码与仓库', name: '代码与仓库', description: e.code.length + ' 项固定提交', icon: CodeXml },
    {
      tab: '项目实例',
      name: '项目实例',
      description: (projects?.length ?? '待核') + ' 个关联项目',
      icon: Folder,
    },
  ]
  return (
    <div className="stack">
      <div className="line">
        <h2>标准产品套餐 {e.version}</h2>
        {!draft && (
          <a
            download={'manifest-' + e.version + '.json'}
            className="link"
            href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(e, null, 2))}
          >
            <Download size={15} />
            导出清单
          </a>
        )}
      </div>
      {draft && <ReleaseCheck view={draft} go={go} editInfo={view.editInfo} />}
      <div className="panel manifest">
        <div className="line">
          <span>当前状态</span>
          {draft
            ? draft.blockers.length
              ? '工作稿'
              : '待发布'
            : p.releases.find((x) => x.id === releaseId)?.state === 'current'
              ? '当前发布'
              : '历史发布'}
        </div>
        <div className="line">
          <span>版本来源</span>
          {e.parentRelease
            ? (summary?.releases.find((r) => r.id === e.parentRelease)?.label ?? '待核')
            : '首版'}
        </div>
        <div className="line">
          <span>清单标识</span>
          <code>{e.manifestRef}</code>
        </div>
        <h3>整版组成</h3>
        <div className="manifest-rows">
          {rows.map((r) => (
            <button key={r.name} className="identity" onClick={() => go(r.tab)}>
              <span className="tile">
                <r.icon />
              </span>
              <div>
                <b>{r.name}</b>
                <small>{r.description}</small>
              </div>
              <ChevronRight className="ml-auto" size={16} />
            </button>
          ))}
        </div>
      </div>
      {draft && (
        <>
          <CapabilityChecks view={draft} dir={dir} />
        </>
      )}
      <button className="standards-jump" onClick={() => go('产品标准')}>
        <BookOpen size={17} />
        六项公共标准 <ChevronRight size={15} />
      </button>
    </div>
  )
}
