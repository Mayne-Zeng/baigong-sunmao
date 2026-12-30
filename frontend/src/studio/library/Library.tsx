import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  Archive,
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
  size,
  typeName,
  useLibrary,
  type Catalog,
  type Original,
} from './service'
import './library.css'

const icons = [BookOpen, Database, Braces, Network, Sparkles, Blocks, ClipboardCheck, FolderGit2, Wrench]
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
    <nav className="lib-groups" aria-label="资产分类">
      {all && (
        <button type="button" aria-pressed={!value} onClick={() => onChange('')}>
          <Layers3 size={17} />
          全部分类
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
    </nav>
  )
}

export function Sources({ onUse }: { onUse?: (item: Original) => void }) {
  const { data, error, refetch } = useLibrary<{ items: Original[] }>('/sources')
  const [q, search] = useState('')
  const [failure, fail] = useState('')
  const [busy, mark] = useState('')
  const [paging, page] = useState(firstPage)
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  const { rows, info } = paginate(
    data.items.filter((x) => (x.path + ' ' + x.origin).toLowerCase().includes(q.toLowerCase())),
    paging,
  )
  return (
    <div className="lib-source-list">
      <div className="lib-tools">
        <strong>原始资料 · {data.items.length}</strong>
        <Search
          value={q}
          onChange={(s) => {
            search(s)
            page(firstPage)
          }}
          icon
          label="搜索原始资料"
          placeholder="搜索文件名或来源"
        />
      </div>
      <p className="lib-note">每次上传的原件只读保留。导入失败时，可在这里选择原件重新导入。</p>
      {failure && <Feedback>{failure}</Feedback>}
      {rows.map((x) => (
        <div key={x.id} className="lib-source">
          <Archive size={17} />
          <div>
            <strong>{x.path}</strong>
            <small>
              {x.origin} · {date(x.received)} · {size(x.size)}
            </small>
            <details>
              <summary>文件摘要</summary>
              <code>SHA-256　{x.sha}</code>
            </details>
          </div>
          <div className="actions" data-fn>
            <Button
              type="button"
              variant="outline"
              size="compact"
              disabled={!!busy}
              loading={busy === x.id}
              onClick={async () => {
                mark(x.id)
                fail('')
                try {
                  const raw = await getSource(x.id)
                  download(x.path, bytes(raw.content))
                } catch (e) {
                  fail(explain(e))
                } finally {
                  mark('')
                }
              }}
            >
              下载原件
            </Button>
            {onUse ? (
              <Button type="button" size="compact" onClick={() => onUse(x)}>
                使用原件
              </Button>
            ) : (
              <Button asChild size="compact">
                <Link to="/assets/new" state={{ librarySource: x.id }}>
                  用于新资产
                </Link>
              </Button>
            )}
          </div>
        </div>
      ))}
      {rows.length ? (
        <Pagination info={info} change={page} />
      ) : (
        <State>{q ? '没有匹配的原件' : '暂无上传记录'}</State>
      )}
    </div>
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
export function Library() {
  const { a } = useWork()
  const nav = useNavigation()
  const key = useViewKey()
  const [category, filter] = useView('library-group', '')
  const [scope, show] = useView('library-list', 'all')
  const [q, search] = useView('library-search', '')
  const [product, setProduct] = useView('library-product', '')
  const [kind, select] = useView('library-type', '')
  const [focus, remember] = useView('library-row', '')
  const [paging, page] = useView('library-page', firstPage)
  const list = useLibrary<Catalog>('')
  const prior = useRead<Directory>('directory')
  const restored = useRef(false)
  const text = q.toLowerCase().trim()
  const items = [
    ...(list.data?.items ?? []).map((x) => ({
      ...x,
      legacy: false,
      origin: '个人',
      versionText: x.version ? 'V' + x.version : '草稿',
      group: x.type.slice(0, 2),
      category: typeName(x.type),
      product: '',
      my: true,
    })),
    ...(prior.data?.assets ?? []).map((x) => ({
      id: x.id,
      name: x.name,
      description: '',
      type: '',
      legacy: true,
      draft: !!x.hasDraft,
      imported: false,
      group: oldGroup[x.category],
      my: x.owner === a.id,
      product: x.productIds?.[0] ?? '',
      origin: nav.data?.products.find((p) => p.id === x.productIds?.[0])?.name ?? '所属产品',
      category: kinds[x.category],
      versionText: 'V' + x.revision,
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
      (!text || [x.name, x.category, x.type, x.description, x.origin].join(' ').toLowerCase().includes(text)),
  )
  const { rows, info } = paginate(
    pool.filter((x) => (!category || x.group === category) && (!kind || kind === x.type)),
    paging,
    10,
  )
  useEffect(() => {
    if (!restored.current && focus && list.data && prior.data) {
      const link = document.getElementById('lib-' + focus)
      if (link) {
        restored.current = true
        link.focus({ preventScroll: true })
        link.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [focus, list.data, prior.data])
  function group(id: string) {
    filter(id)
    select('')
    page(firstPage)
  }
  function reset() {
    group('')
    show('all')
    search('')
    setProduct('')
  }
  const [sources, showSources] = useView('library-sources', false)
  return (
    <div className="library">
      <PageHeader title="资产中心" subtitle="按类型维护资产，保存可回看的完整版本。">
        {nav.data?.products.some((p) => p.assetsEnabled) && (
          <Link className="link" to="/assets/products">
            产品原件
          </Link>
        )}
        <Button variant="outline" aria-pressed={sources} onClick={() => showSources(!sources)}>
          <Archive />
          {sources ? '返回资产目录' : '原始资料'}
        </Button>
        <Button asChild>
          <Link to="/assets/new" state={{ libraryKey: key, libraryType: kind || category }}>
            <Plus />
            新建资产
          </Link>
        </Button>
      </PageHeader>
      {sources ? (
        <div className="panel lib-box">
          <Sources />
        </div>
      ) : (
        <>
          <div className="lib-layout">
            <Groups
              value={category}
              onChange={group}
              all
              counts={categories.map((c) => pool.filter((x) => x.group === c.id).length)}
            />
            <section className="panel lib-results">
              <div className="lib-tools">
                <Search
                  label="搜索资产"
                  icon
                  value={q}
                  onChange={(value) => {
                    search(value)
                    page(firstPage)
                  }}
                  placeholder="搜索名称、类型或说明"
                />
                <Select
                  aria-label="资产范围"
                  value={scope}
                  onValueChange={(value) => {
                    show(value)
                    select('')
                    setProduct('')
                    page(firstPage)
                  }}
                >
                  <option value="all">全部资产</option>
                  <option value="mine">我的资产</option>
                  <option value="drafts">有草稿</option>
                  <option value="imports">有原始资料</option>
                  <option value="product">产品原件</option>
                </Select>
                {scope === 'product' ? (
                  <Select
                    aria-label="按产品筛选"
                    value={product}
                    onValueChange={(v) => {
                      setProduct(v)
                      page(firstPage)
                    }}
                  >
                    <option value="">全部产品</option>
                    {nav.data?.products
                      .filter((p) => p.assetsEnabled)
                      .map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </Select>
                ) : (
                  <Select
                    aria-label="筛选二级类型"
                    value={kind}
                    onValueChange={(v) => {
                      select(v)
                      page(firstPage)
                    }}
                  >
                    <option value="">全部类型</option>
                    {types
                      .filter((t) => !category || t.category === category)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </Select>
                )}
                {(q || category || kind || scope !== 'all') && (
                  <button className="link" onClick={reset}>
                    重置
                  </button>
                )}
              </div>
              {prior.data?.unavailable && (
                <Feedback
                  tone="warning"
                  actions={
                    <button onClick={() => void prior.refetch()} className="link">
                      重新核对
                    </button>
                  }
                >
                  部分产品原件暂时无法读取。
                </Feedback>
              )}
              {prior.error && <State error={prior.error} retry={() => void prior.refetch()} />}
              {list.error || !list.data ? (
                <State error={list.error} retry={() => void list.refetch()} />
              ) : !rows.length ? (
                <div className="lib-empty">
                  <Find />
                  <h2>{items.length ? '没有匹配的资产' : '创建第一份资产'}</h2>
                  {items.length ? (
                    <button className="link" onClick={reset}>
                      清除筛选
                    </button>
                  ) : (
                    <p>先选择类型，再编写内容或上传资料。</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="lib-row lib-head">
                    <span>资产名称</span>
                    <span>类型</span>
                    <span>归属</span>
                    <span>版本</span>
                    <span>操作</span>
                  </div>
                  {rows.map((x) => {
                    const Icon = icons[Number(x.group) - 1] ?? FileText
                    return (
                      <div className="lib-row" key={x.id}>
                        <div className="lib-name">
                          <Icon size={17} />
                          <div>
                            {x.legacy ? (
                              <Link
                                id={'lib-' + x.id}
                                onClick={() => remember(x.id)}
                                to="/assets/$assetId/$revision"
                                params={{ assetId: x.id, revision: String(x.version) }}
                                state={{ libraryKey: key }}
                              >
                                {x.name}
                              </Link>
                            ) : (
                              <Link
                                id={'lib-' + x.id}
                                onClick={() => remember(x.id)}
                                to="/assets/view/$item"
                                params={{ item: x.id }}
                                state={{ libraryKey: key }}
                              >
                                {x.name}
                              </Link>
                            )}
                            {x.saved && <small>{date(x.saved)} 更新</small>}
                          </div>
                        </div>
                        <span>{x.category}</span>
                        <span>{x.origin}</span>
                        <span>
                          {x.versionText}
                          {x.draft && x.version && <small className="lib-draft">有草稿</small>}
                        </span>
                        <div className="actions" data-fn>
                          {x.legacy ? (
                            <Link
                              className="link"
                              to="/assets/$assetId/$revision"
                              onClick={() => remember(x.id)}
                              params={{ assetId: x.id, revision: String(x.version) }}
                              state={{ libraryKey: key }}
                            >
                              查看
                            </Link>
                          ) : (
                            <>
                              <Link
                                className="tool"
                                aria-label={'编辑' + x.name}
                                to="/assets/edit/$item"
                                onClick={() => remember(x.id)}
                                params={{ item: x.id }}
                                state={{ libraryKey: key }}
                              >
                                <Pencil size={15} />
                              </Link>
                              <Link
                                className="tool"
                                aria-label={x.name + '版本历史'}
                                to="/assets/history/$item"
                                onClick={() => remember(x.id)}
                                params={{ item: x.id }}
                                state={{ libraryKey: key }}
                              >
                                <History size={16} />
                              </Link>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  <Pagination info={info} change={page} />
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
