import { SourceDetails } from './SourceDetails'
import { labelOf } from './Versions'
import { useQuery } from '@tanstack/react-query'
import { WorkSplit } from '@/components/ui/workspace'
import { Download, ArrowRight } from 'lucide-react'
import { request } from '@/shared/api'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import {
  Blocks,
  BookOpen,
  Braces,
  ClipboardCheck,
  Database,
  FileText,
  FolderGit2,
  History,
  Layers3,
  Network,
  Pencil,
  Plus,
  Search as Find,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useWork } from '@/work/Session'
import { useRead } from '@/shared/api'
import { PageHeader, Search, State } from '@/shared/ui'
import { Feedback } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { useView, useViewKey } from '@/shared/HistoryView'
import { kinds, type Directory } from '@/product/model'
import { useNavigation } from '@/shared/navigation'
import { categories, types } from '../typed'
import {
  date,
  download,
  bytes,
  explain,
  getSource,
  useSourceAccess,
  size,
  typeName,
  useLibrary,
  type Catalog,
  type Original,
} from './service'
import './library.css'

export const icons = [
  BookOpen,
  Database,
  Braces,
  Network,
  Sparkles,
  Blocks,
  ClipboardCheck,
  FolderGit2,
  Wrench,
]
export function Groups({
  value,
  onChange,
  all = false,
  counts,
}: {
  value: string
  onChange: (id: string) => void
  all?: boolean
  counts?: number[]
}) {
  return (
    <div role="group" className="lib-groups" aria-label="资产分类">
      {all && (
        <button type="button" aria-pressed={!value} onClick={() => onChange('')}>
          <Layers3 size={17} />
          <span>全部分类</span>
          {counts && <small>{counts.reduce((a, b) => a + b, 0)}</small>}
        </button>
      )}
      {categories.map((c, i) => {
        const Icon = icons[i]!
        return (
          <button type="button" key={c.id} aria-pressed={value === c.id} onClick={() => onChange(c.id)}>
            <Icon size={17} />
            <span>{c.name}</span>
            {counts && <small>{counts[i]}</small>}
          </button>
        )
      })}
    </div>
  )
}

