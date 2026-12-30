import { Feedback } from '@/components/ui/feedback'
import { ViewMemory } from './shared/HistoryView'
import { Workspace } from './shared/Workspace'
import { lazy, Suspense } from 'react'
import { SessionGate, useWork } from './work/Session'
const MyWork = lazy(() => import('./work/MyWork'))
const Notes = lazy(() => import('./work/Notes'))
const Settings = lazy(() => import('./settings/Settings'))
import {
  Navigate,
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
  return <Navigate to="/work" replace />
}
function DirectoryHome() {
  const products = useRead<{ items: Row[] }>('products')
  if (products.error) return <State error={products.error} retry={() => void products.refetch()} />
  return products.data ? <Products rows={products.data.items} /> : <State />
}
const root = createRootRoute({ component: Layout, notFoundComponent: Invalid })
const home = createRoute({ getParentRoute: () => root, path: '/', component: Home })
const directory = createRoute({ getParentRoute: () => root, path: '/products', component: DirectoryHome })
const notes = createRoute({ getParentRoute: () => root, path: '/work/notes', component: Notes })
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
  return <Settings area={a.admin ? 'accounts' : 'profile'} />
}
const accounts = createRoute({ getParentRoute: () => root, path: '/accounts', component: AccountLanding })
const profile = createRoute({
  getParentRoute: () => root,
  path: '/profile',
  component: () => <Settings area="profile" />,
})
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

const CreateAsset = lazy(() => import('./studio/library/Editor').then((m) => ({ default: m.CreatePage })))
const EditAsset = lazy(() => import('./studio/library/Editor').then((m) => ({ default: m.EditPage })))
const ReadAsset = lazy(() => import('./studio/library/Views').then((m) => ({ default: m.ReadPage })))
const AssetHistory = lazy(() => import('./studio/library/Views').then((m) => ({ default: m.HistoryPage })))

function PersonalAsset() {
  const { a } = useWork()
  const { item, version } = useParams({ strict: false })
  const path = useLocation({ select: (l) => l.pathname })
  if (!a.personalLibrary) return <Invalid />
  if (path === '/assets/new' || path.startsWith('/assets/new/')) return <CreateAsset />
  if (!item || !validId(item)) return <Invalid />
  if (path.startsWith('/assets/edit/')) return <EditAsset key={item} id={item} />
  if (path.startsWith('/assets/history/')) return <AssetHistory key={item} id={item} />
  return <ReadAsset key={item} id={item} version={version} />
}
const assets = createRoute({ getParentRoute: () => root, path: '/assets', component: Assets })
const createAsset = createRoute({ getParentRoute: () => root, path: '/assets/new', component: PersonalAsset })
const assetTypeForm = createRoute({
  getParentRoute: () => root,
  path: '/assets/new/$assetType',
  component: PersonalAsset,
})
const readAsset = createRoute({
  getParentRoute: () => root,
  path: '/assets/view/$item',
  component: PersonalAsset,
})
const fixedAsset = createRoute({
  getParentRoute: () => root,
  path: '/assets/view/$item/version/$version',
  component: PersonalAsset,
})
const editAsset = createRoute({
  getParentRoute: () => root,
  path: '/assets/edit/$item',
  component: PersonalAsset,
})
const assetHistory = createRoute({
  getParentRoute: () => root,
  path: '/assets/history/$item',
  component: PersonalAsset,
})
const productOriginals = createRoute({
  getParentRoute: () => root,
  path: '/assets/products',
  component: Assets,
})
const originalHistory = createRoute({
  getParentRoute: () => root,
  path: '/assets/$assetId/$revision/history',
  component: () => {
    const { assetId, revision } = originalHistory.useParams()
    return validId(assetId) && validId(revision) ? (
      <OriginalPage id={assetId} revision={revision} key={assetId + revision} history />
    ) : (
      <Invalid />
    )
  },
})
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
    createAsset,
    assetTypeForm,
    readAsset,
    fixedAsset,
    editAsset,
    assetHistory,
    original,
    productOriginals,
    originalHistory,
    assistantPage,
    home,
    directory,
    notes,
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
