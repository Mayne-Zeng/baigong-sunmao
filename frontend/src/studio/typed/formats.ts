import { parseDocument } from 'yaml'

export const isObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === 'object' && !Array.isArray(input)

// 先由 JSON.parse 验证完整语法，再在原文中逐对象核对键。只对带冒号的字符串
// 解码键名，不把字符串内的引号、括号或转义文本当作结构，也不经 YAML 转换值。
export class DuplicateJsonField extends Error {
  constructor() {
    super('同一 JSON 对象中有重复字段，请核实列名后重试。')
  }
}

function uniqueJson(source: string): unknown {
  const value: unknown = JSON.parse(source)
  const objects: Set<string>[] = []
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '{') objects.push(new Set<string>())
    else if (char === '}') objects.pop()
    else if (char === '"') {
      const start = i
      while (++i < source.length && source[i] !== '"') if (source[i] === '\\') i++
      let end = i + 1
      while (/\s/.test(source[end] ?? '')) end++
      if (source[end] !== ':') continue
      const key: string = JSON.parse(source.slice(start, i + 1))
      const current = objects.at(-1)!
      if (current.has(key)) throw new DuplicateJsonField()
      current.add(key)
    }
  }
  return value
}

export function readData(source: string, json = false): unknown {
  if (json || /^\s*[[{]/.test(source)) {
    try {
      return uniqueJson(source)
    } catch (error) {
      if (error instanceof DuplicateJsonField) throw error
      if (json) throw Error('请核对 JSON 语法。')
    }
  }
  try {
    if (new TextEncoder().encode(source).length > 1024 * 1024) throw Error()
    const doc = parseDocument(source, {
      schema: 'core',
      uniqueKeys: true,
      prettyErrors: false,
      logLevel: 'silent',
    })
    if (doc.errors.length || doc.warnings.length) throw Error()
    return doc.toJS({ maxAliasCount: 0 })
  } catch {
    throw Error('请核对 JSON 或 YAML 语法。YAML 最多 1 MiB，不支持别名、标签和重复字段。')
  }
}

export function skill(source: string) {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)
  if (!match) throw Error('请在 SKILL.md 首行和元信息结束处各写一行 ---。')
  const meta = readData(match[1]!)
  if (
    !isObject(meta) ||
    typeof meta.name !== 'string' ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.name) ||
    meta.name.length > 64
  )
    throw Error('请填写技能 name，限 1 至 64 位小写字母、数字，词间用单个短横线连接。')
  if (typeof meta.description !== 'string' || !meta.description.trim())
    throw Error('请在元信息中填写技能 description。')
  const body = source.slice(match[0].length)
  if (!body.trim()) throw Error('请在元信息之后填写技能操作步骤。')
  return { name: meta.name, description: meta.description, body }
}

export const isApiSource = (source: string) =>
  /^\s*(?:[\[{]|---|openapi\s*:|swagger\s*:|paths\s*:)/.test(source) ||
  /^(openapi|swagger|paths)\s*:/m.test(source)
export function apiOperations(source: string) {
  const root = readData(source)
  if (!isObject(root) || !isObject(root.paths)) throw Error('请填写 OpenAPI 的 paths。')
  const paths = Object.entries(root.paths).flatMap(([path, definition]) => {
    if (!path.startsWith('/') || !isObject(definition)) return []
    const inherited = Array.isArray(definition.parameters) ? definition.parameters : []
    return Object.entries(definition).flatMap(([method, detail]) => {
      if (!/^(get|post|put|delete|patch|head|options|trace)$/.test(method) || !isObject(detail)) return []
      const parameters = [
        ...inherited,
        ...(Array.isArray(detail.parameters) ? detail.parameters : []),
      ].filter(isObject)
      return [{ path, method: method.toUpperCase(), parameters, detail }]
    })
  })
  if (!paths.length) throw Error('请至少填写一个接口路径及请求方法。')
  return paths
}

export type Edge = { from: string; to: string; condition: string }
export function flow(source: string) {
  const lines = source.split(/\r?\n/)
  const header = lines.findIndex((line) => line.trim() && !line.trim().startsWith('%%'))
  if (
    !/^(?:(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)|stateDiagram(?:-v2)?|sequenceDiagram)\s*;?$/.test(
      lines[header]?.trim() ?? '',
    )
  )
    throw Error(
      '第 ' +
        (header < 0 ? 1 : header + 1) +
        ' 行应以 flowchart LR、stateDiagram-v2 或 sequenceDiagram 等开头。',
    )
  const names = new Map<string, string>(),
    edges: Edge[] = []
  const node = (input: string, n: number) => {
    const text = input.trim()
    if (text === '[*]') return text
    const match = /^([\p{L}\p{N}_.-]+)(?:\[(.*)\]|\((.*)\)|\{(.*)\})?$/u.exec(text)
    if (!match) throw Error('第 ' + n + ' 行节点格式不支持，请使用节点编号或 A[名称]。')
    const id = match[1]!,
      label = match[2] ?? match[3] ?? match[4]
    if (label) names.set(id, label.replace(/^"|"$/g, ''))
    return id
  }
  for (let i = header + 1; i < lines.length; i++) {
    const line = lines[i]!.trim().replace(/;$/, '')
    if (!line || line.startsWith('%%')) continue
    if (line.length > 2000 || edges.length >= 300)
      throw Error('第 ' + (i + 1) + ' 行超出简图限制。最多 300 条连线，每行 2,000 字。')
    const actor = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/.exec(line)
    if (actor) {
      names.set(actor[1]!, actor[2] ?? actor[1]!)
      continue
    }
    const chain = line.split(/(?:--\s+([^>]*?)\s+)?(?:--?>>?|==>|-\.->)(?:\|([^|]*)\|)?/)
    if (chain.length === 1) {
      if (/[[({]/.test(line)) {
        node(line, i + 1)
        continue
      }
      throw Error('第 ' + (i + 1) + ' 行无法识别，请逐行填写 A -->|条件| B。')
    }
    let from = node(chain[0]!, i + 1)
    for (let n = 3; n < chain.length; n += 3) {
      if (edges.length >= 300) throw Error('第 ' + (i + 1) + ' 行超出 300 条连线的限制。')
      const text = chain[n]!
      const colon = text.search(/:(?![^\[\](){}]*[\])}])/)
      const to = node(colon < 0 ? text : text.slice(0, colon), i + 1)
      const condition = chain[n - 2] ?? chain[n - 1] ?? (colon < 0 ? '' : text.slice(colon + 1))
      edges.push({ from, to, condition: condition.trim() })
      from = to
    }
  }
  if (!edges.length) throw Error('请至少填写一条连线，例如 A --> B。')
  return edges.map((edge) => ({
    ...edge,
    from: names.get(edge.from) ?? edge.from,
    to: names.get(edge.to) ?? edge.to,
  }))
}
