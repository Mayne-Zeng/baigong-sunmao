// Only these controls may use the isolated local service. All other writes require a wire adapter.
export const auxiliary = {
  createProduct: 'create-product',
  editProduct: 'edit-product',
  syncDirectory: 'directory-sync',
  editModel: 'model-update',
  removeModel: 'model-remove',
  editAccount: 'edit-account',
  deleteAccount: 'delete-account',
  setReviewer: 'set-reviewer',
  workspaceConfig: 'workspace-config',
  saveProvider: 'save-provider',
  removeProvider: 'remove-provider',
  providerStatus: 'provider-status',
  modelStatus: 'model-status',
  importMaterials: 'group-fixture',
  supplement: 'group-supplement',
  withdrawImport: 'group-withdraw',
  resolveIssue: 'group-resolution',
  sourcePermission: 'group-model-permission',
  maintainProduct: 'maintain-product',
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
