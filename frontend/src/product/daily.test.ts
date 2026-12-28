import { it, expect } from 'vitest'
import { workspace, execute } from '../../mock/work'
import { scopeRead } from '../../mock/scopeHttp'
import type { Call } from '../../mock/protocol'
import { packageView } from '../../mock/edition'
import { appendDescription, readEntries, writeEntries } from '../studio/entries'
import { listCandidates, proposalFromAsset } from './daily'
import type { Fields } from '@/work/types'
function setup() {
  const db = workspace()
  const user = () => db.people[0]!
  const act = (op: string, f: Fields, key = crypto.randomUUID()) => execute(db, user(), op, f, key, db.seq)
  const edit = (id: string, f: Fields) =>
    act('maintainProduct', {
      productId: 'p-1',
      productSeq: String(db.products[0]!.seq),
      draft: id,
      draftSeq: String(packageView(db, id).edition.seq),
      ...f,
    })
  function draft(version: string) {
    act('createEdition', { productId: 'p-1', parent: 'r2', version })
    return db.editions.at(-1)!.id
  }
  return { db, act, user, draft, edit }
}
it('同域多行保留位置，清单不走标准争议，重复归并和拆分候选均可追溯', () => {
  const { db, draft, edit } = setup()
  const id = draft('V2.1')
  const book = () => ({ caps: packageView(db, id).definitions })
  const list = listCandidates(
    [
      '业务域 | 功能名称 | 功能说明',
      '售后 | 受理 | 查收',
      '售后 | 退款 | "核对,金额"',
      '售后 | 退款 | 核对状态',
    ].map((text, i) => ({ text, position: '清单 ' + i })),
    '业务.xlsx',
  )
  expect(list.map((x) => x.name)).toEqual(['受理', '退款', '退款'])
  edit(id, { action: 'import', rows: JSON.stringify(list) })
  expect(book().caps.find((x) => x.name === '退款')).toMatchObject({
    sources: ['业务.xlsx · 清单 2', '业务.xlsx · 清单 3'],
    statement: '核对,金额\n核对状态',
  })
  expect(book().caps.filter((x) => x.domain === '售后')).toHaveLength(2)
  expect(
    proposalFromAsset('售后规则', '# 退费\n## 查单', { id: 'a', revision: '2.0' }).map((r) => r.name),
  ).toEqual(['退费', '查单'])
})
it('混入失效原件的批次拒绝整批，移交后旧命令不能重放', () => {
  const { db, act, draft, user } = setup()
  const id = draft('V2.1')
  const row = { name: '新增功能', domain: '测试', statement: '按原始输入核对', source: '清单' }
  const f = {
    productId: 'p-1',
    productSeq: String(db.products[0]!.seq),
    draft: id,
    draftSeq: '1',
    action: 'import',
    rows: JSON.stringify([row, { ...row, asset: { id: 'missing', revision: '9.9' } }]),
  }
  const prev = structuredClone(db.editions)
  expect(() => act('maintainProduct', f)).toThrow()
  expect(db.editions).toEqual(prev)
  expect(db.definitions.some((d) => d.name === row.name)).toBe(false)
  const key = crypto.randomUUID(),
    seq = db.seq
  f.rows = JSON.stringify([row])
  act('maintainProduct', f, key)
  act('handover', { productId: 'p-1', owner: 'project', basis: '转交' })
  expect(() => execute(db, user(), 'maintainProduct', f, key, seq)).toThrow('移交')
  expect(() => act('maintainProduct', f)).toThrow()
})
it('功能定义只写选择的草稿，发布版、另一份稿、过期请求和跨产品均隔离', () => {
  const { db, draft, edit } = setup(),
    id = draft('V2.1'),
    other = draft('V2.2')
  const old = structuredClone(db.editions)
  const fields = {
    action: 'define',
    cap: 'group-read',
    name: '查询群组',
    domain: '群组管理',
    statement: '查询有效成员',
    requirement: '保护主号',
    variation: '人数可配置',
  }
  expect(() => edit(id, { ...fields, productId: 'p-2', productSeq: String(db.products[1]!.seq) })).toThrow()
  expect(() => edit('edition-2', fields)).toThrow()
  edit(id, fields)
  expect(() => edit(id, { ...fields, draftSeq: '1' })).toThrow('变化')
  const e = packageView(db, id)
  expect(e.definitions.find((x) => x.capabilityId === 'group-read')?.requirement).toBe('保护主号')
  expect(e.blockers.join()).not.toContain('没有业务变化')
  const origin = e.edition.pins.find((pin) => pin.assetId === 'group-knowledge')!
  const labels = (proposedRef: string) => {
    const result = scopeRead(db, db.people[0]!, {
      op: 'inspectImpact',
      body: { origin: { sourceId: origin.assetId, revision: origin.revision }, proposedRef },
    } as Call)
    return result.items?.map((item) => item.label) ?? []
  }
  expect(labels(id)).toContain('查询群组')
  expect(labels(other)).toContain('群组成员查询')
  expect(db.editions.filter((d) => d.id !== id)).toEqual(old.filter((d) => d.id !== id))
  expect(packageView(db, other).definitions.some((d) => d.name === '查询群组')).toBe(false)
})
it('关联和解除只影响当前功能，共用原件换修订只影响当前稿实际引用', () => {
  const { db, draft, edit, act } = setup(),
    id = draft('V2.1')
  const base = structuredClone(packageView(db, id).edition)
  const shared = base.pins.find((p) => p.assetId === 'group-model')!
  const other = shared.uses.find((u) => u.capabilityId !== 'group-read')!
  const fields = { cap: 'group-read', asset: shared.assetId, revision: shared.revision, category: 'model' }
  edit(id, { ...fields, action: 'unlink' })
  const refs = () => packageView(db, id).edition.pins.find((p) => p.assetId === shared.assetId)!
  expect(refs().uses).toEqual([other])
  expect(packageView(db, id).blockers.join()).toContain('缺模型')
  edit(id, { ...fields, action: 'link' })
  expect(refs().uses.find((u) => u.capabilityId === other.capabilityId)).toEqual(other)
  act('preview', { id })
  edit(id, { ...fields, action: 'revise', files: '[]', assetSeq: '1', body: '修订后的共用模型' })
  expect(packageView(db, id).review.preview).toBeUndefined()
  expect(refs().revision).not.toBe(shared.revision)
  expect(refs().uses).toHaveLength(2)
  expect(refs().uses.every((u) => !u.assertionIds.length)).toBe(true)
  expect(packageView(db, id).edition.pins.filter((p) => p.assetId !== shared.assetId)).toEqual(
    base.pins.filter((p) => p.assetId !== shared.assetId),
  )
  expect(packageView(db, 'edition-2').edition.pins.find((p) => p.assetId === shared.assetId)).toEqual(shared)
})
it('结构化原文往返保留编号、换行与竖线，损坏格式不能破坏原文', () => {
  const rows = [
    { id: 'R1', type: '规则', cells: ['上限', 'a|b', 'x\ny', '&amp;', ''] },
    { id: 'R2', type: '规则', cells: ['主号', '全网', '', '拦截', ''] },
  ]
  const original = writeEntries('rule', '原件', rows)
  const read = readEntries('rule', original)
  expect(read.rows).toEqual(rows)
  const appended = appendDescription('rule', original, '补充依据')
  expect(readEntries('rule', appended).rows).toEqual(rows)
  const candidates = proposalFromAsset('退款规则集', appended, { id: 'refund', revision: '1.0' }, 'rule')
  expect(candidates[0]).toMatchObject({
    name: '退款',
    statement: expect.stringContaining('上限'),
    source: expect.stringContaining('R1'),
  })
  read.rows[0]!.cells[1] = '新条件'
  const revised = readEntries('rule', writeEntries('rule', read.intro, read.rows))
  expect(revised.rows[1]).toEqual(rows[1])
  expect(revised.rows[0]?.id).toBe('R1')
  expect(readEntries('rule', original.replace('R2', 'R1')).invalid).toBe(true)
})
it('先纳入不完整能力，补齐类别和代码后重新汇总、本人确认复测并发布', () => {
  const { db, act } = setup()
  const idOf = 'p-2'
  const run = (f: Fields) =>
    act('maintainProduct', {
      productId: idOf,
      productSeq: String(db.products[1]!.seq),
      draft: id,
      draftSeq: String(packageView(db, id).edition.seq),
      ...f,
    })
  act('createEdition', { productId: idOf, version: 'V1.0' })
  const id = db.editions.at(-1)!.id
  run({
    action: 'import',
    rows: JSON.stringify([{ name: '受理', domain: '售后', statement: '申请受理', source: '登记表' }]),
  })
  const cap = packageView(db, id).edition.capabilities[0]!.capabilityId
  expect(packageView(db, id).blockers.join()).toContain('缺知识')
  const confirmation = {
    id,
    basis: '按能力核对原件',
    typeBasis: '交付资料',
    confirmed0: 'on',
    confirmed1: 'on',
    confirmed2: 'on',
    confirmed3: 'on',
  }
  expect(() => act('confirmStandard', confirmation)).toThrow('汇总依据待补')
  const chosen = new Set<string>()
  for (const item of db.assets) {
    if (chosen.has(item.category)) continue
    chosen.add(item.category)
    act('pin', { id, asset: item.id, revision: item.revision, [cap]: 'on' })
  }
  expect(() => act('confirmStandard', confirmation)).toThrow('固定代码')
  act('syncCode', { id, module: 'orders', commit: 'abcd123' })
  const summary = packageView(db, id).review.clauses
  expect(summary).toHaveLength(6)
  expect(summary.every((c) => !c.text.includes('待补充') && !c.approved)).toBe(true)
  expect(summary[5]?.text).toContain('abcd123')
  act('confirmStandard', confirmation)
  const uses = packageView(db, id).edition.pins.flatMap((pin) => pin.uses)
  act('submitAssertion', {
    id,
    cap,
    evidence: 'test-basis',
    reason: '无其他依赖',
    expected: '完成受理',
    observed: '完成受理',
    result: 'pass',
    ...Object.fromEntries(uses.map((u) => [u.useId, 'on'])),
  })
  expect(packageView(db, id).blockers).toEqual([])
  act('preview', { id })
  act('publish', { id, approval: '本人发布', preview: String(db.seq) })
  expect(packageView(db, id).published).toBeTruthy()
})
it('资产失效后拒绝按旧回执重放引用', () => {
  const { db, act, draft, user } = setup()
  const id = draft('V2.1')
  const asset = db.assets[0]!,
    key = crypto.randomUUID()
  const data = {
    productId: 'p-1',
    productSeq: String(db.products[0]!.seq),
    draft: id,
    draftSeq: '1',
    category: asset.category,
    action: 'link',
    cap: 'group-read',
    asset: asset.id,
    revision: asset.revision,
  }
  const before = db.seq
  act('maintainProduct', data, key)
  db.assets[0]!.revisions.find((x) => x.revision === asset.revision)!.blocked = true
  expect(() => execute(db, user(), 'maintainProduct', data, key, before)).toThrow('来源权限')
})

