import { unzipSync } from 'fflate'
import { isObject, readData, DuplicateJsonField } from './formats'
import { parseDDL } from './model'
import { fieldsOf } from './catalog'

export type RecordLine = { number: number; cells: string[]; error?: string }
export type Sheet = {
  name: string
  lines: RecordLine[]
  columns?: string[]
  warnings?: string[]
  partial?: boolean
}
export type Parsed = { text: string } | { sheets: Sheet[] }
const maxRows = 10000,
  maxColumns = 100,
  maxSize = 12 * 1024 * 1024

function decode(bytes: Uint8Array) {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('请使用 UTF-8 文本，二进制原件只能上传替换。')
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw Error('含有非文本控制符，请检查原件格式。')
  return text
}

function checkBounds(row: number, column: number) {
  if (
    row < 1 ||
    row > maxRows ||
    column < 1 ||
    column > maxColumns ||
    !Number.isInteger(row) ||
    !Number.isInteger(column)
  )
    throw Error('导入范围限前 10,000 行、100 列，请缩小表格范围。')
}

function csv(text: string, delimiter: string): RecordLine[] {
  const lines: RecordLine[] = []
  let cells: string[] = [],
    buffer = '',
    quoted = false,
    closed = false
  const cell = () => {
    checkBounds(lines.length + 1, cells.length + 1)
    cells.push(buffer)
    buffer = ''
    closed = false
  }
  const finish = () => {
    cell()
    lines.push({ number: lines.length + 1, cells })
    cells = []
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch !== '"') buffer += ch
      else if (text[i + 1] === '"') {
        buffer += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === delimiter) cell()
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      finish()
    } else if (!closed && ch === '"' && !buffer) quoted = true
    else if (closed || ch === '"') throw Error('第 ' + (lines.length + 1) + ' 行引号位置不正确。')
    else buffer += ch
  }
  if (quoted) throw Error('第 ' + (lines.length + 1) + ' 行引号未闭合。')
  if (buffer || cells.length || closed) finish()
  return lines.filter((line) => line.cells.some((c) => c.trim()))
}
const nodes = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name))
function xml(bytes?: Uint8Array) {
  if (!bytes) throw Error('工作簿缺少文件，请检查原件。')
  const text = decode(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('工作簿包含不支持的实体。')
  const document = new DOMParser().parseFromString(text, 'application/xml')
  if (nodes(document, 'parsererror').length) throw Error('工作簿 XML 解析失败。')
  return document
}
function xlsx(bytes: Uint8Array): Sheet[] {
  let total = 0,
    entries = 0
  const names = new Set<string>()
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: (item) => {
        if (
          ++entries > 500 ||
          (total += item.originalSize) > maxSize ||
          names.has(item.name) ||
          !Number.isSafeInteger(item.originalSize) ||
          item.originalSize < 0
        )
          throw Error()
        names.add(item.name)
        return /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(
          item.name,
        )
      },
    })
  } catch {
    throw Error('请核对 XLSX 文件，解包最多 12 MiB 和 500 项，文件名不能重复。')
  }
  if (Object.values(files).reduce((n, bytes) => n + bytes.length, 0) > maxSize)
    throw Error('工作簿解包超过 12 MiB。')
  const descriptors = nodes(xml(files['xl/workbook.xml']), 'sheet')
  const relations = nodes(xml(files['xl/_rels/workbook.xml.rels']), 'Relationship')
  const textOf = (cell: Element) =>
    nodes(cell, 't')
      .map((n) => n.textContent ?? '')
      .join('')
  const strings = files['xl/sharedStrings.xml']
    ? nodes(xml(files['xl/sharedStrings.xml']), 'si').map(textOf)
    : []
  let expanded = 0
  const sheets = new Set<string>(),
    targets = new Set<string>()
  return descriptors.map((sheet) => {
    const name = sheet.getAttribute('name')
    const id =
      sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ??
      sheet.getAttribute('r:id')
    const matches = relations.filter((rel) => rel.getAttribute('Id') === id)
    const path = matches[0]?.getAttribute('Target')
    if (
      !id ||
      !name ||
      name.length > 128 ||
      sheets.has(name) ||
      matches.length !== 1 ||
      !path ||
      !/^\/?(?:xl\/)?worksheets\/sheet\d+\.xml$/.test(path)
    )
      throw Error('无法唯一定位工作表，请核对表名和文件。')
    const file = 'xl/' + path.replace(/^\/?(?:xl\/)?/, '')
    if (targets.has(file)) throw Error('不同工作表不能指向同一文件。')
    sheets.add(name)
    targets.add(file)
    const rows = nodes(xml(files[file]), 'row')
    let previous = 0
    const lines = rows
      .map((row) => {
        const number = Number(row.getAttribute('r') ?? previous + 1)
        checkBounds(number, 1)
        if (number <= previous) throw Error('工作表行号重复或乱序。')
        previous = number
        const cells: string[] = []
        let error = ''
        for (const cell of nodes(row, 'c')) {
          const address = cell.getAttribute('r')
          const match = address ? /^([A-Z]{1,3})(\d+)$/.exec(address) : undefined
          if (address && (!match || Number(match[2]) !== number))
            throw Error('第 ' + number + ' 行单元格地址异常。')
          const column = match
            ? Array.from(match[1]!).reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0)
            : cells.length + 1
          checkBounds(number, column)
          if (column <= cells.length) throw Error('第 ' + number + ' 行存在重复或乱序的列。')
          while (cells.length < column - 1) cells.push('')
          const type = cell.getAttribute('t'),
            raw = nodes(cell, 'v')[0]?.textContent ?? ''
          const value =
            type === 's'
              ? /^\d+$/.test(raw)
                ? strings[Number(raw)]
                : undefined
              : type === 'inlineStr'
                ? textOf(cell)
                : raw
          if (value === undefined || type === 'e') error = '存在无法读取的单元格，请提供值。'
          if (nodes(cell, 'f').length) error = '含公式，请转为静态值后导入。'
          if ((expanded += value?.length ?? 0) > maxSize) throw Error('工作表内容过大，请拆分原件。')
          cells.push(value ?? '')
        }
        return { number, cells, error }
      })
      .filter((line) => line.error || line.cells.some((value) => value.trim()))
    return { name, lines }
  })
}

