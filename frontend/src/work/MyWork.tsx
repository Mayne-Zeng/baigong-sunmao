import { Link } from '@tanstack/react-router'
import { ArrowRight, Boxes, ChevronRight, ClipboardCheck, Files, FolderKanban, NotebookPen, PackageCheck, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader, State } from '@/shared/ui'
import { modeNames, useDestination, useNavigation, type ProductSummary } from '@/shared/navigation'
import { ProductIcon } from '@/shared/Workspace'
import { useWork } from './Session'
import { canOwnProduct } from './types'
import './work.css'

function responsibility(p: ProductSummary, account: string) {
  if (p.canManage ?? (p.ownerRef === account)) return '负责人'
  if (p.membership === 'editor') return '协作者'
  if (p.membership === 'member') return '产品成员'
}

export default function MyWork() {
  const { a, w, s } = useWork()
  const directory = useNavigation()
  const destination = useDestination()
  if (!directory.data || directory.error)
    return <State error={directory.error} retry={() => void directory.refetch()} />
  const { products, projects, tasks } = directory.data
  const mine = products.filter((p) => responsibility(p, a.id))
  const owned = mine.filter((p) => responsibility(p, a.id) === '负责人').length
  const metrics = [
    { label: '我负责的产品', count: owned, icon: Boxes },
    { label: '我参与的产品', count: mine.length - owned, icon: Users },
    { label: '版本工作稿', count: mine.reduce((sum, p) => sum + p.drafts.length, 0), icon: Files },
    { label: '已发布产品', count: mine.filter((p) => p.releases.length).length, icon: PackageCheck },
  ]
  const connected = !w.identity && a.writer
  return (
    <div className="work-home">
      <PageHeader title="我的工作">
        <Button asChild variant="outline">
          <Link to="/work/notes"><NotebookPen />个人备忘录</Link>
        </Button>
        {a.admin && <Button asChild variant="outline"><Link to="/accounts">账号管理</Link></Button>}
        {canOwnProduct(a, s.presetEnabled) && <Button asChild><Link to="/products/new"><Plus />新建产品</Link></Button>}
      </PageHeader>
      <section className="work-stats panel" aria-label="我的产品统计">
        {metrics.map(({ label, count, icon: Icon }) => (
          <div key={label}>
            <span><Icon size={19} /></span>
            <div><p>{label}</p><strong>{count}</strong></div>
          </div>
        ))}
      </section>
      <div className="work-columns">
        <section className="work-products panel">
          <div className="bar" data-fn>
            <h2>我的产品 <span className="count">{mine.length}</span></h2>
            {(a.writer || w.identity) && <Link className="link" to="/products">产品管理 <ArrowRight size={14} /></Link>}
          </div>
          {mine.length ? (
            <div className="work-scroll">
              {mine.map((p) => {
                const target = destination(p)
                const release = target.to === '/products/$productId/releases/$releaseId'
                  ? p.releases.find((r) => r.id === target.params.releaseId) : undefined
                const draft = target.to === '/editions/$draftId' ? target.params.draftId : undefined
                const version = release ?? p.drafts.find((d) => d.id === draft)
                const otherDrafts = p.drafts.filter((d) => d.id !== draft)
                return (
                  <div className="work-product" key={p.id}>
                    <Link {...target} className="work-product-open">
                      <ProductIcon index={products.indexOf(p)} />
                      <div>
                        <div className="work-product-name">
                          <b>{p.name}</b><span>{responsibility(p, a.id)}</span>
                        </div>
                        <p>{modeNames[p.mode]}{p.team && ' · ' + p.team}</p>
                      </div>
                      <span className="work-version">
                        {version && <b>{version.label}</b>}
                        <small data-state={version?.state}>
                          {draft ? '工作稿' : release ? (release.state === 'current' ? '已发布' : '历史版') : '未发布'}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </Link>
                    {otherDrafts.length > 0 && (
                      <div className="work-drafts" data-fn>
                        <span>{draft ? '其他工作稿' : '工作稿'}</span>
                        {otherDrafts.map((d) => (
                          <Link to="/editions/$draftId" params={{ draftId: d.id }} key={d.id}
                            aria-label={p.name + ' ' + d.label + ' 工作稿'} data-fn-tip={'继续编辑 ' + p.name + ' ' + d.label}>
                            {d.label}<ArrowRight size={13} />
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : <div className="work-empty"><Boxes size={24} /><p>暂无负责或参与的产品</p></div>}
        </section>
        <div className="work-side">
          <section className="panel">
            <div className="bar">
              <h2><ClipboardCheck size={17} />回流待办 {connected && <span className="count">{tasks.length}</span>}</h2>
            </div>
            {connected && tasks.length ? (
              <div className="work-scroll">
                {tasks.map((t) => (
                  <Link className="work-item" key={t.id} to="/operations/$receiptId" params={{ receiptId: t.id }}>
                    <b>{t.name}</b><span>继续核实 <ChevronRight size={14} /></span>
                  </Link>
                ))}
              </div>
            ) : <p className="work-muted">{w.identity ? '项目回流尚未接入' : '暂无待核实差异'}</p>}
          </section>
          <section className="panel">
            <div className="bar" data-fn>
              <h2><FolderKanban size={17} />我的项目 {connected && <span className="count">{projects.length}</span>}</h2>
              {connected && <Link to="/projects" className="link">项目管理 <ArrowRight size={14} /></Link>}
            </div>
            {connected && projects.length ? (
              <div className="work-scroll">
                {projects.map((project) => (
                  <Link key={project.id} className="work-item" to="/projects/$projectId" params={{ projectId: project.id }}>
                    <div><b>{project.name}</b><p>{project.task}</p></div><ChevronRight size={16} />
                  </Link>
                ))}
              </div>
            ) : <p className="work-muted">{w.identity ? '项目管理尚未接入' : '暂无参与的项目'}</p>}
          </section>
        </div>
      </div>
    </div>
  )
}
