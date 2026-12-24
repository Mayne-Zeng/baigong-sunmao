// @vitest-environment node
import { it, expect } from 'vitest'
import { execute, workspace, authenticate, work } from '../../mock/work'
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
  act('grantRole', { ...request, role: 'writer' })
  act('syncDirectory', { confirm: 'on' })
  expect(db.people.filter((p) => p.id === id)).toHaveLength(1)
  expect(user().writer).toBe(true)
  act('restrict', request)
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
  expect(db.people.find((x) => x.id === id)).toMatchObject({ admin: true, writer: false, approver: false })
  act('grantRole', { id, role: 'member', basis: '回到普通成员' })
  for (const op of [
    'saveProvider',
    'editModel',
    'syncDirectory',
    'workspaceConfig',
    'editAccount',
    'deleteAccount',
    'setReviewer',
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
  act('grantRole', { id, role: 'writer', basis: '演示协作' })
  const before = structuredClone(db.products)
  expect(() => act('handover', { productId: 'p-2', owner: id, basis: '产品交接' }, 'product')).toThrow()
  expect(db.products).toEqual(before)
  expect(db.transfers).toHaveLength(0)
})
it('待准入稿阻止删除，核准前重查负责人的协作资格，退回后可删除', () => {
  const { db, act } = fixture()
  const id = 'new-owner'
  act('createAccount', { id, name: '拟任负责人', password: 'example-only' })
  act('grantRole', { id, role: 'writer', basis: '产品申报' })
  act('startIntake', { statement: '合成场景' }, id)
  const note = db.notes[0]!.id
  act('actIntake', { id: note, action: 'claim', department: '样本部门' }, id)
  act('actIntake', { id: note, action: 'submit', mode: 'core', name: '待准入样本', basis: '无重复' }, id)
  const remove = () =>
    act('deleteAccount', {
      id,
      basis: '离开',
      confirm: 'on',
      accountSeq: String(db.people.find((x) => x.id === id)!.seq),
    })
  expect(remove).toThrow('待准入')
  act('restrict', { id, basis: '暂停协作' })
  expect(() => act('actIntake', { id: note, action: 'admit', basis: '已审' }, 'project')).toThrow('负责人')
  expect(db.notes[0]!.state).toBe('待准入')
  expect(db.products.some((p) => p.ownerRef === id)).toBe(false)
  act('actIntake', { id: note, action: 'return', basis: '移交前退回' }, 'project')
  remove()
  expect(db.people.find((x) => x.id === id)?.deleted).toBeDefined()
})
