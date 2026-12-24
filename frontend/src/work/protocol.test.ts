// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { handle } from '../../mock/httpWork'
import { match, type Call } from '../../mock/protocol'
import * as data from '../../mock/work'
import { registerReference } from '../../mock/references'

function actor() {
  const password = crypto.randomUUID()
  const db = data.workspace({
    admin: crypto.randomUUID(),
    member: crypto.randomUUID(),
    project: crypto.randomUUID(),
    product: password,
  })
  const editor = db.people[0]!
  data.authenticate(db, 'login', { loginName: editor.id, password })
  return { db, editor }
}
function post(path: string, body: unknown, key: string, version?: number): Call {
  return { ...match('POST', path)!, body, key, version }
}
it('成功审计写入失败时业务与回执同时回滚，同一键可恢复', () => {
  const { db } = actor()
  const cmd = post('intakes', { kind: 'note', statement: '申请对账' }, 'audit-failure')
  const before = structuredClone(db)
  const spy = vi.spyOn(data, 'audit').mockImplementationOnce(() => {
    throw Object.assign(Error('审计存储不可用'), { code: 'AUDIT_UNAVAILABLE' })
  })
  try {
    expect(() => handle(db, cmd)).toThrow('审计存储不可用')
    expect(db).toEqual(before)
  } finally {
    spy.mockRestore()
  }
  const saved = handle(db, cmd)
  expect(handle(db, cmd)).toEqual(saved)
  expect(db.notes).toHaveLength(1)
  expect(db.receipts).toHaveLength(1)
  expect(db.log.filter((x) => x.key === 'audit-failure')).toHaveLength(1)
})
it('原产品移交后原负责人不能改稿，原负责人不能重放旧回执', () => {
  const { db, editor } = actor()
  const p = db.products.find((x) => x.id === 'p-2')!
  const request = post('products/p-2/capability-drafts', { statement: '处理费用异议' }, 'draft', p.seq)
  const created = handle(db, request)
  const handoverRef = registerReference(db, editor, { kind: 'basis', subject: p.id, text: '交给另一位维护人' }).ref
  const previous = db.products.find((x) => x.id === p.id)!
  handle(db, post('products/p-2/handover', { newOwnerRef: 'project', handoverRef }, 'transfer', previous.seq))
  expect(() =>
    handle(db, post('capability-drafts/' + created.id, { statement: '修改' }, 'changed', created.seq)),
  ).toThrow()
  expect(() => handle(db, request)).toThrow()
  expect(db.proposals[0]?.statement).toBe('处理费用异议')
})
it('并发预置登录中旧凭据不能在同一会话二次取得登录态', () => {
  const db = data.workspace()
  const password = crypto.randomUUID()
  const starter = data.member(
    { id: 'starter', displayName: '首登样本', kind: 'preset', writer: true, role: 'member' },
    password,
  )
  db.people.push(starter)
  db.presetEnabled = true
  const login = post('session/login', { method: starter.kind, loginName: starter.id, password }, '')
  const initial = db.csrfToken
  expect(handle(db, login).state).toBe('change_only')
  const first = db.csrfToken
  expect(first).not.toBe(initial)
  expect(() => handle(db, login)).toThrow()
  expect(db.csrfToken).toBe(first)
  expect(data.session(db).actor).toBeUndefined()
})
