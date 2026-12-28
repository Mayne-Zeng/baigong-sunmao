import { useState, type ReactNode } from 'react'
import { ChevronRight, Plus, Trash2 } from 'lucide-react'
import { FormInput } from '@/components/ui/form'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { defaultMapping, type Draft } from './modelDraft'
import { levels, type Level } from './modelOptions'

type TextProps = {
  name: string
  label: string
  value: string
  change: (v: string) => void
  example?: string
  optional?: boolean
  readOnly?: boolean
  max?: number
  hint?: ReactNode
}
export function Text({ name, label, value, change, example, optional, readOnly, max, hint }: TextProps) {
  return (
    <Field caption={label} optional={optional}>
      {(id) => (
        <>
          <FormInput
            id={id}
            name={name}
            aria-label={label}
            value={value}
            onChange={(e) => change(e.target.value)}
            placeholder={example}
            required={!optional}
            readOnly={readOnly}
            maxLength={max}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={hint ? id + '-help' : undefined}
          />
          {hint && <small id={id + '-help'}>{hint}</small>}
        </>
      )}
    </Field>
  )
}
type EditorProps = { value: Draft; change: (next: Draft) => void; locked?: boolean }
export function ModelFields({ value: m, change, locked }: EditorProps) {
  const patch = (next: Partial<Draft>) => change({ ...m, ...next })
  return (
    <div className="model-fields">
      <div className="model-grid">
        <Text
          name={m.uid + '-key'}
          label="模型标识"
          readOnly={locked}
          max={128}
          example="glm-5.3"
          value={m.modelKey}
          change={(modelKey) => patch({ modelKey })}
        />
        <Text
          name={m.uid + '-name'}
          label="模型显示名称"
          readOnly={locked}
          max={100}
          example="GLM-5.3"
          value={m.name}
          change={(name) => patch({ name })}
        />
      </div>
      {locked && <small>策略或历史记录正在引用此模型，标识和名称已锁定。</small>}
      <div className="model-grid">
        <Text
          name={m.uid + '-context'}
          label="上下文窗口"
          optional
          example="1M"
          value={m.contextWindow}
          change={(contextWindow) => patch({ contextWindow })}
        />
        <Text
          name={m.uid + '-output'}
          label="最大输出"
          optional
          example="128K"
          value={m.maxOutput}
          change={(maxOutput) => patch({ maxOutput })}
        />
      </div>
      <small>单位为 Token。1K = 1,024，1M = 1,048,576。</small>
      <div className="model-capabilities">
        <fieldset>
          <legend>输入类型</legend>
          <div className="actions">
            <label>
              <input type="checkbox" checked disabled readOnly />
              文本
            </label>
            <label>
              <input type="checkbox" checked={m.images} onChange={(e) => patch({ images: e.target.checked })} />
              图片
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>模型能力</legend>
          <label>
            <input type="checkbox" checked={m.tools} onChange={(e) => patch({ tools: e.target.checked })} />
            支持工具调用
          </label>
        </fieldset>
      </div>
      <div className="reasoning-config">
        <div className="model-toolbar" data-fn>
          <div>
            <b>推理等级</b>
            <small>将工作台档位映射到模型接受的 API 参数值。</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="推理等级"
            className="reasoning-switch"
            aria-checked={m.reasoningOn}
            onClick={() =>
              patch({
                reasoningOn: !m.reasoningOn,
                reasoning: m.reasoning.length ? m.reasoning : defaultMapping(),
              })
            }
          >
            <span />
          </button>
        </div>
        {m.reasoningOn && (
          <div className="reasoning-rows">
            <div aria-hidden="true">
              <small>档位</small>
              <small>API 参数值</small>
            </div>
            {m.reasoning.map((rule, i) => {
              function update(level: Level, value: string) {
                patch({ reasoning: m.reasoning.map((current, j) => (i === j ? { level, value } : current)) })
              }
              return (
                <div key={rule.level}>
                  <Select
                    aria-label={'档位 ' + (i + 1)}
                    value={rule.level}
                    onValueChange={(next) => update(next as Level, rule.value === rule.level ? next : rule.value)}
                  >
                    {levels.map((l) => (
                      <option key={l} disabled={m.reasoning.some((x, j) => i !== j && x.level === l)}>
                        {l}
                      </option>
                    ))}
                  </Select>
                  <div className="form-field">
                    <FormInput
                      aria-label={rule.level + ' 的 API 参数值'}
                      name={m.uid + '-' + rule.level}
                      value={rule.value}
                      onChange={(e) => update(rule.level, e.target.value)}
                      required
                      maxLength={80}
                      autoComplete="off"
                    />
                  </div>
                  <button
                    type="button"
                    className="tool remove"
                    aria-label={'删除档位 ' + rule.level}
                    onClick={() =>
                      patch({
                        reasoning: m.reasoning.filter((_, j) => j !== i),
                        reasoningOn: m.reasoning.length > 1,
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              )
            })}
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={m.reasoning.length >= levels.length}
              onClick={() => {
                const level = levels.find((l) => !m.reasoning.some((x) => x.level === l))
                if (level) patch({ reasoning: [...m.reasoning, { level, value: level }] })
              }}
            >
              <Plus />
              添加档位
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

export function DraftCard({
  value,
  change,
  remove,
  index,
  expanded,
}: EditorProps & { remove: () => void; index: number; expanded: boolean }) {
  const [open, set] = useState(expanded)
  const title = value.modelKey || '新模型 ' + index
  return (
    <div className="model-card draft-card">
      <details open={open} onToggle={(e) => set(e.currentTarget.open)}>
        <summary>
          <ChevronRight size={16} />
          <b>{title}</b>
          <span>{value.name}</span>
        </summary>
        <ModelFields value={value} change={change} />
      </details>
      <button type="button" className="tool remove" aria-label={'删除草稿 ' + title} onClick={remove}>
        <Trash2 />
      </button>
    </div>
  )
}
