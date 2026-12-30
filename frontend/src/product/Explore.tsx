import * as Popover from '@radix-ui/react-popover'
import { Link } from '@tanstack/react-router'
import { Feedback } from '@/components/ui/feedback'
import { Affected } from './Draft'
import { Search, State } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { useLayoutEffect, useRef, useState } from 'react'
import { useView } from '@/shared/HistoryView'
import { AssetPreview } from './AssetPreview'
import {
  BookOpen,
  Users,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Network,
  Pencil,
  Plus,
  Link2,
  Unlink,
  RefreshCw,
  Trash2,
  FileUp,
  LibraryBig,
  FilePlus2,
  FolderOpen,
} from 'lucide-react'
import { categories, kinds, type Kind } from './model'
import { essential } from './daily'
import { glyphs, kindNames, projectEdition, type Props, type Pinned, type DraftTask } from './views'
import { useConfirm } from '@/components/ui/confirm'
import { useAction } from '@/work/Session'
import { IconAction } from './IconAction'
import { FunctionEditor } from './FunctionEditor'

export { AssetTable } from './ProductLibrary'

function OriginalLink({ pin, editable }: { pin: Pinned; editable?: boolean }) {
  const Icon = pin.asset ? glyphs[pin.asset.category] : FolderOpen
  return (
    <AssetPreview id={pin.assetId} revision={pin.revision} fixed editable={editable && pin.asset?.editable}>
      <button type="button" className="identity" data-fn-tip="查看本版固定的原件">
        <span className="tile">
          <Icon size={16} />
        </span>
        <div>
          <b>{pin.asset?.name ?? pin.assetId}</b>
          <small>
            {pin.asset ? kindNames[pin.asset.category] : '类型待核'} · {pin.revision}
          </small>
        </div>
      </button>
    </AssetPreview>
  )
}

