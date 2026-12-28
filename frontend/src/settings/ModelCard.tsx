import { useState } from 'react'
import { ChevronRight, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { useConfirm } from '@/components/ui/confirm'
import { useAction } from '@/work/Session'
import { Act } from '@/work/Forms'
import type { Assistant } from '@/studio/model'
import type { ModelEntry, Provider, Registry } from './model'
import { ModelFields } from './ModelFields'
import { modelFields, checksForModels, type Draft } from './modelDraft'
import { displayTokens } from './modelOptions'

type Props = {
  registry: Registry
  provider: Provider
  model?: ModelEntry
  ai: Assistant
  draft: Draft
  change: (d: Draft) => void
  reset: () => void
}
export function ModelCard({ registry, provider, model: m, ai, draft, change, reset }: Props) {
  const action = useAction()
  const ask = useConfirm()
  const [open, show] = useState(!m)
  const assignments = m
    ? [
        ai.primary === m.name && '默认主模型',
        ai.override === m.name && '指定主模型',
        ai.backup === m.name && '备用模型',
        ai.denied === m.name && '许可已收回',
      ].filter(Boolean)
    : []
  const locked = !!assignments.length || !!m?.historical
  const name = m?.name || draft.name || '新模型'
  const close = () => {
    show(false)
    action.clear?.()
    reset()
  }
  const caption = m
    ? [
        m.contextWindow && '上下文 ' + displayTokens(m.contextWindow),
        m.maxOutput && '输出 ' + displayTokens(m.maxOutput),
        m.images ? '文本和图片' : '文本',
        m.tools && '工具调用',
        m.reasoning?.length && m.reasoning.length + ' 档推理',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  return (
    <div className={'model-card ' + (m ? 'provider-model' : 'unsaved-model')} data-open={open}>
      <div className="model-card-head" data-fn>
        <button type="button" className="model-toggle" aria-expanded={open} onClick={() => show(!open)}>
          <ChevronRight size={16} />
          <div>
            <div className="model-line">
              <b>{m?.modelKey || draft.modelKey || '新模型'}</b>
              {name !== (m?.modelKey || draft.modelKey || '新模型') && <span>{name}</span>}
              {assignments.map((t) => (
                <span key={String(t)} className="chip green">
                  {t}
                </span>
              ))}
              {!m ? (
                <span className="chip">未保存</span>
              ) : (
                (!m.enabled || !provider.enabled) && <span className="chip">已停用</span>
              )}
            </div>
            {!open && caption && <small>{caption}</small>}
          </div>
        </button>
        {m && !assignments.length && provider.enabled && (
          <Act op="modelStatus" data={{ id: m.id }}>
            {m.enabled ? '停用' : '启用'}
          </Act>
        )}
        <button
          type="button"
          disabled={locked || action.busy}
          className="tool remove"
          aria-label={'移除模型 ' + name}
          title={locked ? '模型仍有引用或历史记录，不能移除' : '移除模型'}
          onClick={async () => {
            if (!m) {
              close()
              return
            }
            if (
              await ask({
                title: '移除模型？',
                detail: '将从「' + provider.name + '」移除「' + m.name + '」。',
                action: '移除模型',
              })
            )
              await action.run('removeModel', { id: m.id })
          }}
        >
          <Trash2 />
        </button>
      </div>
      {open && (
        <Form
          className="model-change"
          checks={checksForModels([draft], registry, provider.id, m?.id)}
          onEdit={action.clear}
          onSubmit={() => {
            if (action.busy || !provider.enabled) return
            void action.run(
              m ? 'editModel' : 'addModel',
              { ...modelFields(draft), provider: provider.id, id: m?.id ?? '' },
              close,
            )
          }}
        >
          <fieldset disabled={action.busy || !provider.enabled}>
            <ModelFields value={draft} change={change} locked={locked} />
          </fieldset>
          <div className="editor-actions">
            <Button type="button" disabled={action.busy} variant="outline" onClick={close}>
              取消
            </Button>
            <Button type="submit" disabled={action.busy || !provider.enabled} {...action.button}>
              保存模型
            </Button>
          </div>
        </Form>
      )}
      {action.notice}
    </div>
  )
}