function objects(name: string, input: unknown, warnings?: string[]): Sheet {
  const rows = Array.isArray(input) ? input : [input]
  if (!rows.length || !rows.every(isObject)) throw Error('请提供对象数组，每个对象对应一条记录。')
  if (rows.length > maxRows) throw Error('请拆分为最多 10,000 条的文件。')
  const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  checkBounds(rows.length, columns.length)
  const lines = rows.map((record, i) => ({
    number: i + 1,
    cells: columns.map((key) => {
      const value = Object.hasOwn(record, key) ? record[key] : null
      if (value == null) return ''
      if (
        typeof value === 'number' &&
        (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
      )
        throw Error('第 ' + (i + 1) + ' 条有超长数字，请改用字符串保留精度。')
      try {
        return typeof value === 'string' ? value : JSON.stringify(value)
      } catch {
        throw Error('第 ' + (i + 1) + ' 条嵌套过深。')
      }
    }),
  }))
  return { name, lines, columns, warnings }
}

export function importFormats(type: string) {
  if (!fieldsOf(type).length) return ['txt', 'md', 'markdown', 'mmd', 'mermaid', 'json', 'yaml', 'yml']
  return [
    'xlsx',
    'csv',
    'tsv',
    'json',
    'jsonl',
    'yaml',
    'yml',
    ...(type === '02.01' ? ['sql'] : type === '02.04' ? ['sql', 'txt'] : type === '05.05' ? ['md'] : []),
  ]
}

export function parseInput(type: string, filename: string, bytes: Uint8Array): Parsed {
  if (!bytes.length || bytes.length > maxSize) throw Error('请使用非空且不超过 12 MiB 的原件。')
  const ext = filename.split('.').pop()!.toLowerCase()
  if (!fieldsOf(type).length) {
    if (!importFormats(type).includes(ext))
      throw Error('仅支持 UTF-8 文本、Markdown、Mermaid、JSON 或 YAML。其他格式请保留原件供阅读。')
    return { text: decode(bytes) }
  }
  if (ext === 'xlsx') return { sheets: xlsx(bytes) }
  const text = decode(bytes)
  if (!text.trim()) throw Error('原件没有可用内容。')
  if (ext === 'csv' || ext === 'tsv')
    return { sheets: [{ name: ext.toUpperCase(), lines: csv(text, ext === 'csv' ? ',' : '\t') }] }
  if (ext === 'json' || ext === 'jsonl' || ext === 'yaml' || ext === 'yml') {
    const data =
      ext === 'jsonl'
        ? text
            .replace(/\r?\n$/, '')
            .split(/\r?\n/)
            .map((line, i) => {
              try {
                return readData(line, true)
              } catch (error) {
                throw Error(
                  'JSONL 第 ' +
                    (i + 1) +
                    ' 行' +
                    (error instanceof DuplicateJsonField ? '，' + error.message : '格式错误。'),
                )
              }
            })
        : readData(text, ext === 'json')
    if (
      type === '08.04' &&
      isObject(data) &&
      (Array.isArray(data.components) || Array.isArray(data.packages))
    )
      return { sheets: [objects('软件物料清单', data.components ?? data.packages)] }
    return { sheets: [objects(ext.toUpperCase(), data)] }
  }
  if (type === '02.01' && ext === 'sql') {
    const { rows, warnings } = parseDDL(text)
    return { sheets: [objects('DDL 字段', rows, warnings)] }
  }
  if ((ext === 'sql' || ext === 'txt') && type === '02.04')
    return { sheets: [{ ...objects('检查脚本', { 脚本: text }), partial: true }] }
  if (ext === 'md' && type === '05.05')
    return { sheets: [{ ...objects('提示词', { 指令: text }), partial: true }] }
  throw Error(
    '请使用 XLSX、CSV、TSV、JSON、JSONL、YAML' +
      (type === '02.01' ? ' 或 SQL DDL' : '') +
      '。其他格式请按原件上传。',
  )
}
