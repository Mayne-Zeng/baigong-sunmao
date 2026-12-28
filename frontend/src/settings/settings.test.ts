// @vitest-environment node
import { it, expect } from 'vitest'
import { execute, workspace, authenticate, work } from '../../mock/work'
import { navigation } from '../../mock/navigation'
import { projectList, taskView } from '../../mock/projects'
import { inbox, operate } from '../../mock/operations'
import { reportRead } from '../../mock/qualification'
import { match } from '../../mock/protocol'
import type { Fields } from '../work/types'
import { endpointIssue, credentialIssue } from './model'
import { modelLimits } from '../../mock/settings'
function fixture() {
  const db = workspace()
  const act = (op: string, f: Fields = {}, actor = 'admin') =>
    execute(db, db.people.find((p) => p.id === actor)!, op, f, crypto.randomUUID(), db.seq)
  return { db, act }
}
it('企业账号只能调整本地授权，目录同步保留已分配权限', () => {
  const { db, act } = fixture()
  act('syncDirectory', { confirm: 'on' })
  const id = 'ldap-design'
  const user = () => db.people.find((p) => p.id === id)!
  expect(user()).toMatchObject({ source: 'ldap', writer: false, enabled: true })
  const before = structuredClone(user())
  const request = { id, accountSeq: '1', basis: '样本', name: '修改', confirm: 'on' }
  for (const op of ['deleteAccount', 'editAccount']) expect(() => act(op, request)).toThrow('目录')
  for (const action of ['reset', 'enable', 'disable'])
    expect(() => act('manageAccount', { ...request, action, password: 'sample-test' })).toThrow('目录')
  expect(() => act('grantRole', { ...request, role: 'admin' })).toThrow('目录')
  expect(user()).toEqual(before)
  expect(() => authenticate(db, 'login', { loginName: id, password: 'example' })).toThrow()
  expect(() => act('grantRole', { ...request, role: 'writer' })).toThrow()
  act('setRoles', { ...request, system: 'member', product: 'true', project: 'true' })
  act('syncDirectory', { confirm: 'on' })
  expect(db.people.filter((p) => p.id === id)).toHaveLength(1)
  expect(user().writer).toBe(true)
  expect(user().businessRoles).toEqual(['product', 'project'])
  act('setRoles', {
    ...request,
    accountSeq: '2',
    system: 'member',
    product: 'false',
    project: 'false',
    confirmed: 'yes',
  })
  expect(user().writer).toBe(false)
})
it('删除后保留归属且不可重新启用或复用名称，保护固定账号和本人', () => {
  const { db, act } = fixture()
  const account = { id: 'local-a', name: '新账号', password: 'test-initial' }
  const target = { id: account.id, basis: '合成离岗', accountSeq: '1', confirm: 'on' }
  act('createAccount', account)
  const admin = db.people.find((p) => p.admin)!
  expect(() => act('deleteAccount', { ...target, id: 'product' })).toThrow('内置账号')
  expect(() => act('deleteAccount', { ...target, id: 'admin' })).toThrow('本人')
  expect(() => act('deleteAccount', { ...target, accountSeq: '2' })).toThrow('更新')
  act('deleteAccount', target)
  expect(work(db, admin).people.some((x) => x.id === account.id)).toBe(false)
  expect(db.people.find((x) => x.id === account.id)?.deleted?.by).toBe('admin')
  expect(() => act('manageAccount', { ...target, action: 'enable' })).toThrow()
  expect(() => authenticate(db, 'login', { loginName: account.id, password: account.password })).toThrow()
  expect(() => act('createAccount', account)).toThrow()
  expect(JSON.stringify(db.log)).not.toContain(account.password)
})
it('系统角色与协作权限分开，非管理员不能修改管理设置', () => {
  const { db, act } = fixture()
  const id = 'observer'
  act('createAccount', { id, name: '观察员', password: 'test-initial' })
  act('grantRole', { id, role: 'admin', basis: '测试管理' })
  expect(db.people.find((x) => x.id === id)).toMatchObject({ admin: true, writer: false, businessRoles: [] })
  act('grantRole', { id, role: 'member', basis: '回到普通成员' })
  for (const op of [
    'saveProvider',
    'editModel',
    'syncDirectory',
    'workspaceConfig',
    'editAccount',
    'deleteAccount',
    'setRoles',
  ]) {
    expect(() => act(op, {}, id)).toThrow('管理权限')
  }
})
it('当前模型不能停用，模型参数和服务地址限制', () => {
  const { act, db } = fixture()
  expect(() => act('modelStatus', { id: db.ai.mainId })).toThrow('改用其他模型')
  expect(() => act('modelStatus', { id: db.ai.backupId })).toThrow('改用其他模型')
  expect(endpointIssue('https://models.example.org/v1')).toBeUndefined()
  for (const url of ['file:///url', 'https://example.org/?id=1', 'https://example.org/#section', 'not-a-url'])
    expect(endpointIssue(url)).toBeTruthy()
  expect(credentialIssue('MODEL_API_KEY')).toBeUndefined()
  expect(credentialIssue('invalid-key')).toBeTruthy()
  expect(() => modelLimits({ contextWindow: '1000', maxOutput: '1001' })).toThrow('不能超过')
  expect(() => modelLimits({ maxOutput: '1.2' })).toThrow('正整数')
})

