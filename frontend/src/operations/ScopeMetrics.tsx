import { Select } from '@/components/ui/select'
import { useState } from 'react'
import { Panel, State } from '@/shared/ui'
import type { Scope } from './model'

export function ScopeMetrics({ scopes }: { scopes: Scope[] }) {
  const [selection, set] = useState('')
  const [kind, filter] = useState('全部')
  const selected = scopes.find((s) => s.id === selection) ?? scopes[0]
  if (!selected) return <State>尚无整版接收记录</State>
  const rows = selected.rows
  const approved = rows.filter((x) => x.approval)
  const supplied = rows.filter((x) => x.manifest)
  const accepted = approved.filter((x) => x.acceptance)
  function ratio(a: number, b: number) {
    return b ? a + ' / ' + b + ' · ' + Number(((a * 100) / b).toFixed(2)) + '%' : '不适用'
  }
  const shown = rows.filter(
    (x) =>
      kind === '全部' ||
      (kind === '本期通过'
        ? x.acceptance && x.approval
        : kind === '本期待验'
          ? x.approval && !x.acceptance
          : !x.approval),
  )
  return (
    <Panel
      title="整版供给与本期完成度"
      action={
        <Select aria-label="统计范围" value={selected.id} onValueChange={(next) => set(next)}>
          {scopes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      }
    >
      <div className="line">
        <b>整版齐全　{ratio(supplied.length, rows.length)}</b>
        <b>本期完成　{selected.known ? ratio(accepted.length, approved.length) : '待核'}</b>
        <small>本期以外　{selected.known ? rows.length - approved.length : '待核'}</small>
      </div>
      <details>
        <summary>查看逐项依据</summary>
        <Select value={kind} onValueChange={(next) => filter(next)} aria-label="证据范围">
          {['全部', '本期通过', '本期待验', '本期以外'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </Select>
        {shown.map((x) => (
          <div className="line" key={x.id}>
            {x.name}
            <small>
              清单 {x.manifest ?? '缺件'}　
              {selected.known
                ? x.approval
                  ? x.approval + ' · ' + (x.acceptance ?? '待验')
                  : '本期以外'
                : '本期范围待核'}
            </small>
          </div>
        ))}
      </details>
    </Panel>
  )
}
