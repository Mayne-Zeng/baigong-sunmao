import { VersionField } from '@/work/Forms'
import { FormArea, FormInput } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/shared/ui'
import { DateInput } from '@/components/ui/date-input'
import { Select } from '@/components/ui/select'
import { LevelHistory } from './Levels'
import { FindingTrace, FirstMetric, ReuseTrace } from './Trace'
import { useNavigation } from '@/shared/navigation'
import { ProductSummary } from './Summary'
import { ChevronRight } from 'lucide-react'
import { ScopeMetrics } from './ScopeMetrics'
import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { Panel, State } from '@/shared/ui'
import { useRead } from '@/shared/api'
import { useWork } from '@/work/Session'
import { CommandForm, Act, Input } from '@/work/Forms'
import type { Inbox } from './model'
import { SkillReview } from './SkillReview'

function Upgrade({ data }: { data: Record<string, string> }) {
  const [action, set] = useState('暂缓')
  return (
    <CommandForm op="recordChoice" data={data} label="登记决定">
      <Select field name="choice" aria-label="升级决定" value={action} onValueChange={(next) => set(next)}>
        <option>暂缓</option>
        <option>批准升级</option>
        <option>恢复</option>
      </Select>
      <Input name="basis" label="外部决定依据" />
      {action !== '暂缓' && (
        <>
          <Input name="before" label="变更前版本" />
          <Input name="after" label="变更后版本" />
          <Input name="proof" label="实装记录" />
          <Input name="retest" label="兼容与复测依据" />
          <p>仅核对已发布修订和外部批准结果。首次升级需补齐实装与复测记录，恢复需要新的批准。</p>
        </>
      )}
    </CommandForm>
  )
}
function candidateLabel(state: string) {
  return state === '待认领' ? '待核对' : state === '评审中' ? '处理中' : state
}
function Improvements({
  d,
  product,
  filter,
  phase,
  change,
}: {
  d: Inbox
  product: string
  filter: (id: string) => void
  phase: string
  change: (value: string) => void
}) {
  const { a, w } = useWork()
  const { receiptId } = useParams({ strict: false })
  const nav = useNavigation()
  const [execution, selectExecution] = useState('')
  const stateOf = (id: string) => d.candidates.find((c) => c.sources.includes(id))?.state ?? '待处理'
  const portfolio = d.items.filter((i) =>
    receiptId ? i.id === receiptId : !product || i.productId === product,
  )
  const versions = [...new Set(portfolio.map((i) => i.actual))].filter(Boolean)
  const selected = !receiptId && versions.includes(execution) ? execution : ''
  const items = portfolio.filter((i) => !selected || i.actual === selected)
  const matches = (id: string, state: string) =>
    state === '全部' || (state === '待处理' ? stateOf(id) !== '已纳入' : state === stateOf(id))
  return (
    <>
      <div id="findings" className="flow-group">
        <div className="line">
          <h2>回流成果去向</h2>
          {!receiptId && (
            <div className="actions ml-auto">
              <Select value={product} onValueChange={(next) => filter(next)} aria-label="筛选回流产品">
                <option value="">全部产品</option>
                {nav.data?.products.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
              <Select value={selected} onValueChange={selectExecution} aria-label="执行版本筛选">
                <option value="">全部执行版本</option>
                {versions.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </div>
          )}
          <small>{items.length} 份可核对的成果</small>
        </div>
        <div className="panel flow-list">
          {!receiptId && (
            <div className="range">
              {['全部', '待处理', '待认领', '评审中', '待复测', '已纳入'].map((s) => (
                <button key={s} aria-pressed={s === phase} onClick={() => change(s)}>
                  {candidateLabel(s)}{' '}
                  {s === '全部' ? items.length : items.filter((x) => matches(x.id, s)).length}
                </button>
              ))}
            </div>
          )}
          {items
            .filter((item) => receiptId || matches(item.id, phase))
            .map((item) => {
              const existing = d.candidates.find((c) => c.sources.includes(item.id))
              return (
                <details key={item.id} open={!!receiptId}>
                  <summary className="flow-row">
                    <div>
                      <div className="flow-title">
                        <span className={'chip ' + (existing ? 'green' : 'warn')}>
                          {candidateLabel(existing?.state ?? '待处理')}
                        </span>
                        <b>{item.asset}</b>
                      </div>
                      <small>
                        修订 {item.sourceRev} · {item.actual}
                      </small>
                    </div>
                    <div>
                      {item.name}
                      <small>{item.receipt}</small>
                    </div>
                    <div>
                      拟更新 {item.target}
                      <small>修订 {item.targetRev}</small>
                    </div>
                    <span className="link">
                      <span className="flow-closed">查看差异</span>
                      <span className="flow-open">收起差异</span> <ChevronRight size={14} />
                    </span>
                  </summary>
                  <div className="flow-body">
                    <div className="columns">
                      <div>
                        <h3>实际执行　{item.actual}</h3>
                        <pre>{item.executedText}</pre>
                        <p>
                          {item.asset} · {item.sourceRev}
                        </p>
                      </div>
                      <div>
                        <h3>拟更新　{item.target}</h3>
                        <pre>{item.targetText}</pre>
                        <p>
                          {item.asset} · {item.targetRev}
                        </p>
                      </div>
                    </div>
                    <pre>{item.body}</pre>
                    <p>{item.verified ? '项目执行已独立核证' : '提交人已确认共享，项目执行未独立核证'}</p>
                    {item.excerpt && (
                      <>
                        <h3>获准共享的片段</h3>
                        <pre>{item.excerpt}</pre>
                      </>
                    )}
                    <p>核实责任人　{item.assignee}</p>
                    <p>
                      共享稿受众　{item.audience === 'maintainer' ? '仅产品维护人' : '本产品协作者'}　·　
                      {item.condition || '通用条件'}
                    </p>
                    <FindingTrace item={item} />
                    {(item.canPrepare || a.id === item.assignee) && (
                      <CommandForm
                        op="editItem"
                        data={{ id: item.id, seq: String(item.seq) }}
                        label="转交核实"
                      >
                        <Select field name="person" aria-label="转交给">
                          {w.people
                            .filter((x) => x.writer && x.enabled)
                            .map((x) => (
                              <option value={x.id} key={x.id}>
                                {x.displayName}
                              </option>
                            ))}
                        </Select>
                      </CommandForm>
                    )}
                    {item.canPrepare && !existing && (
                      <Act op="compare" data={{ id: item.id, event: item.receipt, project: item.projectId }}>
                        只核对原执行版
                      </Act>
                    )}
                    {item.targetRev === '待定' && (
                      <p role="note">尚无匹配的目标修订。保留原执行差异，待目标确定后再共享。</p>
                    )}
                    {!existing && item.match === 'existing' && (
                      <p>目标原件已包含相同内容，保留来源关联，无需重建候选。</p>
                    )}
                    {!existing && item.match === 'review' && <p>适用条件或规则有变化，需要人工核实差异。</p>}
                    {item.canPrepare &&
                      !existing &&
                      item.match !== 'existing' &&
                      item.targetRev !== '待定' && (
                        <>
                          <CommandForm
                            op="confirmShare"
                            label="确认脱敏候选"
                            data={{
                              id: item.id,
                              seq: String(item.seq),
                              project: item.projectId,
                              event: item.receipt,
                              target: item.destination,
                            }}
                          >
                            {item.suggestion && (
                              <small>已根据本次原件差异整理草稿。请逐行脱敏核对，确认前只对本人可见。</small>
                            )}
                            <FormArea
                              key={item.destination + '-' + item.seq}
                              defaultValue={item.excerpt ?? item.suggestion ?? ''}
                              aria-label="共享稿"
                              name="proposed"
                              required
                              placeholder="核对共享范围，填写脱敏后的可复用内容"
                            />
                          </CommandForm>
                          {d.candidates
                            .filter(
                              (c) =>
                                c.state === '待认领' &&
                                c.canManage &&
                                c.asset === item.assetId &&
                                c.target === item.destination &&
                                c.execution === item.actual &&
                                (c.audience ?? 'product') === (item.audience ?? 'product') &&
                                (c.condition ?? '') === (item.condition ?? ''),
                            )
                            .map((c) => (
                              <CommandForm
                                key={c.id}
                                op="appendSource"
                                data={{
                                  id: c.id,
                                  seq: String(c.seq ?? 1),
                                  source: item.id,
                                  sourceSeq: String(item.seq),
                                  project: item.projectId,
                                  event: item.receipt,
                                  target: item.destination,
                                }}
                                label="合并来源"
                              >
                                <FormArea
                                  name="proposed"
                                  aria-label="补充共享内容"
                                  defaultValue={item.excerpt ?? item.suggestion ?? ''}
                                  placeholder="填写脱敏补充内容。留空只关联来源。"
                                />
                                <label>
                                  <FormInput type="checkbox" name="confirm" required /> 确认适用同一候选　
                                  {c.proposed}
                                </label>
                              </CommandForm>
                            ))}
                        </>
                      )}
                  </div>
                </details>
              )
            })}
          {!items.some((x) => receiptId || matches(x.id, phase)) && <State>该范围暂无成果</State>}
        </div>
      </div>
      {d.candidates
        .filter((c) =>
          receiptId
            ? c.sources.includes(receiptId)
            : ((!product && !selected) || items.some((i) => c.sources.includes(i.id))) &&
              (phase === '全部' || (phase === '待处理' && c.state !== '已纳入') || phase === c.state),
        )
        .map((c) => {
          const sources = d.items.filter((i) => c.sources.includes(i.id) && i.canPrepare)
          const data = {
            id: c.id,
            seq: String(c.seq ?? 1),
            proposalRef: c.proposalRef ?? c.id,
            decisionId: c.decisionId ?? '',
            draft: c.draft ?? '',
            parts: JSON.stringify(c.parts.map((x) => x.text)),
          }
          const target = sources[0]
          const shifted =
            target &&
            !c.draft &&
            ['待认领', '评审中', '已退回', '需重比'].includes(c.state) &&
            target.destination !== c.target
          const retry = {
            ...data,
            target: shifted ? target.destination : c.target,
            recompare: JSON.stringify(sources.map((i) => ({ project: i.projectId, event: i.receipt }))),
          }
          return (
            <Panel
              key={c.id}
              title={
                c.canManage
                  ? '候选 · ' + c.execution + ' · ' + c.sources.length + ' 份来源'
                  : '项目影响 · ' + c.execution
              }
              action={c.canManage && <span className="badge">{candidateLabel(c.state)}</span>}
            >
              {c.proposed && <pre>{c.proposed}</pre>}
              {c.reason && <p>{c.reason}</p>}
              {c.parts.map(
                (part, i) =>
                  part.included !== undefined && (
                    <div className="line" key={i}>
                      {part.text}
                      <small>{part.included ? '已纳入' : '尚未纳入'}</small>
                    </div>
                  ),
              )}
              {c.canManage &&
                shifted &&
                (sources.length === c.sources.length &&
                target.destination &&
                sources.every(
                  (x) =>
                    x.destination === target.destination && x.targetRev !== '待定' && x.match !== 'existing',
                ) ? (
                  <CommandForm key={target.destination} op="claim" label="重新比对并确认候选" data={retry}>
                    <p>目标已变更至 {target.target}。请核对原执行版和新目标的差异，重新确认共享范围。</p>
                    <FormArea
                      name="proposed"
                      defaultValue={c.state === '需重比' ? '' : c.proposed}
                      required
                      aria-label="重核共享稿"
                    />
                  </CommandForm>
                ) : (
                  <p>目标或共享来源已变化，请核实授权及目标修订。已包含的内容无需重复采纳。</p>
                ))}
              {c.canManage && !shifted && c.state === '需重比' && (
                <CommandForm op="claim" label="重新确认剩余贡献" data={retry}>
                  <p>部分来源已撤回。请只根据剩余片段重新填写共享稿，提交时会重新比对两个版本。</p>
                  <Input name="proposed" label="重核共享稿" />
                </CommandForm>
              )}
              {c.canManage && !shifted && c.state === '已退回' && (
                <CommandForm op="claim" label="补正并重新提交" data={retry}>
                  <FormArea name="proposed" defaultValue={c.proposed} required aria-label="补正共享稿" />
                </CommandForm>
              )}
              {c.canManage && !shifted && c.state === '待认领' && (
                <Act op="claim" data={data}>
                  开始处理
                </Act>
              )}
              {c.canManage && !shifted && c.assignee === a.id && c.state === '评审中' && (
                <>
                  <CommandForm op="adopt" data={data} label="采纳到新稿">
                    {c.parts.length > 1 &&
                      c.parts.map((part, i) => (
                        <label key={i}>
                          <input type="checkbox" name={'exclude' + i} /> 暂不纳入　{part.text}
                        </label>
                      ))}
                    <Input name="reason" label="采纳理由" />
                    <VersionField label="新稿版本" />
                  </CommandForm>
                  <CommandForm op="returnCandidate" data={data} label="退回候选">
                    <Input name="reason" label="退回理由" />
                  </CommandForm>
                </>
              )}
              {c.draft && !['来源失效', '需重比'].includes(c.state) && (
                <div className="line">
                  <Link className="link" to="/editions/$draftId" params={{ draftId: c.draft }}>
                    打开采纳稿 · 修订 {c.revision} →
                  </Link>
                  {a.id === c.assignee && (
                    <Act op="analyzeImpact" data={{ ...data, asset: c.asset, revision: c.revision ?? '' }}>
                      核对影响路径
                    </Act>
                  )}
                  <Act op="checkInclusion" data={data}>
                    核对发布纳入
                  </Act>
                </div>
              )}
              {!['来源失效', '需重比'].includes(c.state) &&
                c.paths.map((p) => {
                  const path = {
                    ...data,
                    path: p.id,
                    stage: p.stage,
                    pathSeq: String(p.seq ?? 1),
                    deliveryProof: p.deliveryProof ?? '',
                    responseRef: p.responseRef ?? '',
                    notice: p.noticeId ?? '',
                    noticeSeq: String(p.noticeSeq ?? 1),
                    project: p.project ?? '',
                  }
                  return (
                    <details key={p.id}>
                      <summary>
                        {p.name}　{p.stage}　{p.choice}
                      </summary>
                      <p>
                        引用依据　{p.basis ?? '待核实'}　·　
                        {p.decision === 'excluded'
                          ? '已排除'
                          : p.decision === 'affected'
                            ? '已确认影响'
                            : '待核对'}
                      </p>
                      {p.suggestion && <p>本机助手建议　{p.suggestion}</p>}
                      <p>
                        责任人　{p.owner}　{p.proof.join(' → ')}
                      </p>
                      {p.history?.map((x, i) => (
                        <p key={i}>
                          {x.choice}　{x.before} → {x.after}　{x.basis}　{x.proof}
                        </p>
                      ))}
                      {p.stage === '已结案' && p.owner === a.id && (
                        <details>
                          <summary>条件变化，重新核实本路径</summary>
                          <CommandForm
                            op="disposition"
                            label="重新核实"
                            data={{ ...path, decision: 'pending' }}
                          >
                            <Input name="basis" label="变化依据" />
                          </CommandForm>
                        </details>
                      )}
                      {p.stage === '待通知' && p.owner === a.id && (
                        <CommandForm op="disposition" label="记录影响" data={path}>
                          <Select
                            field
                            name="decision"
                            aria-label="影响判断"
                            defaultValue={p.decision ?? 'affected'}
                          >
                            <option value="affected">有影响</option>
                            <option value="pending">待核实</option>
                            <option value="excluded">已排除</option>
                          </Select>
                          <Input name="basis" label="判断依据" />
                        </CommandForm>
                      )}
                      {p.owner !== a.id ? null : p.decision === 'excluded' ? (
                        <p>影响已排除</p>
                      ) : p.decision === 'pending' ? (
                        <p>影响待核实</p>
                      ) : p.stage === '已结案' && (!p.project || !p.baseline) ? null : p.stage ===
                        '已结案' ? (
                        <Upgrade data={path} />
                      ) : (
                        <CommandForm
                          op={p.stage === '待通知' ? 'dispatch' : 'respond'}
                          data={path}
                          label={
                            p.stage === '待通知'
                              ? '模拟通知'
                              : p.stage === '待送达'
                                ? '确认送达'
                                : p.stage === '待回复'
                                  ? '登记回复'
                                  : p.stage === '已复测'
                                    ? '确认结案'
                                    : '登记复测'
                          }
                        >
                          <Input name="basis" label="处置依据" />
                        </CommandForm>
                      )}
                    </details>
                  )
                })}
            </Panel>
          )
        })}
    </>
  )
}
function Sharing({ d }: { d: Inbox }) {
  const [id, set] = useState('')
  const item = d.skills.find((s) => s.id + '@' + s.revision === id) ?? d.skills[0]
  if (!item) return <State>暂无技能</State>
  const q = d.qualifications.find((x) => x.id === item.id && item.revision === x.revision)
  return (
    <>
      <Select aria-label="技能修订" value={item.id + '@' + item.revision} onValueChange={(next) => set(next)}>
        {d.skills.map((s) => (
          <option key={s.id + '@' + s.revision} value={s.id + '@' + s.revision}>
            {s.name} · {s.revision}
          </option>
        ))}
      </Select>
      <SkillReview
        key={item.id + '@' + item.revision}
        item={item}
        q={q ?? { id: item.id, revision: item.revision, permits: [], uses: [], paused: false, periods: [] }}
      />
    </>
  )
}
const levels = [
  '范围、负责人和现状缺口',
  '插件实装、环境与代表检查',
  '30 天 3 项正式验收且跨两周',
  '连续两期、五组可比任务与外部复用',
  '非原实现人员独立完成两类任务',
]
function Costs({ d }: { d: Inbox }) {
  const [period, setPeriod] = useState('')
  const rows = d.firsts.filter((x) => x.period === period)
  const [level, setLevel] = useState(0)
  const project = (
    <Select field name="project" aria-label="核算项目">
      {d.projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  )
  return (
    <>
      <ScopeMetrics scopes={d.scopes} />
      <Panel
        title="首次验收通过率"
        action={<DateInput type="month" label="查看批次" value={period} onValueChange={setPeriod} />}
      >
        <FirstMetric period={period} />
        {period && <ReuseTrace period={period} />}
        {rows.map((x) => (
          <details key={x.project + x.task}>
            <summary>
              {x.project} · {x.task} · {x.result} · {x.proof}
            </summary>
            {x.changes.map((ch, i) => (
              <p key={i}>{ch}</p>
            ))}
          </details>
        ))}
        <CommandForm op="recordFirst" label="登记或更正首验" onSaved={(f) => setPeriod(f.period ?? '')}>
          {project}
          <Input type="month" name="period" label="首次提交批次" />
          <Input name="task" label="任务标识" />
          <Select field name="result" aria-label="验收结论">
            {['待验', '通过', '未通过', '撤回'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
          <Input name="proof" label="验收或更正依据" />
        </CommandForm>
      </Panel>
      <Panel title="投入分摊">
        <CommandForm
          op="registerCost"
          label="登记分摊"
          clear
          checks={{ share: (value) => (Number(value) > 0 ? undefined : '分摊比例须大于 0') }}
        >
          {project}
          <Input name="source" label="原始工时编号" />
          <Input name="period" label="归属期间" />
          <Input name="saved" type="number" step="any" label="开发节约人时" />
          <Input
            name="maintenance"
            type="number"
            step="any"
            min={0}
            optional
            label="维护增加人时，未知留空"
          />
          <Input name="share" type="number" step="any" max={100} label="分摊百分比" />
        </CommandForm>
        {d.costs.map((c) => (
          <div className="line" key={c.project + c.source}>
            <span>
              {c.source} · {c.period} · {d.projects.find((x) => x.id === c.project)?.name} · {c.share}%
            </span>
            <b>
              {c.maintenance === undefined
                ? '维护未知，净值待核 · 开发差额 ' + (c.saved * c.share) / 100 + ' 人时'
                : (c.saved < c.maintenance ? '净增加 ' : '净节约 ') +
                  (Math.abs(c.saved - c.maintenance) * c.share) / 100 +
                  ' 人时'}
            </b>
          </div>
        ))}
      </Panel>
      <Panel title="成熟度复核">
        {levels.map((s, i) => (
          <p key={s}>
            L{i}　{s}
          </p>
        ))}
        <CommandForm op="reviewMaturity" label="独立复核">
          {project}
          <Input type="date" name="period" label="原观察期" />
          <Select
            field
            name="level"
            aria-label="复核级别"
            value={level}
            onValueChange={(next) => setLevel(Number(next))}
          >
            {levels.map((_, i) => (
              <option key={i} value={i}>
                L{i}
              </option>
            ))}
          </Select>
          {level >= 1 && (
            <>
              <Input name="environment" label="环境检查" />
              <Input name="plugin" label="插件实装" />
              <Input name="example" label="代表检查" />
            </>
          )}
          {level >= 2 && (
            <>
              <Input name="tasks" type="number" label="30 天正式任务数" />
              <Input name="weeks" type="number" label="覆盖周数" />
            </>
          )}
          {level >= 3 && (
            <>
              <Input name="previous" label="前一期 L2 依据" />
              <Input name="pairs" type="number" label="两期可比组数" />
              <Input name="quality" label="改善与质量依据" />
              <Input name="reuse" label="外部复用依据" />
            </>
          )}
          {level >= 4 && (
            <>
              <Input name="domain" label="核心域与必过项" />
              <Input name="independent" label="独立人员" />
              <Input name="type1" label="任务类型一" />
              <Input name="type2" label="任务类型二" />
              <Input name="proof1" label="任务一验收编号" />
              <Input name="proof2" label="任务二验收编号" />
            </>
          )}
          <Input name="basis" label="观察期依据" />
          <label>
            <input type="checkbox" name="checked" /> 已核对本级及之前各级必要条件
          </label>
        </CommandForm>
        {d.projects.map((project) => {
          const history = d.levels.filter((l) => l.project === project.id)
          return history.length ? <LevelHistory key={project.id} project={project} history={history} /> : null
        })}
      </Panel>
    </>
  )
}
export default function Operations() {
  const { data, error, refetch } = useRead<Inbox>('operations')
  const [tab, set] = useState(0)
  const [product, setProduct] = useState('')
  const [phase, change] = useState('待处理')
  function filter(next: string) {
    setProduct(next)
    change('待处理')
  }
  const { receiptId } = useParams({ strict: false })
  if (!data || error) return <State error={error} retry={() => void refetch()} />
  return (
    <div className="stack operations">
      <PageHeader title="运营分析" subtitle="查看产品标准、资产复用和各版本的回流成果。">
        {receiptId ? (
          <Link className="link" to="/operations">
            返回运营概览
          </Link>
        ) : (
          <Button type="button" onClick={() => set(tab === 0 ? 1 : 0)}>
            {tab === 0 ? '查看复用' : '运营概览'}
          </Button>
        )}
      </PageHeader>
      <div className="tabs">
        {['回流与改进', '共享与复用', '投入与成熟度'].map((t, i) => (
          <button key={t} aria-pressed={tab === i} onClick={() => set(i)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 0 && !receiptId && (
        <ProductSummary
          d={data}
          visit={(id) => {
            filter(id)
            document.getElementById('findings')?.scrollIntoView({ block: 'start' })
          }}
        />
      )}
      {tab === 0 ? (
        <Improvements
          key={receiptId ?? product}
          d={data}
          product={product}
          filter={filter}
          phase={phase}
          change={change}
        />
      ) : tab === 1 ? (
        <Sharing d={data} />
      ) : (
        <Costs d={data} />
      )}
    </div>
  )
}
