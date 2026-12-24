export const protocol = 'OpenAI Chat Completions'
export const presets = [
  { key: 'openai', name: 'OpenAI', endpoint: 'https://api.openai.com/v1' },
  { key: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com' },
  { key: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4' },
] as const
export type ProviderKind = 'local' | 'custom' | (typeof presets)[number]['key']
export const providerCodeIssue = (code: string) =>
  /^[a-z][a-z0-9-]{0,47}$/.test(code) && code !== 'local'
    ? undefined
    : '请用小写字母开头，最多 48 位，可用小写字母、数字和短横线，不能使用 local。'
export const referenceFor = (code: string) =>
  code && !providerCodeIssue(code) ? code.toUpperCase().replaceAll('-', '_') + '_API_KEY' : ''
export const levels = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const
export type Level = (typeof levels)[number]
export type Mapping = { level: Level; value: string }
export type Suggestion = { modelKey: string; name: string }
export type ModelOptions = {
  contextWindow?: number
  maxOutput?: number
  tools?: boolean
  images?: boolean
  reasoning?: Mapping[]
}

// Keep one token convention across the editor, the service and the summary.
export function tokens(raw: string) {
  const match = /^(\d+)\s*([km]?)$/i.exec(raw.trim())
  if (!match) return
  const amount = Number(match[1]) * ({ K: 1024, M: 1048576 }[match[2]!.toUpperCase()] ?? 1)
  if (Number.isSafeInteger(amount) && amount > 0) return amount
}
export function displayTokens(n?: number) {
  if (!n) return ''
  if (n % 1048576 === 0) return n / 1048576 + 'M'
  if (n % 1024 === 0) return n / 1024 + 'K'
  return String(n)
}
export const tokenIssue = (s: string) => (tokens(s) ? undefined : '请填写正整数，或使用 128K、1M 等格式。')
