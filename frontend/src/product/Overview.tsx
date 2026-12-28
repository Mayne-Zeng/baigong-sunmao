import { projectsForRelease } from '@/shared/navigation'
import { CapabilityCatalog } from '@/work/Forms'
import {
  ClauseEditor,
  Materials,
  BundleCapabilities,
  BundleCode,
  ReleaseCheck,
  CapabilityChecks,
} from './Draft'
import { Link, useParams } from '@tanstack/react-router'
import { ArrowRight, Box, ChevronDown, ChevronRight, CodeXml, Download, Folder, Layers } from 'lucide-react'
import { CodeView } from './Code'
import { useRead } from '@/shared/api'
import { Panel, State } from '@/shared/ui'
import { useNavigation } from '@/shared/navigation'
import type { PackageView } from '@/studio/model'
import { Board, RelatedProjects, VersionChanges } from './Board'
import { AssetTable, Capabilities, Impact } from './Explore'
import { type Props, type Tab } from './views'
export { tabs, type Tab } from './views'

function MaterialsPanel({ view }: { view: Props }) {
  const { releaseId } = useParams({ strict: false })
  const q = useRead<PackageView>('packages/' + view.edition.id)
  if (!q.data || q.error) return <State error={q.error} retry={() => void q.refetch()} />
  const record = q.data
  if (
    record.published !== releaseId ||
    record.edition.manifestRef !== view.edition.manifestRef ||
    record.edition.productId !== view.product.id
  )
    return <State>无法核实资料所属版本。</State>
  const r = record.review
  return (
    <>
      {r.initial && (
        <details className="initial-outline">
          <summary>
            首次整理结果 · {r.initial.version} · {r.initial.sources.length} 份资料
          </summary>
          <small>{new Date(r.initial.time).toLocaleString()} · 本机整理快照，后续修改另行保存</small>
          <h3>
            {r.initial.product} · {r.initial.version} 草稿
          </h3>
          <p>原始资料　{r.initial.sources.join('、')}</p>
          <p>候选功能　{r.initial.capabilities.join('、') || '尚未指定，请从资料中核对'}</p>
          {r.initial.sections.map((section, index) => (
            <div key={section.title + index}>
              <b>{section.title}</b>　<small>{section.source}</small>
              <pre>{section.text}</pre>
            </div>
          ))}
          {!!r.initial.gaps.length && <p>首次待核　{r.initial.gaps.join('、')}</p>}
          {r.decision && <p>后续处理　{r.decision}</p>}
        </details>
      )}
      {view.draft && !r.fromCatalogue && <Materials view={view.draft} go={view.go} />}
      {view.draft && !r.fromCatalogue && r.clauses.some((c) => !c.parts) && (
        <div className="panel standard-list">
          {r.clauses.map((c, i) =>
            c.parts ? null : (
              <details key={c.name} className="draft-standard">
                <summary>
                  <b>{c.name}</b>
                  <span>{c.text || '未填写'}</span>
                  <ChevronDown size={15} />
                </summary>
                <div className="standard-body">
                  <p>{c.text}</p>
                  <small>
                    依据　{c.source} · {c.revision}
                  </small>
                  <ClauseEditor view={record} dir={view.dir} index={i} />
                </div>
              </details>
            ),
          )}
        </div>
      )}
      {r.approval && <p>发布确认　{r.approval}</p>}
      {!!r.history.length && (
        <details className="panel history-panel">
          <summary>用途复测记录</summary>
          {r.history.map((h, i) => (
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
  const projects = projectsForRelease(data?.projects, p.id, releaseId)
  if (p.capabilityOnly && tab === '能力与资产') return <Capabilities view={view} />
  if (tab === '产品首页') return <Board view={view} />
  if (tab === '能力与资产')
    return (
      <div className="stack">
        <Capabilities view={view} />
        {draft && canEdit && (
          <>
            <CapabilityCatalog
              p={p}
              sources={draft.review.sources.flatMap((s) => (s.sourceId ? [s.sourceId] : []))}
              edition={e}
            />
            {!!e.capabilities.length && (
              <details className="panel bulk-settings">
                <summary>批量调整引用与运行依赖</summary>
                <BundleCapabilities view={draft} dir={dir} />
              </details>
            )}
          </>
        )}
        <details className="panel source-panel">
          <summary>项目资料与核验记录</summary>
          <MaterialsPanel view={view} />
        </details>
      </div>
    )
  if (tab === '产品资产') return <AssetTable view={view} />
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
            <RelatedProjects projects={projectsForRelease(data?.projects, p.id, e.parentRelease)} />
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
      name: '本版功能清单',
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
        <h2>产品套餐 {e.version}</h2>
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
    </div>
  )
}
