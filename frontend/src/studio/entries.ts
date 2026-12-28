import type { Kind } from '../product/model.ts'

// Stable row identifiers remain part of the readable, portable original.
export const formats: Record<Kind, Record<string, string[]>> = {
  knowledge: { 术语: ['术语', '定义', '适用范围', '来源'], 关系: ['主体', '关系', '客体', '生效条件'] },
  model: { 字段: ['字段名', '含义', '类型', '必填与约束', '枚举映射'] },
  spec: {
    接口: ['接口名称', '请求方式', '路径', '调用条件与约束'],
    入参: ['参数名', '类型', '是否必填', '说明与约束'],
    出参: ['参数名', '类型', '说明与约束'],
    异常: ['返回码', '触发条件', '处理规则'],
  },
  rule: { 规则: ['规则名称', '适用条件', '判断条件', '执行动作', '例外与兜底'] },
  skill: {},
  test: { 用例: ['用例名称', '前置条件', '操作步骤', '预期结果', '判定依据'] },
  agent: { 角色: ['角色名称', '职责', '可用工具与技能', '禁止操作', '人工接管条件'] },
  tool: { 组件: ['名称', '入口', '版本', '依赖', '接入约束'] },
}
export type Entry = { id: string; type: string; cells: string[] }
export const entrySeparator = '\n\n<!-- sunmao:rows:1 -->\n'
const sep = entrySeparator
const encode = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('|', '&#124;').replaceAll('\n', '&#10;').replaceAll('\r', '&#13;')
const decode = (s: string) =>
  s.replaceAll('&#13;', '\r').replaceAll('&#10;', '\n').replaceAll('&#124;', '|').replaceAll('&amp;', '&')
export function writeEntries(kind: Kind, intro: string, rows: Entry[]) {
  if (!rows.length) return intro
  return (
    intro +
    sep +
    Object.entries(formats[kind])
      .flatMap(([type, fields]) => {
        const group = rows.filter((r) => r.type === type)
        if (!group.length) return []
        return [
          '### ' + type,
          '|编号|' + fields.join('|') + '|',
          '|' + '---|'.repeat(fields.length + 1),
          ...group.map((r) => '|' + [r.id, ...r.cells.map(encode)].join('|') + '|'),
        ]
      })
      .join('\n')
  )
}
export function readEntries(kind: Kind, body: string) {
  const at = body.indexOf(sep)
  const rows: Entry[] = []
  if (at < 0) return { intro: body, rows, invalid: false }
  const intro = body.slice(0, at)
  let type = ''
  for (const line of body.slice(at + sep.length).split('\n')) {
    if (line.startsWith('### ')) type = line.slice(4)
    else if (line.startsWith('|') && !line.startsWith('|编号|') && !line.startsWith('|---|')) {
      const [id, ...cells] = line.slice(1, -1).split('|')
      if (id && Object.hasOwn(formats[kind], type) && cells.length === formats[kind][type]?.length)
        rows.push({ id, type, cells: cells.map(decode) })
    }
  }
  const invalid =
    writeEntries(kind, intro, rows) !== body || new Set(rows.map((r) => r.id)).size !== rows.length
  return invalid ? { intro: body, rows: [], invalid } : { intro, rows, invalid }
}
export function validFile(path: string) {
  return (
    path.length <= 180 &&
    path !== 'index.md' &&
    path.split('/').every((s) => s !== '.' && s !== '..' && /^[A-Za-z0-9._一-龥-]+$/.test(s))
  )
}
export function appendDescription(kind: Kind, value: string, addition: string) {
  const { intro, rows } = readEntries(kind, value)
  return writeEntries(kind, intro + (intro ? '\n' : '') + addition, rows)
}
