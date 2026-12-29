import {EntryView} from './EntryEditor'
import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  History,
  Network,
  PenLine,
  Eye,
  FlaskConical,
  ClipboardCheck,
} from 'lucide-react'
import { AssetSkill } from '@/operations/SkillReview'
import { useWork } from '@/work/Session'
import { useRead, useWire } from '@/shared/api'
import type { Page } from '@/shared/wire'
import { State } from '@/shared/ui'
import type { AssetInfo } from '@/product/model'
import { glyphs, kindNames } from '@/product/views'
import { useNavigation } from '@/shared/navigation'
import { RevisionCompare } from './RevisionCompare'
import type { Original } from './model'
export function Reader({ item }: { item: AssetInfo }) {
  const nav = useNavigation()
  const products = nav.data?.products ?? []
  const [previous, compare] = useState('')
  const q = useRead<Original>('assets/' + item.id)
  const { w } = useWork()
  const mine = useWire<Page>(w.identity ? undefined : 'memories')
  const pref = mine.data?.items.find((x) => x.state === 'preference')
  const choice = useWire<import('@/shared/wire').Memory>(pref ? 'memories/' + pref.id : undefined)
  const [selection, set] = useState<string>()
  const [peek, hold] = useState(false)
  const [opened, track] = useState<Set<string>>(new Set())
  const toolbar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const stop = () => hold(false)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [])
  const tab =
    selection ??
    (choice.data?.content === '优先查看关联用途'
      ? '关联'
      : choice.data?.content === '显示原文定位和修订'
        ? '修订'
        : '原文')
  const asset = q.data
  const rev = asset?.revisions.find((v) => v.revision === item.revision)
  const links = products.flatMap((p) =>
    p.releases.flatMap((r) => r.pins.filter((x) => x.id === item.id).map((pin) => ({ p, r, pin }))),
  )
  const Icon = glyphs[item.category]
  if (q.error || !asset || asset.id !== item.id || asset.revision !== item.revision || !rev)
    return (
      <State error={q.error} retry={() => void q.refetch()}>
        {asset ? '当前修订不可用' : '正在读取原件…'}
      </State>
    )
  const active = peek ? '原文' : tab
  const tools = [
    { name: '原文', icon: BookOpen, hint: '查看原文' },
    ...(!w.identity && item.category === 'skill'
      ? [
          { name: '试用', icon: FlaskConical, hint: '具名试用与采用' },
          { name: '评测', icon: ClipboardCheck, hint: '技能评测' },
        ]
      : []),
    ...(w.identity ? [] : [{ name: '关联', icon: Network, hint: '关联套餐 · ' + links.length }]),
    { name: '修订', icon: History, hint: '历史修订 · ' + asset.revisions.length },
  ]
  function choose(next: string) {
    hold(false)
    set(next === tab ? '原文' : next)
    track((prev) => new Set([...prev, next]))
  }
  return (
    <section
      className="panel original-card"
      data-peek={peek || undefined}
      aria-label={item.name + ' 原件阅读'}
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          tab === '原文' ||
          document.querySelector('.select-menu,.calendar-menu,[role="dialog"]')
        )
          return
        event.preventDefault()
        choose('原文')
        toolbar.current?.querySelector<HTMLButtonElement>('button')?.focus()
      }}
    >
      <div className="line">
        <div className="identity">
          <span className="tile">
            <Icon />
          </span>
          <div>
            <b>{item.name}</b> <small className="inline-rev">v{item.revision}</small>{' '}
            <span className="chip green">最新</span>
            <small>
              {kindNames[item.category]}　·　{item.shared ? '公共登记' : '工作台原件'}
            </small>
          </div>
        </div>
        <div
          className="reader-tools"
          ref={toolbar}
          role="toolbar"
          aria-label="原件视图"
          onKeyDown={(event) => {
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,a'))
            const pos = buttons.indexOf(event.target as HTMLElement)
            const offset = event.key === 'ArrowRight' ? 1 : -1
            buttons[
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : (pos + offset + buttons.length) % buttons.length
            ]?.focus()
          }}
        >
          {tools.map(({ name, icon: Tool, hint }) => (
            <button
              key={name}
              type="button"
              className="tool"
              aria-pressed={tab === name}
              data-fn-tip={hint}
              aria-label={name}
              onClick={() => choose(name)}
            >
              <Tool />
            </button>
          ))}
          {tab !== '原文' && (
            <button
              type="button"
              className="tool"
              aria-label="按住看原文"
              data-fn-tip="按住看原文 · 空格"
              aria-pressed={peek}
              onPointerDown={(e) => {
                if (e.button === 0) {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  hold(true)
                }
              }}
              onLostPointerCapture={() => hold(false)}
              onPointerUp={() => hold(false)}
              onPointerCancel={() => hold(false)}
              onKeyDown={(e) => {
                if (e.code === 'Space') {
                  e.preventDefault()
                  hold(true)
                }
              }}
              onKeyUp={(e) => {
                if (e.code === 'Space') {
                  e.preventDefault()
                  hold(false)
                }
              }}
              onBlur={() => hold(false)}
            >
              <Eye />
            </button>
          )}
          <Link
            className="tool"
            data-fn-tip="原件详情"
            aria-label="原件详情"
            to="/assets/$assetId/$revision"
            params={{ assetId: item.id, revision: item.revision }}
          >
            <PenLine />
          </Link>
        </div>
      </div>
      <div className="asset-face" hidden={active !== '原文'}>
        <EntryView kind={item.category} value={rev.body}><div className="original-text">{rev.body}</div></EntryView>
        {item.category === 'knowledge' && links.length > 0 && (
          <>
            <h3>产品与原件关系</h3>
            <div className="knowledge-map">
              <div>{[...new Set(links.map((x) => x.p.name))].join('、')}</div>
              <ArrowRight />
              <div>
                <BookOpen size={17} />
                {item.name}
              </div>
              <ArrowRight />
              <div>{links.length} 个版本引用</div>
            </div>
          </>
        )}
        {rev.files?.map((file) => (
          <details key={file.fileId}>
            <summary>{file.path}</summary>
            <pre>{file.body}</pre>
          </details>
        ))}
      </div>
      {item.category === 'skill' &&
        (['试用', '评测'] as const).map(
          (name) =>
            opened.has(name) && (
              <div key={name} className="asset-face" hidden={active !== name}>
                <AssetSkill id={item.id} revision={item.revision} section={name} />
              </div>
            ),
        )}
      <div className="asset-face" hidden={active !== '关联'}>
        {nav.error ? (
          <State error={nav.error} retry={() => void nav.refetch()} />
        ) : (
          links.map(({ p, r, pin }) => {
            const projects = nav.data?.projects.filter((x) =>
              x.bindings.some((b) => b.productId === p.id && b.releaseId === r.id),
            )
            return (
              <div className="reader-reference" key={r.id}>
                <Link
                  className="line"
                  to="/products/$productId/releases/$releaseId"
                  params={{ productId: p.id, releaseId: r.id }}
                >
                  <b>
                    {p.name} · {r.label}
                  </b>
                  <small>固定修订 {pin.revision} →</small>
                </Link>
                <div className="actions">
                  <small>{projects?.length ? '关联项目' : '暂无关联项目'}</small>
                  {projects?.map((project) => (
                    <Link
                      key={project.id}
                      to="/projects/$projectId"
                      params={{ projectId: project.id }}
                      className="link"
                    >
                      {project.name} <ChevronRight size={14} />
                    </Link>
                  ))}
                </div>
              </div>
            )
          })
        )}
        {!nav.error && !links.length && <State>{nav.data ? '尚无发布版本引用此资产。' : '正在读取引用…'}</State>}
      </div>
      <div className="asset-face" hidden={active !== '修订'}>
        {asset.revisions
          .slice()
          .reverse()
          .map((r) => (
            <div className="line revision-row" key={r.revision}>
              <Link
                className="actions"
                to="/assets/$assetId/$revision"
                params={{ assetId: asset.id, revision: r.revision }}
              >
                {item.name} · {r.revision}
                {r.created && <small>{r.author} · {new Date(r.created).toLocaleString('zh-CN')} · {r.reason}</small>}
                <ChevronRight size={16} />
              </Link>
              {r.revision === rev.revision ? (
                <span className="chip green">当前修订</span>
              ) : (
                <button
                  className="link"
                  aria-expanded={previous === r.revision}
                  onClick={() => compare(previous === r.revision ? '' : r.revision)}
                >
                  {previous === r.revision ? '收起对照' : '与当前修订对照'}
                </button>
              )}
            </div>
          ))}
        {previous && <RevisionCompare key={previous} id={asset.id} previous={previous} current={rev} />}
      </div>
      <div className="line reader-foot">
        <small>
          {rev.files?.length ? rev.files.length + ' 个文件' : '封存原件'}　·　{asset.revisions.length} 份修订
        </small>
        <Link
          to="/assets/$assetId/$revision"
          params={{ assetId: item.id, revision: item.revision }}
          className="link"
        >
          打开原件 <ArrowRight size={15} />
        </Link>
      </div>
    </section>
  )
}
