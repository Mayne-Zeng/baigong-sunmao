import { Ajv2020 } from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import type { IncomingMessage, ServerResponse } from 'node:http'
import catalog from './http.json' with { type: 'json' }
import problems from '../src/shared/problemCatalog.json' with { type: 'json' }
import { check } from './work.ts'
import type { Fields } from '../src/work/types.ts'

type Parameter = { name: string; in: string; required: boolean; schema: object }
type Route = {
  path: string
  method: string
  mode: string
  scope: string
  params: Parameter[]
  input: string
  output: string
  status: number
  etag: boolean
  errors: string[]
}
export type Operation = keyof typeof catalog.routes
export type Binding = { op: Operation; route: Route; params: Fields; scope: string }
export type Call = Binding & { key: string; version?: number; body: unknown }
const ajv = new Ajv2020({ strict: false, validateFormats: true, ownProperties: true })
addFormats(ajv)
ajv.addSchema({ $id: 'urn:sunmao:schemas', components: { schemas: catalog.schemas } })
function schema(name: string) {
  const validate = ajv.getSchema('urn:sunmao:schemas#/components/schemas/' + name)
  if (!validate) throw Error('缺少报文类型 ' + name)
  return validate
}

const routes = Object.entries(catalog.routes)
  .map(([op, route]) => ({
    op: op as Operation,
    route,
    segments: route.path.split('/').slice(1),
  }))
  .sort(
    (a, b) =>
      a.segments.filter((t) => t.startsWith('{')).length - b.segments.filter((t) => t.startsWith('{')).length,
  )

export function match(method: string, path: string): Binding | undefined {
  const segments = path.split('/').map(decodeURIComponent)
  for (const { op, route, segments: pattern } of routes) {
    if (method !== route.method || segments.length !== pattern.length) continue
    const params: Fields = {}
    if (
      !pattern.every((part, i) => {
        if (!part.startsWith('{')) return part === segments[i]
        const value = segments[i]
        if (!value) return false
        params[part.slice(1, -1)] = value
        return true
      })
    )
      continue
    const scope = route.scope.startsWith('collection.')
      ? route.scope
      : route.scope
          .split('~')
          .map((k) => params[k])
          .join('~')
    return { route, op, scope, params }
  }
}

export function parse(req: IncomingMessage, route: Binding, body: unknown, token: string): Call {
  const url = new URL(req.url!, 'http://localhost')
  const { params, route: r } = route
  const head = req.headers
  if (req.method === 'POST') check(head['x-csrf-token'] === token, '凭证失效', 'CSRF_INVALID')
  const validators = r.params
  for (const key of url.searchParams.keys())
    check(
      validators.some((v) => v.in === 'query' && v.name === key) && url.searchParams.getAll(key).length === 1,
    )
  for (const field of validators) {
    const raw =
      field.in === 'path'
        ? params[field.name]
        : field.in === 'header'
          ? head[field.name.toLowerCase()]
          : (url.searchParams.get(field.name) ?? undefined)
    if (!field.required && raw === undefined) continue
    if (field.name === 'If-Match')
      check(typeof raw === 'string' && /^"[1-9][0-9]*"$/.test(raw), '需要强版本', 'IF_MATCH_REQUIRED')
    check(typeof raw === 'string', '缺少必要参数')
    const value = field.name === 'limit' || field.name === 'offset' ? Number(raw) : raw
    const rule = field.schema as { $ref?: string }
    const valid = rule.$ref ? schema(rule.$ref.split('/').at(-1)!) : ajv.compile(rule)
    check(valid(value), '请求参数无效')
    if (field.in === 'query') params[field.name] = raw
  }
  if (r.input === 'Binary') check(Buffer.isBuffer(body) && body.byteLength > 0)
  else if (r.input) {
    const validate = schema(r.input)
    const valid = validate(body)
    // The original Yes schema rejects an explicitly declined confirmation.
    if (
      !valid &&
      route.op === 'restrict' &&
      validate.errors?.some((issue) => issue.instancePath === '/confirmed' && issue.keyword === 'const') &&
      (body as { confirmed?: unknown })?.confirmed === false
    )
      check(false, '请先确认要收回的角色。', 'ROLE_CONFIRMATION_REQUIRED')
    check(valid, '请求正文不符合契约')
  } else check(body === undefined, '不接受正文')
  const key = String(head['idempotency-key'] ?? '')
  if (!r.scope) check(!key, '此操作不接受命令键')
  return {
    ...route,
    key,
    version: head['if-match'] ? Number(String(head['if-match']).slice(1, -1)) : undefined,
    body,
  }
}

export function validateResponse(call: Binding, data: unknown) {
  const result = JSON.parse(JSON.stringify(data))
  const valid = schema(call.route.output)
  if (!valid(result)) {
    console.error(
      'Mock 响应不符合契约',
      call.op,
      valid.errors?.slice(-2).map((e) => [e.instancePath, e.keyword]),
    )
    throw Object.assign(new Error('响应不符合契约'), { code: 'TEMPORARY' })
  }
  return result
}
export function respond(res: ServerResponse, b: Binding, data: unknown) {
  const result = validateResponse(b, data)
  if (b.route.etag) {
    const seq = result.seq ?? result.supportEpoch
    if (!Number.isSafeInteger(seq)) throw Error('响应缺少版本')
    res.setHeader('ETag', '"' + seq + '"')
  }
  if (process.env.SUNMAO_CONTRACT_LOG === '1') console.log('contract', b.op, b.route.status)
  res.writeHead(b.route.status).end(JSON.stringify(result))
}
export function problemCode(error: unknown, binding?: Binding, operation?: string) {
  const code =
    error instanceof Error && 'code' in error
      ? String(error.code)
      : error instanceof SyntaxError
        ? 'INVALID_INPUT'
        : 'TEMPORARY'
  const allowed =
    binding?.route.errors ??
    (operation && Object.hasOwn(problems.auxiliary, operation)
      ? problems.auxiliary[operation as keyof typeof problems.auxiliary]
      : undefined)
  if (!allowed) return undefined
  if (allowed.includes(code)) return code as keyof typeof catalog.errors
  return allowed.includes('TEMPORARY') && !Object.hasOwn(catalog.errors, code) ? 'TEMPORARY' : 'INVALID_INPUT'
}

export function reject(res: ServerResponse, b: Binding | undefined, code: keyof typeof catalog.errors) {
  const { status, message, action } = catalog.errors[code]
  if (b && process.env.SUNMAO_CONTRACT_LOG === '1') console.log('contract', b.op, status, code)
  res.writeHead(status).end(JSON.stringify({ code, message, action, traceId: crypto.randomUUID() }))
}
