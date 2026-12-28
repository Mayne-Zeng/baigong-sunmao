// Same character set and length as the Id schema in the PC contract.
const id = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/
export type ReleaseLocation = { productId: string; releaseId: string }

export function validId(value: string): boolean {
  return id.test(value)
}

export function validRelease(params: ReleaseLocation): boolean {
  return validId(params.productId) && validId(params.releaseId)
}

// Match only canonical in-app routes. Navigate with typed params so the usual
// version checks, permissions and dirty-form blockers also apply to pasted links.
export function versionTarget(input: string, origin: string) {
  const value = input.trim()
  const path = value.startsWith(origin + '/') ? value.slice(origin.length) : value
  const parts = path.split('/')
  if (parts[0] !== '') return
  if (parts.length === 3 && parts[1] === 'editions' && parts[2] && validId(parts[2]))
    return { to: '/editions/$draftId' as const, params: { draftId: parts[2] } }
  if (parts.length !== 5 || parts[1] !== 'products' || parts[3] !== 'releases') return
  const params = { productId: parts[2] ?? '', releaseId: parts[4] ?? '' }
  if (validRelease(params)) return { to: '/products/$productId/releases/$releaseId' as const, params }
}
