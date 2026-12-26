import { it, expect } from 'vitest'
import { execute, workspace, session, authenticate, work, member } from '../../mock/work'
it('命令先匹配原结果，拒绝异文、跨人查询和陈旧版本', () => {
  const db = workspace()
  const [a, b] = db.people
  const f = { statement: '一主三副' }
  const result = execute(db, a!, 'startIntake', f, 'key', 1)
  expect(execute(db, a!, 'startIntake', f, 'key', 1)).toEqual(result)
  expect(() => execute(db, a!, 'startIntake', { statement: 'changed' }, 'key', 2)).toThrow('命令键')
  expect(() => execute(db, a!, 'editIntake', { ...f, id: db.notes[0]!.id }, 'other', 1)).toThrow('有更新')
  expect(db.notes).toHaveLength(1)
  expect(work(db, b!).notes).toHaveLength(0)
  expect(work(db, b!).log).toHaveLength(0)
})
it('预置改密轮换会话，旧登录凭据不能恢复', () => {
  const db = workspace()
  const login = { loginName: 'starter', password: crypto.randomUUID() }
  db.presetEnabled = true
  db.people.push(
    member(
      { id: login.loginName, displayName: '首登样本', kind: 'preset', writer: true, role: 'member' },
      login.password,
    ),
  )
  authenticate(db, 'login', login)
  const locked = session(db)
  expect(locked.state).toBe('change_only')
  authenticate(db, 'password', { newPassword: 'synthetic-test' })
  expect(session(db).csrfToken).not.toBe(locked.csrfToken)
  authenticate(db, 'logout', {})
  expect(() => authenticate(db, 'login', login)).toThrow('无效')
})
it('移交后原维护人不能写，拒绝跨产品继承及重复首稿', () => {
  const db = workspace(),
    a = db.people[0]!
  const f = { productId: 'p-2', version: 'V1.0' }
  expect(() => execute(db, a, 'createEdition', { ...f, parent: 'r1' }, 'c', 1)).toThrow()
  execute(db, a, 'createEdition', f, 'a', 1)
  expect(() => execute(db, a, 'createEdition', { ...f, version: 'V2.0' }, 'b', 2)).toThrow()
  execute(db, a, 'handover', { ...f, basis: '同意', owner: 'project' }, 'd', 2)
  expect(() => execute(db, a, 'startCapability', { ...f, statement: 'new' }, 'e', 3)).toThrow()
})
it('同键版本前置也参与比对，敏感动作不登记普通命令', () => {
  const db = workspace(),
    a = db.people[0]!,
    f = { statement: 'test' }
  execute(db, a, 'startIntake', f, 'key', 1)
  expect(() => execute(db, a, 'startIntake', f, 'key', 2)).toThrow('命令键')
  execute(
    db,
    db.people.find((x) => x.admin)!,
    'createAccount',
    { id: 'tester', name: '合成', password: 'temporary-only' },
    '',
    2,
  )
  expect(db.results).toHaveLength(1)
  expect(JSON.stringify(db.log)).not.toContain('temporary-only')
})
it('预置改密后关闭入口不能改走普通登录', () => {
  const db = workspace()
  const login = { loginName: 'starter', password: crypto.randomUUID() }
  db.presetEnabled = true
  db.people.push(
    member(
      { id: login.loginName, displayName: '首登样本', kind: 'preset', writer: true, role: 'member' },
      login.password,
    ),
  )
  authenticate(db, 'login', login)
  authenticate(db, 'password', { newPassword: 'synthetic-test' })
  authenticate(db, 'logout', {})
  execute(db, db.people.find((x) => x.admin)!, 'setPolicy', {}, 'policy', 1)
  expect(() => authenticate(db, 'login', { loginName: 'starter', password: 'synthetic-test' })).toThrow('无效')
})