it('历史交付说明仅作来源保留，后续工作稿没有六项确认闸门', () => {
  const { db, draft } = setup()
  const original = packageView(db, 'edition-2').review
  original.clauses[5]!.text = 'V2.0 适用原接入方式'
  db.reviews['edition-2'] = original
  const id = draft('V2.3')
  expect(packageView(db, id).review.clauses[5]).toMatchObject({
    text: 'V2.0 适用原接入方式',
    approved: true,
  })
  expect(packageView(db, 'edition-2').review.clauses[5]?.approved).toBe(true)
})

it('无功能引用的公共原件可单独随版交付，登记不改变既有预览，下一版禁止空发', () => {
  const { db, edit, draft, act } = setup()
  const id = draft('V2.1')
  edit(id, { action: 'public', name: '通用术语集', body: '续办：继续原有办理', category: 'knowledge' })
  const added = db.assets[0]!.id
  expect(packageView(db, id).publicAssets).not.toContain(added)
  edit(id, { action: 'public-snapshot', asset: added, revision: db.assets[0]!.revision })
  expect(packageView(db, id).edition.pins.find((x) => x.assetId === added)?.uses).toEqual([])
  expect(packageView(db, id).blockers).toEqual([])
  act('preview', { id })
  const preview = String(db.seq)
  const original = structuredClone(packageView(db, id).publicAssets)
  db.assets.find((x) => x.id === 'group-model')!.listedIn = ['p-1']
  expect(packageView(db, id).publicAssets).toEqual(original)
  act('publish', { id, preview, approval: '本人发布' })
  const parent = db.releases.at(-1)!.releaseId
  expect(db.publicByEdition[id]).toEqual(original)
  act('createEdition', { productId: 'p-1', parent, version: 'V2.2' })
  const next = db.editions.at(-1)!.id
  expect(packageView(db, next).publicAssets).toContain('group-model')
  expect(packageView(db, next).blockers).toEqual([])
  act('preview', { id: next })
  act('publish', { id: next, preview: String(db.seq), approval: '本人发布' })
  act('createEdition', { productId: 'p-1', parent: db.releases.at(-1)!.releaseId, version: 'V2.3' })
  expect(packageView(db, db.editions.at(-1)!.id).blockers.join()).toContain('没有业务变化')
})

