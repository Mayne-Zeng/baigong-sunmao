import { expect, it } from 'vitest'
import { roleChanges } from './receipt'

function receipt(change: string, state = 'success') {
  return { id: 's-test', state, label: 'grantRole · account · ' + change + ' · basis · time · trace' }
}

it('只从当前回执中还原实际变更的角色，支持两类职责和普通成员默认值', () => {
  expect(roleChanges(receipt('7/8 [member, product] -> [admin, project, product]'))).toEqual([
    { label: '系统角色', before: '普通成员', after: '系统管理员' },
    { label: '业务角色', before: '产品负责人', after: '产品负责人、项目负责人' },
  ])
  expect(roleChanges(receipt('8/9 [admin, project] -> [admin]'))).toEqual([
    { label: '业务角色', before: '项目负责人', after: '普通成员' },
  ])
  expect(roleChanges(receipt('1/2 [] -> [product]'))).toEqual([
    { label: '业务角色', before: '普通成员', after: '产品负责人' },
  ])
})

it('失败、旧格式、未知角色、模拟和不完整的记录不推测变更', () => {
  for (const row of [
    receipt('1/2 [] -> [product]', 'ACCESS_DENIED'),
    receipt('1/2 product'),
    receipt('1/2 [legacy] -> [product]'),
    receipt('1/2 [] -> [product'),
    { id: 'mock', state: 'recorded', label: 'grantRole' },
  ])
    expect(roleChanges(row)).toEqual([])
})
