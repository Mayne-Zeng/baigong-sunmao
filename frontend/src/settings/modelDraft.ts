import type { ModelEntry, Registry } from './model'
import { displayTokens, tokenIssue, tokens, type Mapping, type Suggestion } from './modelOptions'
import type { Checks } from '@/components/ui/validation'

export type Draft = Suggestion & {
  uid: string
  contextWindow: string
  maxOutput: string
  images: boolean
  tools: boolean
  reasoningOn: boolean
  reasoning: Mapping[]
}

export function draftOf(item?: Suggestion): Draft {
  const model = item as Partial<ModelEntry> | undefined
  return {
    uid: model?.id ?? crypto.randomUUID(),
    modelKey: item?.modelKey ?? '',
    name: item?.name ?? '',
    contextWindow: displayTokens(model?.contextWindow),
    maxOutput: displayTokens(model?.maxOutput),
    images: !!model?.images,
    tools: !!model?.tools,
    reasoningOn: !!model?.reasoning?.length,
    reasoning: model?.reasoning?.length ? model.reasoning : defaultMapping(),
  }
}
export function defaultMapping(): Mapping[] {
  return [
    { level: 'low', value: 'low' },
    { level: 'medium', value: 'medium' },
    { level: 'high', value: 'high' },
  ]
}
export function modelFields(m: Draft) {
  return {
    name: m.name.trim(),
    modelKey: m.modelKey.trim(),
    contextWindow: m.contextWindow.trim(),
    maxOutput: m.maxOutput.trim(),
    tools: m.tools ? 'on' : '',
    images: m.images ? 'on' : '',
    reasoning: JSON.stringify(
      m.reasoningOn ? m.reasoning.map((rule) => ({ ...rule, value: rule.value.trim() })) : [],
    ),
  }
}
export function checksForModels(
  rows: Draft[],
  registry: Registry,
  providerId?: string,
  editingId?: string,
): Checks {
  const checks: Checks = {}
  for (const row of rows) {
    const id = row.uid
    const others = rows.filter((m) => m.uid !== id)
    checks[id + '-key'] = (value) =>
      others.some((m) => m.modelKey.trim() === value) ||
      registry.models.some((m) => m.providerId === providerId && m.modelKey === value && m.id !== editingId)
        ? '供应商下的模型标识不能重复。'
        : undefined
    checks[id + '-name'] = (value) =>
      others.some((m) => m.name.trim() === value) ||
      registry.models.some((m) => m.name === value && m.id !== editingId)
        ? '此显示名称已被使用。'
        : undefined
    checks[id + '-context'] = tokenIssue
    checks[id + '-output'] = (value) => {
      const max = tokens(value),
        window = tokens(row.contextWindow)
      return tokenIssue(value) ?? (max && window && max > window ? '最大输出不能超过上下文窗口。' : undefined)
    }
  }
  return checks
}
