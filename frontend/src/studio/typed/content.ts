import { fieldsOf, requiredFields, types } from './catalog.ts'
import { apiOperations, flow, isApiSource, isObject, readData, skill } from './formats.ts'

export type Row = Record<string, string>
export const limit = 2000
export const templates: Record<string, string> = {
  '01.01': '适用对象 业务说明 生效范围 来源',
  '03.01': '目标 角色 场景 办理流程 异常与恢复 地方边界 验收条件 关联资产',
  '04.01': '系统边界 上下游 模块职责 数据流向 技术选型',
  '04.02': '模块接口 调用时序 存储方案 事务边界 故障处理 一致性保障',
  '04.03': '问题 备选方案 决定 理由 影响 替代关系',
  '04.04': '部署拓扑 数据流向 容量假设 可用性 降级 故障隔离',
  '04.05': '共用核心 扩展点 稳定接口 允许变化 禁止修改 兼容策略',
  '05.02': '适用任务 触发匹配 必读上下文 允许动作 禁止动作 停止条件 交接',
  '07.02': '测试入口 依赖环境 脚本 断言 清理步骤 报告格式',
  '09.07': '面向角色 适用版本 操作步骤 练习 注意事项 求助渠道',
}
export function template(type: string) {
  if (type === '05.03')
    return '---\nname: \ndescription: \n---\n\n## 适用范围\n\n## 输入\n\n## 步骤\n\n## 输出\n'
  if (type === '03.02') return 'flowchart LR\n'
  if (type === '03.05') return 'openapi: 3.0.3\ninfo:\n  title: \n  version: \npaths:\n'
  return (
    templates[type]
      ?.split(' ')
      .map((title) => '## ' + title + '\n')
      .join('\n') ?? ''
  )
}
export function blank(type: string): Row {
  return Object.fromEntries(fieldsOf(type).map((key) => [key, '']))
}

export function initialContent(type: string) {
  if (fieldsOf(type).length) return JSON.stringify([blank(type)])
  return ['05.03', '03.02'].includes(type) ? template(type) : ''
}

export function readRows(type: string, value: string): Row[] | undefined {
  try {
    const rows: unknown = readData(value, true)
    const fields = new Set(fieldsOf(type))
    if (
      !Array.isArray(rows) ||
      rows.length > limit ||
      !rows.every(
        (row) =>
          isObject(row) &&
          Object.entries(row).every(([key, cell]) => fields.has(key) && typeof cell === 'string'),
      )
    )
      return
    return rows
  } catch {
    return
  }
}

export const emptyRow = (row: Row) => Object.values(row).every((cell) => !cell.trim())
export function keyFields(type: string): string[] {
  const keys: Record<string, string[]> = {
    '01.02': ['标准名', '范围', '地方名称'],
    '01.03': ['对象', '关系', '目标对象'],
    '02.01': ['表名', '字段名'],
    '02.02': ['代码', '范围'],
    '02.03': ['源对象', '源字段', '目标对象', '目标字段'],
    '02.04': ['对象', '条件'],
    '03.04': ['页面', '状态'],
    '03.07': ['指标', '环境'],
    '05.08': ['服务', '工具'],
    '06.02': ['服务', '工具'],
    '06.03': ['组件', '接口'],
    '08.01': ['仓库', '模块路径'],
    '08.04': ['组件', '对应制品'],
    '09.03': ['来源版本', '目标版本'],
    '09.05': ['来源版本', '目标版本'],
  }
  return keys[type] ?? requiredFields(type).slice(0, 1)
}
export const rowKey = (type: string, row: Row) =>
  JSON.stringify(keyFields(type).map((f) => row[f]?.trim() ?? ''))

