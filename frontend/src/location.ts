// Same character set and length as the Id schema in the PC contract.
const id = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/
export type ReleaseLocation = { productId: string; releaseId: string }

export function validId(value: string): boolean {
  return id.test(value)
}

export function validRelease(params: ReleaseLocation): boolean {
  return validId(params.productId) && validId(params.releaseId)
}
