import { FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import type { Inbox } from './model'
import { CommandForm, Input } from '@/work/Forms'
import { useWire } from '@/shared/api'
import type { Maturity } from '@/shared/wire'

export function LevelHistory({
  project,
  history,
}: {
  project: Inbox['projects'][number]
  history: Inbox['levels']
}) {
  const { data } = useWire<Maturity>('projects/' + project.id + '/maturity')
  const latest = history.at(-1)
  if (!latest || !data) return null
  const review = latest.details.review === 'due'
  const target = { project: project.id, previousId: data.reviewRef }
  return (
    <details className="review-source">
      <summary>
        {project.name}　当前 L{data.level}　历史最高 L{data.peak}　
        {review ? '待调级复核' : latest.details.review === 'watch' ? '继续观察' : '已复核'}
      </summary>
      {history.map((l) => (
        <div className="line" key={l.id ?? l.period}>
          <span>
            {l.period} · L{l.level}　
            {l.details.review === 'watch'
              ? '本期未满足'
              : l.details.review === 'due'
                ? '连续两期未满足'
                : l.details.review === 'adjusted'
                  ? '已按依据调整'
                  : ''}
          </span>
          <small>
            {l.basis} · {l.reviewer}
          </small>
        </div>
      ))}
      {review ? (
        <CommandForm op="reviewMaturity" label="登记调级复核决定" data={{ ...target, action: 'adjust' }}>
          <Input name="period" label="复核决定日" type="date" />
          <Select field aria-label="复核后等级" name="level">
            {Array.from({ length: data.level + 1 }, (_, i) => (
              <option key={i} value={i}>
                L{i}
              </option>
            ))}
          </Select>
          <Input name="basis" label="调级复核依据" />
          <label>
            <FormInput type="checkbox" name="checked" required /> 已核对决定和当前等级所需依据
          </label>
        </CommandForm>
      ) : (
        <CommandForm op="reviewMaturity" label="登记后续观察" data={{ ...target, action: 'observe' }}>
          <Input name="period" label="观察期起始日" type="date" />
          <Select field aria-label="观察结论" name="outcome">
            <option value="met">仍满足</option>
            <option value="below">未满足</option>
          </Select>
          <Input name="basis" label="当期检查依据" />
        </CommandForm>
      )}
    </details>
  )
}
