import { Participants } from './Participants'
import { productDirectory } from './productDirectory'
import { Select } from '@/components/ui/select'
import { useWork } from '@/work/Session'
import { useView, useVersions } from '@/shared/HistoryView'
import { DraftPicker } from './DraftPicker'
import type { Focus } from './views'
import type { Kind } from './model'
import { useLocation } from '@tanstack/react-router'
import './editing.css'
import { ProductActions } from './Actions'
import { EditProduct } from './ProductInfo'
import { canOwnProduct } from '@/work/types'
import { lazy, Suspense } from 'react'
import { useTools } from '@/shared/Workspace'
const QuestionPanel = lazy(() => import('./QuestionPanel'))
import { ProductIcon } from '@/shared/Workspace'
import { destination, modeNames, useNavigation } from '@/shared/navigation'
import { FirstEdition, ProductManagement } from '@/work/Forms'
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useManifest } from './useManifest'
import { ClipboardCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import { draftSnapshot } from './changes'
import { type Directory, type Product } from './model'
import { Overview, tabs, type Tab } from './Overview'
import type { Props } from './views'
import { DelegatedIssues } from './Draft'
import { EditionPanels } from './DraftEdits'
import type { PackageView } from '@/studio/model'

function Versions({ p, id }: { p: Product; id: string }) {
  const nav = useNavigate()
  function choose(next: string) {
    if (next.startsWith('draft:')) {
      void nav({ to: '/editions/$draftId', params: { draftId: next.slice(6) } })
    } else {
      void nav({
        to: '/products/$productId/releases/$releaseId',
        params: { productId: p.id, releaseId: next },
      })
    }
  }
  return (
    <Select
      tip="切换发布版本或工作稿"
      className="pill"
      aria-label="选择版本"
      value={id}
      onValueChange={(next) => choose(next)}
    >
      <optgroup label="已发布">
        {p.releases.map((r) => (
          <option key={r.id} value={r.id} data-detail={r.state === 'current' ? '当前发布' : '历史发布'}>
            {r.label}
          </option>
        ))}
      </optgroup>
      {!!p.drafts.length && (
        <optgroup label="工作稿">
          {p.drafts.map((d) => (
            <option key={d.id} value={'draft:' + d.id}>
              {d.label} · 工作稿
            </option>
          ))}
        </optgroup>
      )}
    </Select>
  )
}
// A working draft is the same product page in draft state: same header, version picker and tabs.
export function DraftPage({ id }: { id: string }) {
  const query = useRead<PackageView>('packages/' + id)
  const nav = useNavigate()
  const view = query.data
  const published = view?.published
  useEffect(() => {
    // Once published, the fixed release replaces the draft as the canonical address.
    if (published)
      void nav({
        to: '/products/$productId/releases/$releaseId',
        params: { productId: view.edition.productId, releaseId: published },
        replace: true,
      })
  }, [published, nav, view])
  if (query.isError || !view || view.edition.id !== id)
    return <State error={query.error} retry={() => void query.refetch()} />
  if (published) return <State>已发布，正在打开固定清单…</State>
  // Issue recipients and sample-path helpers see only what was referred to them; the product stays hidden.
  if (view.delegatedIssues) return <DelegatedIssues view={view} />
  return <ProductPage key={id} productId={view.edition.productId} draft={view} />
}
// Keep a legacy product URL usable without creating an edition just by visiting.
function OpenCurrent({ product }: { product: import('@/shared/navigation').ProductSummary }) {
  const navigate = useNavigate()
  const started = useRef(false)
  useEffect(() => {
    const target = destination(product)
    if (started.current || target.to === '/products/$productId') return
    started.current = true
    void navigate({ ...target, replace: true })
  }, [navigate, product])
  return <State>正在打开产品详情…</State>
}
export function ProductPage({
  productId,
  releaseId,
  draft,
}: {
  productId: string
  releaseId?: string
  draft?: PackageView
}) {
  const { asking } = useTools()
  const { remember } = useVersions()
  const product = useRead<Product>('products/' + productId)
  const { suspended, a, s } = useWork()
  const dir = useRead<Directory>(s.identity ? 'definitions' : 'directory')
  const target = useLocation({ select: (l) => l.state.memoTarget })
  const linkedCap = target?.product === productId && target.edition === (draft?.edition.id ?? releaseId)
    ? target.cap : ''
  const [tab, setTab] = useView<Tab>('tab', linkedCap ? '能力与资产' : '产品首页')
  const next = useLocation({
    select: (l) => l.state.draftFocus,
  })
  const consumeFocus = useNavigate()
  const [consumed, consume] = useView('draft-focus-consumed', false)
  const [focus, requestEdit] = useState<Focus>()
  const [category, selectCategory] = useView<Kind>('feature-category', 'knowledge')
  const [impactAsset, trace] = useView('trace-asset', '')
  const editButton = useRef<HTMLButtonElement>(null)
  const navBar = useRef<HTMLDivElement>(null)
  function go(t: Tab) {
    setTab(t)
    if ((navBar.current?.getBoundingClientRect().top ?? 0) < 60) window.scrollTo({ top: 0 })
  }
  const nav = useNavigation()
  const summary = nav.data?.products.find((x) => x.id === productId)
  const [scope, setScope] = useView('scope', '')
  const [filter, setFilter] = useView('filter', '')
  const [kind, setKind] = useView('kind', '')
  const [cap, selectCap] = useView('cap', linkedCap)
  useEffect(() => {
    if (!next || consumed || !draft || next.id !== draft.edition.id || next.product !== productId) return
    consume(true)
    // A carried intent is single-use, including after a full reload of the draft address.
    void consumeFocus({
      to: '/editions/$draftId',
      params: { draftId: draft.edition.id },
      replace: true,
      resetScroll: false,
      state: (prior) => ({ ...prior, draftFocus: undefined }),
    })
    setTab('能力与资产')
    if (next.focus.cap) selectCap(next.focus.cap)
    selectCategory(next.focus.category)
    requestEdit(next.focus)
  }, [next, consumed, draft, productId])
  const p = product.data
  const selected = !draft && !!p && p.id === productId && p.releases.some((r) => r.id === releaseId)
  const edition = useManifest(selected ? p : undefined, releaseId)
  useEffect(() => {
    if (releaseId && selected && edition.data && !edition.error && !dir.error && !product.error && !suspended)
      remember(productId, releaseId)
  }, [
    releaseId,
    productId,
    selected,
    edition.data,
    edition.error,
    dir.error,
    product.error,
    suspended,
    remember,
  ])
  if (
    product.isError ||
    dir.isError ||
    (p?.id !== productId && p) ||
    (releaseId && p && !selected) ||
    edition.isError ||
    (!!draft && draft.edition.productId !== productId)
  )
    return (
      <>
        <h1>无法打开版本</h1>
        <dl>
          <dt>产品标识</dt>
          <dd>{productId}</dd>
          <dt>发布标识</dt>
          <dd>{releaseId ?? (draft ? draft.edition.version + ' 工作稿' : '—')}</dd>
        </dl>
        <State
          error={
            product.error ??
            dir.error ??
            edition.error ??
            new Error('无法访问指定内容，请核对地址或访问权限。')
          }
          retry={() => {
            if (product.isError || !selected) void product.refetch()
            if (dir.isError) void dir.refetch()
            if (edition.isError) void edition.refetch()
          }}
        />
      </>
    )
  if (!p || !dir.data) return <State />
  const current = draft ? draftSnapshot(draft) : edition.data
  const redirect =
    !draft &&
    !releaseId &&
    p?.id === productId &&
    (p.releases.some((r) => r.state === 'current') || !!p.drafts.length)
  const historical = !!releaseId && p.releases.find((r) => r.id === releaseId)?.state !== 'current'
  const release = nav.error ? undefined : summary?.releases.find((r) => r.id === releaseId)
  const info = historical || (p.capabilityOnly && releaseId) ? release?.info : nav.error ? undefined : summary
  const snapshot = historical || (p.capabilityOnly && !!releaseId)
  const identity = snapshot ? { ...p, name: info?.name ?? '历史发布', mode: info?.mode ?? p.mode } : p
  const owner = p.canEdit ?? (p.ownerRef === a.id && canOwnProduct(a, s.presetEnabled))
  const stale = !!nav.error || !summary || summary.seq !== p.seq
  const reload = () => {
    void nav.refetch()
    void product.refetch()
  }
  const view: Props | null = current
    ? {
        draft,
        // SessionGate already hides and locks the entire workspace while reconnecting.
        canEdit: owner && !historical && (!draft || p.capabilityOnly || draft.owner === a.id),
        editInfo: () => editButton.current?.click(),
        publicAssets: draft ? draft.publicAssets : release?.publicAssets,
        focus,
        requestEdit,
        category,
        selectCategory,
        impactAsset,
        trace,
        product: identity,
        edition: current,
        dir: productDirectory(
          current.definitions ? { ...dir.data, definitions: current.definitions } : dir.data,
          current,
          nav.error ? undefined : summary,
          nav.error || !summary ? undefined : nav.data?.contributions,
        ),
        tab,
        go,
        filter,
        setFilter,
        cap,
        linkedCap,
        selectCap,
        kind,
        setKind,
        scope,
        setScope,
      }
    : null
  if (redirect) {
    if (nav.isError) return <State error={nav.error} retry={reload} />
    if (!summary) return <State />
    return <OpenCurrent product={summary} />
  }
  return (
    <>
      {view && view.canEdit && !draft && focus && (
        <DraftPicker view={view} focus={focus} close={() => requestEdit(undefined)} />
      )}
      <div>
        <div className={'product-head ' + (tab === '产品首页' ? '' : 'short')}>
          <ProductIcon index={summary ? nav.data?.products.indexOf(summary) : 0} />
          <div className="headline">
            <div className="actions">
              <h1>
                {releaseId || draft ? (
                  <button
                    type="button"
                    className="product-title"
                    data-fn-tip="返回本版首页"
                    onClick={() => go('产品首页')}
                  >
                    {identity.name}
                  </button>
                ) : (
                  p.name
                )}
              </h1>
              {(!historical || info) && <span className="chip">{modeNames[identity.mode]}</span>}
              {(releaseId || draft) && (
                <Versions p={p} id={draft ? 'draft:' + draft.edition.id : releaseId!} />
              )}
              {historical && <small>历史发布 · 只读</small>}
            </div>
            {tab === '产品首页' && info?.scope && <p className="product-info-scope">{info.scope}</p>}
            <div className="facts">
              {info && <span>{p.capabilityOnly && snapshot ? '发布时负责人' : '产品负责人'}　{info.owner || '待核实'}</span>}
              {p.capabilityOnly && snapshot && summary && <span>现任负责人　{summary.owner}</span>}
              {info?.department && <span>归属部门　{info.department}</span>}
              {info?.team && <span>维护团队　{info.team}</span>}
              {info?.lead && <span>产品牵头人　{info.lead}</span>}
            </div>
          </div>
          <div className="actions product-actions" data-fn>
            {owner && !historical && (
              <div className="actions product-info-tools">
                {summary && (p.canEdit ?? (summary.ownerRef === a.id)) && (
                  <EditProduct
                    trigger={editButton}
                    key={p.id}
                    p={p}
                    info={summary}
                    stale={stale}
                    retry={reload}
                  />
                )}
                {!p.capabilityOnly && <ProductManagement p={p} />}
              </div>
            )}
            {p.capabilityOnly && !historical && <Participants product={p} />}
            {!suspended && current && draft ? (
              owner && !p.capabilityOnly && (
                <Button variant="outline" data-fn-tip="核对发布前的待处理项" onClick={() => go('整版清单')}>
                  <ClipboardCheck size={16} />
                  发布检查{draft.blockers.length ? ' ' + draft.blockers.length : ''}
                </Button>
              )
            ) : !suspended && releaseId && current ? (
              <ProductActions key={releaseId} p={identity} releaseId={releaseId} edition={current} />
            ) : null}
          </div>
        </div>
        {!nav.isFetching && !product.isFetching && (stale || !info) && (
          <State error={nav.error} retry={reload}>
            暂时无法核对产品基本信息。
          </State>
        )}
        {asking && current && (
          <Suspense fallback={null}>
            <QuestionPanel
              key={current.id}
              p={identity}
              e={current}
              dir={dir.data}
              choose={(id) => {
                selectCap(id)
                go('能力与资产')
              }}
            />
          </Suspense>
        )}
        {!releaseId && !draft ? (
          owner ? (
            <FirstEdition p={p} />
          ) : (
            <State>未发布 · 尚无可查看的版本。</State>
          )
        ) : (
          <>
            {owner && draft && tab === '产品首页' && !current?.capabilities.length && (
              <div className="daily-start">
                <div>
                  <b>从产品能力开始整理</b>
                  <p>{p.capabilityOnly ? '先写一句业务说明，稍后可补充分组、名称和适用范围。' : '导入功能清单、从资产提炼，或手动定义能力。保存到当前草稿，发布前核对整版清单。'}</p>
                </div>
                <Button onClick={() => go('能力与资产')}>整理产品能力</Button>
              </div>
            )}
            <div className="tabs product-tabs" ref={navBar}>
              {tabs.filter((t) => !p.capabilityOnly || t === '产品首页' || t === '能力与资产' || (p.assetsEnabled && t === '产品资产')).map((t) => (
                <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
                  {t}
                  {t === '项目实例' &&
                    nav.data &&
                    ' ' +
                      (draft
                        ? 0
                        : nav.data.projects.filter((proj) =>
                            proj.bindings.some((b) => b.productId === p.id && b.releaseId === releaseId),
                          ).length)}
                </button>
              ))}
            </div>
            {!view ? (
              <State>正在核对版本清单…</State>
            ) : draft ? (
              <EditionPanels
                key={draft.edition.id + ':' + (p.capabilityOnly ? a.id : draft.owner + ':' + a.id)}
                active={tab}
                render={(currentTab) => <Overview {...view} tab={currentTab} />}
              />
            ) : (
              <Overview {...view} />
            )}
          </>
        )}
      </div>
    </>
  )
}
