import { useState, type ReactNode } from 'react'
import { Select } from '@/components/ui/select'
import { Input, CommandForm } from '@/work/Forms'
import { Panel } from '@/shared/ui'
import { costSummary, type Inbox } from './model'

const amount = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })

export function CostReview({ d, project }: { d: Inbox; project: ReactNode }) {
  const [selected, choose] = useState('')
  const groups = [...new Set(d.costs.map((c) => JSON.stringify([c.project, c.period])))]
  const key = groups.includes(selected) ? selected : groups[0]
  const rows = d.costs.filter((c) => JSON.stringify([c.project, c.period]) === key)
  const group = rows[0]
  const summary = group && costSummary(d, group.project, group.period)
  const name = (id: string) => d.projects.find((p) => p.id === id)?.name ?? '待核项目'
  return (
    <Panel
      title="投入分摊"
      action={
        key && (
          <Select aria-label="查看投入期间" value={key} onValueChange={choose}>
            {groups.map((pair) => {
              const [projectId, period] = JSON.parse(pair)
              return (
                <option key={pair} value={pair}>
                  {name(projectId)} · {period}
                </option>
              )
            })}
          </Select>
        )
      }
    >
      <p>按原始记录填总量，再按比例分摊。已含在实施中的人时只记一次，等待时长与费用单列。</p>
      <CommandForm
        op="registerCost"
        label="登记分摊"
        clear
        onSaved={(f) => choose(JSON.stringify([f.project, f.period]))}
        checks={{ share: (value) => (Number(value) > 0 ? undefined : '分摊比例须大于 0') }}
      >
        {project}
        <Input name="source" label="原始工时编号" />
        <Input name="period" label="归属期间" />
        <Input name="saved" type="number" step="any" label="开发节约人时" />
        <Input name="maintenance" type="number" step="any" min={0} optional label="维护增加人时，未知留空" />
        <Input name="share" type="number" step="any" max={100} label="分摊百分比" />
        <details className="project-identifiers">
          <summary>费用、等待与同类任务对照（选填）</summary>
          <div className="registration-fields">
            <Input
              name="bill"
              type="number"
              step="any"
              min={0}
              label="可归属费用合计（元，含模型账单）"
              optional
            />
            <Input name="waiting" type="number" step="any" min={0} label="等待时长（小时）" optional />
            <Input name="retry" type="number" step="any" min={0} label="其中返工与失败重试人时" optional />
            <Select field name="quality" aria-label="质量对照">
              {['待核', '质量相当', '质量退化', '样本不可比'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
            <Input name="comparison" label="同类任务与质量依据" optional />
          </div>
          <small>核对业务域、难度、任务类型、人员熟悉度和质量底线，注明澄清、适配、支持或排除原因。</small>
        </details>
      </CommandForm>
      {summary && (
        <div className="initial-outline">
          <b>同项目同期间 · 通过验收 {summary.passed} 项</b>
          <p>
            {summary.amount === undefined ? '费用待补齐' : '可归属费用 ' + amount(summary.amount) + ' 元'}
            {' · '}
            {summary.unit === undefined ? '单位成本待核' : '单位成本 ' + amount(summary.unit) + ' 元 / 项'}
          </p>
          {!summary.comparable && <small>质量、可比依据或维护投入尚不满足对照条件，暂不判断提效。</small>}
        </div>
      )}
      {rows.map((c) => (
        <div key={c.source}>
          <div className="line">
            <span>
              {c.source} · {c.period} · {name(c.project)} · {c.share}%
            </span>
            <b>
              {c.maintenance === undefined
                ? '维护未知，净值待核 · 开发差额 ' + (c.saved * c.share) / 100 + ' 人时'
                : (c.saved < c.maintenance ? '净增加 ' : c.saved === c.maintenance ? '净变化 ' : '净减少 ') +
                  amount((Math.abs(c.saved - c.maintenance) * c.share) / 100) +
                  ' 人时'}
            </b>
          </div>
          <small>
            {c.quality ?? '待核'}　{c.comparison}
            {c.waiting !== undefined && ' · 等待 ' + amount((c.waiting * c.share) / 100) + ' 小时'}
            {c.retry !== undefined && ' · 其中返工与重试 ' + amount((c.retry * c.share) / 100) + ' 人时'}
          </small>
        </div>
      ))}
    </Panel>
  )
}
