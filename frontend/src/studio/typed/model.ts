import { readRows, limit, type Row } from './content.ts'

// 主键与索引可能各有不同列序。把声明中的位置随现有单元格保存，
// 字段列表保留物理列序。手工填写且没有位置标记的旧行仍按表内顺序。
const ordinal = /^(.*)（第 (\d+)\/(\d+) 列）$/
const marked = (label: string, index: number, count: number) =>
  count === 1 ? label : label + '（第 ' + (index + 1) + '/' + count + ' 列）'
type Member = { field: string; position?: number; count?: number }
function member(field: string, label: string) {
  const match = ordinal.exec(label)
  return match
    ? { name: match[1]!, field, position: Number(match[2]), count: Number(match[3]) }
    : { name: label, field }
}
function ordered(members: Member[]) {
  if (!members.some((m) => m.position !== undefined)) return members.map((m) => m.field)
  const sorted = [...members].sort((a, b) => a.position! - b.position!)
  if (!sorted.every((m, i) => m.position === i + 1 && m.count === members.length)) return
  return sorted.map((m) => m.field)
}
export const yes = (flag?: string) =>
  /^(是|true|yes|1|pk|primary key|not null|unique)$/i.test(flag?.trim() ?? '') ||
  ordinal.exec(flag ?? '')?.[1] === '是'
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"'
const ref = (s: string) => {
  const [table, column, ...rest] = s.split('.')
  return table && column && !rest.length ? { table, column } : undefined
}

export function dictionary(rows: Row[]) {
  const tables = new Map<string, Row[]>()
  for (const row of rows) {
    const table = row.表名?.trim() || '待填表名'
    if (!tables.has(table)) tables.set(table, [])
    tables.get(table)!.push(row)
  }
  return Array.from(tables, ([name, columns]) => ({ name, columns }))
}

// 一份字典派生各视图。SQL 始终只作为文本展示，不交给任何执行器。
export function ddl(rows: Row[]) {
  const foreign: string[] = [],
    indexes: string[] = []
  const statements = dictionary(rows).map(({ name, columns }) => {
    const primary: Member[] = []
    const grouped = new Map<string, Member[]>()
    const fields = columns.map((r) => {
      const field = quote(r.字段名 || '待填字段名')
      if (yes(r.主键)) primary.push(member(field, r.主键!))
      const target = ref(r.外键 ?? '')
      if (target)
        foreign.push(
          'ALTER TABLE ' +
            quote(name) +
            ' ADD FOREIGN KEY (' +
            field +
            ') REFERENCES ' +
            quote(target.table) +
            ' (' +
            quote(target.column) +
            ');',
        )
      if (r.索引) {
        const column = member(field, r.索引)
        if (!grouped.has(column.name)) grouped.set(column.name, [])
        grouped.get(column.name)!.push(column)
      }
      return [
        field,
        r.类型 || '/* 类型待补 */',
        yes(r.非空) ? 'NOT NULL' : '',
        yes(r.唯一) ? 'UNIQUE' : '',
        r.默认值 ? 'DEFAULT ' + r.默认值 : '',
      ]
        .filter(Boolean)
        .join(' ')
    })
    const pk = ordered(primary)
    if (!pk) indexes.push('-- ' + quote(name) + ' 主键列序不完整，待核，未生成。')
    else if (pk.length) fields.push('PRIMARY KEY (' + pk.join(', ') + ')')
    for (const [index, group] of grouped) {
      const keys = ordered(group)
      if (!keys) indexes.push('-- ' + quote(index) + ' 索引列序不完整，待核，未生成。')
      else indexes.push('CREATE INDEX ' + quote(index) + ' ON ' + quote(name) + ' (' + keys.join(', ') + ');')
    }
    return 'CREATE TABLE ' + quote(name) + ' (\n  ' + fields.join(',\n  ') + '\n);'
  })
  return [...statements, ...foreign, ...indexes].join('\n\n')
}

