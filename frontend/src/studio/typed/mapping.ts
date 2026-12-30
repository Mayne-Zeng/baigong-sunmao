import { fieldsOf, requiredFields } from './catalog'
import { emptyRow, keyFields, limit, readRows, rowIssues, rowKey } from './content'
import type { Sheet } from './sheets'

const aliases: Record<string, string[]> = {
  标准名: ['术语', '标准名称', '术语名', '术语名称', 'term', 'name'],
  定义: ['释义', '说明', 'definition'],
  别名: ['同义词', 'alias'],
  范围: ['适用范围', 'scope'],
  地方名称: ['地方名', '省内名称'],
  表名: ['物理表', '表名称', 'table', 'table_name'],
  字段名: ['字段', '字段名称', 'column', 'column_name', 'field'],
  类型: ['数据类型', 'type', 'data_type'],
  主键: ['pk', 'primary key'],
  非空: ['not null', '必填'],
  含义: ['字段含义', '说明', 'comment'],
  索引: ['index'],
  外键: ['fk'],
  名称: ['name', '代码名称'],
  代码: ['code', '编码'],
  对象: ['实体', 'object'],
  目标对象: ['客体', '关联对象'],
  规则编号: ['编号', '规则号', '规则ID', 'id'],
  条件: ['判断条件', '适用条件', 'condition'],
  动作: ['执行动作', '处理动作', 'action'],
  场景: ['用例名称', '测试场景', '场景名称', 'name'],
  操作步骤: ['步骤', '测试步骤', 'steps'],
  预期结果: ['预期', '预期输出', 'expected'],
  源字段: ['来源字段', 'source'],
  目标字段: ['目的字段', 'target'],
  输入: ['input'],
  任务: ['task', 'question'],
  参考结果: ['答案', 'expected', 'answer'],
  样本: ['sample', 'id'],
  事件序列: ['events', 'sequence'],
  组件: ['name', '组件名'],
  版本: ['version'],
  许可证: ['licenses', 'licenseConcluded'],
  角色: ['name', 'role'],
  职责: ['responsibility', 'description'],
  人工接管: ['handoff'],
  指令: ['prompt', 'instruction'],
  事件键: ['event', 'key'],
  载荷: ['payload', 'schema'],
  工具: ['tool'],
  服务: ['service'],
}
const norm = (value: string) => value.trim().toLowerCase()
export type Mapping = Record<string, number>
export function autoMap(type: string, columns: string[]) {
  const fields = fieldsOf(type)
  const mapping: Mapping = {}
  for (const field of fields) {
    let candidates = columns.map((name, i) => ({ name: norm(name), i })).filter((c) => c.name === norm(field))
    if (!candidates.length)
      candidates = columns
        .map((name, i) => ({ name: norm(name), i }))
        .filter((c) => !fields.includes(c.name) && aliases[field]?.some((alias) => norm(alias) === c.name))
    if (candidates.length === 1) mapping[field] = candidates[0]!.i
  }
  return mapping
}

