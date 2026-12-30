// @vitest-environment node
import { expect, it } from 'vitest'
import { execute, workspace, work } from '../../mock/work'
import { navigation } from '../../mock/navigation'

it('本人存产品草稿不依赖认领，授权与产品信息修改不可混用', () => {
  const db = workspace()
  const owner = db.people[0]!, other = db.people[1]!
  const productId = crypto.randomUUID()
  const draft = { productId, name: '  电子发票  ', scope: ' 开票与冲红 ', mode: 'whole' }
  const create = () => execute(db, owner, 'createProduct', draft, 'new', 1)
  const response = create()
  expect(create()).toEqual(response)
  expect(db.products.filter((p) => p.id === productId)).toHaveLength(1)
  expect(db.notes).toHaveLength(0)
  const item = () => navigation(db, owner).products.find((p) => p.id === productId)
  expect(item()).toMatchObject({ name: '电子发票', ownerRef: owner.id, scope: '开票与冲红', releases: [] })
  expect(item()?.drafts[0]?.label).toBe('V1.0.0')
  expect(() => execute(db, owner, 'createProduct', { productId: crypto.randomUUID(), name: '版本错误', scope: 'x', version: '1.0' }, 'bad', db.seq)).toThrow('V1.0')
  expect(navigation(db, other).products.some((p) => p.id === productId)).toBe(false)
  const edit = { ...draft, name: '票据管理', department: '财务', team: '业务组', seq: String(db.products.find((p) => p.id === productId)!.seq) }
  expect(() => execute(db, other, 'editProduct', edit, 'other', db.seq)).toThrow()
  expect(() => execute(db, owner, 'editProduct', { ...edit, owner: other.id }, 'owner', db.seq)).toThrow()
  execute(db, owner, 'editProduct', edit, 'edit', db.seq)
  expect(item()).toMatchObject({ name: '票据管理', department: '财务', team: '业务组', ownerRef: owner.id })
  expect(() => execute(db, owner, 'editProduct', edit, 'stale', db.seq)).toThrow('更新')
  expect(() => execute(db, owner, 'createProduct', { ...draft, productId: crypto.randomUUID(), name: '票据管理' }, 'dup', db.seq)).toThrow('同名')
})

it('移交切换在途稿、能力与预览权限，旧负责人不能重放写入', () => {
  const db = workspace()
  const a = db.people[0]!, b = db.people[1]!
  const productId = crypto.randomUUID()
  const draft = { productId, name: '导入资料', scope: '已有材料整理', version: 'V0.9' }
  execute(db, a, 'createProduct', draft, 'create', db.seq)
  const id = db.products.find((p) => p.id === productId)!.drafts[0]!.id
  expect(db.origins.some((x) => x.productId === productId)).toBe(true)
  expect(db.products.find((p) => p.id === productId)!.drafts[0]?.label).toBe('V0.9')
  execute(db, a, 'startCapability', { productId, statement: '查询账单' }, 'cap', db.seq)
  execute(db, a, 'preview', { id }, 'preview', db.seq)
  expect(work(db, b).proposals).toHaveLength(0)
  execute(db, a, 'handover', { productId, owner: b.id, basis: '交接' }, 'transfer', db.seq)
  expect(work(db, a).proposals).toHaveLength(0)
  expect(work(db, b).proposals[0]?.statement).toBe('查询账单')
  expect(db.reviews[id]?.preview).toBeUndefined()
  expect(navigation(db, a).products.some((x) => x.id === productId)).toBe(false)
  expect(navigation(db, b).products.find((x) => x.id === productId)?.drafts[0]?.id).toBe(id)
  expect(() => execute(db, a, 'createProduct', draft, 'create', 1)).toThrow()
})

it('移交后原负责人不能用原命令键重放支持范围变更', () => {
  const db = workspace()
  const a = db.people[0]!
  const f = { id: 'r2', productId: 'p-1', basis: '暂停新采用' }
  const seq = db.seq
  const first = execute(db, a, 'support', f, 'support-key', seq)
  expect(execute(db, a, 'support', f, 'support-key', seq)).toEqual(first)
  execute(db, a, 'handover', { productId: 'p-1', owner: 'project', basis: '交接' }, 'handover', db.seq)
  expect(() => execute(db, a, 'support', f, 'support-key', seq)).toThrow('移交')
})