it('仅授权协作的目录账号不能接任产品，保留原负责人和移交记录', () => {
  const { db, act } = fixture()
  act('syncDirectory', { confirm: 'on' })
  const id = 'ldap-design'
  act('setRoles', {
    id,
    system: 'member',
    product: 'true',
    project: 'false',
    accountSeq: '1',
    basis: '演示业务角色',
  })
  const before = structuredClone(db.products)
  expect(() => act('handover', { productId: 'p-2', owner: id, basis: '产品交接' }, 'product')).toThrow()
  expect(db.products).toEqual(before)
  expect(db.transfers).toHaveLength(0)
})
it('产品草稿创建后阻止删除负责人，移交后可删除；撤权后不能再创建', () => {
  const { db, act } = fixture()
  const id = 'new-owner'
  act('createAccount', { id, name: '产品维护人', password: 'example-only' })
  act('grantRole', { id, role: 'product', basis: '产品维护' })
  const productId = crypto.randomUUID()
  act('createProduct', { productId, name: '合成产品', scope: '样本范围' }, id)
  const remove = () =>
    act('deleteAccount', {
      id,
      basis: '离开',
      confirm: 'on',
      accountSeq: String(db.people.find((x) => x.id === id)!.seq),
    })
  expect(remove).toThrow('维护责任')
  act('handover', { productId, owner: 'product', basis: '工作交接' }, id)
  act('restrict', { id, basis: '权限结束' })
  expect(() => act('createProduct', { productId: 'another', name: '新产品', scope: '业务' }, id)).toThrow()
  expect(db.products.some((p) => p.ownerRef === id)).toBe(false)
  remove()
  expect(db.people.find((x) => x.id === id)?.deleted).toBeDefined()
})

it('业务角色可兼任，管理权限独立，变更需版本且收窄要确认', () => {
  const { db, act } = fixture()
  const id = 'two-roles'
  act('createAccount', { id, name: '兼任成员', password: crypto.randomUUID() })
  const read = () => db.people.find((p) => p.id === id)!
  const both = { id, accountSeq: '1', system: 'admin', product: 'true', project: 'true', basis: '兼任' }
  act('setRoles', both)
  expect(read()).toMatchObject({ role: 'admin', businessRoles: ['product', 'project'], seq: 2 })
  expect(() => act('setRoles', both)).toThrow('更新')
  const narrow = { ...both, accountSeq: '2', product: 'false', system: 'member' }
  expect(() => act('setRoles', narrow)).toThrow('确认')
  expect(read().admin).toBe(true)
  act('setRoles', { ...narrow, confirmed: 'yes' })
  expect(read()).toMatchObject({ role: 'member', admin: false, businessRoles: ['project'], seq: 3 })
  for (const role of ['writer', 'reviewer'])
    expect(() => act('grantRole', { id, role, basis: '旧账号路径' })).toThrow()
  expect(() => act('createProduct', { productId: 'not-allowed', name: '产品', scope: '范围' }, id)).toThrow()
})

it('业务角色不能带来对既有项目或样本收件的访问权', () => {
  const { db, act } = fixture()
  const id = 'outside'
  act('createAccount', { id, name: '新负责人', password: crypto.randomUUID() })
  act('setRoles', {
    id,
    accountSeq: '1',
    system: 'member',
    product: 'true',
    project: 'false',
    basis: '产品维护',
  })
  const person = () => db.people.find((u) => u.id === id)!
  expect(navigation(db, person()).projects).toEqual([])
  expect(projectList(db, person()).list).toEqual([])
  const period = '2026-02'
  const project = 'west'
  const batch = { project, period, task: 'existing-task', proof: 'original-proof', result: '通过' }
  db.ops.firsts.push({ ...batch, changes: [] })
  db.ops.costs.push({ period, project, source: 'original-cost', saved: 5, maintenance: 1, share: 100 })
  db.ops.levels.push({ period, project, basis: 'original-level', level: 1, reviewer: 'project', details: {} })
  const other = inbox(db, person())
  expect(other.projects).toEqual([])
  expect(other.firsts).toEqual([])
  expect(other.costs).toEqual([])
  expect(other.levels).toEqual([])
  const participant = db.people[0]!
  const report = (actor: typeof participant, metric: string, scopeRef = 'workspace', view = 'evidence') =>
    reportRead(db, actor, {
      ...match('POST', 'reports/' + view)!,
      key: '',
      body: { periodId: period, scopeRef, metric },
    })
  for (const metric of ['first_pass', 'labor']) {
    expect(report(person(), metric)).toMatchObject({ details: [] })
    expect(report(participant, metric)).toMatchObject({ details: [expect.anything()] })
    expect(() => report(person(), metric, project)).toThrow()
  }
  expect(report(person(), 'first_pass', 'workspace', 'metrics')).toMatchObject({ state: 'not_applicable' })
  expect(report(person(), 'labor', 'workspace', 'metrics')).toMatchObject({ state: 'incomplete' })
  const before = structuredClone(db.ops)
  for (const command of ['recordFirst', 'registerCost', 'reviewMaturity']) {
    expect(() =>
      operate(db, person(), command, {
        ...batch,
        proof: 'change',
        source: 'new',
        saved: '1',
        share: '50',
        level: '0',
        basis: 'changed',
        checked: 'on',
      }),
    ).toThrow('项目')
  }
  expect(db.ops).toEqual(before)
  expect(() => taskView(db, 'west', person())).toThrow()
  expect(() =>
    act('registerProject', { name: '未授权', mode: '首建', origin: 'repo', phase: '全部' }, id),
  ).toThrow('项目负责人')
  act('setRoles', {
    id,
    accountSeq: '2',
    system: 'member',
    product: 'true',
    project: 'true',
    basis: '项目管理',
  })
  expect(projectList(db, person()).list).toEqual([])
  act('registerProject', { name: '新团队', mode: '首建', origin: 'repo', phase: '全部' }, id)
  expect(projectList(db, person()).list.map((x) => x.name)).toEqual(['新团队'])
  expect(navigation(db, db.people[0]!).projects.some((p) => p.name === '新团队')).toBe(false)
})
