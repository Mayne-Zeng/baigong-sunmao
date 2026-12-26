import { UserCard } from './UserCard'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from '@tanstack/react-router'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Box,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderKanban,
  House,
  LayoutGrid,
  Monitor,
  Network,
  PanelLeft,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  CircleHelp,
  X,
} from 'lucide-react'
import { useWork } from '@/work/Session'
import { ReleaseDialog } from '@/components/ReleaseDialog'
import type { ReleaseLocation } from '@/location'
import { useDestination, useNavigation, type Navigation, type ProductSummary } from './navigation'
import { useRead } from './api'
import type { Directory } from '@/product/model'

export const illustrations = [Monitor, Network, ShoppingBag]
export function ProductIcon({ index = 0 }: { index?: number }) {
  const Glyph = illustrations[index % illustrations.length] ?? Monitor
  return (
    <span className={'tile hue-' + (index % 3)}>
      <Glyph aria-hidden />
    </span>
  )
}
type Tool = 'search' | 'question' | 'help' | 'inbox'
const Tools = createContext<{ open: (tool: Tool) => void; asking: boolean }>({
  open: () => {},
  asking: false,
})
export const useTools = () => useContext(Tools)
const pages = [
  { name: '我的工作', to: '/work', icon: House },
  { name: '产品管理', to: '/', icon: LayoutGrid },
  { name: '资产中心', to: '/assets', icon: Box },
  { name: '项目管理', to: '/projects', icon: FolderKanban },
  { name: '运营分析', to: '/operations', icon: ChartNoAxesCombined },
] as const

