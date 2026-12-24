// Only these controls may use the isolated local service. All other writes require a wire adapter.
export const auxiliary = {
  importMaterials: 'group-fixture',
  supplement: 'group-supplement',
  withdrawImport: 'group-withdraw',
  resolveIssue: 'group-resolution',
  sourcePermission: 'group-model-permission',
  assignReview: 'assign-reviewer',
  dependency: 'conditional-dependency',
  run: 'step-simulation',
  partial: 'partial-simulation',
  cancelFailed: 'cancel-simulation',
  lookupExternal: 'location-outage',
  correctUsage: 'withdraw-acceptance',
  qualification: 'recommendation-period',
  recordFirst: 'initial-acceptance',
} as const
export function auxiliaryPath(op: string) {
  return Object.hasOwn(auxiliary, op) ? auxiliary[op as keyof typeof auxiliary] : undefined
}
