import { createRootRoute, createRoute, createRouter, Link, useLocation } from '@tanstack/react-router'
import { ArrowLeft, Box } from 'lucide-react'
import { ReleaseDialog } from './components/ReleaseDialog'
import { ServiceStatus } from './components/ServiceStatus'
import { Button } from './components/ui/button'
import { validRelease, type ReleaseLocation } from './location'

function Workbench({ release, invalid }: { release?: ReleaseLocation; invalid?: boolean }) {
  const query = useLocation({ select: location => location.searchStr })
  const badLink = invalid || !!query || (release && !validRelease(release))
  const current = badLink ? undefined : release
  return (
    <>
      <header>
        <div className="container-width flex h-full items-center justify-between">
          <Link to="/" aria-label="百工·榫卯首页"><img width="148" height="32" src="/sunmao-lockup.svg" alt="百工·榫卯" /></Link>
          <span className="flex items-center gap-2 text-sm text-muted"><Box size={17} />工程验证环境</span>
        </div>
      </header>
      <main className="container-width">
        <section className="hero">
          <div className="intro">
            <div className="eyebrow"><span />{badLink ? '地址检查' : current ? '版本套餐' : '产品工作台'}</div>
            <h1>{badLink ? '版本地址无效' : current ? '已定位固定地址' : '产品标准与资产工作台'}</h1>
            {badLink ? <p role="alert">请核对完整地址和标识，或重新定位指定版本。</p>
              : current ? <>
                <dl>
                  <dt>产品标识</dt><dd>{current.productId}</dd>
                  <dt>发布标识</dt><dd>{current.releaseId}</dd>
                </dl>
                <p>尚未核验版本和访问权限，暂不显示业务内容。</p>
              </> : <p>按产品和发布标识定位版本套餐。当前仅开放地址定位与服务检查。</p>}
            <div className="flex items-center gap-3">
              <ReleaseDialog current={current} />
              {(current || badLink) && <Button variant="subtle" asChild><Link to="/"><ArrowLeft />返回首页</Link></Button>}
            </div>
          </div>
          <img src="/joinery.svg" className="joinery" alt="" />
        </section>
        <ServiceStatus />
      </main>
    </>
  )
}

const root = createRootRoute({ notFoundComponent: () => <Workbench invalid /> })
const home = createRoute({ getParentRoute: () => root, path: '/', component: () => <Workbench /> })
const release = createRoute({
  getParentRoute: () => root,
  path: '/products/$productId/releases/$releaseId',
  component: () => <Workbench release={release.useParams()} />,
})
export const router = createRouter({ routeTree: root.addChildren([home, release]), defaultPreload: false })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