function ScrolledVersion({ version }: { version: string }) {
  const [out, set] = useState(false)
  useEffect(() => {
    const check = () => {
      const pill = document.querySelector('.product-head .select-trigger.pill')
      const bar = document.querySelector('.desk header')
      set(
        window.scrollY > 0 &&
          !!pill?.getClientRects().length &&
          !!bar &&
          pill.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom,
      )
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [version])
  if (!out) return null
  return (
    <button
      type="button"
      className="crumb-version"
      aria-label={'回到页首 · ' + version}
      onClick={() => {
        document
          .querySelector<HTMLButtonElement>('.product-head .select-trigger.pill')
          ?.focus({ preventScroll: true })
        window.scrollTo({ top: 0 })
      }}
    >
      {version} ↑
    </button>
  )
}
function Branch({
  product,
  index,
  nav,
  selected,
}: {
  product: ProductSummary
  index: number
  nav: Navigation
  selected: boolean
}) {
  const destination = useDestination()
  const [open, toggle] = useState(selected)
  useEffect(() => {
    if (selected) toggle(true)
  }, [selected])
  const rank = (p: Navigation['projects'][number]) =>
    product.releases.findIndex((r) => p.bindings.some((b) => b.releaseId === r.id))
  const projects = nav.projects
    .filter((p) => p.bindings.some((b) => b.productId === product.id))
    .sort((a, b) => rank(a) - rank(b))
  return (
    <div className="tree-branch">
      <div className={'tree-caption ' + (selected ? 'selected' : '')}>
        {projects.length || product.drafts.length ? (
          <button
            aria-expanded={open}
            aria-label={(open ? '收起' : '展开') + product.name}
            onClick={() => toggle(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </button>
        ) : (
          <span className="leaf-space" />
        )}
        <Link {...destination(product)}>
          <ProductIcon index={index} />
          <span>{product.name}</span>
        </Link>
      </div>
      {open && projects.length > 0 && (
        <div className="leafs">
          {projects.map((p) => (
            <Link key={p.id} to="/projects/$projectId" params={{ projectId: p.id }} title={p.name}>
              <Folder size={14} />
              <span>{p.name}</span>
              <small>{p.bindings.find((b) => b.productId === product.id)?.version}</small>
            </Link>
          ))}
        </div>
      )}
      {open &&
        product.drafts.map((d) => (
          <Link className="draft-leaf" key={d.id} to="/editions/$draftId" params={{ draftId: d.id }}>
            <BookOpen size={13} />
            {d.label} · 工作稿
          </Link>
        ))}
    </div>
  )
}

function Finder({ nav, close }: { nav: Navigation; close: () => void }) {
  const { data } = useRead<Directory>('directory')
  const [q, filter] = useState('')
  const destination = useDestination()
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const products = nav.products.filter((p) => match(p.name))
  const projects = nav.projects.filter((p) => match(p.name + ' ' + p.task))
  const assets = data?.assets.filter((a) => match(a.name)) ?? []
  return (
    <>
      <label className="finder-field">
        <Search />
        <input
          autoFocus
          placeholder="搜索产品、项目、原件"
          aria-label="搜索产品、项目、原件"
          value={q}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      <div
        className="search-results"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) close()
        }}
      >
        {products.map((p) => (
          <Link key={p.id} {...destination(p)}>
            <Monitor />
            {p.name}
            <small>产品</small>
          </Link>
        ))}
        {projects.map((p) => (
          <Link key={p.id} to="/projects/$projectId" params={{ projectId: p.id }}>
            <Folder />
            {p.name}
            <small>项目</small>
          </Link>
        ))}
        {assets.map((a) => (
          <Link key={a.id} to="/assets/$assetId/$revision" params={{ assetId: a.id, revision: a.revision }}>
            <Box />
            {a.name}
            <small>{a.revision} · 资产</small>
          </Link>
        ))}
        {!products.length && !projects.length && !assets.length && (
          <p className="empty">没有匹配的内容，试试更短的关键词。</p>
        )}
      </div>
    </>
  )
}
function Overlay({
  tool,
  close,
  nav,
}: {
  tool: Exclude<Tool, 'question'>
  close: () => void
  nav: Navigation
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog flyout" aria-describedby={undefined}>
          <div className="heading">
            <Dialog.Title>
              {{ search: '搜索工作台', help: '工作台使用指引', inbox: '待我处理' }[tool]}
            </Dialog.Title>
            <Dialog.Close className="tool" aria-label="关闭">
              <X />
            </Dialog.Close>
          </div>
          {tool === 'search' ? (
            <Finder nav={nav} close={close} />
          ) : tool === 'inbox' ? (
            <div className="search-results">
              {nav.tasks.map((t) => (
                <Link key={t.id} to="/operations/$receiptId" params={{ receiptId: t.id }}>
                  <Bell />
                  {t.name}
                  <small>{t.receipt}</small>
                </Link>
              ))}
              {!nav.tasks.length && <p>暂无待处理事项</p>}
            </div>
          ) : (
            <div className="help-list">
              <h3>查看产品</h3>
              <p>从左侧工作区进入产品，选择版本套餐。点击资产构成的分类，可以查看这一版固定的原件。</p>
              <h3>创建和维护版本</h3>
              <p>
                在「产品管理」新建产品，创建后在详情的各页签逐步完善。后续版本从产品首页新建。已发布版本只读，项目仍按原绑定取用。
              </p>
              <h3>键盘操作</h3>
              <p>⌘ / Ctrl + K 搜索工作台，Alt + J 打开智能助手。切版时用方向键选择，回车确认，Esc 取消。</p>
              <Link to="/assistant" className="link">
                智能助手与运行记录 <ArrowUpRight size={14} />
              </Link>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
const blank: Navigation = {
  projects: [],
  products: [],
  tasks: [],
  contributions: [],
  drafts: [],
  returned: [],
}
export function Workspace({
  children,
  current,
  bad,
}: {
  children: ReactNode
  current?: ReleaseLocation
  bad: boolean
}) {
  const { a, w, suspended } = useWork()
  const location = useLocation()
  const navigate = useNavigate()
  const { productId, projectId, draftId } = useParams({ strict: false })
  const section = location.pathname.split('/')[1] ?? ''
  const { data, error } = useNavigation()
  const nav = error || !data ? blank : data
  const project = nav.projects.find((p) => p.id === projectId)
  const product = nav.products.find((p) => p.id === productId || p.drafts.some((d) => d.id === draftId))
  const draft = product?.drafts.find((d) => d.id === draftId)
  const creating = location.pathname === '/products/new'
  const visibleVersion = !suspended && !bad && product?.releases.find((x) => x.id === current?.releaseId)
  const [tool, set] = useState<Tool>()
  const [collapsed, fold] = useState(false)
  const labels: Record<string, string> = {
    assistant: a.admin && !a.writer ? '系统设置' : '智能助手',
    editions: '版本工作稿',
    accounts: a.admin ? '系统设置' : '个人中心',
    settings: '系统设置',
    profile: '个人中心',
  }
  const page = pages.find(
    (p) => p.to === (section === 'products' || section === 'editions' ? '/' : '/' + section),
  )
  const home = a.writer ? ('/' as const) : a.admin ? ('/accounts' as const) : ('/work' as const)
  const count = nav.tasks.length
  const standalone = nav.projects.filter((x) => x.bindings.length === 0)
  function open(next: Tool) {
    if (suspended || (!a.writer && ['search', 'question'].includes(next))) return
    if (next === 'question' && (!current || bad)) {
      if (projectId) {
        document.getElementById('project-assistant')?.click()
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>('input[name="question"]')?.focus(),
        )
      } else void navigate({ to: '/assistant' })
      return
    }
    set(next === tool ? undefined : next)
  }
  useEffect(() => set(undefined), [location.href, suspended])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('.select-menu[data-state="open"],.calendar-menu[data-state="open"]')
      )
        return
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
        e.preventDefault()
        open('search')
      }
      if (e.altKey && e.code === 'KeyJ') {
        e.preventDefault()
        open('question')
      }
      if (e.key === 'Escape' && tool === 'question') set(undefined)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <Tools.Provider value={{ open, asking: !suspended && tool === 'question' }}>
      <div className={'shell ' + (collapsed ? 'folded ' : '') + (tool === 'question' ? 'asking' : '')}>
        <aside aria-label="工作台导航">
          <Link to={home} aria-label="百工·榫卯首页" className="brand">
            <img width="137" height="30" src="/sunmao-lockup.svg" alt="百工·榫卯" />
          </Link>
          {a.writer && (
            <button className="open-search" onClick={() => open('search')}>
              <Search size={16} />
              搜索工作台<kbd>⌘ K</kbd>
            </button>
          )}
          <nav>
            {pages
              .filter((p) => a.writer || p.to === '/work')
              .map(({ name, to, icon: Icon }) => (
                <Link
                  key={to}
                  className={'nav ' + (page?.to === to ? 'selected' : '')}
                  to={to}
                  aria-label={name}
                  activeOptions={{ exact: true }}
                >
                  <Icon />
                  {name}
                  {to === '/work' && count > 0 && <span className="count">{count}</span>}
                </Link>
              ))}
            {a.admin && (
              <Link className={'nav ' + (labels[section] === '系统设置' ? 'selected' : '')} to="/accounts">
                <Settings />
                系统设置
              </Link>
            )}
          </nav>
          {a.writer && (
            <div className="legend">
              工作区
              <button
                className="tool"
                title="搜索工作区"
                aria-label="搜索工作区"
                onClick={() => open('search')}
              >
                <Search />
              </button>
              <Link className="tool" title="新建产品" to="/products/new" aria-label="新建产品">
                <Plus />
              </Link>
            </div>
          )}
          <div className="tree">
            {nav.products.map((p, i) => (
              <Branch
                key={p.id}
                index={i}
                product={p}
                nav={nav}
                selected={p.id === product?.id || !!project?.bindings.some((x) => x.productId === p.id)}
              />
            ))}
            {standalone.length > 0 && (
              <details>
                <summary>独立项目</summary>
                {standalone.map((p) => (
                  <Link className="nav" to="/projects/$projectId" key={p.id} params={{ projectId: p.id }}>
                    <Folder />
                    {p.name}
                  </Link>
                ))}
              </details>
            )}
          </div>
          <div className="bottom">
            {a.writer && (
              <Link className="nav" to="/assistant">
                <Sparkles />
                智能助手
              </Link>
            )}
          </div>
          <UserCard help={() => open('help')} />
        </aside>
        <div className="desk">
          <header>
            <button
              className="tool collapse"
              title="切换侧栏"
              aria-label="切换侧栏"
              onClick={() => fold(!collapsed)}
            >
              <PanelLeft />
            </button>
            <Link to={home}>{w.config.name}</Link>
            <ChevronRight size={15} />
            {page ? <Link to={page.to}>{page.name}</Link> : labels[section]}
            {creating && (
              <>
                <ChevronRight size={15} />
                <b className="crumb">新建产品</b>
              </>
            )}
            {!bad && (product || project) && (
              <>
                <ChevronRight size={15} />
                <b className="crumb">
                  {(typeof visibleVersion === 'object' && visibleVersion.state !== 'current'
                    ? visibleVersion.info?.name
                    : undefined) ??
                    product?.name ??
                    project?.name}
                </b>
                {draft && <ScrolledVersion key={draft.id} version={draft.label + ' · 工作稿'} />}
                {visibleVersion && <ScrolledVersion key={visibleVersion.id} version={visibleVersion.label} />}
              </>
            )}
            <div className="actions ml-auto">
              {a.writer && (
                <button className="ask-trigger" onClick={() => open('question')}>
                  <Sparkles size={16} />问 AI<kbd>⌥ J</kbd>
                </button>
              )}
              <span className="source">本机模拟</span>
              {a.writer && (
                <button
                  className="tool"
                  title="搜索工作台"
                  aria-label="打开搜索"
                  onClick={() => open('search')}
                >
                  <Search />
                </button>
              )}
              {a.writer && !suspended && <ReleaseDialog current={bad ? undefined : current} />}
              <button className="tool" aria-label="待我处理" title="待我处理" onClick={() => open('inbox')}>
                <Bell />
                {count > 0 && <i />}
              </button>
              <button className="tool" title="使用指引" aria-label="使用指引" onClick={() => open('help')}>
                <CircleHelp />
              </button>
            </div>
          </header>
          <main>
            {w.config.announcement && (
              <div className="workspace-announcement">
                <Bell size={15} />
                {w.config.announcement}
              </div>
            )}
            {a.writer ||
            (!bad && section === '') ||
            ['work', 'accounts', 'profile', 'settings'].includes(section) ||
            (a.admin && section === 'assistant') ? (
              children
            ) : (
              <section className="stack">
                <h1>当前账号没有此页面的访问权限</h1>
                <Link to={home} className="link">
                  {a.admin ? '进入账号管理' : '进入我的工作'}
                </Link>
              </section>
            )}
            <footer>
              <span>产品标准与资产工作台</span>
              <span>本机合成数据　·　仅用于体验</span>
            </footer>
          </main>
        </div>
        {!suspended && tool && tool !== 'question' && (
          <Overlay nav={nav} tool={tool} close={() => set(undefined)} />
        )}
      </div>
    </Tools.Provider>
  )
}
