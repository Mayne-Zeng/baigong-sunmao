import { Inventory } from './Inventory'
import { Boxes } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useRead } from '@/shared/api'
import type { AgentView, DefaultModel } from '@/shared/wire'
import { Feedback } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { Panel, State } from '@/shared/ui'
import { CommandForm } from '@/work/Forms'
import type { Assistant } from '@/studio/model'
import type { Registry } from './model'

export default function Models({ policy }: { policy: boolean }) {
  const registry = useRead<Registry>('registry')
  const assistant = useRead<Assistant>('assistant')
  if (!registry.data || registry.error || !assistant.data || assistant.error)
    return (
      <State
        error={registry.error || assistant.error}
        retry={() => {
          void registry.refetch()
          void assistant.refetch()
        }}
      />
    )
  const props = { data: registry.data, ai: assistant.data }
  return policy ? <Policy {...props} /> : <Inventory {...props} />
}
type Props = { data: Registry; ai: Assistant }

function Policy({ data, ai }: Props) {
  const agent = useRead<AgentView>('agents/workbench')
  const defaults = useRead<DefaultModel>('models/default')
  if (agent.error || defaults.error || !agent.data || !defaults.data)
    return (
      <State
        error={agent.error || defaults.error}
        retry={() => {
          void agent.refetch()
          void defaults.refetch()
        }}
      />
    )
  const options = data.providers
    .filter((p) => p.enabled)
    .map((p) => (
      <optgroup key={p.id} label={p.name}>
        {data.models
          .filter((m) => m.providerId === p.id && m.enabled)
          .map((m) => (
            <option key={m.id} value={m.name} data-detail={m.modelKey === m.name ? undefined : m.modelKey}>
              {m.name}
            </option>
          ))}
      </optgroup>
    ))
  return (
    <div className="stack settings-config">
      <Panel
        title="工作台默认模型"
        action={
          <Link to="/settings/$area" params={{ area: 'models' }} className="link">
            <Boxes size={15} />
            管理供应商与模型
          </Link>
        }
      >
        <p className="effective-policy">
          当前模型　{ai.override || ai.primary || '未配置'}　·　{ai.override ? '单独指定' : '继承默认模型'}
          　·　备用模型　{ai.backup || '未配置'}
        </p>
        {agent.data.effective.state === 'denied' && (
          <Feedback tone="warning">当前模型授权已收回，请重新选择。</Feedback>
        )}
        <CommandForm
          key={agent.data.seq + '-' + defaults.data.seq}
          op="saveAgent"
          label="更新配置"
          data={{
            configSeq: String(agent.data.seq),
            defaultSeq: String(defaults.data.seq),
            previousPrimary: ai.primary,
            previousBackup: ai.backup,
            previousOverride: ai.override,
            previousDenied: ai.denied,
          }}
        >
          <Select field name="primary" aria-label="默认主模型" defaultValue={ai.primary}>
            <option value="">不配置主模型</option>
            {options}
          </Select>
          <Select field name="backup" aria-label="备用模型" defaultValue={ai.backup}>
            <option value="">不使用备用</option>
            {options}
          </Select>
          <Select field name="override" aria-label="助手指定模型" defaultValue={ai.override}>
            <option value="">继承默认模型</option>
            {options}
          </Select>
          <Select field name="denied" aria-label="模拟收回模型许可" defaultValue={ai.denied}>
            <option value="">不收回</option>
            {options}
          </Select>
          <small>指定模型仅影响工作台助手。主备不可相同，保存后对新任务生效。</small>
        </CommandForm>
      </Panel>
    </div>
  )
}