export function Capabilities({ view }: { view: Props }) {
  const { caps, pins, domains } = projectEdition(view)
  // Reuse a search when returning to the same feature. A homepage or impact
  // drill-down to a different feature must not be hidden by an earlier query.
  const [search, remember] = useView('feature-query', { cap: view.cap, value: '' })
  const query = search.cap === view.cap ? search.value : ''
  const setQuery = (value: string, cap = view.cap) => remember({ cap, value })
  const [closed, collapse] = useState<string[]>([])
  const { category, selectCategory, selectCap, requestEdit, canEdit, draft, edition: e } = view
  const ask = useConfirm()
  const { run, notice, busy } = useAction()
  const matches = caps.filter((c) =>
    [c.name, c.domain, c.statement, c.requirement, c.variation, ...(c.sources ?? [])].some((v) =>
      v?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  )
  const missingLink = view.linkedCap && view.cap === view.linkedCap && !query &&
    !caps.some((c) => c.capabilityId === view.linkedCap)
  const current = missingLink ? undefined :
    matches.find((c) => c.capabilityId === view.cap) ?? matches.find((c) => c.name === view.cap) ?? matches[0]
  const id = current?.capabilityId
  const refs = pins.filter((p) => p.uses.some((u) => u.capabilityId === id))
  const ofKind = (k: Kind) => refs.filter((p) => p.asset?.category === k)
  const chosen = ofKind(category)
  function edit(task: DraftTask, asset?: string) {
    const cap = ['新建能力', '从资产提炼', '导入功能清单'].includes(task) ? undefined : id
    if (cap) selectCap(cap)
    requestEdit({ task, cap, category, asset })
  }
  function graph(asset = '') {
    if (id) selectCap(id)
    view.trace(asset)
    view.go('变更影响')
  }
  async function update(action: 'unlink' | 'upgrade' | 'retire', pin?: Pinned) {
    if (!draft || !current || busy) return
    const title =
      action === 'retire'
        ? '从本稿移除「' + current.name + '」？'
        : action === 'unlink'
          ? '解除「' + pin?.asset?.name + '」的关联？'
          : '采用修订 ' + pin?.asset?.revision + '？'
    const detail =
      action === 'upgrade'
        ? '本稿使用该原件的功能将一起更新并重新核验。涉及 ' + names(pin!) + '。'
        : '只调整 ' + e.version + ' 工作稿，保留原件、其他功能及已发布套餐。'
    if (
      !(await ask({
        title,
        detail,
        action: action === 'retire' ? '移出本稿' : action === 'unlink' ? '解除关联' : '采用修订',
      }))
    )
      return
    await run('maintainProduct', {
      productId: e.productId,
      productSeq: String(view.product.seq),
      draft: e.id,
      draftSeq: String(e.seq),
      action,
      confirmed: 'yes',
      cap: current.capabilityId,
      asset: pin?.assetId ?? '',
      from: pin?.revision ?? '',
      category,
      revision: (action === 'upgrade' ? pin?.asset?.revision : pin?.revision) ?? '',
    })
  }
  const users = (pin: Pinned) => caps.filter((c) => pin.uses.some((u) => u.capabilityId === c.capabilityId))
  const names = (pin: Pinned) =>
    users(pin)
      .map((c) => c.name)
      .join('、')
  const tree = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = tree.current
    const active = list?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!list || !active) return
    const bounds = list.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom
  }, [id, query])
  return (
    <>
      {draft && canEdit && view.focus && (
        <FunctionEditor key={view.focus.task} view={view} focus={view.focus} />
      )}
      <div className="panel functions">
        <aside className="functions-tree" aria-label="功能清单">
          <div className="feature-row">
            <h2>
              功能清单 <small>{caps.length}</small>
            </h2>
            {canEdit && (
              <div className="action-strip" data-fn>
                {!view.product.capabilityOnly && <>
                <IconAction icon={FileUp} label="导入功能清单" onClick={() => edit('导入功能清单')} />
                <IconAction icon={LibraryBig} label="从资产提炼" onClick={() => edit('从资产提炼')} />
                </>}
                <IconAction icon={Plus} label="新建能力" onClick={() => edit('新建能力')} />
              </div>
            )}
          </div>
          <Search
            icon
            value={query}
            label="查找本版能力"
            placeholder="搜索功能、分组或说明"
            onChange={(s) => setQuery(s)}
          />
          <div className="tree-scroll" ref={tree}>
            {domains.map((domain) => {
              const rows = matches.filter((c) => (c.domain ?? '未分组') === domain)
              if (!rows.length) return null
              const expanded = !!query || !closed.includes(domain)
              return (
                <section key={domain} className="function-group">
                  <button
                    type="button"
                    className="group-toggle"
                    data-fn-tip={(expanded ? '收起' : '展开') + domain}
                    aria-expanded={expanded}
                    onClick={() => {
                      if (query) setQuery('')
                      collapse(expanded ? [...closed, domain] : closed.filter((d) => d !== domain))
                    }}
                  >
                    {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    <b>{domain}</b>
                    <small>{rows.length}</small>
                  </button>
                  {expanded && (
                    <div className="cap-group">
                      {rows.map((c) => (
                        <button
                          key={c.capabilityId}
                          aria-pressed={c === current}
                          onClick={() => {
                            setQuery(query, c.capabilityId)
                            selectCap(c.capabilityId)
                          }}
                        >
                          {c.name}
                          {c === current && <ChevronRight size={14} />}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )
            })}
            {!matches.length && <p>{query ? '没有找到匹配的功能' : '暂无功能'}</p>}
          </div>
        </aside>
        {missingLink ? (
          <div className="function-empty">
            <Feedback tone="warning" actions={<Link to="/work/notes">返回备忘录</Link>}>
              当前版本中已找不到这项能力。
            </Feedback>
          </div>
        ) : !current ? (
          <div className="function-empty">
            <FolderOpen size={30} />
            <h2>{query ? '未找到匹配的功能' : '为本版建立功能清单'}</h2>
            {query ? (
              <button className="link" onClick={() => setQuery('')}>
                清除搜索
              </button>
            ) : (
              canEdit && (
                <div className="actions">
                  {!view.product.capabilityOnly && <>
                  <button className="link" onClick={() => edit('导入功能清单')}>
                    导入已有清单
                  </button>
                  <button className="link" onClick={() => edit('从资产提炼')}>
                    从原件整理
                  </button>
                  </>}
                  <button className="link" onClick={() => edit('新建能力')}>
                    手动新建
                  </button>
                </div>
              )
            )}
          </div>
        ) : (
          <div className="cap-body function-body">
            <div className="function-path">
              {e.version}
              {draft ? ' 工作稿' : ''} <ChevronRight size={14} /> {current.domain}
            </div>
            <div className="feature-row">
              <h2>{current.name}</h2>
              <div className="action-strip" data-fn>
                {canEdit && <IconAction icon={Pencil} label="编辑功能" onClick={() => edit('编辑功能')} />}
                {!view.product.capabilityOnly && <IconAction icon={Network} label="关系图与影响分析" onClick={() => graph()} />}
                {draft && canEdit && (
                  <IconAction
                    icon={Trash2}
                    label="从本稿移除功能"
                    onClick={() => void update('retire')}
                    disabled={busy}
                  />
                )}
              </div>
            </div>
            <div className="function-definition">
              <p>{current.statement}</p>
              {current.requirement && (
                <p>
                  <b>统一要求</b>
                  {current.requirement}
                </p>
              )}
              {current.variation && (
                <p>
                  <b>地方差异</b>
                  {current.variation}
                </p>
              )}
              {!!current.sources?.length && (
                <details>
                  <summary>资料来源 · {current.sources.length}</summary>
                  {current.sources.map((s) => (
                    <p key={s}>{s}</p>
                  ))}
                </details>
              )}
            </div>
            {view.product.capabilityOnly ? (
              <>
                {draft && current.question && <p>工作稿 · 待确认　{current.question}</p>}
                {view.product.assetsEnabled&&<div className="capability-originals">
                  <div><h3>产品原件</h3><small>可查阅本产品的原件。当前版本暂不支持关联到功能。</small></div>
                  <button type="button" className="link" onClick={()=>{view.setKind('');view.setFilter('');view.setScope('');view.go('产品资产')}}>查看产品资产 →</button>
                </div>}
                {notice}
              </>
            ) : <>
            <div className="feature-row">
              <h3>
                关联资产 <small>{refs.length} 份</small>
              </h3>
              <button
                className="link"
                data-fn-tip={'在产品资产中查看' + kindNames[category]}
                onClick={() => {
                  view.setKind(category)
                  view.setScope('')
                  view.setFilter('')
                  view.go('产品资产')
                }}
              >
                查看产品资产 <ArrowRight size={14} />
              </button>
            </div>
            <div className="function-categories" role="group" aria-label="八类资产">
              {categories.map((k) => {
                const Icon = glyphs[k],
                  count = ofKind(k).length
                return (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={category === k}
                    data-fn-tip={kindNames[k] + ' · 已关联 ' + count + ' 份'}
                    aria-label={kindNames[k] + ' · ' + count}
                    onClick={() => selectCategory(k)}
                  >
                    <Icon size={17} />
                    <span>{kinds[k]}</span>
                    <b>{count}</b>
                  </button>
                )
              })}
            </div>
            <section className="function-assets" aria-label={kindNames[category]}>
              <div className="feature-row">
                <h3>{kindNames[category]}</h3>
                {canEdit && (
                  <div className="action-strip" data-fn>
                    <IconAction icon={Link2} label="关联已有资产" onClick={() => edit('关联资产')} />
                    <IconAction icon={FilePlus2} label="新增并关联" onClick={() => edit('新增资产')} />
                  </div>
                )}
              </div>
              {notice}
              {!chosen.length && (
                <div className="function-empty compact">
                  <p>
                    {essential.includes(category)
                      ? '此功能尚缺' + kindNames[category] + '，可以关联已有原件或新增。'
                      : '此功能没有关联' + kindNames[category] + '，需要时再添加。'}
                  </p>
                </div>
              )}
              {chosen.map((pin) => {
                const linked = users(pin)
                return (
                  <div key={pin.assetId} className="function-asset line">
                    <OriginalLink pin={pin} editable={canEdit} />

                    <div className="function-usage">
                      <small>
                        {pin.uses.find((u) => u.capabilityId === id)?.assertionIds.length
                          ? '已核验'
                          : '待核验'}
                      </small>
                      {linked.length > 1 && (
                        <Popover.Root>
                          <Popover.Trigger className="usage-count" data-fn-tip="查看本版使用这份原件的功能">
                            <Users size={14} />
                            {linked.length} 项功能使用
                          </Popover.Trigger>
                          <Popover.Portal>
                            <Popover.Content
                              className="product-commands usage-list"
                              sideOffset={7}
                              align="end"
                              collisionPadding={12}
                              aria-label="使用此原件的功能"
                            >
                              <div className="feature-row">
                                <b>使用此原件的功能 · {linked.length}</b>
                                <IconAction
                                  label="查看此原件的变更影响"
                                  icon={Network}
                                  onClick={() => graph(pin.assetId)}
                                />
                              </div>
                              <div className="usage-items">
                                {linked.map((c) => (
                                  <Popover.Close
                                    key={c.capabilityId}
                                    aria-current={c === current ? 'true' : undefined}
                                    onClick={() => {
                                      if (c === current) return
                                      setQuery('', c.capabilityId)
                                      collapse(closed.filter((d) => d !== (c.domain ?? '未分组')))
                                      selectCap(c.capabilityId)
                                    }}
                                  >
                                    <span>{c.name}</span>
                                    {c === current ? <small>当前</small> : <ChevronRight size={14} />}
                                  </Popover.Close>
                                ))}
                              </div>
                            </Popover.Content>
                          </Popover.Portal>
                        </Popover.Root>
                      )}
                    </div>
                    <div className="action-strip" data-fn>
                      {draft && (
                        <Affected
                          id={draft.edition.id}
                          assetId={pin.assetId}
                          revision={pin.revision}
                          name={pin.asset?.name ?? pin.assetId}
                        />
                      )}
                      <IconAction
                        label={'变更影响 · ' + pin.asset?.name}
                        icon={Network}
                        onClick={() => graph(pin.assetId)}
                      />
                      {canEdit && pin.asset?.editable && (
                        <IconAction
                          icon={Pencil}
                          label={'修订 · ' + pin.asset.name}
                          tip={draft ? '修订原件并用于本稿' : '选择版本草稿，修订原件并用于该稿'}
                          onClick={() => edit('修订原件', pin.assetId)}
                        />
                      )}
                      {draft && canEdit && pin.asset?.revision !== pin.revision && (
                        <IconAction
                          icon={RefreshCw}
                          label={'采用最新修订 · ' + pin.asset?.revision}
                          onClick={() => void update('upgrade', pin)}
                          disabled={busy}
                        />
                      )}
                      {draft && canEdit && (
                        <IconAction
                          icon={Unlink}
                          label={'解除关联 · ' + pin.asset?.name}
                          onClick={() => void update('unlink', pin)}
                          disabled={busy}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
            </section>
            </>}
          </div>
        )}
      </div>
    </>
  )
}
function Connectors() {
  const ref = useRef<SVGSVGElement>(null)
  const [lines, set] = useState<string[]>([])
  useLayoutEffect(() => {
    const node = ref.current
    const parent = node?.parentElement
    const target = parent?.querySelector('.impact-original')
    if (!node || !parent || !target) return
    const points = [...parent.querySelectorAll('button:not(.impact-original)')]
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
  const { impactAsset: id, trace: select } = view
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
          <AssetPreview
            id={current.assetId}
            revision={current.revision}
            fixed
            editable={view.canEdit && current.asset?.editable}
          >
            <button className="impact-original" data-fn-tip="查看本版固定的原件">
              <BookOpen />
              {current.asset?.name}
              <span>修订 {current.revision}</span>
            </button>
          </AssetPreview>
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
