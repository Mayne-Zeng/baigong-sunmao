import { Feedback } from '@/components/ui/feedback'
import { ViewMemory } from './shared/HistoryView'
import { Workspace } from './shared/Workspace'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { SessionGate, useWork } from './work/Session'
const MyWork = lazy(() => import('./work/Forms').then((m) => ({ default: m.MyWork })))
const Profile = lazy(() => import('./settings/Profile').then((m) => ({ default: m.Profile })))
const Settings = lazy(() => import('./settings/Settings'))
import {
  useNavigate,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useLocation,
  useParams,
} from '@tanstack/react-router'

import { validId, validRelease } from './location'
const Products = lazy(() => import('./product/Products').then((m) => ({ default: m.Products })))
const NewProduct = lazy(() => import('./product/ProductInfo').then((m) => ({ default: m.NewProduct })))
const ProductPage = lazy(() => import('./product/ProductPage').then((m) => ({ default: m.ProductPage })))
import { type Row } from './product/model'
import { useRead } from './shared/api'
import { State } from './shared/ui'

const Operations = lazy(() => import('./operations/Operations'))
const Projects = lazy(() => import('./projects/Projects').then((m) => ({ default: m.List })))
const Project = lazy(() => import('./projects/Projects').then((m) => ({ default: m.Detail })))
const Assets = lazy(() => import('./studio/Assets').then((m) => ({ default: m.Assets })))
const OriginalPage = lazy(() => import('./studio/Assets').then((m) => ({ default: m.OriginalPage })))
const AssistantPage = lazy(() => import('./studio/Assets').then((m) => ({ default: m.AssistantPage })))
const Draft = lazy(() => import('./product/ProductPage').then((m) => ({ default: m.DraftPage })))
const ServiceStatus = lazy(() =>
  import('./components/ServiceStatus').then((m) => ({ default: m.ServiceStatus })),
)

function Invalid() {
  return (
    <>
      <h1>版本地址无效</h1>
      <Feedback>请核对完整地址和标识，或重新定位指定版本。</Feedback>
    </>
  )
}
function Layout() {
  const location = useLocation()
  if (location.pathname === '/services' && !location.searchStr)
    return (
      <main className="service-page">
        <Link className="link" to="/">
          返回工作台
        </Link>
        <Suspense fallback={<State />}>
          <Outlet />
        </Suspense>
      </main>
    )
  return (
    <SessionGate>
      <ViewMemory>
        <Shell />
      </ViewMemory>
    </SessionGate>
  )
}
function Shell() {
  const { productId, releaseId } = useParams({ strict: false })
  const query = useLocation({ select: (l) => l.searchStr })
  const current = productId && releaseId ? { productId, releaseId } : undefined
  const bad = !!query || !!(current && !validRelease(current)) || !!(productId && !validId(productId))
  return (
    <Workspace current={current} bad={bad}>
      {bad ? (
        <Invalid />
      ) : (
        <Suspense fallback={<State />}>
          <Outlet />
        </Suspense>
      )}
    </Workspace>
  )
}
function Home() {
  const { a, w } = useWork()
  if (w.identity && !a.admin) return <PersonalHome to="/profile" />
  if (!a.writer) return <PersonalHome to={a.admin ? '/accounts' : '/work'} />
  return <DirectoryHome />
}

function PersonalHome({ to }: { to: '/accounts' | '/work' | '/profile' }) {
  const navigate = useNavigate()
  const requested = useRef<string | null>(null)
  // The root stays mounted while its destination loads. Do not restart the
  // transition on each workspace render or StrictMode effect replay.
  useEffect(() => {
    if (requested.current === to) return
    requested.current = to
    void navigate({ to, replace: true })
  }, [navigate, to])
  return (
    <State>
      {to === '/accounts'
        ? '正在打开账号与权限…'
        : to === '/profile'
          ? '正在打开个人中心…'
          : '正在打开我的工作…'}
    </State>
  )
}
function DirectoryHome() {
  const products = useRead<{ items: Row[] }>('products')
  if (products.error) return <State error={products.error} retry={() => void products.refetch()} />
  return products.data ? <Products rows={products.data.items} /> : <State />
}
const root = createRootRoute({ component: Layout, notFoundComponent: Invalid })
const home = createRoute({ getParentRoute: () => root, path: '/', component: Home })
const newProduct = createRoute({
  getParentRoute: () => root,
  path: '/products/new',
  component: NewProduct,
})
const product = createRoute({
  getParentRoute: () => root,
  path: '/products/$productId',
  component: () => <ProductPage key={product.useParams().productId} {...product.useParams()} />,
})
const release = createRoute({
  getParentRoute: () => root,
  path: '/products/$productId/releases/$releaseId',
  component: () => <ProductPage key={release.useParams().productId} {...release.useParams()} />,
})
const work = createRoute({ getParentRoute: () => root, path: '/work', component: MyWork })
function AccountLanding() {
  const { a } = useWork()
  return a.admin ? <Settings area="accounts" /> : <Profile />
}
const accounts = createRoute({ getParentRoute: () => root, path: '/accounts', component: AccountLanding })
const profile = createRoute({ getParentRoute: () => root, path: '/profile', component: Profile })
const settings = createRoute({
  getParentRoute: () => root,
  path: '/settings/$area',
  component: () => <Settings area={settings.useParams().area} />,
})
const draft = createRoute({
  getParentRoute: () => root,
  path: '/editions/$draftId',
  component: () =>
    validId(draft.useParams().draftId) ? <Draft id={draft.useParams().draftId} /> : <Invalid />,
})
const assets = createRoute({ getParentRoute: () => root, path: '/assets', component: Assets })
const original = createRoute({
  getParentRoute: () => root,
  path: '/assets/$assetId/$revision',
  component: () => {
    const { assetId, revision } = original.useParams()
    return validId(assetId) && validId(revision) ? (
      <OriginalPage key={assetId + ':' + revision} id={assetId} revision={revision} />
    ) : (
      <Invalid />
    )
  },
})
function AssistantLanding() {
  const { a } = useWork()
  return a.admin && !a.writer ? <Settings area="models" /> : <AssistantPage />
}
const assistantPage = createRoute({
  getParentRoute: () => root,
  path: '/assistant',
  component: AssistantLanding,
})
const projects = createRoute({ getParentRoute: () => root, path: '/projects', component: Projects })
const instance = createRoute({
  getParentRoute: () => root,
  path: '/projects/$projectId',
  component: () => {
    const { projectId } = instance.useParams()
    return validId(projectId) ? <Project id={projectId} key={projectId} /> : <Invalid />
  },
})
const finding = createRoute({
  getParentRoute: () => root,
  path: '/operations/$receiptId',
  component: () =>
    validId(finding.useParams().receiptId) ? <Operations key={finding.useParams().receiptId} /> : <Invalid />,
})
const operations = createRoute({ getParentRoute: () => root, path: '/operations', component: Operations })
const services = createRoute({ getParentRoute: () => root, path: '/services', component: ServiceStatus })
export const router = createRouter({
  routeTree: root.addChildren([
    operations,
    finding,
    projects,
    instance,
    assets,
    original,
    assistantPage,
    home,
    newProduct,
    product,
    release,
    services,
    work,
    accounts,
    profile,
    settings,
    draft,
  ]),
  defaultPreload: false,
})
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