// SQLite、MySQL 和 PostgreSQL 常用子集。只认显式关系，不根据字段名推断外键。
function parts(source: string, separator: string) {
  const result: string[] = []
  let quote = '',
    depth = 0,
    start = 0
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quote) {
      if (c === quote) {
        if (source[i + 1] === c) i++
        else quote = ''
      }
    } else if (['"', "'", '`'].includes(c)) quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === separator && !depth) {
      result.push(source.slice(start, i).trim())
      start = i + 1
    }
    if (depth < 0) throw Error('DDL 括号不成对。')
  }
  if (quote || depth) throw Error('DDL 引号或括号不成对。')
  return [...result, source.slice(start).trim()].filter(Boolean)
}
const unquote = (s: string) => s.trim().replace(/^["`]|["`]$/g, '')
export function parseDDL(source: string) {
  const rows: Row[] = [],
    warnings: string[] = []
  const clauses: { name: string; clause: string }[] = []
  const statements = parts(source.replace(/^\s*--[^\n]*$/gm, ''), ';')
  if (statements.length > 2000) throw Error('DDL 语句过多，请拆分。')
  for (const [order, sql] of statements.entries()) {
    const create = /^create\s+table\s+(?:if\s+not\s+exists\s+)?([^\s(]+)\s*\(([\s\S]*)\)\s*$/i.exec(sql)
    if (!create) {
      const alter = /^alter\s+table\s+(\S+)\s+add\s+([\s\S]+)/i.exec(sql)
      const index = /^create\s+index\s+(\S+)\s+on\s+([^\s(]+)\s*\(([^()]+)\)$/i.exec(sql)
      if (alter) clauses.push({ name: unquote(alter[1]!), clause: alter[2]! })
      else if (index)
        clauses.push({ name: unquote(index[2]!), clause: 'INDEX ' + index[1] + ' (' + index[3] + ')' })
      else warnings.push('第 ' + (order + 1) + ' 条语句未解析')
      continue
    }
    const name = unquote(create[1]!)
    for (const part of parts(create[2]!, ',')) {
      if (/^(constraint|primary|foreign|unique|index|check|key)\b/i.test(part)) {
        clauses.push({ name, clause: part })
        continue
      }
      const column =
        /^(\S+)\s+([\w.]+(?:\s+(?:precision|varying|with(?:out)? time zone))?(?:\s*\([^()]*\))?(?:\[\])?)([\s\S]*)$/i.exec(
          part,
        )
      if (!column) {
        warnings.push(name + ' 有未解析字段')
        continue
      }
      const field = unquote(column[1]!),
        row: Row = { 表名: name, 字段名: field, 类型: column[2]! }
      const tail = column[3]!
        .replace(/\bdefault\s+('(?:''|[^'])*'|\S+)/i, (_, v: string) => {
          row.默认值 = v
          return ''
        })
        .replace(/\bprimary\s+key\b/i, () => {
          row.主键 = '是'
          return ''
        })
        .replace(/\bnot\s+null\b/i, () => {
          row.非空 = '是'
          return ''
        })
        .replace(/\bunique\b/i, () => {
          row.唯一 = '是'
          return ''
        })
        .replace(/\breferences\s+([^\s(]+)\s*\(([^(),]+)\)/i, (_, table: string, key: string) => {
          row.外键 = unquote(table) + '.' + unquote(key)
          return ''
        })
      if (tail.trim() && !/^null$/i.test(tail.trim())) warnings.push(name + '.' + field + ' 有未解析约束')
      rows.push(row)
      if (rows.length > 2000) throw Error('DDL 超过 2,000 个字段，请拆分。')
    }
  }
  if (!rows.length) throw Error('未解析到 CREATE TABLE，请核对方言或改用字段字典。')
  if (clauses.length > 2000) throw Error('DDL 约束过多，请拆分。')
  const byKey = new Map(rows.map((r) => [JSON.stringify([r.表名, r.字段名]), r]))
  const primaryTables = new Set(rows.filter((row) => yes(row.主键)).map((row) => row.表名))
  const indexes = new Set<string>()
  for (const { name, clause } of clauses) {
    const match =
      /^(?:constraint\s+\S+\s+)?(primary\s+key|foreign\s+key|unique|index\s+([^\s(]+))\s*\(([^()]+)\)(?:\s+references\s+([^\s(]+)\s*\(([^(),]+)\))?$/i.exec(
        clause,
      )
    if (!match) {
      warnings.push(name + ' 有未解析约束，请人工核对。')
      continue
    }
    const keys = parts(match[3]!, ',').map(unquote)
    const kind = match[1]!.toLowerCase()
    const fields = keys.map((key) => byKey.get(JSON.stringify([name, key])))
    const index = match[2] ? unquote(match[2]) : ''
    const indexKey = JSON.stringify([name, index])
    // 同一条声明整体接收。缺列、降序/表达式或同一字段参与多个索引时，
    // 不能只写剩余字段，否则会把复合约束误生成为另一条单列约束。
    const unsupported =
      !keys.length ||
      keys.length !== match[3]!.split(',').length ||
      new Set(keys).size !== keys.length ||
      fields.some((field) => !field) ||
      (kind.startsWith('primary') && primaryTables.has(name)) ||
      (kind.startsWith('foreign') && (!match[4] || !match[5] || fields.some((field) => field?.外键))) ||
      (!kind.startsWith('foreign') && match[4]) ||
      ((kind.startsWith('foreign') || kind === 'unique') && keys.length > 1) ||
      (kind.startsWith('index') &&
        (!index || ordinal.test(index) || indexes.has(indexKey) || fields.some((field) => field?.索引)))
    if (unsupported) {
      warnings.push(name + ' 的 ' + match[1] + ' 约束未解析，请核对列序、字段和重复声明。')
      continue
    }
    if (kind.startsWith('primary')) primaryTables.add(name)
    if (index) indexes.add(indexKey)
    fields.forEach((field, i) => {
      const row = field!
      if (kind.startsWith('primary')) row.主键 = marked('是', i, keys.length)
      else if (kind === 'unique') row.唯一 = '是'
      else if (index) row.索引 = marked(index, i, keys.length)
      else row.外键 = unquote(match[4]!) + '.' + unquote(match[5]!)
    })
  }
  return { rows, warnings }
}

// 只接收调用方已经核权的固定版本正文。模型带入是可确认的副本，不读取其他资产。
export function modelFields(value: string): string[] {
  const rows = readRows('02.01', value) ?? []
  return Array.from(
    new Set(
      rows
        .filter((row) => row.表名?.trim() && row.字段名?.trim())
        .map((r) => r.表名!.trim() + '.' + r.字段名!.trim()),
    ),
  )
}

export function qualityRows(value: string): string {
  const rules: Row[] = []
  const rows = readRows('02.01', value) ?? []
  for (const { name, columns } of dictionary(rows)) {
    const primary: Member[] = []
    const add = (scope: string, condition: string, expected: string) =>
      rules.push({ 对象: name, 检查范围: scope, 条件: condition, 预期: expected })
    for (const field of columns) {
      const key = field.字段名?.trim()
      if (!key || !field.表名?.trim()) continue
      if (yes(field.主键)) primary.push(member(key, field.主键!))
      if (yes(field.主键) || yes(field.非空)) add(key, key + ' 为空', '空值数为 0')
      const length = /^(?:var)?char\s*\((\d+)\)$/i.exec(field.类型?.trim() ?? '')
      if (length) add(key, key + ' 的字符数超过 ' + length[1], '超长记录数为 0')
      if (yes(field.唯一) && !yes(field.主键)) add(key, key + ' 的非空值重复', '重复记录数为 0')
    }
    const pk = ordered(primary)
    if (!pk) return '[]'
    if (pk.length)
      add(pk.join('、'), pk.join('、') + (pk.length > 1 ? ' 的组合值' : ' 的值') + '重复', '重复记录数为 0')
  }
  if (rules.length > limit) return '[]'
  const content = JSON.stringify(rules)
  return new TextEncoder().encode(content).length > 4 * 1024 * 1024 ? '[]' : content
}
