import { State } from '@/shared/ui'
import { Select } from '@/components/ui/select'
import { useState } from 'react'
import { useRead, useWire } from '@/shared/api'
import { Input } from '@/work/Forms'
import { definitionFor, type Directory } from '@/product/model'
import type { Edition } from '@/shared/wire'
import type { Project } from './model'

const labels = { build: '本期实施', later: '后续实施', disabled: '不启用', carry: '沿用已验版本' }
type Action = keyof typeof labels

function Decision({ id, name }: { id: string; name: string }) {
  const [value, change] = useState<Action>('later')
  return (
    <div className="phase-decision">
      <span>{name}</span>
      <Select
        aria-label={name + ' 本期处理'}
        name={'phase-' + id}
        value={value}
        onValueChange={(next) => change(next as Action)}
      >
        {Object.entries(labels).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </Select>
      {value === 'build' && <Input name={'test-' + id} optional label={name + ' 验收依据'} />}
      {value === 'carry' && (
        <>
          <Input name={'prior-' + id} label={name + ' 前期验收'} />
          <Input name={'compat-' + id} label={name + ' 兼容复核'} />
        </>
      )}
    </div>
  )
}

export function Phase({
  releaseId,
  record,
}: {
  releaseId: string
  record?: NonNullable<Project['acceptances']>[number]
}) {
  const [active, set] = useState(false)
  const {
    data: edition,
    error,
    refetch,
  } = useWire<Edition>(active || record?.rows?.length ? 'releases/' + releaseId + '/manifest' : undefined)
  const dir = useRead<Directory>('directory')
  const title = (id: string) =>
    !error && !dir.error && edition && dir.data
      ? (definitionFor(dir.data.definitions, edition.capabilities, id)?.name ?? '待核实功能')
      : '正在核对功能名称…'
  if ((active || record?.rows?.length) && (error || dir.error))
    return <State error={error ?? dir.error} retry={() => void Promise.all([refetch(), dir.refetch()])} />
  if (record?.rows?.length)
    return (
      <details>
        <summary>本期依据　{record.approval}</summary>
        {record.rows.map((x) => (
          <div key={x.asset} className="line">
            <span>{title(x.asset)}</span>
            <span>{labels[x.action]}</span>
            <small>
              {x.action === 'carry'
                ? [x.prior, x.compatibility].join(' · ')
                : x.action === 'build'
                  ? x.test || '待验'
                  : '本期以外'}
            </small>
          </div>
        ))}
      </details>
    )
  return (
    <div className="phase-evidence">
      <label>
        <input type="checkbox" name="includePhase" checked={active} onChange={(e) => set(e.target.checked)} />{' '}
        同时核对本期批准范围
      </label>
      {active && (
        <>
          <p>
            只记录外部已批准的范围。未填验收记录的本期能力计入分母，暂不计通过。沿用项核对原验收和兼容性后独立留档。
          </p>
          <Input name="approval" label="外部范围依据" />
          {edition && !error && dir.data ? (
            edition.capabilities.map((c) => (
              <Decision key={c.capabilityId} id={c.capabilityId} name={title(c.capabilityId)} />
            ))
          ) : (
            <p>正在核实整版清单，缺少明细时不能登记本期依据。</p>
          )}
        </>
      )}
    </div>
  )
}
