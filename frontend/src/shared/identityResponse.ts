// A 2xx status alone does not prove an M01 write committed. Only validate the
// non-sensitive result identity and shape; do not keep a copy of submitted credentials.
type ObjectValue = Record<string, unknown>
function object(value: unknown): value is ObjectValue {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !('code' in value)
}
function id(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}
function seq(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0
}
const productCommands = {
  startIntake: /^intakes$/,
  editIntake: /^intakes\/([^/]+)$/,
  createProduct: /^products$/,
  editProduct: /^products\/([^/]+)$/,
  setMember: /^products\/([^/]+)\/members$/,
  leaveProduct: /^products\/([^/]+)\/leave$/,
  handover: /^products\/([^/]+)\/handover$/,
  createEdition: /^products\/([^/]+)\/editions$/,
  maintainProduct: /^editions\/([^/]+)\/capabilities$/,
}
function productReceipt(operation: string, scope: unknown, value: ObjectValue) {
  return value.state === 'saved' && value.operationId === operation && id(value.traceId) &&
    seq(value.seq) && id(value.id) && value.scope === scope &&
    (['startIntake', 'createProduct'].includes(operation)
      ? scope === 'collection.' + operation
      : id(scope) && (operation === 'createEdition' || value.id === scope))
}
function command(operation: unknown, value: unknown, target?: string) {
  if (!object(value) || !seq(value.seq)) return false
  if (operation === 'setPolicy') return typeof value.presetEnabled === 'boolean'
  if (!id(value.traceId) || !id(value.id)) return false
  if (operation === 'grantRole') return value.state === 'active' && (!target || target === value.id)
  return operation === 'restrict' && value.state === 'withdrawn'
}

export function validIdentityWrite(path: string, result: unknown, submitted?: BodyInit | null): boolean {
  if (!object(result)) return false
  for (const [op, route] of Object.entries(productCommands)) {
    const match = route.exec(path)
    if (match) return productReceipt(op, match[1] ?? 'collection.' + op, result) &&
      (op !== 'createProduct' || (typeof submitted === 'string' && JSON.parse(submitted)?.productId === result.id))
  }
  if (path.startsWith('session/')) {
    if (typeof result.csrfToken !== 'string' || !result.csrfToken) return false
    if (path === 'session/logout') return result.state === 'anonymous'
    if (path === 'session/login' && result.state === 'change_only') return seq(result.entryEpoch)
    return result.state === 'authenticated' && id(result.personId)
  }
  if (path === 'identity/decisions') return id(result.ref)
  if (path === 'identity/workspace')
    return result.id === 'workspace' && result.state === 'updated' && seq(result.seq) && id(result.traceId)
  if (path === 'login-policy') return command('setPolicy', result)
  if (path === 'restrictions') return command('restrict', result)
  if (path === 'commands/lookup') {
    if (typeof submitted !== 'string') return false
    const query = JSON.parse(submitted)
    if (!object(query) || result.operationId !== query.operationId || !id(result.traceId)) return false
    if (typeof query.operationId === 'string' && Object.hasOwn(productCommands, query.operationId)) {
      if (result.state === 'unknown') return true
      return result.state === 'committed' && object(result.result) && result.traceId === result.result.traceId &&
        productReceipt(query.operationId, query.scope, result.result)
    }
    if (!['setPolicy', 'grantRole', 'restrict'].includes(String(query.operationId))) return false
    if (result.state === 'unknown' || result.state === 'pending' || result.state === 'rejected') return true
    if (result.state !== 'committed' || !object(result.result)) return false
    if (result.operationId !== 'setPolicy' && result.traceId !== result.result.traceId) return false
    return command(
      result.operationId,
      result.result,
      typeof query.scope === 'string' ? query.scope : undefined,
    )
  }
  if (!path.startsWith('people/') && path !== 'people') return false
  const [, target, action] = path.split('/')
  if (action === 'roles') return command('grantRole', result, target)
  if (!id(result.id) || !seq(result.seq) || (target && result.id !== target)) return false
  if (action === 'remove') return result.state === 'removed' && id(result.traceId)
  return (
    typeof result.enabled === 'boolean' &&
    typeof result.displayName === 'string' &&
    typeof result.mustChange === 'boolean'
  )
}
