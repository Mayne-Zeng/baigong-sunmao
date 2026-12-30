import { ActionTips } from '@/components/ui/ActionTips'
import { useView } from './HistoryView'
import { UserCard } from './UserCard'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, useLinkProps, useLocation, useNavigate, useParams } from '@tanstack/react-router'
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
  MessageSquareText,
  Monitor,
  Network,
  NotebookPen,
  PanelLeft,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  CircleHelp,
  X,
} from 'lucide-react'
import { useWork } from '@/work/Session'
import { canOwnProduct, type BusinessRole } from '@/work/types'
import { ReleaseDialog } from '@/components/ReleaseDialog'
import type { ReleaseLocation } from '@/location'
import { useDestination, useNavigation, type Navigation, type ProjectSummary } from './navigation'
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
const Tools = createContext<{
  open: (tool: Tool) => void
  asking: boolean
  projectTab?: string
  openProjectTab: (tab: string | undefined) => void
  setAssistantScope: (product?: string) => void
}>({
  openProjectTab: () => {},
  setAssistantScope: () => {},
  open: () => {},
  asking: false,
})
export const useTools = () => useContext(Tools)
const pages = [
  { name: '我的工作', to: '/work', icon: House },
  { name: '产品管理', to: '/products', icon: LayoutGrid },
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
      data-fn-tip="回到页首切换版本"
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
function Branch({ name, current, child, caption, children }: {
  name: string
  current: boolean
  child?: string
  caption: ReactNode
  children: ReactNode
}) {
  const [open, toggle] = useState(current || !!child)
  useEffect(() => {
    if (current || child) toggle(true)
  }, [current, child])
  return (
    <div className="tree-branch">
      <div className={current ? 'tree-caption selected' : 'tree-caption'}>
        <button type="button" aria-expanded={open} aria-label={(open ? '收起' : '展开') + name}
          data-fn-tip={open ? '收起目录' : '展开目录'} onClick={() => toggle(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
        </button>
        {caption}
      </div>
      {open && <div className="leafs">{children}</div>}
    </div>
  )
}

function ProjectBranch({ project, current, chat }: { project: ProjectSummary; current: boolean; chat: boolean }) {
  const navigate = useNavigate()
  const { openProjectTab } = useTools()
  const target = { to: '/projects/$projectId' as const, params: { projectId: project.id } }
  // The detail and conversation share a route. Only the visible destination is current.
  const link = useLinkProps({
    ...target,
    onClick(event) {
      if (!current || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      openProjectTab(undefined)
    },
  })
  return (
    <Branch name={project.name} current={current && !chat} child={chat ? 'chat' : undefined}
      caption={
        <a {...link} className="project-caption" aria-current={current && !chat ? 'page' : undefined}
          data-status={current && !chat ? 'active' : undefined} data-fn-tip={project.name}>
          <span className="tile"><Folder size={14} /></span>
          <span>{project.name}</span>
          {project.bindings.length === 1 && <small>{project.bindings[0]!.version}</small>}
        </a>
      }>
      <button type="button" aria-label={project.name + '的 AI 会话'} aria-current={chat ? 'page' : undefined}
        onClick={() => current ? openProjectTab('交付智能体')
          : void navigate({ ...target, state: { projectConversation: project.id } })}>
        <MessageSquareText size={14} />AI 会话
      </button>
    </Branch>
  )
}

function Finder({ nav, close }: { nav: Navigation; close: () => void }) {
  const { w } = useWork()
  const { data, error } = useRead<Directory>(
    w.identity && !nav.products.some((p) => p.assetsEnabled) ? 'definitions' : 'directory',
  )
  const [q, filter] = useState('')
  const destination = useDestination()
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const products = nav.products.filter((p) => match(p.name))
  const projects = nav.projects.filter((p) => match(p.name + ' ' + p.task))
  const assets = error ? [] : data?.assets.filter((a) => match(a.name)) ?? []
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
  const { w, a } = useWork()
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
          ) : w.identity ? (
            <div className="help-list">
              <h3>我的工作与产品管理</h3>
              <p>工作区可切换产品和项目。展开产品可继续编辑工作稿。点右上角的笔记本图标打开个人备忘录。选择产品后，负责人和协作者可以编写版本草稿。其他成员可以查看基本信息和已发布版本。</p>
              <h3>个人中心</h3>
              <p>点击左下角头像可修改密码、查看本人记录或退出登录。点击齿轮打开设置。</p>
              {a.admin && (
                <>
                  <h3>账号管理</h3>
                  <p>
                    新增账号后可设置系统角色，产品负责人和项目负责人可同时勾选。业务角色不会自动取得具体产品或项目的管理权。
                  </p>
                </>
              )}
              <h3>操作记录</h3>
              <p>
                {a.admin ? '可切换全部成员和仅看本人。' : '这里仅显示本人的操作。'}
                点击「查看回执」可追溯具体操作。
              </p>
              <Link
                to="/settings/$area"
                params={{ area: 'audit' }}
                hash="mine"
                onClick={close}
                className="link"
              >
                我的操作记录 <ArrowUpRight size={14} />
              </Link>
            </div>
          ) : (
            <div className="help-list">
              <h3>查看产品</h3>
              <p>
                在左侧工作区切换产品或项目，展开目录可打开对应的 AI 会话。「产品资产」查看最新原件，「整版清单」查看本版的固定修订。右上角的版本链接可复制或打开指定版本。
              </p>
              <h3>创建和维护版本</h3>
              <p>
                在「产品管理」新建产品，创建后在详情的各页签逐步完善。后续版本从产品首页新建。已发布版本只读，项目仍按原绑定取用。
              </p>
              <h3>智能助手</h3>
              <p>右上角的智能助手在产品中查本版依据，项目中打开交付智能体，其他页面进入完整会话。</p>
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
  const { a, w, s, suspended } = useWork()
  const location = useLocation()
  const navigate = useNavigate()
  const { productId, projectId, draftId } = useParams({ strict: false })
  const section = location.pathname.split('/')[1] ?? ''
  const view=location.pathname.split('/')[2]
  const assetCrumb=w.identity&&section==='assets'&&view?
    (location.pathname.endsWith('/history')||view==='history'?'版本历史':
      view==='new'?'新建资产':view==='products'?'产品原件':view==='edit'?'编辑资产':view==='view'?'资产详情':'产品原件'):undefined
  const { data, error, refetch } = useNavigation()
  const nav = error || !data ? blank : data
  const project = nav.projects.find((p) => p.id === projectId)
  const product = nav.products.find((p) => p.id === productId || p.drafts.some((d) => d.id === draftId))
  const draft = product?.drafts.find((d) => d.id === draftId)
  const creating = location.pathname === '/products/new'
  const visibleVersion = !suspended && !bad && product?.releases.find((x) => x.id === current?.releaseId)
  const [tool, set] = useState<Tool>()
  const [collapsed, fold] = useState(false)
  const localAssets = a.personalLibrary || nav.products.some((product) => product.assetsEnabled)
  const visiblePages = pages.filter((p) => w.identity
    ? p.to === '/products' || p.to === '/work' || (localAssets && p.to === '/assets')
    : a.writer || p.to === '/work')
  const labels: Record<string, string> = {
    assistant: a.admin && !a.writer ? '系统设置' : '智能助手',
    editions: '版本工作稿',
    accounts: '设置',
    settings: '设置',
    profile: '设置',
  }
  const page = pages.find(
    (p) => p.to === (section === 'products' || section === 'editions' ? '/products' : '/' + section),
  )
  const home = '/work' as const
  const count = nav.tasks.length
  const destination = useDestination()
  const initial = section === 'projects' ? 'project' : ['products', 'editions', 'assistant'].includes(section)
    ? 'product' : a.businessRoles?.[0] ?? 'product'
  const [mode, switchMode] = useView<BusinessRole>('workspace-mode', initial, false)
  // Location state and pathname arrive together, before the project's route params can settle.
  const projectChat = location.state.projectConversation
  const [projectTab, openProjectTab] = useView<string | undefined>('project-section',
    projectChat && location.pathname === '/projects/' + projectChat ? '交付智能体' : undefined, false)
  const [assistantScope, setAssistantScope] = useState<string>()
  const canChat = !w.identity && a.writer
  const projectUnavailable = mode === 'project' && w.identity
  const atObject = !!(draftId || productId || projectId)
  const inVersion = !bad && !!(visibleVersion || draft)
  // A pending or missing navigation record cannot change a scoped route into a general chat.
  const assistantBlocked =
    suspended ||
    bad ||
    !!(
      (current && !visibleVersion) ||
      (draftId && !draft) ||
      (productId && !product) ||
      (projectId && !project)
    )
  const assistantTip = assistantBlocked
    ? '暂时无法核对当前页面的助手范围'
    : inVersion
      ? '查找当前版本的依据'
      : project
        ? '打开本项目的交付智能体'
        : section === 'assistant'
          ? '定位到提问框'
          : '打开完整会话'
  function open(next: Tool) {
    if (suspended || (!a.writer && (next === 'question' || (!w.identity && next === 'search')))) return
    if (next === 'question' && assistantBlocked) return
    if (next === 'question' && !inVersion) {
      if (section === 'assistant') {
        document.querySelector<HTMLTextAreaElement>('.assistant-page textarea[name="question"]')?.focus()
      } else if (project) {
        openProjectTab('交付智能体')
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>('input[name="question"]')?.focus(),
        )
      } else void navigate({ to: '/assistant', state: (prev) => ({ ...prev, assistantProduct: productId }) })
      return
    }
    set(next === tool ? undefined : next)
  }
  useEffect(() => set(undefined), [location.href, suspended])
  useEffect(() => {
    if (assistantBlocked) set((active) => (active === 'question' ? undefined : active))
  }, [assistantBlocked])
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
    <Tools.Provider value={{ open, asking: !assistantBlocked && tool === 'question',
      projectTab, openProjectTab, setAssistantScope }}>
      {!suspended && <ActionTips />}
      <div
        className={
          'shell ' +
          (visiblePages.length ? '' : 'compact-shell ') +
          (collapsed ? 'folded ' : '') +
          (tool === 'question' ? 'asking' : '')
        }
      >
        <aside aria-label="工作台导航">
          <Link to={home} aria-label="百工·榫卯首页" className="brand">
            <img width="137" height="30" src="/sunmao-lockup.svg" alt="百工·榫卯" />
          </Link>
          {a.writer && (
            <button
              className="open-search"
              data-fn-tip="搜索工作台 · Ctrl / ⌘ + K"
              onClick={() => open('search')}
            >
              <Search size={16} />
              搜索工作台<kbd>⌘ K</kbd>
            </button>
          )}
          <nav>
            {visiblePages.map(({ name, to, icon: Icon }) => (
              <Link
                key={to}
                className={'nav ' + (!atObject && page?.to === to ? 'selected' : '')}
                to={to}
                aria-label={name}
                activeOptions={{ exact: true }}
              >
                <Icon />
                {name}
                {to === '/work' && count > 0 && <span className="count">{count}</span>}
              </Link>
            ))}
          </nav>
          {(a.writer || w.identity) && (
            <>
              <div className="legend">
                工作区
                {!projectUnavailable && (
                  <button className="tool" data-fn-tip="搜索工作区" aria-label="搜索工作区" onClick={() => open('search')}>
                    <Search />
                  </button>
                )}
                {mode === 'product' && canOwnProduct(a, s.presetEnabled) && (
                  <Link className="tool" data-fn-tip="新建产品" to="/products/new" aria-label="新建产品">
                    <Plus />
                  </Link>
                )}
              </div>
              <div className="workspace-modes" role="group" aria-label="工作区模式">
                <button type="button" aria-pressed={mode === 'product'} onClick={() => switchMode('product')}>
                  <Monitor size={14} />产品
                </button>
                <button type="button" aria-pressed={mode === 'project'} onClick={() => switchMode('project')}>
                  <FolderKanban size={14} />项目
                </button>
              </div>
            </>
          )}
          <div className="tree">
            {projectUnavailable ? (
              <p className="tree-note">项目工作区尚未接入</p>
            ) : error ? (
              <div className="tree-note">目录暂时无法读取 <button className="link" onClick={() => void refetch()}>重试</button></div>
            ) : !data ? (
              <p className="tree-note">正在读取工作区…</p>
            ) : mode === 'project' ? (
              nav.projects.length ? nav.projects.map((p) => (
                <ProjectBranch key={p.id} project={p} current={p.id === project?.id}
                  chat={p.id === project?.id && projectTab === '交付智能体'} />
              )) : <p className="tree-note">暂无可访问的项目</p>
            ) : nav.products.length ? nav.products.map((p, i) => {
              const selected = p.id === product?.id
              const chat = canChat && section === 'assistant' && p.id === assistantScope
              const target = destination(p)
              // With no release the product page resolves the draft. Its child owns the draft URL.
              const parent = target.to === '/editions/$draftId'
                ? { to: '/products/$productId' as const, params: { productId: p.id } } : target
              return (
                <Branch key={p.id} name={p.name} current={selected && !draft}
                  child={chat ? 'chat' : selected ? draft?.id : undefined}
                  caption={
                    <Link {...parent} activeOptions={{ exact: true }} data-fn-tip={p.name}>
                      <ProductIcon index={i} />
                      <span>{p.name}</span>
                    </Link>
                  }>
                  {p.drafts.map((d) => (
                    <Link key={d.id} className="draft-leaf" to="/editions/$draftId" params={{ draftId: d.id }}>
                      <BookOpen size={14} /><span>{d.label} · 工作稿</span>
                    </Link>
                  ))}
                  {canChat ? (
                    <button type="button" aria-label={p.name + '的 AI 会话'} aria-current={chat ? 'page' : undefined}
                      onClick={() => void navigate({ to: '/assistant', state: { assistantProduct: p.id } })}>
                      <MessageSquareText size={14} />AI 会话
                    </button>
                  ) : <span className="tree-note">AI 会话尚未接入</span>}
                </Branch>
              )
            }) : (a.writer || w.identity) && <p className="tree-note">暂无可访问的产品</p>}
          </div>
          <UserCard help={() => open('help')} />
        </aside>
        <div className="desk">
          <header>
            <button
              className="tool collapse"
              data-fn-tip="切换侧栏"
              aria-label="切换侧栏"
              onClick={() => fold(!collapsed)}
            >
              <PanelLeft />
            </button>
            <Link to={home}>{w.config.name}</Link>
            <ChevronRight size={15} />
            {page ? <Link to={section==='assets'&&location.state.libraryPath==='/assets/products'?'/assets/products':page.to} state={section==='assets'&&location.state.libraryKey?{restoreView:{key:location.state.libraryKey,path:location.state.libraryPath??'/assets'}}:undefined}>{page.name}</Link> : labels[section]}
            {assetCrumb&&<><ChevronRight size={15}/><b className="crumb">{assetCrumb}</b></>}
            {location.pathname === '/work/notes' && <><ChevronRight size={15} /><b className="crumb">个人备忘录</b></>}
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
                  {(typeof visibleVersion === 'object' && (visibleVersion.state !== 'current' || product?.canEdit !== undefined)
                    ? visibleVersion.info?.name
                    : undefined) ??
                    product?.name ??
                    project?.name}
                </b>
                {draft && <ScrolledVersion key={draft.id} version={draft.label + ' · 工作稿'} />}
                {visibleVersion && <ScrolledVersion key={visibleVersion.id} version={visibleVersion.label} />}
              </>
            )}
            <div className="actions ml-auto" data-fn>
              {a.writer && (
                <button
                  className="ask-trigger"
                  aria-label="智能助手"
                  disabled={assistantBlocked}
                  aria-keyshortcuts="Alt+J"
                  data-fn-tip={assistantTip + ' · Alt + J'}
                  onClick={() => open('question')}
                >
                  <Sparkles size={16} />
                  智能助手<kbd aria-hidden>⌥ J</kbd>
                </button>
              )}
              <span className="source">{w.identity ? '本地账号' : '本机模拟'}</span>
              {(a.writer || w.identity) && (
                <button
                  className="tool"
                  data-fn-tip="搜索工作台"
                  aria-label="打开搜索"
                  onClick={() => open('search')}
                >
                  <Search />
                </button>
              )}
              <Link
                className="tool"
                to="/work/notes"
                aria-label="打开个人备忘录"
                data-fn-tip="个人备忘录"
                onClick={(event) => {
                  if (location.pathname === '/work/notes') event.preventDefault()
                }}
              >
                <NotebookPen aria-hidden />
              </Link>
              {(a.writer || w.identity) && !suspended && (
                <ReleaseDialog
                  current={visibleVersion ? current : undefined}
                  draft={bad ? undefined : draft?.id}
                />
              )}
              {!w.identity && (
                <button
                  className="tool"
                  aria-label="待我处理"
                  data-fn-tip="待我处理"
                  onClick={() => open('inbox')}
                >
                  <Bell />
                  {count > 0 && <i />}
                </button>
              )}
              <button
                className="tool"
                data-fn-tip="使用指引"
                aria-label="使用指引"
                onClick={() => open('help')}
              >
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
            section === 'work' ||
            (w.identity && (['products', 'editions'].includes(section) || (section === 'assets' && localAssets))) ||
            ['accounts', 'profile', 'settings'].includes(section) ||
            (!w.identity && a.admin && section === 'assistant') ? (
              children
            ) : (
              <section className="stack">
                <h1>当前账号没有此页面的访问权限</h1>
                <Link to={home} className="link">
                  进入我的工作
                </Link>
              </section>
            )}
            <footer>
              <span>产品标准与资产工作台</span>
              <span>{w.identity ? '本地账号服务' : '本机合成数据　·　仅用于体验'}</span>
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
