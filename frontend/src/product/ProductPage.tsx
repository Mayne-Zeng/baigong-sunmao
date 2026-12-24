import { Select } from '@/components/ui/select'
import { useWork } from '@/work/Session'
import { useView, useVersions } from '@/shared/HistoryView'
import { ProductActions } from './Actions'
import { lazy, Suspense } from 'react'
import { useTools } from '@/shared/Workspace'
const QuestionPanel = lazy(() => import('./QuestionPanel'))
import { ProductIcon } from '@/shared/Workspace'
import { modeNames, useNavigation } from '@/shared/navigation'
import { ProductEditor } from '@/work/Forms'
import { useState, useEffect } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useManifest } from './useManifest'
import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import { type Directory, type Product } from './model'
import { Overview, tabs, type Tab } from './Overview'

function CopyLink() {
  const [status, set] = useState('')
  return (
    <>
      <Button
        variant="outline"
        className="copy-address"
        aria-label="复制固定地址"
        title="复制固定地址"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(location.href)
            set('已复制')
            window.setTimeout(() => set(''), 2000)
          } catch {
            set('复制失败，请复制地址栏链接')
          }
        }}
      >
        <Link2 />
      </Button>
      {status && (
        <span className="copy-status" role="status">
          {status}
        </span>
      )}
    </>
  )
}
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
    <>
      <Select className="pill" aria-label="选择版本" value={id} onValueChange={(next) => choose(next)}>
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
                {d.label} · 草稿
              </option>
            ))}
          </optgroup>
        )}
      </Select>
    </>
  )
}
export function ProductPage({ productId, releaseId }: { productId: string; releaseId?: string }) {
  const { asking } = useTools()
  const { remember } = useVersions()
  const product = useRead<Product>('products/' + productId)
  const dir = useRead<Directory>('directory')
  const { suspended } = useWork()
  const [tab, go] = useView<Tab>('tab', '产品首页')
  const [table, setTable] = useView<import('./views').Props['table']>('asset-table', {
    page: 0,
    all: false,
    matrix: false,
  })
  const nav = useNavigation()
  const summary = nav.data?.products.find((x) => x.id === productId)
  const [scope, setScope] = useView('scope', '')
  const [filter, setFilter] = useView('filter', '')
  const [kind, setKind] = useView('kind', '')
  const [cap, selectCap] = useView('cap', '')
  const p = product.data
  const selected = !!p && p.id === productId && p.releases.some((r) => r.id === releaseId)
  const edition = useManifest(selected ? p : undefined, releaseId)
  useEffect(() => {
    if (releaseId && selected && edition.data && !edition.error && !dir.error && !product.error && !suspended)
      remember(productId, releaseId)
  }, [releaseId, productId, selected, edition.data, edition.error, dir.error, product.error, suspended, remember])
  if (
    product.isError ||
    dir.isError ||
    (p?.id !== productId && p) ||
    (releaseId && p && !selected) ||
    edition.isError
  )
    return (
      <>
        <h1>无法打开版本</h1>
        <dl>
          <dt>产品标识</dt>
          <dd>{productId}</dd>
          <dt>发布标识</dt>
          <dd>{releaseId ?? '—'}</dd>
        </dl>
        <State
          error={
            product.error ?? dir.error ?? edition.error ?? new Error('无法访问指定内容，请核对地址或访问权限。')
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
  return (
    <>
      <div className={'product-head ' + (tab === '产品首页' ? '' : 'short')}>
        <ProductIcon index={summary ? nav.data?.products.indexOf(summary) : 0} />
        <div className="headline">
          <div className="actions">
            <h1>
              <Link title="维护产品" to="/products/$productId" params={{ productId }}>
                {p.name}
              </Link>
            </h1>
            <span className="chip">{modeNames[p.mode]}</span>
            {releaseId && <Versions p={p} id={releaseId} />}
          </div>
          {tab === '产品首页' && <p>{dir.data.summaries.find((x) => x.id === p.id)?.scope}</p>}
          <div className="facts">
            {summary?.department && <span>归属部门　{summary.department}</span>}
            <span>{summary?.owner ?? p.ownerRef ?? '负责人待核'}</span>
            {summary?.team && <span>维护团队　{summary.team}</span>}
          </div>
        </div>
        <div className="actions product-actions">
          {!suspended && releaseId && edition.data && (
            <>
              <ProductActions key={releaseId} p={p} releaseId={releaseId} edition={edition.data} />
              <CopyLink key={'copy' + releaseId} />
            </>
          )}
        </div>
      </div>
      {asking && edition.data && (
        <Suspense fallback={null}>
          <QuestionPanel
            key={releaseId}
            p={p}
            e={edition.data}
            dir={dir.data}
            choose={(id) => {
              selectCap(id)
              go('能力与资产')
            }}
          />
        </Suspense>
      )}
      {!releaseId ? (
        <div className="stack">
          {p.releases.length ? (
            p.releases.map((r) => (
              <Link
                className="pick"
                key={r.id}
                to="/products/$productId/releases/$releaseId"
                params={{ productId, releaseId: r.id }}
              >
                {r.label}　{r.state === 'current' ? '当前发布' : '历史发布'} →
              </Link>
            ))
          ) : (
            <State>暂无发布版本</State>
          )}
          <ProductEditor p={p} dir={dir.data} />
        </div>
      ) : (
        <>
          <div className="tabs product-tabs">
            {tabs.map((t) => (
              <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
                {t}
                {t === '项目实例' &&
                  edition.data &&
                  nav.data &&
                  ' ' +
                    nav.data.projects.filter((proj) =>
                      proj.bindings.some((b) => b.productId === p.id && b.releaseId === releaseId),
                    ).length}
              </button>
            ))}
          </div>
          {edition.data ? (
            <Overview
              publicAssets={
                nav.error ? undefined : summary?.releases.find((r) => r.id === releaseId)?.publicAssets
              }
              product={p}
              edition={edition.data}
              dir={dir.data}
              {...{ tab, go, filter, setFilter, cap, selectCap, kind, setKind, scope, setScope, table, setTable }}
            />
          ) : (
            <State>正在核对版本清单…</State>
          )}
        </>
      )}
    </>
  )
}
