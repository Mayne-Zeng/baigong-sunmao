import type { ReactNode } from 'react'
import { ArrowRight, BookOpen, GitCompareArrows, Info } from 'lucide-react'
import { WorkSplit } from '@/components/ui/workspace'
import { Select } from '@/components/ui/select'
import { date } from './service'
import { canonicalVersion, levels, nextVersion, firstVersion, type Level } from '@/shared/version'

export type VersionRow = {
  version: string
  versionLabel?: string
  reason?: string
  author?: string
  saved?: string
}
export function labelOf(point: {
  versionLabel?: string
  version?: number | string | null
  revision?: string
}) {
  return point.versionLabel ?? 'V' + (point.version ?? point.revision)
}
function summary(text?: string, label?: string) {
  if (!text) return ''
  const version = text.trim().toUpperCase().replace(/^V/, '')
  return canonicalVersion('V' + version) === label ? '' : text
}
export function VersionSuggestion({
  current,
  suggested,
  explain = true,
  override,
  change,
  disabled,
}: {
  current?: string
  explain?: boolean
  suggested?: { level: Level; message: string }
  override?: Level
  change: (v: Level) => void
  disabled?: boolean
}) {
  const level = override ?? suggested?.level ?? 'patch'
  if (current && !suggested) return null
  return (
    <div className="version-suggestion inline-actions">
      <span className="version-result">
        新版本 <strong aria-live="polite">{current ? nextVersion(current, level) : firstVersion}</strong>
      </span>
      {current && suggested && (
        <>
          <Select
            aria-label="变更范围"
            value={level}
            disabled={disabled}
            onValueChange={(v) => change(v as Level)}
          >
            <option value="patch">修正现有内容</option>
            <option value="feature">新增功能或内容</option>
            <option value="major">主版本升级</option>
          </Select>
          {explain && (
            <small>
              {suggested.message}
              {level !== suggested.level && ' · 建议' + levels[suggested.level] + '升级'}
            </small>
          )}
        </>
      )}
    </div>
  )
}
export function AssetTabs({
  details,
  change,
  actions,
}: {
  details: boolean
  change: (v: boolean) => void
  actions?: ReactNode
}) {
  return (
    <div className="tabs asset-tabs">
      <button type="button" aria-pressed={!details} onClick={() => change(false)}>
        资产内容
      </button>
      <button type="button" aria-pressed={details} onClick={() => change(true)}>
        版本信息
      </button>
      {actions && (
        <div className="actions" data-fn>
          {actions}
        </div>
      )}
    </div>
  )
}

export function VersionFacts({
  label,
  author,
  saved,
  reason,
  files,
  links,
}: {
  label: string
  author?: string
  saved?: string
  reason?: string
  files: number
  links: number
}) {
  return (
    <section className="version-facts">
      <h3>{label} · 版本记录</h3>
      <dl className="lib-facts">
        <div>
          <dt>保存人</dt>
          <dd>{author || '未记录'}</dd>
        </div>
        <div>
          <dt>保存时间</dt>
          <dd>{saved ? date(saved) : '未记录'}</dd>
        </div>
        <div>
          <dt>包含内容</dt>
          <dd>
            {files} 个文件{links > 0 ? '，' + links + ' 项引用' : ''}
          </dd>
        </div>
        {summary(reason, label) && (
          <div>
            <dt>变更说明</dt>
            <dd>{reason}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

export function Versions({
  items,
  active,
  base,
  choose,
  compare,
  actions,
  details = false,
  inspect,
  children,
}: {
  items: VersionRow[]
  active: string
  base?: string
  choose: (v: string) => void
  compare: (v: string) => void
  actions: ReactNode
  details?: boolean
  inspect: () => void
  children: ReactNode
}) {
  const current = items.find((row) => row.version === active)!
  const others = items.filter((row) => row.version !== active)
  const mode = details ? 'info' : base ? 'comparison' : 'read'
  const reference = others.find((row) => row.version === base)
  return (
    <WorkSplit
      className="lib-history"
      rail={
        <nav className="lib-timeline" aria-label="版本时间轴">
          <h2>版本记录</h2>
          {items.map((row, i) => (
            <button
              type="button"
              key={row.version}
              aria-pressed={active === row.version}
              onClick={() => choose(row.version)}
            >
              <b>
                {labelOf(row)}
                {i === 0 && <span>当前</span>}
              </b>
              {summary(row.reason, labelOf(row)) && <span title={row.reason}>{row.reason}</span>}
              <small>
                {row.author}
                {row.saved && <time dateTime={row.saved}>{date(row.saved)}</time>}
              </small>
            </button>
          ))}
        </nav>
      }
    >
      <div className="bar history-bar">
        <div className="history-modes" role="group" aria-label="历史视图">
          <button type="button" aria-pressed={mode === 'read'} onClick={() => compare('')}>
            <BookOpen />
            阅读此版
          </button>
          <button
            type="button"
            aria-pressed={mode === 'comparison'}
            disabled={!others.length}
            data-fn-tip={!others.length ? '有两个正式版本后可比较' : undefined}
            onClick={() => compare(base || others[0]!.version)}
          >
            <GitCompareArrows />
            版本比较
          </button>
          <button type="button" aria-pressed={details} onClick={inspect}>
            <Info />
            版本信息
          </button>
        </div>
        <div className="actions" data-fn>
          {actions}
        </div>
      </div>
      {mode === 'comparison' && reference && (
        <div className="history-range inline-actions">
          <span>基准</span>
          <Select searchable aria-label="对比基准" value={base} onValueChange={compare}>
            {others.map((row) => (
              <option key={row.version} value={row.version}>
                {labelOf(row)}
              </option>
            ))}
          </Select>
          <ArrowRight size={16} />
          <strong>{labelOf(current)}</strong>
        </div>
      )}
      <div className="work-scroll-area" key={active + ':' + base + mode}>
        {mode === 'read' && (
          <h2 className="history-reading">
            {labelOf(current)} <span>{summary(current.reason, labelOf(current))}</span>
          </h2>
        )}
        {children}
      </div>
    </WorkSplit>
  )
}
