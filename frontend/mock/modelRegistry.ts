import { randomUUID } from 'node:crypto'
import { check, need, type Workspace } from './work.ts'
import { levels, tokens, type Mapping, type Suggestion } from '../src/settings/modelOptions.ts'
import type { ModelEntry } from '../src/settings/model.ts'

// Deterministic fixtures for the admin preview. Never contact an entered URL.
export function suggestions(template?: string): Suggestion[] {
  const keys =
    template === 'openai'
      ? ['gpt-4.1', 'gpt-4.1-mini']
      : template === 'deepseek'
        ? ['deepseek-v4-pro', 'deepseek-v4-flash']
        : template === 'local'
          ? ['local-chat', 'local-vision']
          : ['glm-5.3', 'glm-5.3-flash', 'glm-5.4']
  return keys.map((modelKey) => ({
    modelKey,
    name: modelKey
      .replace(/^glm/, 'GLM')
      .replace(/^gpt/, 'GPT')
      .replace(/^deepseek/, 'DeepSeek')
      .replace(/-flash$/, '-Flash'),
  }))
}
export function modelLimits(f: Record<string, unknown>) {
  const amount = (raw: unknown) => {
    if (raw === undefined || raw === '') return
    const n = tokens(String(raw))
    check(n !== undefined, '模型长度须为正整数，支持 K 和 M。')
    return n
  }
  const contextWindow = amount(f.contextWindow),
    maxOutput = amount(f.maxOutput)
  check(!contextWindow || !maxOutput || maxOutput <= contextWindow, '最大输出不能超过上下文窗口。')
  const raw = typeof f.reasoning === 'string' ? JSON.parse(f.reasoning) : (f.reasoning ?? [])
  check(Array.isArray(raw) && raw.length <= levels.length, '请核对推理档位。')
  const reasoning: Mapping[] = raw.map((rule) => {
    check(
      rule &&
        levels.includes(rule.level) &&
        typeof rule.value === 'string' &&
        rule.value.trim() &&
        rule.value.trim().length <= 80,
      '请核对推理档位及 API 参数值。',
    )
    return { level: rule.level, value: rule.value.trim() }
  })
  check(new Set(reasoning.map((m) => m.level)).size === reasoning.length, '推理档位不能重复。')
  return { contextWindow, maxOutput, tools: f.tools === 'on', images: f.images === 'on', reasoning }
}
export function used(db: Workspace, model: ModelEntry) {
  return [db.ai.primary, db.ai.backup, db.ai.override, db.ai.denied].includes(model.name)
}
export function historical(db: Workspace, m: ModelEntry) {
  return (
    db.ai.chats.some(
      (j) => j.modelRef === m.id || j.model === m.name || j.turns.some((turn) => turn.model === m.name),
    ) || db.archive.some((a) => a.model === m.name)
  )
}
export function saveModel(
  db: Workspace,
  providerId: string,
  fields: Record<string, unknown>,
  current?: ModelEntry,
) {
  const provider = need(db.providers.find((p) => p.id === providerId))
  check(provider.enabled, '请先启用供应商。')
  const name = typeof fields.name === 'string' ? fields.name.trim() : ''
  const modelKey = typeof fields.modelKey === 'string' ? fields.modelKey.trim() : ''
  check(name && name.length <= 100 && modelKey && modelKey.length <= 128, '请填写模型标识和显示名称。')
  check(
    !db.models.some(
      (m) => m.id !== current?.id && (m.name === name || (m.providerId === providerId && m.modelKey === modelKey)),
    ),
    '模型名称或供应商下的标识重复。',
    'DUPLICATE',
  )
  if (current && (name !== current.name || modelKey !== current.modelKey))
    check(!used(db, current) && !historical(db, current), '模型已有关联记录，不能变更标识和名称。')
  const value = { name, modelKey, ...modelLimits(fields) }
  if (current) return Object.assign(current, value)
  const entry = { id: randomUUID(), providerId, enabled: true, ...value }
  db.models.push(entry)
  return entry
}