export type Issue = { row: number; message: string; missing?: boolean; field?: string }
export function rowIssues(type: string, rows: Row[]): Issue[] {
  const issues: Issue[] = []
  const seen = new Map<string, number>()
  const definitions = new Map<string, string>()
  const objects = new Set(rows.map((row) => row.对象?.trim()))
  const required = requiredFields(type)
  rows.forEach((row, i) => {
    const fail = (message: string, field?: string) => issues.push({ row: i, message, field })
    const missing = required.filter((f) => !row[f]?.trim())
    if (missing.length)
      return issues.push({ row: i, missing: true, message: '请填写' + missing.join('、') + '。' })
    const key = rowKey(type, row)
    const prior = seen.get(key)
    if (prior !== undefined && ['01.02', '01.03', '02.01', '02.02', '03.03'].includes(type)) {
      const prefix =
        type === '01.02' && rows[prior]?.定义 !== row.定义
          ? '同名术语定义不同'
          : '与第 ' + (prior + 1) + ' 条的' + keyFields(type).join('、') + '重复'
      fail(prefix + '，请核实。', keyFields(type)[0])
    }
    seen.set(key, i)
    if (type === '01.03') {
      const name = row.对象!.trim()
      if (definitions.has(name) && definitions.get(name) !== row.定义!.trim())
        fail('同一对象的定义不一致。', '定义')
      definitions.set(name, row.定义!.trim())
      if (Boolean(row.关系?.trim()) !== Boolean(row.目标对象?.trim()))
        fail('请同时填写关系与目标对象。', row.关系?.trim() ? '目标对象' : '关系')
      else if (row.目标对象?.trim() && !objects.has(row.目标对象.trim()))
        fail('目标对象尚未定义。', '目标对象')
    }
    if (type === '03.03' && row.优先级 && !/^\d+$/.test(row.优先级)) fail('优先级请填写非负整数。', '优先级')
    if (type === '08.01' && !/^(?:[\da-f]{40}|[\da-f]{64})$/i.test(row.完整提交号!))
      fail('请填写 40 或 64 位十六进制完整提交号。', '完整提交号')
    if (type === '08.03' && !/^(?:sha256:)?[\da-f]{64}$/i.test(row.摘要!))
      fail('请填写 64 位十六进制 SHA-256 摘要。', '摘要')
  })
  return issues
}

export function validateContent(type: string, value: string): string | undefined {
  const config = types.find((t) => t.id === type)
  if (!config) return '请选择有效的资产类型。'
  if (!value.trim() || value.includes('\0')) return '请填写有效正文。'
  if (new TextEncoder().encode(value).length > 4 * 1024 * 1024) return '正文不能超过 4 MiB，请精简后再保存。'
  if (config.structured) {
    const rows = readRows(type, value)
    if (!rows?.length) return '请核对表格结构，保留 1 至 2,000 条内容。'
    const issue = rowIssues(type, rows)[0]
    return issue ? '第 ' + (issue.row + 1) + ' 条，' + issue.message : undefined
  }
  try {
    if (type === '03.02') flow(value)
    if (type === '05.03') skill(value)
    if (type === '03.05' && isApiSource(value)) apiOperations(value)
    if (value.trim() === template(type).trim()) return '请补充模板正文。'
  } catch (error) {
    return (error as Error).message
  }
}

// 只静态比较同一对象、同一变量的单项数值条件。复杂表达式留给维护人裁定。
function numericRange(condition: string) {
  const match = /^([\p{L}_][\p{L}\p{N}_.]*)(>=|<=|==?|>|<|≥|≤)(-?\d+(?:\.\d+)?)$/u.exec(condition)
  if (!match) return
  const value = Number(match[3])
  if (!Number.isFinite(value)) return
  const op = match[2]!
  return {
    name: match[1],
    low: /^[<≤]/.test(op) ? -Infinity : value,
    high: /^[>≥]/.test(op) ? Infinity : value,
    closed: op !== '>' && op !== '<',
  }
}
export function overlappingRules(rows: Row[]) {
  const exact = new Map<string, string>()
  const intervals = new Map<
    string,
    Array<{ number: string; range: NonNullable<ReturnType<typeof numericRange>> }>
  >()
  const conflicts: string[] = []
  for (const row of rows) {
    if (!row.条件 || !row.规则编号) continue
    const condition = row.条件.replace(/\s+/g, '')
    const group = row.触发对象?.trim() ?? ''
    const key = JSON.stringify([group, condition])
    const prev = exact.get(key)
    if (prev) conflicts.push(prev + ' 与 ' + row.规则编号)
    exact.set(key, row.规则编号)
    const range = numericRange(condition)
    if (range && !prev) {
      const subject = JSON.stringify([group, range.name])
      if (!intervals.has(subject)) intervals.set(subject, [])
      intervals.get(subject)!.push({ number: row.规则编号, range })
    }
  }
  for (const ranges of intervals.values()) {
    ranges.sort((a, b) => a.range.low - b.range.low || Number(b.range.closed) - Number(a.range.closed))
    let prior = ranges[0]!
    for (const item of ranges.slice(1)) {
      const boundary = prior.range.high === item.range.low && prior.range.closed && item.range.closed
      if (boundary || prior.range.high > item.range.low) conflicts.push(prior.number + ' 与 ' + item.number)
      if (prior.range.high < item.range.high || (prior.range.high === item.range.high && item.range.closed))
        prior = item
    }
  }
  return conflicts
}