export function Sources({ onUse, disabled }: { onUse?: (item: Original) => void; disabled?: boolean }) {
  const { data, error, refetch } = useLibrary<{ items: Original[] }>('/sources')
  const key = useViewKey()
  const path = useLocation({ select: (l) => l.pathname })
  const [filters, change] = useView(onUse ? 'choose-source' : 'source-list', { q: '', paging: firstPage })
  const [resume, remember] = useView('source-focus', '')
  const [busy, mark] = useState('')
  const [failure, fail] = useState('')
  const access = useSourceAccess()
  useEffect(() => {
    if (!onUse && resume && data) document.getElementById('source-' + resume)?.focus({ preventScroll: true })
  }, [data, onUse])
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  const { rows, info } = paginate(
    data.items.filter((x) =>
      (x.path + ' ' + x.origin + ' ' + (x.uploader ?? ''))
        .toLowerCase()
        .includes(filters.q.trim().toLowerCase()),
    ),
    filters.paging,
  )
  return (
    <section className="lib-source-list">
      <div className="filters lib-search">
        <Search
          icon
          value={filters.q}
          onChange={(q) => {
            change({ q, paging: firstPage })
          }}
          label="搜索原始资料"
          placeholder="搜索文件名、来源或上传人"
        />
        <span className="lib-note">{info.total} 份原件</span>
      </div>
      {failure && <Feedback>{failure}</Feedback>}
      {rows.length === 0 ? (
        <State>{filters.q ? '没有匹配的原件' : '上传的文件会保留在这里，导入失败后可以重新选择。'}</State>
      ) : (
        <div className="panel lib-table">
          <div className="work-scroll-area">
            <table aria-label="原始资料">
              <thead>
                <tr>
                  <th>文件名</th>
                  <th>来源</th>
                  <th>上传人</th>
                  <th>上传时间</th>
                  <th>大小</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <div className="lib-name">
                        <FileText size={17} />
                        <SourceDetails source={x} />
                      </div>
                    </td>
                    <td>{x.origin}</td>
                    <td>{x.uploader || '未记录'}</td>
                    <td>{date(x.received)}</td>
                    <td>{size(x.size)}</td>
                    <td>
                      <div className="actions" data-fn>
                        <Button
                          size="compact"
                          variant="subtle"
                          type="button"
                          aria-label={'下载原件 ' + x.path}
                          disabled={!!busy || disabled}
                          loading={busy === x.id}
                          onClick={async () => {
                            const signal = access.current?.signal
                            if (!signal) return
                            mark(x.id)
                            fail('')
                            try {
                              const raw = await getSource(x.id, signal)
                              if (!signal.aborted) download(raw.path, bytes(raw.content))
                            } catch (e) {
                              if (!signal.aborted) fail(explain(e))
                            } finally {
                              mark('')
                            }
                          }}
                        >
                          <Download />
                        </Button>
                        {onUse ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={disabled}
                            size="compact"
                            onClick={() => onUse(x)}
                          >
                            使用原件
                          </Button>
                        ) : (
                          <Button asChild size="compact" variant="outline">
                            <Link
                              id={'source-' + x.id}
                              onClick={() => remember(x.id)}
                              to="/assets/new"
                              state={{
                                libraryKey: key,
                                libraryPath: path === '/assets/products' ? path : '/assets',
                                librarySource: x.id,
                              }}
                            >
                              用于新资产
                              <ArrowRight />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            info={info}
            change={(paging) => {
              change({ ...filters, paging })
            }}
          />
        </div>
      )}
    </section>
  )
}

const oldGroup = {
  knowledge: '01',
  model: '02',
  spec: '03',
  rule: '05',
  skill: '05',
  agent: '05',
  tool: '06',
  test: '07',
}
export function Library({
  registration,
  activeProduct,
  setProduct,
  receipt,
}: {
  receipt?: { product: string; name: string }
  registration: ReactNode
  activeProduct: string
  setProduct: (v: string) => void
}) {
  const { a, s } = useWork()
  const libraryPath: '/assets' | '/assets/products' = useLocation({
    select: (l) => (l.pathname === '/assets/products' ? '/assets/products' : '/assets'),
  })
  const [productScope, setProductScope] = useView('library-listing', '')
  const [top, setTop] = useView('library-top', 0)
  const scroll = useRef<HTMLDivElement>(null)
  const [sources, showSources] = useView('library-sources', false)
  const product = activeProduct
  const nav = useNavigation()
  const key = useViewKey()
  const [category, filter] = useView('library-group', '')
  const [scope, show] = useView('library-list', libraryPath === '/assets/products' ? 'product' : 'all')
  const [q, search] = useView('library-search', '')
  const [kind, select] = useView('library-type', '')
  const [focus, remember] = useView('library-row', '')
  const [paging, page] = useView('library-page', firstPage)
  const list = useLibrary<Catalog>('')
  const prior = useRead<Directory>('directory')
  const restored = useRef(false)
  const text = q.toLowerCase().trim()
  const byProduct = scope === 'product'
  const fulltext = byProduct && !!text
  const found = useQuery({
    queryKey: ['workspace', 'assets/search', q.trim(), product],
    enabled: fulltext,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      request<{ items: Directory['assets']; unavailable: boolean }>('assets/search', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
        body: JSON.stringify({ term: q.trim(), scopeRef: product || 'workspace' }),
      }),
  })
  const legacy = fulltext
    ? found.error || found.isFetching
      ? []
      : (found.data?.items ?? [])
    : prior.error
      ? []
      : (prior.data?.assets ?? [])
  useEffect(() => {
    if (!receipt) return
    search('')
    filter('')
    select('')
    show('product')
    setProductScope('')
    page(firstPage)
    remember('')
    if (scroll.current) scroll.current.scrollTop = 0
    window.scrollTo({ top: 0 })
  }, [receipt])
  const items = [
    ...(list.error ? [] : (list.data?.items ?? [])).map((x) => ({
      ...x,
      legacy: false,
      editable: true,
      origin: '个人',
      versionText: x.version ? labelOf(x) : '草稿',
      group: x.type.slice(0, 2),
      category: typeName(x.type),
      product: '',
      my: true,
    })),
    ...legacy
      .slice()
      .reverse()
      .sort(
        (l, r) =>
          Number(r.productIds?.[0] === receipt?.product && r.name === receipt?.name) -
          Number(l.productIds?.[0] === receipt?.product && l.name === receipt?.name),
      )
      .filter((x) => !byProduct || !productScope || x.shared === (productScope === 'public'))
      .map((x) => ({
        id: x.id,
        name: x.name,
        description: '',
        type: '',
        legacy: true,
        editable: !!x.editable,
        draft: !!x.hasDraft,
        imported: false,
        group: oldGroup[x.category],
        my: x.owner === a.id,
        product: x.productIds?.[0] ?? '',
        origin: nav.data?.products.find((p) => p.id === x.productIds?.[0])?.name ?? '所属产品',
        category: kinds[x.category],
        versionText: labelOf(x),
        version: Number(x.revision),
        saved: '',
      })),
  ]
  const pool = items.filter(
    (x) =>
      (scope === 'all' ||
        (scope === 'mine' && x.my) ||
        (scope === 'drafts' && x.draft) ||
        (scope === 'imports' && x.imported) ||
        (scope === 'product' && x.legacy)) &&
      (!product || x.product === product) &&
      (!text ||
        (fulltext && x.legacy) ||
        [x.name, x.category, x.type, x.description, x.origin].join(' ').toLowerCase().includes(text)),
  )
  const { rows, info } = paginate(
    pool.filter((x) => (!category || x.group === category) && (!kind || kind === x.type)),
    paging,
    7,
  )
  useEffect(() => {
    if (!restored.current && focus && !list.error && !prior.error && list.data && prior.data && !sources) {
      const link = document.getElementById('lib-' + focus)
      if (link) {
        restored.current = true
        if (scroll.current) scroll.current.scrollTop = top
        link.focus({ preventScroll: true })
        link.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [focus, list.data, prior.data, sources, top, found.data])

  function move(next = firstPage) {
    page(next)
    setTop(0)
    remember('')
    if (scroll.current) scroll.current.scrollTop = 0
  }
  function group(id: string) {
    filter(id)
    select('')
    move()
  }
  function reset() {
    group('')
    show('all')
    setProduct('')
    setProductScope('')
    search('')
  }
  const location = { libraryKey: key, libraryPath }
  const title = categories.find((x) => x.id === category)?.name ?? '全部分类'
  const products = nav.data?.products.filter((p) => p.assetsEnabled) ?? []
  const returned = (id: string) => {
    remember(id)
    setTop(scroll.current?.scrollTop ?? 0)
  }
  return (
    <div className="library lib-directory">
      <PageHeader title="资产中心">
        {!sources && byProduct && products.length > 0 && registration}
        <Button asChild>
          <Link to="/assets/new" state={{ ...location, libraryType: kind || category }}>
            <Plus />
            新建资产
          </Link>
        </Button>
      </PageHeader>
      <div className="tabs">
        <button aria-pressed={!sources} onClick={() => showSources(false)}>
          资产目录
        </button>
        <button aria-pressed={sources} onClick={() => showSources(true)}>
          原始资料
        </button>
      </div>
      {sources ? (
        <Sources />
      ) : (
        <>
          <div className="filters lib-search">
            <Search
              icon
              value={q}
              label={byProduct ? '搜索原件' : '搜索资产'}
              placeholder={byProduct ? '搜索名称、类别或产品原文' : '搜索资产名称、类型或说明'}
              onChange={(v) => {
                search(v)
                move()
              }}
            />
            <Select
              aria-label="资产范围"
              value={scope}
              onValueChange={(v) => {
                show(v)
                setProduct('')
                setProductScope('')
                group('')
              }}
            >
              <option value="all">全部资产</option>
              <option value="mine">我的资产</option>
              <option value="drafts">有草稿</option>
              <option value="imports">有原始资料</option>
              {products.length > 0 && <option value="product">产品原件</option>}
            </Select>
            {byProduct ? (
              <>
                <Select
                  searchable
                  aria-label="按产品筛选"
                  value={product}
                  onValueChange={(v) => {
                    setProduct(v)
                    move()
                  }}
                >
                  <option value="">全部产品</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="登记范围"
                  value={productScope}
                  onValueChange={(v) => {
                    setProductScope(v)
                    move()
                  }}
                >
                  <option value="">全部范围</option>
                  <option value="public">公共登记</option>
                  <option value="private">仅产品内</option>
                </Select>
              </>
            ) : (
              <Select
                searchable
                aria-label="筛选二级类型"
                value={kind}
                onValueChange={(v) => {
                  select(v)
                  move()
                }}
              >
                <option value="">全部类型</option>
                {categories
                  .filter((group) => !category || category === group.id)
                  .map((group) => (
                    <optgroup key={group.id} label={group.id + '  ' + group.name}>
                      {types
                        .filter((item) => item.category === group.id)
                        .map((item) => (
                          <option key={item.id} value={item.id} data-detail={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
              </Select>
            )}
            {(category || kind || scope !== 'all' || product || productScope) && (
              <button className="link" onClick={reset}>
                清除筛选
              </button>
            )}
          </div>
          {(fulltext ? found.data?.unavailable : prior.data?.unavailable) && (
            <Feedback
              tone="warning"
              actions={
                <button className="link" onClick={() => void (fulltext ? found.refetch() : prior.refetch())}>
                  重新核对
                </button>
              }
            >
              部分原件无法核实，已暂停展示。请检查存储后重试。
            </Feedback>
          )}
          <WorkSplit
            className="lib-results"
            rail={
              <Groups
                value={category}
                onChange={group}
                all
                counts={categories.map((c) => pool.filter((x) => x.group === c.id).length)}
              />
            }
          >
            <div className="lib-caption">
              <h2>
                {category ? title : '资产清单'}
                <span className="count">{info.total} 份</span>
              </h2>
              {byProduct && <small>原件由所属产品管理</small>}
            </div>
            {prior.error && <State error={prior.error} retry={() => void prior.refetch()} />}
            {fulltext && found.error ? (
              <State error={found.error} retry={() => void found.refetch()} />
            ) : list.error ||
              !list.data ||
              (!prior.data && !prior.error) ||
              (fulltext && found.isFetching) ? (
              <State error={list.error} retry={() => void list.refetch()} />
            ) : !rows.length ? (
              <div className="lib-empty">
                <Find />
                <h2>没有匹配的资产</h2>
              </div>
            ) : (
              <>
                <div className="work-scroll-area trace-list lib-grid" ref={scroll}>
                  <table aria-label="资产清单">
                    <thead>
                      <tr className="lib-head">
                        <th>资产名称</th>
                        <th>类型</th>
                        <th>归属</th>
                        <th>版本</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((x) => {
                        const Icon = icons[Number(x.group) - 1] ?? FileText
                        const open = {
                          id: 'lib-' + x.id,
                          onClick: () => returned(x.id),
                          state: location,
                          className: 'lib-title-link',
                        }
                        return (
                          <tr className="lib-row" key={x.id}>
                            <td>
                              <div className="lib-name">
                                <Icon size={17} />
                                <div>
                                  {x.legacy ? (
                                    <Link
                                      {...open}
                                      to="/assets/$assetId/$revision"
                                      params={{ assetId: x.id, revision: String(x.version) }}
                                    >
                                      {x.name}
                                    </Link>
                                  ) : (
                                    <Link {...open} to="/assets/view/$item" params={{ item: x.id }}>
                                      {x.name}
                                    </Link>
                                  )}
                                  {x.saved && <small>{date(x.saved)}</small>}
                                </div>
                              </div>
                            </td>
                            <td>{x.category}</td>
                            <td>{x.legacy ? x.origin : <span className="lib-personal">个人</span>}</td>
                            <td>
                              <span className="lib-version">{x.versionText}</span>
                              {x.draft && !!x.version && <small className="lib-draft">有草稿</small>}
                            </td>
                            <td>
                              <div className="actions" data-fn>
                                {x.legacy ? (
                                  x.editable && (
                                    <Link
                                      to="/assets/$assetId/$revision"
                                      params={{ assetId: x.id, revision: String(x.version) }}
                                      state={{ ...location, libraryDirect: true, assetRead: false }}
                                      onClick={() => returned(x.id)}
                                      className="action-icon"
                                      aria-label={'编辑' + x.name}
                                    >
                                      <Pencil />
                                    </Link>
                                  )
                                ) : (
                                  <Link
                                    to="/assets/edit/$item"
                                    params={{ item: x.id }}
                                    state={{ ...location, libraryDirect: true }}
                                    onClick={() => returned(x.id)}
                                    className="action-icon"
                                    aria-label={'编辑' + x.name}
                                  >
                                    <Pencil />
                                  </Link>
                                )}
                                {x.legacy ? (
                                  <Link
                                    to="/assets/$assetId/$revision/history"
                                    params={{ assetId: x.id, revision: String(x.version) }}
                                    state={{ ...location, libraryDirect: true }}
                                    onClick={() => returned(x.id)}
                                    className="action-icon"
                                    aria-label={x.name + '版本历史'}
                                  >
                                    <History />
                                  </Link>
                                ) : (
                                  <Link
                                    to="/assets/history/$item"
                                    params={{ item: x.id }}
                                    state={{ ...location, libraryDirect: true }}
                                    onClick={() => returned(x.id)}
                                    className="action-icon"
                                    aria-label={x.name + '版本历史'}
                                  >
                                    <History />
                                  </Link>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination info={info} change={move} />
              </>
            )}
          </WorkSplit>
        </>
      )}
    </div>
  )
}
