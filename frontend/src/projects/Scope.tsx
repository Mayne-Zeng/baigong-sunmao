import { Select } from '@/components/ui/select'
import { Phase } from './Phase'
import { useRead } from '@/shared/api'
import { Act, CommandForm, Input } from '@/work/Forms'
import { useWork } from '@/work/Session'
import type { Projects, Project } from './model'
import type { ConflictDetail } from '@/shared/wire'

function Conflict({ id }: { id: string }) {
  const { data } = useRead<ConflictDetail>('dependency-conflicts/' + id)
  if (!data || data.visibility === 'limited') return <small>请在有权范围核对引用路径。</small>
  return (
    <div>
      {data.paths.map((path, i) => (
        <p key={i}>
          路径 {i + 1}　{path.map((x) => x.sourceId + ' · ' + x.revision).join(' → ')}
        </p>
      ))}
    </div>
  )
}
export function Scope({ project: p }: { project: Project }) {
  const { a } = useWork()
  const { data } = useRead<Projects>('projects')
  const review = p.combination
  const ok = review?.state === 'pass' && p.refs.join('~') === review.releases.join('~')
  const shared = { id: p.id, mode: p.mode, refsInScope: p.refs.join('~'), taskRef: p.taskRef }
  const confirmed = p.confirmedScopes ?? []
  return (
    <div className="scope-review">
      {p.mode === '整版' && (
        <details>
          <summary>
            整版接收与组合核对　{p.acceptances?.filter((x) => x.verified).length ?? 0} / {p.refs.length} 份版本相符
          </summary>
          {a.id === p.owner && (
            <CommandForm op="reviewCombination" label="核对组合" data={shared}>
              <Select field aria-label="追加版本试算" name="extra">
                <option value="">核对当前组合</option>
                {data?.releases
                  .filter((x) => !p.refs.includes(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </Select>
            </CommandForm>
          )}
          {review && (
            <div>
              {review.state === 'pass' ? (
                <p className="chip green">{ok ? '当前组合核对通过' : '试算通过，原绑定未改变'}</p>
              ) : (
                <>
                  <p>组合冲突，原绑定未改变</p>
                  {review.issues.map((x, i) => (
                    <p key={i}>{x}</p>
                  ))}
                  <Conflict id={review.reviewId} />
                </>
              )}
            </div>
          )}
          {p.refs.map((id) => {
            const proof = p.acceptances?.find((x) => x.releaseId === id)
            const meta = { ...shared, releaseId: id }
            return (
              <div key={id} className="review-source">
                <b>{data?.releases.find((x) => x.id === id)?.name ?? id}</b>
                {proof && (
                  <p>
                    接收依据　{proof.evidence} · {proof.version}　
                    {proof.verified ? '版本相符' : '版本不符，证据不足或固定原件失效，请重新核对'}
                  </p>
                )}
                {proof?.verified && proof.rows && <Phase releaseId={id} record={proof} />}
                {a.id === p.owner && !confirmed.includes(id) && (!proof?.verified || !proof.rows) && (
                  <CommandForm
                    op="recordIntake"
                    data={meta}
                    label={proof?.verified ? '补录获批范围' : '登记接收依据'}
                  >
                    {proof?.verified ? (
                      <>
                        <input type="hidden" name="evidence" value={proof.evidence} />
                        <input type="hidden" name="signedVersion" value={proof.version} />
                      </>
                    ) : (
                      <>
                        <Input name="evidence" label="外部签收凭据" />
                        <Input name="signedVersion" label="凭据版本" />
                      </>
                    )}
                    <Phase releaseId={id} />
                  </CommandForm>
                )}
                {confirmed.includes(id) ? (
                  <span className="chip green">本期范围已确认</span>
                ) : proof?.verified && proof.approval && proof.rows?.length && ok && a.id === p.owner ? (
                  <Act op="bindScope" data={{ ...meta, intakeId: proof.id, reviewId: review.reviewId }}>
                    确认本期固定范围
                  </Act>
                ) : (
                  <small>核实当前组合、接收凭据和本期范围批准记录后，才能确认。</small>
                )}
              </div>
            )
          })}
        </details>
      )}
      {p.mode !== '整版' &&
        a.id === p.owner &&
        (confirmed.includes(p.id) ? (
          <span className="chip green">本期范围已确认</span>
        ) : (
          <Act op="bindScope" data={{ ...shared, materials: p.materials }}>
            确认{p.mode}范围
          </Act>
        ))}
      <details>
        <summary>工程连接映射　{p.mapping ? '已登记' : '待登记'}</summary>
        {p.mapping && (
          <p>
            {p.endpoint}　·　{p.mapping}
          </p>
        )}
        {a.id === p.owner && (
          <>
            <p>仅记录外部接入依据，不填密钥。更新后需重新授权个人连接。</p>
            <CommandForm op="connect" data={shared} label="登记映射">
              <Input name="endpoint" label="外部连接标识" />
              <Input name="mapping" label="任务映射依据" />
            </CommandForm>
          </>
        )}
      </details>
    </div>
  )
}