export function propose(
  type: string,
  current: string,
  sheet: Sheet,
  header: number,
  start: number,
  end: number,
  columns: string[],
  mapping: Mapping,
) {
  const old = current ? readRows(type, current) : []
  if (!old) throw Error('编辑稿的结构无法核对，请先恢复原内容。')
  if (!columns.length) throw Error('没有可匹配的列，请核对表头所在行。')
  if (columns.some((name) => name.length > 256)) throw Error('列名过长，请重新选择表头。')
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 1 ||
    start > end ||
    (!sheet.columns && start <= header) ||
    end > sheet.lines.at(-1)!.number
  )
    throw Error('请选择表头之后的有效行范围。')
  const map = Object.entries(mapping).filter(([, index]) => index >= 0)
  const mapped = new Set(map.map(([, i]) => i))
  const partial = sheet.partial === true
  const missing = requiredFields(type).filter((field) => !(mapping[field]! >= 0))
  if (!map.length || (!partial && missing.length))
    throw Error('请选择对应列' + (missing.length ? '，缺少' + missing.join('、') : '') + '。')
  if (mapped.size !== map.length) throw Error('同一列匹配了多个字段，请手动核对。')
  const selected = sheet.lines.filter((line) => line.number >= start && line.number <= end)
  if (!selected.length || selected.length > limit) throw Error('请选择 1 至 2,000 条内容。')
  const previous = old.filter((row) => !emptyRow(row))
  const positions = new Map<string, number>()
  const repeated = new Set<string>()
  previous.forEach((r, i) => {
    const key = rowKey(type, r)
    if (positions.has(key)) repeated.add(key)
    positions.set(key, i)
  })
  const unmatched = columns
    .map((col, i) => ({ name: i + 1 + ' 列 ' + col, i }))
    .filter((c) => !mapped.has(c.i))
  const used = new Map<string, number>()
  const updates = previous.slice()
  const errors: string[] = []
  const matches = new Set<number>()
  const origin = new Map<number, number>()
  let added = 0,
    modified = 0
  const preview = selected.map((line) => {
    const issue = (info: string) => errors.push('第 ' + line.number + ' 行，' + info)
    if (line.error) issue(line.error)
    if (line.cells.slice(columns.length).some((c) => c.trim())) issue('有超出表头的内容，请检查列数。')
    const row = Object.fromEntries(map.map(([field, column]) => [field, line.cells[column] ?? '']))
    const key = rowKey(type, row)
    if (repeated.has(key)) issue('当前稿有多个同名条目，请先核对' + keyFields(type).join('、') + '。')
    if (used.has(key)) issue('与第 ' + used.get(key) + ' 行重复，请核对' + keyFields(type).join('、') + '。')
    used.set(key, line.number)
    const index = partial ? undefined : positions.get(key)
    const changed =
      index !== undefined && Object.keys(row).some((field) => (previous[index]![field] ?? '') !== row[field])
    const target = index ?? updates.length
    origin.set(target, line.number)
    if (index !== undefined) {
      matches.add(index)
      if (changed) modified++
      updates[index] = { ...previous[index], ...row }
    } else {
      added++
      updates.push(row)
    }
    return { number: line.number, row, action: index === undefined ? '新增' : changed ? '修改' : '相同' }
  })
  if (!partial)
    for (const issue of rowIssues(type, updates)) {
      if (origin.has(issue.row)) errors.push('第 ' + origin.get(issue.row) + ' 行，' + issue.message)
    }
  const value = JSON.stringify(updates)
  if (updates.length > limit || new TextEncoder().encode(value).length > 4 * 1024 * 1024)
    throw Error('合并后超过 2,000 条或 4 MiB，请缩小导入范围。')
  const unknown = previous.filter((_, i) => !matches.has(i))
  const summary =
    '新增 ' +
    added +
    ' · 修改 ' +
    modified +
    ' · 未匹配原条目 ' +
    unknown.length +
    ' · 未匹配列 ' +
    unmatched.length
  const explanation = [
    '工作表「' + sheet.name + '」',
    sheet.columns ? '按记录编号' : '表头第 ' + header + ' 行',
    '第 ' + start + '–' + end + ' 行',
    '列对应 ' + map.map(([field, index]) => index + 1 + ' 列「' + columns[index] + '」→' + field).join('、'),
    summary,
    unmatched.length ? '忽略 ' + unmatched.map((c) => c.name).join('、') : '',
    '匹配依据 ' + keyFields(type).join('、') + '，保留未匹配原条目',
    (sheet.warnings?.length ?? 0) > 0 ? '待核 ' + sheet.warnings!.length + ' 项' : '',
  ]
    .filter(Boolean)
    .join('。')
  return { preview, unknown, unmatched, summary, errors, value, explanation, partial }
}
