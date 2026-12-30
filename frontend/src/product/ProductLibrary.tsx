import * as Dialog from '@radix-ui/react-dialog'
import { useLayoutEffect, useRef, useState } from 'react'
import { Pagination, paginate, firstPage } from '@/components/ui/pagination'
import { useView } from '@/shared/HistoryView'
import { AssetPreview, EditOriginal } from './AssetPreview'
import { Globe2, Plus, LibraryBig } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { useDiscard } from '@/components/ui/use-discard'
import { useWork } from '@/work/Session'
import { useRead } from '@/shared/api'
import { Feedback } from '@/components/ui/feedback'
import { Search, State, Panel } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { CommandForm, Input } from '@/work/Forms'
import { Author } from '@/studio/Author'
import type { FileEntry } from '@/studio/model'
import { categories, type Directory, type Product, type Kind, type AssetInfo } from './model'
import { glyphs, kindNames, type Props } from './views'
import './library.css'

type Base = { product: Product; dir: Directory; canEdit?: boolean; draft?: Props['draft'] }
function Register({
  product,
  initial,
  originals,
  done,
  draft,
}: {
  product: Product
  originals?: AssetInfo[]
  initial: string
  done: () => void
  draft?: Props['draft']
}) {
  const [kind, setKind] = useState<Kind>(categories.find((k) => k === initial) ?? 'knowledge')
  const [body, set] = useState('')
  const [files, edit] = useState<FileEntry[]>([])
  const { busy } = useWork()
  const locked = !!product.assetsEnabled && busy
  const [seq, adopt] = useState(product.seq)
  const outdated = product.assetsEnabled && !draft && product.seq !== seq
  const [version] = useState(draft?.edition.seq)
  const ask = useConfirm()
  const [dirty, mark] = useState(false)
  const [fieldsDirty, markFields] = useState(false)
  const discard = useDiscard(
    dirty || !!body || !!files.length,
    '放弃当前原件？',
    '未保存的名称和正文会丢失。',
  )
  const cancel = async () => {
    if (!locked && (await discard())) done()
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) void cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog public-editor" onPointerDownOutside={(ev) => ev.preventDefault()}>
          <Dialog.Title>{draft ? '新建产品资产' : '新建公共资产'}</Dialog.Title>
          <Dialog.Description>
            {draft
              ? '保存后可在功能详情中按类别关联。'
              : '登记到' + product.name + '的公共目录，所有版本均可查阅。'}
          </Dialog.Description>
          {outdated && (
            <Feedback
              tone="warning"
              actions={
                <Button variant="outline" disabled={locked} onClick={() => adopt(product.seq)}>
                  确认当前产品
                </Button>
              }
            >
              产品资料或公共登记有更新，请核对「{product.name}」后再登记。当前输入已保留。
            </Feedback>
          )}
          <div
            onChangeCapture={(event) => {
              mark(true)
              if ((event.target as HTMLElement).closest('.asset-author')) markFields(true)
            }}
          >
            <CommandForm
              disabled={outdated}
              op={product.assetsEnabled ? 'registerAsset' : 'maintainProduct'}
              confirm={
                product.assetsEnabled
                  ? async (f) =>
                      !originals?.some((item) => item.name === f.name) ||
                      ask({
                        title: '本产品已有同名原件',
                        detail: '继续会登记另一份独立原件。',
                        action: '另行登记',
                      })
                  : undefined
              }
              label={draft ? '保存到产品资产' : '登记为公共资产'}
              data={{
                productId: product.id,
                productSeq: String(seq),
                action: draft ? 'register-new' : 'public',
                ...(draft ? { draft: draft.edition.id, draftSeq: String(version) } : {}),
                files: JSON.stringify(files),
                category: kind,
              }}
              onSaved={done}
              cancel={cancel}
            >
              <Input disabled={locked} name="name" label="资产名称" />
              <Select
                field
                disabled={locked}
                aria-label={draft ? '产品资产类别' : '公共资产类别'}
                value={kind}
                onValueChange={async (next) => {
                  if (
                    (body || files.length || fieldsDirty) &&
                    !(await ask({
                      title: '更换资产类别？',
                      detail: '保留名称，清除原类别的正文、条目和文件。',
                      cancel: '继续编辑',
                      action: '更换类别',
                    }))
                  )
                    return
                  markFields(false)
                  set('')
                  edit([])
                  setKind(next as Kind)
                }}
              >
                {categories.map((k) => (
                  <option key={k} value={k}>
                    {kindNames[k]}
                  </option>
                ))}
              </Select>
              <Author
                compact={!!product.assetsEnabled}
                locked={locked}
                key={kind}
                kind={kind}
                value={body}
                change={set}
                files={files}
                changeFiles={edit}
                register
              />
            </CommandForm>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
function PublicAction({ item, product }: { item: AssetInfo; product: Product }) {
  const listed = item.listedIn?.includes(product.id) ?? false
  const ask = useConfirm()
  if (!item.editable && !listed) return <small>只读</small>
  return (
    <CommandForm
      op="listPublic"
      label={listed ? '取消公共登记' : '设为公共'}
      tip={listed ? '取消跨版本共用，保留原件和已有引用' : '将这份原件登记为本产品各版本共用的公共资产'}
      data={{ id: item.id, productId: product.id, productSeq: String(product.seq), listed: String(!listed) }}
      confirm={async () =>
        !listed ||
        ask({
          title: '取消「' + item.name + '」的公共登记？',
          detail: '取消跨版本共用，保留原件、已有功能引用和交付清单。',
          action: '取消公共登记',
        })
      }
    >
      <></>
    </CommandForm>
  )
}
export function AssetTable({ view }: { view: Props }) {
  if (view.product.capabilityOnly)
    return view.product.assetsEnabled ? <LocalLibrary view={view} /> : <State>无权访问产品原件</State>
  return <AssetList view={view} />
}
function LocalLibrary({ view }: { view: Props }) {
  const query = useRead<Directory>('directory/' + view.product.id)
  if (!query.data || query.error) return <State error={query.error} retry={() => void query.refetch()} />
  return (
    <>
      {query.data.unavailable && <Feedback tone="warning">部分原件无法核实，已暂停展示。</Feedback>}
      <AssetList view={{ ...view, dir: query.data }} />
    </>
  )
}
function AssetList({ view }: { view: Props }) {
  const { product, dir, canEdit, filter, setFilter, scope, setScope, kind, setKind } = view
  return (
    <Library
      product={product}
      draft={view.draft}
      dir={dir}
      canEdit={canEdit}
      filter={filter}
      search={setFilter}
      kind={kind}
      select={setKind}
      publicOnly={scope === '产品公共'}
      toggle={(v) => setScope(v ? '产品公共' : '')}
    />
  )
}
function Library({
  draft,
  product,
  dir,
  canEdit,
  filter,
  search,
  kind,
  select,
  publicOnly,
  toggle,
}: Base & {
  filter: string
  search: (v: string) => void
  kind: string
  select: (v: string) => void
  publicOnly: boolean
  toggle?: (v: boolean) => void
}) {
  const ask = useConfirm()
  const [mode, open] = useState<'create' | 'add' | 'original'>()
  const [query, find] = useState('')
  const selecting = product.assetsEnabled && mode === 'add' && canEdit
  const list = dir.assets.filter((a) =>
    publicOnly ? a.listedIn?.includes(product.id) : a.productIds?.includes(product.id),
  )
  const active = categories.find((k) => k === kind)
  const visible = list.filter(
    (a) =>
      (!active || active === a.category) &&
      [a.name, a.revision, kindNames[a.category]].some((t) =>
        t.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
  )
  const [position, turn] = useView('library-position', { ...firstPage, kind, filter, publicOnly })
  const table = useRef<HTMLDivElement>(null)
  const { rows, info } = paginate(visible, position)
  useLayoutEffect(() => {
    if (position.kind !== kind || position.filter !== filter || position.publicOnly !== publicOnly) {
      turn({ ...firstPage, kind, filter, publicOnly })
    } else if (info.page !== position.page) {
      turn({ ...position, page: info.page })
    }
    if (table.current) table.current.scrollTop = 0
  }, [kind, filter, publicOnly, position, info.page])
  const available = dir.assets.filter(
    (a) =>
      (!product.assetsEnabled || a.productIds?.includes(product.id)) &&
      a.editable &&
      !a.listedIn?.includes(product.id) &&
      a.name.includes(query.trim()),
  )
  if ((mode === 'create' || mode === 'original') && canEdit)
    return (
      <Register
        product={product}
        initial={kind}
        originals={dir.assets}
        draft={mode === 'original' ? draft : undefined}
        done={() => {
          open(undefined)
          select('')
          search('')
        }}
      />
    )
  return (
    <div className={'product-library stack' + (selecting ? ' public-selection' : '')}>
      <div className="library-heading" data-fn>
        <div>
          <h2>
            {selecting ? '选择产品原件' : publicOnly ? '公共资产' : '产品资产'}{' '}
            <span className="chip">{selecting ? available.length : list.length} 份</span>
          </h2>
          <p>
            {selecting
              ? '选中原件并设为公共后，产品各版本均可查阅。已交付的版本保持不变。'
              : publicOnly
                ? '公共资产跨版本可见。取消登记会保留原件及已有引用。'
                : '点名称预览，点铅笔到资产中心编辑。设为公共后各版本均可查阅。'}
          </p>
        </div>
        <div className="actions">
          {toggle && !selecting && (
            <div className="switch">
              {['全部资产', '公共资产'].map((label, i) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={publicOnly === !!i}
                  onClick={() => {
                    open(undefined)
                    find('')
                    toggle(!!i)
                    select('')
                    search('')
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {canEdit && (
            <>
              <Button
                variant="outline"
                data-fn-tip={
                  mode === 'add'
                    ? '关闭原件选择区'
                    : draft && !product.assetsEnabled && !publicOnly
                      ? '从资产中心选取已有原件，加入本产品或登记为公共资产'
                      : '从资产中心选择已有原件，登记为跨版本公共资产'
                }
                onClick={() => {
                  if (mode === 'add') find('')
                  open(mode === 'add' ? undefined : 'add')
                }}
              >
                {' '}
                {mode === 'add'
                  ? '收起选择'
                  : draft && !product.assetsEnabled && !publicOnly
                    ? '从资产中心引入'
                    : '选原件设为公共'}
              </Button>
              {draft && !publicOnly && !selecting && (
                <Button
                  variant="outline"
                  data-fn-tip="创建产品内原件，稍后按需关联到功能"
                  onClick={() => open('original')}
                >
                  新建产品资产
                </Button>
              )}
              {!selecting && (
                <Button
                  data-fn-tip="创建一份新原件，同时登记到本产品各版本共用的目录"
                  onClick={() => open('create')}
                >
                  <Plus />
                  新建公共资产
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {selecting ? (
        <section className="stack">
          <Search icon label="搜索可登记原件" value={query} onChange={find} />
          <div className="panel public-candidates">
            {available.map((item) => (
              <div key={item.id} className="public-candidate">
                <AssetPreview id={item.id} revision={item.revision}>
                  <button type="button" className="candidate-name" data-fn-tip="预览这份原件">
                    <strong>{item.name}</strong>
                    <small>
                      {kindNames[item.category]} · {item.versionLabel??'V'+item.revision}
                    </small>
                  </button>
                </AssetPreview>
                <PublicAction item={item} product={product} />
              </div>
            ))}
            {!available.length && <State>{query ? '没有匹配的原件' : '暂无可登记为公共资产的原件'}</State>}
          </div>
        </section>
      ) : (
        mode === 'add' &&
        canEdit && (
          <Panel
            title={
              draft && !product.assetsEnabled && !publicOnly ? '从资产中心选择' : '选已有原件，登记为公共资产'
            }
          >
            <p className="library-hint">
              {draft && !product.assetsEnabled && !publicOnly
                ? '加入本产品后，可以在功能里关联。设为公共后，各版本均可查阅。'
                : '只列出你维护且尚未登记为本产品公共资产的原件。登记不改变已交付的版本。'}
            </p>
            <Search icon label="搜索可登记原件" value={query} onChange={find} />
            <div className="library-picker">
              {available.map((a) => (
                <div key={a.id} className="line">
                  <AssetPreview id={a.id} revision={a.revision}>
                    <button type="button" className="candidate-name" data-fn-tip="预览待引入的原件">
                      {a.name}　
                      <small>
                        {kindNames[a.category]} · {a.versionLabel??a.revision}
                      </small>
                    </button>
                  </AssetPreview>
                  {draft && !product.assetsEnabled && !publicOnly && !a.productIds?.includes(product.id) && (
                    <CommandForm
                      op="maintainProduct"
                      data={{
                        productId: product.id,
                        productSeq: String(product.seq),
                        draft: draft.edition.id,
                        draftSeq: String(draft.edition.seq),
                        action: 'register',
                        asset: a.id,
                        revision: a.revision,
                      }}
                      label="加入本产品"
                      tip="保存为本产品的原件，稍后按功能关联"
                    >
                      <></>
                    </CommandForm>
                  )}
                  <PublicAction item={a} product={product} />
                </div>
              ))}
              {!available.length && <State>没有可登记的匹配原件</State>}
            </div>
          </Panel>
        )
      )}
      <div className="library-grid" hidden={!!selecting}>
        <nav aria-label="资产类别" className="library-kinds">
          <button type="button" aria-pressed={!active} onClick={() => select('')}>
            <LibraryBig size={16} />
            全部类别<small>{list.length}</small>
          </button>
          {categories.map((k) => {
            const Icon = glyphs[k]
            return (
              <button type="button" key={k} aria-pressed={k === active} onClick={() => select(k)}>
                <Icon size={16} />
                {kindNames[k]}
                <small>{list.filter((x) => x.category === k).length}</small>
              </button>
            )
          })}
        </nav>
        <section className="library-content">
          <div className="library-heading" data-fn>
            <h3>{active ? kindNames[active] : '全部原件'}</h3>
            <Search icon label="搜索资产" placeholder="搜索资产名称或修订" value={filter} onChange={search} />
          </div>
          {!visible.length ? (
            <State>
              {!list.length
                ? publicOnly
                  ? '暂无公共资产。'
                  : '此产品还没有可见原件。'
                : filter
                  ? '当前范围内没有匹配的原件。'
                  : '此类别暂无原件。'}
              {(publicOnly || active || filter) && (
                <button
                  className="link"
                  onClick={() => {
                    search('')
                    select('')
                    toggle?.(false)
                  }}
                >
                  查看全部资产
                </button>
              )}
            </State>
          ) : (
            <div className="library-scroll" ref={table}>
              <table>
                <thead>
                  <tr>
                    <th>资产名称</th>
                    <th>最新修订</th>
                    <th>范围</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const Icon = glyphs[a.category]
                    const pin = draft?.edition.pins.find((p) => p.assetId === a.id)
                    const standalone = pin && !pin.uses.length && draft?.publicAssets?.includes(a.id)
                    const newer = pin && pin.revision !== a.revision
                    return (
                      <tr key={a.id}>
                        <td>
                          <AssetPreview id={a.id} revision={a.revision} editable={canEdit && a.editable}>
                            <button type="button" className="identity" data-fn-tip="预览封存原件">
                              <Icon size={16} />
                              <div>
                                <b>{a.name}</b>
                                {!active && <small>{kindNames[a.category]}</small>}
                              </div>
                            </button>
                          </AssetPreview>
                        </td>
                        <td>
                          {a.versionLabel??a.revision}
                          {standalone && <small>本稿 {pin.revision}</small>}
                        </td>
                        <td>
                          {a.listedIn?.includes(product.id) ? (
                            <span className="chip green">
                              <Globe2 size={13} />
                              公共
                            </span>
                          ) : (
                            <small>产品内</small>
                          )}
                        </td>
                        <td>
                          <div className="actions" data-fn>
                            {canEdit && a.editable && (
                              <EditOriginal id={a.id} revision={a.revision} name={a.name} compact />
                            )}
                            {(!canEdit || (!a.editable && !a.listedIn?.includes(product.id))) && (
                              <small
                                data-fn-tip={canEdit ? '原件内容由原件维护人编辑' : '当前版本或账号只可查看'}
                              >
                                只读
                              </small>
                            )}
                            {canEdit &&
                              !product.assetsEnabled &&
                              draft &&
                              a.listedIn?.includes(product.id) &&
                              ((!draft.publicAssets?.includes(a.id) && !newer) || (standalone && newer)) && (
                                <CommandForm
                                  op="maintainProduct"
                                  label={newer ? '更新至 ' + a.revision : '用于本稿'}
                                  tip="把这份公共原件的当前修订固定到所选工作稿"
                                  confirm={async () =>
                                    !newer ||
                                    ask({
                                      title: '更新本稿的「' + a.name + '」？',
                                      detail:
                                        '将 ' +
                                        pin.revision +
                                        ' 换为 ' +
                                        a.revision +
                                        '，需要重新预览。其他版本不变。',
                                      action: '更新本稿',
                                    })
                                  }
                                  data={{
                                    productId: product.id,
                                    productSeq: String(product.seq),
                                    draft: draft.edition.id,
                                    draftSeq: String(draft.edition.seq),
                                    action: 'public-snapshot',
                                    priorRevision: pin?.revision ?? '',
                                    asset: a.id,
                                    revision: a.revision,
                                  }}
                                >
                                  <></>
                                </CommandForm>
                              )}
                            {canEdit && (a.editable || a.listedIn?.includes(product.id)) ? (
                              <PublicAction item={a} product={product} />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!!visible.length && <Pagination info={info} change={(value) => turn({ ...position, ...value })} />}
        </section>
      </div>
    </div>
  )
}
