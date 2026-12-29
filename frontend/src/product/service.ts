import { request, unavailable } from '@/shared/api'
import type { Navigation, ProductSummary, Summary } from '@/shared/navigation'
import type { PackageView } from '@/studio/model'
import type { Fields } from '@/work/types'
import type { Definition, Edition, Product } from './model'

type Entry = Omit<ProductSummary, 'releases'> & {
  releases: Omit<Summary, 'publicAssets' | 'pins' | 'repositories' | 'ready'>[]
}
type Content = Pick<Edition, 'id' | 'productId' | 'version' | 'seq' | 'state' | 'parentRelease' | 'manifestRef'> & {
  definitions: Definition[]
  owner?: string
  mode?: Product['mode']
}

// M02 supplies definitions only. No asset, project or publication proof is inferred from these rows.
export async function productQuery(path: string, signal: AbortSignal) {
  if (path === 'definitions') return { titles: [], assets: [], definitions: [], summaries: [] }
  if (path === 'navigation' || path === 'products') {
    const { items } = await request<{ items: Entry[] }>('products', { signal })
    if (path === 'products') return { items: items.map((p) => ({ id: p.id, label: p.name, seq: p.seq, state: p.releases.length ? 'published' : 'draft' })) }
    const products = items.map((p) => ({
      ...p,
      domains: [],
      releases: p.releases.map((r): Summary => ({ ...r, publicAssets: [], pins: [], repositories: [], ready: 0 })),
    }))
    return { products, tasks: [], projects: [], contributions: [], drafts: [], returned: [] } satisfies Navigation
  }
  if (/^products\/[^/]+$/.test(path)) {
    const p = await request<Entry>(path, { signal })
    if (p.id !== path.slice(9)) unavailable()
    return { ...p, capabilityIds: [], capabilityOnly: true }
  }
  if (/^packages\/[^/]+$/.test(path)) {
    const id = path.slice(9)
    const edition = await readContent('editions/' + id, signal)
    if (edition.id !== id || edition.state !== 'editing' || !edition.owner || !edition.mode) unavailable()
    return {
      edition, definitions: edition.definitions, blockers: ['尚未接入发布检查'], impact: [],
      review: { sources: [], history: [], checks: {}, clauses: [], mandatory: [], author: '' },
      owner: edition.owner, mode: edition.mode,
    } satisfies PackageView
  }
  unavailable()
}

export async function readContent(path: string, signal: AbortSignal) {
  const e = await request<Content>(path, { signal })
  if (!Array.isArray(e.definitions) || e.definitions.some((d) => !d.id || !d.capabilityId || !d.statement)) unavailable()
  const capabilities = e.definitions.map((d) => ({
    capabilityId: d.capabilityId!, definitionRef: d.id, conditionRef: d.id, checks: [],
  }))
  return { ...e, capabilities, standards: [], pins: [], code: [], edges: [] } satisfies Edition & Content
}

export function productWrite(op: string, f: Fields) {
  const id = f.productId ?? ''
  const path = 'products/' + encodeURIComponent(id)
  const seq = Number(f.seq)
  const profile = {
    name: f.name, scope: f.scope, mode: f.mode, department: f.department ?? '', lead: f.lead ?? '', team: f.team ?? '',
  }
  const write = (path: string, body: object, message: string, scope = 'collection.' + op, version?: number) =>
    ({ path, body, message, scope, version })
  switch (op) {
    case 'startIntake':
      return write('intakes', { statement: f.statement }, '个人稿已保存')
    case 'editIntake':
      return write('intakes/' + encodeURIComponent(f.id!), { statement: f.statement }, '个人稿已更新', f.id, seq)
    case 'createProduct':
      return write('products', { ...profile, productId: id, version: f.version }, '产品和首稿已创建')
    case 'editProduct':
      return write(path, { ...profile, confirmMode: f.confirmMode === 'yes' }, '产品信息已保存', id, seq)
    case 'setMember':
      return write(path + '/members', { person: f.person, role: f.role, confirmed: f.confirmed === 'yes' },
        '成员权限已更新', id, seq)
    case 'leaveProduct':
      return write(path + '/leave', { confirmed: f.confirmed === 'yes' }, '已退出产品', id, seq)
    case 'handover':
      return write(path + '/handover', { person: f.owner, basis: f.basis, confirmed: f.confirmed === 'yes' },
        '已移交维护责任', id, seq)
    case 'createEdition':
      return write(path + '/editions', { version: f.version, parent: f.parent ?? '' }, '工作稿已建立', id, seq)
    case 'maintainProduct': {
      const base = { productId: id, productSeq: Number(f.productSeq), action: f.action }
      const body = f.action === 'import'
        ? { ...base, rows: (JSON.parse(f.rows!) as Fields[]).map(({ name, domain, statement, target, intakeId, intakeSeq }) =>
            ({ name, domain, statement, target, intakeId, intakeSeq })) }
        : f.action === 'define'
          ? { ...base, cap: f.cap, domain: f.domain, name: f.name, statement: f.statement,
              requirement: f.requirement, variation: f.variation }
          : { ...base, cap: f.cap, confirmed: f.confirmed === 'yes' }
      return write('editions/' + encodeURIComponent(f.draft!) + '/capabilities', body,
        '本稿功能清单已更新', f.draft, Number(f.draftSeq))
    }
  }
}
