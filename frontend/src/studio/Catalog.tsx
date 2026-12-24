import { Pagination, paginate, firstPage } from '@/components/ui/pagination'
import { PageHeader } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { useWork } from '@/work/Session'
import { useQuery } from '@tanstack/react-query'
import type { Page, Search as AssetSearch } from '@/shared/wire'
import { Author } from './Author'
import { useView } from '@/shared/HistoryView'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { FilePlus2, Layers, List, Search } from 'lucide-react'
import { request, useRead } from '@/shared/api'
import { Panel, State } from '@/shared/ui'
import { categories, kinds, type Kind, type Directory } from '@/product/model'
import { glyphs, kindNames } from '@/product/views'
import { useNavigation } from '@/shared/navigation'
import { CommandForm, Input } from '@/work/Forms'
import { Button } from '@/components/ui/button'
import { Reader } from './Reader'

const prompts: Record<Kind, string> = {
  knowledge: '业务对象如何关联，规定在什么条件下生效？',
  model: '核对核心字段、字典和数据约束。',
  spec: '查阅办理流程、接口契约与异常分支。',
  rule: '在什么条件下放行或拒绝？',
  skill: '核实触发条件、输入输出和执行要求。',
  agent: '查看职责、工具范围和人工接管条件。',
  tool: '核对接入条件和版本兼容性。',
  test: '查阅公共用例、反例和预期结果。',
}
export function Assets(): React.JSX.Element {
  const { data, error, refetch } = useRead<Directory>('directory')
  const nav = useNavigation()
  const [q, search] = useView('catalog-search', ''),
    [group, choose] = useView('catalog-choose', '资产目录'),
    [product, bind] = useView('catalog-bind', ''),
    [scope, setScope] = useView('catalog-setScope', '')
  const [type, filter] = useView<Kind | ''>('catalog-filter', 'knowledge')
  const [open, set] = useState(false)
  const [value, change] = useState('')
  const [category, chooseKind] = useState<Kind>()
  const [dependency, depend] = useState('')
  const [selection, select] = useView('catalog-select', '')
  const [paging, turn] = useView('catalog-page', firstPage)
  const [all, listAll] = useView('catalog-listAll', false)
  const { s } = useWork()
  const term = q.trim()
  const found = useQuery({
    queryKey: ['workspace', 'assets/search', term],
    enabled: !!term,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const ids = new Set<string>()
      let cursor: string | undefined
      do {
        const page = await request<Page>('assets/search', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
          body: JSON.stringify({ term, cursor, scopeRef: 'workspace' } satisfies AssetSearch),
        })
        for (const x of page.items) ids.add(x.id)
        cursor = page.next
        if (cursor && ids.has(cursor)) throw Error('检索结果分页无效')
      } while (cursor)
      return ids
    },
  })
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  const info = nav.error ? undefined : nav.data
  const tabs: [string, string[] | undefined][] = [
    ['资产目录', undefined],
    ['我的贡献', info?.contributions],
    ['项目成果', info?.returned],
    ['有工作稿', info?.drafts],
  ]
  const ids = tabs.find(([name]) => group === name)?.[1]
  const pool = data.assets.filter(
    (x) =>
      (group === '资产目录' || ids?.includes(x.id)) &&
      (!product ||
        x.listedIn?.includes(product) ||
        info?.products
          .find((p) => p.id === product)
          ?.releases.some((r) => r.pins.some((pin) => pin.id === x.id))) &&
      (!scope || (product ? !!x.listedIn?.includes(product) : x.shared) === (scope === '公共登记')) &&
      (!term ||
        (!!found.data &&
          (found.data.has(x.id) || kindNames[x.category].toLowerCase().includes(term.toLowerCase())))),
  )
  const list = pool.filter((x) => !type || x.category === type)
  const { rows, info: pageInfo } = paginate(list, paging)
  const selected = list.find((x) => x.id === selection) ?? list[0]
  return (
    <>
      <PageHeader title="资产" subtitle="默认查看最新封存修订，历史内容和每次变更都可追溯。">
        <Button variant="outline" onClick={() => set(!open)}>
          <FilePlus2 />
          {open ? '收起登记' : '登记资产'}
        </Button>
      </PageHeader>
      {open && (
        <Panel title="登记原件">
          <CommandForm
            op="registerAsset"
            data={{ dependencyRev: data.assets.find((x) => x.id === dependency)?.revision ?? '' }}
            label="封存并登记"
            clear
            onSaved={(f) => {
              change('')
              depend('')
              filter(f.category as Kind)
              search('')
              bind('')
              setScope('')
              choose('资产目录')
              select('')
              set(false)
              turn(firstPage)
              listAll(true)
            }}
          >
            <Input name="name" label="资产名称" />
            <Select
              field
              name="category"
              aria-label="登记类别"
              value={category || type || 'knowledge'}
              onValueChange={(next) => chooseKind(next as Kind)}
            >
              {categories.map((k) => (
                <option value={k} key={k}>
                  {kinds[k]}
                </option>
              ))}
            </Select>
            <Select field name="kind" aria-label="依赖类型">
              <option>运行必需</option>
              <option>验证必需</option>
              <option>说明引用</option>
            </Select>
            <Select
              field
              name="dependency"
              aria-label="依赖原件"
              value={dependency}
              onValueChange={(next) => depend(next)}
            >
              <option value="">无依赖</option>
              {data.assets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.revision}
                </option>
              ))}
            </Select>
            <Author
              key={category || type}
              register
              kind={category || type || 'knowledge'}
              value={value}
              change={change}
            />
          </CommandForm>
        </Panel>
      )}
      <div className="tabs">
        {tabs.map(([t, values]) => (
          <button
            key={t}
            aria-pressed={group === t}
            onClick={() => {
              choose(t)
              filter('')
              turn(firstPage)
              listAll(true)
            }}
          >
            {t}
            {t === '有工作稿' && values?.length ? ' ' + values.length : ''}
          </button>
        ))}
      </div>
      <div className="filters catalog-filters">
        <label className="field-search">
          <Search />
          <input
            type="search"
            value={q}
            aria-label="搜索原件"
            placeholder="跨八类搜索资产名称或类别"
            onChange={(ev) => {
              search(ev.target.value)
              filter('')
              turn(firstPage)
              listAll(true)
            }}
          />
        </label>
        <Select
          value={product}
          aria-label="按产品筛选"
          onValueChange={(next) => {
            turn(firstPage)
            bind(next)
          }}
        >
          <option value="">全部产品</option>
          {info?.products.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select
          value={scope}
          aria-label="登记范围"
          onValueChange={(next) => {
            turn(firstPage)
            setScope(next)
          }}
        >
          <option value="">全部范围</option>
          <option>公共登记</option>
          <option>其他资产</option>
        </Select>
      </div>
      {term && (found.error || found.isPending) ? (
        <State error={found.error} retry={() => void found.refetch()}>
          正在检索有权原件…
        </State>
      ) : (
        <div className="asset-layout">
          <div className="kind-list">
            <div className="line">
              <b>八类资产</b>
              <small>资产数</small>
            </div>
            {categories.map((k) => {
              const Icon = glyphs[k]
              return (
                <button
                  key={k}
                  aria-pressed={type === k}
                  onClick={() => {
                    filter(k)
                    select('')
                    turn(firstPage)
                    listAll(false)
                  }}
                >
                  <Icon size={16} />
                  {kindNames[k]}
                  <span>{pool.filter((x) => x.category === k).length}</span>
                </button>
              )
            })}
            <button
              aria-pressed={!type}
              onClick={() => {
                filter('')
                turn(firstPage)
                listAll(true)
              }}
            >
              <Layers size={16} />
              全部资产<span>{pool.length}</span>
            </button>
            <p>每项能力核对八类。智能体角色和工具与组件按需提供或引用。</p>
          </div>
          <div>
            <div className="line">
              <div>
                <h2>
                  {type ? kindNames[type] : '全部资产'}{' '}
                  {type && (
                    <span className="chip green">{type === 'agent' || type === 'tool' ? '按需' : '必交'}</span>
                  )}
                </h2>
                <p>{type ? prompts[type] : '按当前筛选范围查阅封存原件。'}</p>
              </div>
              <button className="link" onClick={() => listAll(!all)}>
                <List size={16} />
                {all ? '阅读原件' : '本类清单'} · {list.length}
              </button>
            </div>
            {!list.length ? (
              <State>
                无匹配原件。
                <button
                  className="link"
                  onClick={() => {
                    filter('')
                    choose('资产目录')
                    setScope('')
                    turn(firstPage)
                    bind('')
                    search('')
                  }}
                >
                  清除筛选
                </button>
              </State>
            ) : all ? (
              <div className="panel trace-list">
                {rows.map((x) => (
                  <Link
                    key={x.id}
                    to="/assets/$assetId/$revision"
                    params={{ assetId: x.id, revision: x.revision }}
                    className="line"
                  >
                    <b>{x.name}</b>
                    <span>
                      {kinds[x.category]} · {x.revision} →
                    </span>
                  </Link>
                ))}
                <Pagination info={pageInfo} change={turn} />
              </div>
            ) : (
              selected && (
                <>
                  <Select
                    className="original-select"
                    value={selected.id}
                    aria-label="选择本类原件"
                    onValueChange={(next) => select(next)}
                  >
                    {list.map((x) => (
                      <option value={x.id} key={x.id}>
                        {x.name} · v{x.revision}
                      </option>
                    ))}
                  </Select>
                  <Reader key={selected.id + '@' + selected.revision} item={selected} />
                </>
              )
            )}
          </div>
        </div>
      )}
    </>
  )
}
