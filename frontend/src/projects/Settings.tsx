import { useState } from 'react'
import type { Project } from './model'
import type { Instance } from '@/shared/wire'
import { useRead } from '@/shared/api'
import { useWork } from '@/work/Session'
import { Act, CommandForm } from '@/work/Forms'
import { Panel, State } from '@/shared/ui'
import { projectTools } from './tools'
import { SlidersHorizontal } from 'lucide-react'

export function InstanceSettings({ project: p }: { project: Project }) {
  const { a } = useWork()
  const { data: x, error, refetch } = useRead<Instance>('instances/' + p.instanceId)
  const [open, expand] = useState(false)
  if (error || !x) return <State error={error} retry={error ? () => void refetch() : undefined} />
  if (x.projectId !== p.id || x.id !== p.instanceId || x.seq !== (p.configuration?.seq ?? 1))
    return <State error={new Error('项目配置已更新，请刷新后核对。')} />
  const data = { id: x.id, seq: String(x.seq) }
  const delegated = !!p.configuration?.tools
  const options = (
    <fieldset disabled={a.id !== p.owner} className="tool-permissions">
      <legend>工具范围</legend>
      {Object.entries(projectTools).map(([id, label]) => (
        <label key={id}>
          <input type="checkbox" name={id} defaultChecked={x.tools.includes(id)} /> {label}
        </label>
      ))}
      <label>
        任务说明
        <textarea
          name="instruction"
          defaultValue={p.configuration?.instruction}
          placeholder="填写本项目适用的任务说明，不录入真实资料"
        />
      </label>
    </fieldset>
  )
  return (
    <Panel
      title="交付智能体配置"
      action={
        <button className="link" onClick={() => expand(!open)} aria-expanded={open}>
          <SlidersHorizontal size={15} />
          {open ? '收起配置' : '查看与调整'}
        </button>
      }
    >
      <div className="line">
        <span className="chip green">{delegated ? '项目已收窄' : '继承统一配置'}</span>
        <small>
          模型策略　
          {x.effective.state === 'ready' ? '统一管理' : x.effective.state === 'denied' ? '已失权' : '未配置'}　·　
          {x.tools.length} 项工具
        </small>
      </div>
      {open && (
        <div key={x.configRef}>
          <p>调整仅影响本项目。保存配置后，原连接失效，需重新核权。</p>
          {a.id === p.owner ? (
            <CommandForm op="configure" data={data} label="保存项目配置">
              {options}
            </CommandForm>
          ) : (
            options
          )}
          {a.id === p.owner && delegated && (
            <Act op="configure" data={{ ...data, action: 'inherit' }}>
              恢复继承
            </Act>
          )}
          {a.id !== p.owner && <p>请由项目负责人调整。</p>}
        </div>
      )}
    </Panel>
  )
}
