import { Select } from '@/components/ui/select'
import { Panel, State } from '@/shared/ui'
import { useRead } from '@/shared/api'
import { useWork } from '@/work/Session'
import { Act, CommandForm, Input } from '@/work/Forms'
import { dimensions, status, type Inbox, type Qualification } from './model'

export function AssetSkill({ id, revision, section }: { id: string; revision: string; section: '试用' | '评测' }) {
  const { data, error, refetch } = useRead<Inbox>('operations')
  const item = data?.skills.find((row) => row.id === id && row.revision === revision)
  if (error || !item || !data)
    return (
      <State error={error} retry={() => void refetch()}>
        {data ? '这份修订暂不可操作。' : '正在读取技能记录…'}
      </State>
    )
  const q = data.qualifications.find((x) => x.id === id && x.revision === revision)
  return (
    <SkillReview
      item={item}
      q={q ?? { id, revision, permits: [], uses: [], paused: false, periods: [] }}
      section={section}
    />
  )
}
export function SkillReview({
  item,
  q,
  section,
}: {
  section?: '试用' | '评测'
  item: Inbox['skills'][number]
  q: Qualification
}) {
  const { a, w } = useWork()
  const owner = item.owner === a.id
  const data = {
    id: item.id,
    revision: item.revision,
    epoch: String(q.epoch ?? 1),
    permits: JSON.stringify(q.permits),
  }
  const state = status(q)
  return (
    <>
      {section !== '试用' && (
        <Panel
          title={item.name + ' · ' + item.revision}
          action={
            <span className="badge">
              {q.paused ? '暂停供给' : state.recommended ? '推荐复用' : state.shared ? '已共享' : '待核'}
            </span>
          }
        >
          <div className="metrics">
            {[
              ['成功复用项目', state.count],
              ['试用取证', q.uses.filter((u) => u.active && u.phase === '具名试用').length],
              ['正式采用', q.uses.filter((u) => u.active && u.phase === '正式采用').length],
              ['技能得分', state.score ?? '待评'],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong className="block">{value}</strong>
              </div>
            ))}
          </div>
          <details className="skill-criteria">
            <summary>查看评分与共享条件</summary>
            <p>每项 0 至 4 分。正确性占 40%，稳定性占 20%，复用和成本各占 15%，维护占 10%。</p>
            <p>共享要求总分达到 80，前两项各不少于 3 分，同版至少有一个外部项目独立验收，并有权属批准。</p>
            <p>推荐还需达到 90 分、三个不同外部项目和两段连续观察期。试用后同一项目的正式采用只计一次。</p>
          </details>
          {q.uses.map((u) => (
            <div className="line" key={u.project + ':' + u.task}>
              <b>
                {u.project} · {u.task}
              </b>
              <span>
                {u.phase} · {u.proof}
              </span>
              {!u.active ? (
                <span>已撤回</span>
              ) : u.author === a.id ? (
                <Act op="correctUsage" data={{ ...data, project: u.project, task: u.task }}>
                  撤回验收
                </Act>
              ) : (
                '有效'
              )}
            </div>
          ))}
          {q.assessment && (
            <p>
              核验人　{q.assessment.reviewer}　{q.assessment.basis}　分项 {q.assessment.values.join(' / ')}
            </p>
          )}
          {owner && !q.assessment && <p>暂无独立评价。原件维护人不能核验本人提交的修订。</p>}
          {q.assessment && (
            <div className="evaluation-dimensions">
              {dimensions.map((dim, i) => (
                <div key={dim}>
                  <span>{dim}</span>
                  <b>{q.assessment?.values[i]} / 4</b>
                </div>
              ))}
            </div>
          )}
          {!owner && (
            <details open={section === '评测' || undefined}>
              <summary>技能评价卡</summary>
              <CommandForm op="assess" label="提交独立评价" data={data}>
                {dimensions.map((dim, i) => (
                  <Select field key={dim} name={'v' + i} aria-label={dim}>
                    {[0, 1, 2, 3, 4].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </Select>
                ))}
                <label>
                  <input type="checkbox" name="required" /> 关键正反例、至少五项用例、重复验证和干净环境复现均通过
                </label>
                <Input name="basis" label="评价卡与用例依据" />
              </CommandForm>
            </details>
          )}
        </Panel>
      )}
      {section !== '评测' && (
        <Panel title="具名试用与正式采用">
          {!q.permits.length && <p>当前修订暂无有效试用记录。先完成独立评价，再授权具名试用。</p>}
          {q.permits.map((t, i) => (
            <p key={i}>
              {t.project}　{w.people.find((x) => x.id === t.person)?.displayName}　{t.scope} · 有效至{' '}
              {t.expires.slice(0, 10)}
              {Date.parse(t.expires) <= Date.now() ? ' · 已过期' : ''}
            </p>
          ))}
          {owner ? (
            <>
              <CommandForm op="permitTrial" data={data} label="许可试用" clear>
                <Input name="project" label="外部项目标识" />
                <Select field name="person" aria-label="具名试用人" required>
                  {w.people
                    .filter((x) => x.writer && x.enabled && x.id !== a.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.displayName}
                      </option>
                    ))}
                </Select>
                <Input name="scope" label="目标与质量要求" />
                <Input type="date" name="expires" label="到期日" />
              </CommandForm>
              <CommandForm op="publishAsset" data={data} label="批准正式共享">
                <Input name="basis" label="权属批准依据" />
              </CommandForm>
              <CommandForm op="updateQualification" data={data} label={q.paused ? '恢复供给' : '暂停供给'}>
                <Input name="basis" label="变更依据" />
              </CommandForm>
              <CommandForm op="qualification" data={data} label="核实推荐观察期">
                <Input type="date" name="period" label="观察期开始日" />
                <Input name="basis" label="周期依据" />
              </CommandForm>
              <p>已核实周期　{q.periods.join('、') || '待核'}</p>
            </>
          ) : (
            <CommandForm op="recordUsage" data={data} label="登记独立验收" clear>
              <Select field name="phase" aria-label="使用阶段">
                <option>具名试用</option>
                <option>正式采用</option>
              </Select>
              <Input name="project" label="使用项目标识" />
              <Input name="task" label="正式任务编号" />
              <Input name="proof" label="业务验收依据" />
              <label>
                <input name="accepted" type="checkbox" /> 外部项目同版独立执行并通过验收
              </label>
            </CommandForm>
          )}
        </Panel>
      )}
    </>
  )
}