it('解除唯一引用不删产品原件，同产品另一功能可以选回，历史和其他草稿不混入新定义', () => {
  const { db, draft, edit } = setup(),
    first = draft('V2.1'),
    other = draft('V2.2')
  const frozen = ['edition-2', other].map((id) => structuredClone(packageView(db, id).definitions))
  edit(first, {
    action: 'import',
    rows: JSON.stringify([
      { name: '限定功能', domain: '客户服务', statement: '限定办理范围', source: '版本清单' },
    ]),
  })
  expect(['edition-2', other].map((id) => packageView(db, id).definitions)).toEqual(frozen)
  edit(first, {
    action: 'create',
    cap: 'group-read',
    category: 'rule',
    name: '限定规则',
    body: '满足办理条件后继续',
  })
  const item = db.assets[0]!
  const ref = { asset: item.id, revision: item.revision, category: item.category }
  edit(first, { action: 'unlink', cap: 'group-read', ...ref })
  expect(db.productAssets.filter((x) => x.asset === item.id)).toEqual([{ product: 'p-1', asset: item.id }])
  expect(item.listedIn).toBeUndefined()
  expect(packageView(db, first).edition.pins.some((x) => x.assetId === item.id)).toBe(false)
  edit(first, { action: 'link', cap: 'group-write', ...ref })
  expect(
    packageView(db, first)
      .edition.pins.find((x) => x.assetId === item.id)
      ?.uses.map((u) => u.capabilityId),
  ).toEqual(['group-write'])
  expect(packageView(db, other).edition.pins.some((x) => x.assetId === item.id)).toBe(false)
})
it('资料候选与当前稿一起确认，换稿或过时提交不能消耗候选或改变目录', () => {
  const { db, draft, edit } = setup(),
    id = draft('V2.1'),
    other = draft('V2.2')
  const review = packageView(db, id).review
  review.batchId = 'batch'
  review.sources = [{ name: '办理说明', body: '审核', allowed: false, withdrawn: false, sourceId: 'doc' }]
  db.reviews[id] = review
  db.batches.push({
    id: 'batch',
    draft: id,
    owner: 'product',
    seq: 1,
    revoked: false,
    intakeId: 'intake',
    requestId: 'req',
    sources: [],
    first: [],
    historyLengthBeforeImport: 0,
    beforeImport: {},
  })
  db.proposals.push({ id: 'new-cap', seq: 1, source: 'doc', productId: 'p-1', statement: '受理审核' })
  const fields = { action: 'proposal', proposal: 'new-cap', name: '审核', proposalSeq: '1' }
  expect(() => edit(other, fields)).toThrow()
  expect(() => edit(id, { ...fields, draftSeq: '0' })).toThrow()
  expect(db.proposals.some((x) => x.id === 'new-cap')).toBe(true)
  expect(db.products[0]?.capabilityIds).not.toContain('new-cap')
  edit(id, fields)
  expect(db.proposals.some((x) => x.id === 'new-cap')).toBe(false)
  expect(packageView(db, id).definitions.find((x) => x.id === 'new-cap')?.name).toBe('审核')
})

it('批量补用途保留同一修订未变用途的核验，撤回再加不得恢复旧结论', () => {
  const { db, draft, act } = setup()
  const id = draft('V2.1')
  const uses = () => packageView(db, id).edition.pins.find((x) => x.assetId === 'group-model')!.uses
  const original = structuredClone(uses())
  expect(original.every((u) => u.assertionIds.length)).toBe(true)
  const params = { id, asset: 'group-model', revision: '1.0', 'group-read': 'on', 'order-read': 'on' }
  act('pin', { ...params, 'group-write': 'on' })
  expect(uses()).toEqual(expect.arrayContaining(original))
  expect(uses().find((u) => u.capabilityId === 'order-read')?.assertionIds).toEqual([])
  act('pin', params)
  act('pin', { ...params, 'group-write': 'on' })
  expect(uses().find((u) => u.capabilityId === 'group-write')?.assertionIds).toEqual([])
})
