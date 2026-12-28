import type { Original } from '../src/studio/model.ts'
import {
  categories,
  kinds,
  topics,
  type Edition,
  type Product,
  type Release,
  type Definition,
  type Kind,
} from '../src/product/model.ts'
export type Asset = Original
export function asset(id: string, name: string, category: Kind, body: string, revision = '1.0'): Asset {
  return { id, name, category, revision, owner: 'product', shared: false, revisions: [{ revision, body }] }
}
export function emptyEdition(productId: string, version: string): Edition {
  return {
    id: crypto.randomUUID(),
    productId,
    version,
    seq: 1,
    manifestRef: crypto.randomUUID(),
    state: 'editing',
    capabilities: [],
    pins: [],
    code: [],
    standards: [],
    edges: [],
  }
}
export function createProduct(id: string, name: string, ownerRef: string): Product {
  return { id, name, seq: 1, ownerRef, mode: 'whole', capabilityIds: [], releases: [], drafts: [] }
}
export function scope(capabilityId: string) {
  return {
    capabilityId,
    definitionRef: capabilityId,
    conditionRef: 'general',
    checks: categories.map((category) => ({ category, kind: 'pending' as const })),
  }
}
export function useOf(capabilityId: string, purpose: Kind, id: string) {
  return {
    capabilityId,
    purpose,
    useId: capabilityId + '.' + id,
    conditionRef: 'general',
    locatorRef: id,
    assertionIds: [] as string[],
  }
}
export function catalog() {
  const product = createProduct('p-1', '统一工作台', 'product')
  product.mode = 'interface'
  const definitions: Definition[] = [
    {
      id: 'group-read',
      name: '群组成员查询',
      domain: '群组管理',
      statement: '按群组编号查询主号、副号与当前人数。',
    },
    {
      id: 'group-write',
      name: '群组成员变更',
      domain: '群组管理',
      statement: '一主三副。已有三个副号时拒绝新增，保留原名单。',
    },
    {
      id: 'order-read',
      name: '订单查询',
      domain: '订单管理',
      statement: '按受理编号核对订单状态和最近一次受理记录。',
    },
    {
      id: 'order-retry',
      name: '订单续办',
      domain: '订单管理',
      statement: '查单为空时先核实受理回执，禁止直接重提。',
    },
    {
      id: 'client-read',
      name: '客户识别',
      domain: '客户服务',
      statement: '通过已核实的客户标识定位业务对象。',
    },
    {
      id: 'client-write',
      name: '业务受理',
      domain: '客户服务',
      statement: '核验客户与业务范围，保留受理凭据。',
    },
  ]
  product.capabilityIds = definitions.map((d) => d.id)
  const assets: Asset[] = [],
    editions: Edition[] = [],
    releases: Release[] = []
  for (const n of [1, 2]) {
    const version = 'V' + n + '.0',
      releaseId = 'r' + n
    const e = emptyEdition(product.id, version)
    e.id = 'edition-' + n
    e.manifestRef = 'manifest-' + n
    e.state = 'published'
    if (n === 2) e.parentRelease = 'r1'
    const selected = definitions.slice(n === 1 ? 2 : 0)
    for (const d of selected) {
      const c: Edition['capabilities'][number] = scope(d.id)
      e.capabilities.push(c)
      c.checks = categories
        .filter(
          (category) =>
            !(category === 'skill' && d.domain === '客户服务') &&
            !(category === 'rule' && d.domain === '客户服务'),
        )
        .map((category) => {
          const skill =
            d.domain === '群组管理'
              ? 'group-read-skill'
              : d.domain === '订单管理'
                ? 'order-retry-skill'
                : undefined
          const shared = ['model', 'rule', 'knowledge', 'spec'].includes(category)
          const id =
            category === 'skill' && skill ? skill : (shared ? d.id.split('-')[0] : d.id) + '-' + category
          const name =
            category === 'skill'
              ? d.domain + '办理核对'
              : (shared ? d.domain : d.name) + (category === 'model' ? '数据字典' : kinds[category])
          const body = shared
            ? selected
                .filter((x) => x.domain === d.domain)
                .map((x) => x.statement)
                .join('\n')
            : d.statement
          let a = assets.find((x) => x.id === id)
          if (!a) {
            a = asset(id, name, category, name + '\n' + body)
            assets.push(a)
          }
          if (n === 2 && id === 'order-retry-test') {
            a.revision = '1.1'
            a.revisions.push({ revision: a.revision, body: body + '\n补充中断后再次查单。' })
          }
          let pin = e.pins.find((p) => p.assetId === id)
          if (!pin) {
            pin = { assetId: id, revision: a.revision, uses: [] }
            e.pins.push(pin)
          }
          const u = useOf(d.id, category, id)
          u.assertionIds = [releaseId + '.' + u.useId]
          pin.uses.push(u)
          return { category, kind: 'required', evidenceRefs: u.assertionIds }
        })
    }
    e.standards = topics.map((_, i) => ({
      standardId: 'standard-' + i,
      revision: n + '.0',
      scenarioRef: 'all',
      conditionRef: 'general',
      capabilityIds: selected.map((d) => d.id),
    }))
    e.code = (n === 1 ? ['workspace'] : ['workspace', 'groups', 'orders']).map((module) => ({
      repositoryRef: module,
      module,
      commitRef: 'c0de0' + n + 'a',
      label: module + '.git',
      adaptationRef: 'default',
    }))
    product.releases.unshift({ id: releaseId, label: version, state: n === 2 ? 'current' : 'history' })
    editions.push(e)
    releases.push({
      releaseId,
      productId: product.id,
      version,
      draftId: e.id,
      manifestRef: e.manifestRef,
      supportEpoch: 1,
      accepting: true,
    })
  }
  // Capture scope with the synthetic publication, independently of today's public registry.
  const publicByEdition: Record<string, string[]> = {}
  for (const edition of editions) {
    publicByEdition[edition.id] = edition.pins
      .filter((pin) => assets.some((asset) => asset.id === pin.assetId && asset.category === 'knowledge'))
      .map((pin) => pin.assetId)
  }
  for (const item of assets)
    if (item.category === 'knowledge') {
      item.listedIn = [product.id]
    }
  return {
    publicByEdition,
    products: [product, createProduct('p-2', '规则中心', 'product')],
    summaries: [
      {
        id: 'p-1',
        department: '客户服务产品部',
        team: '工作台产品组',
        scope: '面向营业人员，统一客户服务、订单处理和群组管理的业务标准。',
      },
      { id: 'p-2', department: '业务支撑产品部', team: '规则产品组', scope: '集中维护业务规则与适用条件。' },
    ] as {
      id: string
      scope: string
      department?: string
      team?: string
      lead?: string
    }[],
    releaseInfo: {} as Record<string, import('../src/shared/navigation.ts').ProductIdentity>,
    assets,
    definitions,
    editions,
    releases,
  }
}
