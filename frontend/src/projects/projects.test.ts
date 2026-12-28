import { it, expect } from 'vitest'
import { workspace, execute } from '../../mock/work'
import { taskView } from '../../mock/projects'
import { inbox } from '../../mock/operations'
import type { Fields } from '@/work/types'
function setup() {
  const db = workspace()
  const act = (op: string, f: Fields, actor = 0) =>
    execute(db, db.people[actor]!, op, { id: 'west', ...f }, crypto.randomUUID(), db.seq)
  const grant = { consent: 'on', model: 'on', write: 'on' }
  const post = {
    event: 'return-02',
    target: 'V1.0',
    asset: 'order-retry-test',
    body: '合成回传',
    share: 'on',
    confirm: 'on',
  }
  return { db, act, grant, post }
}
it('读权、模型与回传分别授权，暂停只停止本实例回传，记忆可回读和删除', () => {
  const { db, act, grant, post } = setup()
  act('grantMcp', { consent: 'on' })
  expect(() => act('submit_confirmed_result', post)).toThrow('回传')
  act('grantMcp', grant)
  act('remember', { text: '个人内容' })
  act('pause', {})
  expect(() => act('submit_confirmed_result', post)).toThrow('回传')
  expect(taskView(db, 'west', db.people[0]!).connection.memory).toBe('个人内容')
  expect(taskView(db, 'east', db.people[0]!).connection.memory).toBe('')
  act('grantMcp', grant)
  act('forget', {})
  expect(taskView(db, 'west', db.people[0]!).connection.memory).toBe('')
})
it('原事件防重、异文拒收、缺证不通过、乱序及更正重核', () => {
  const { db, act, grant, post } = setup()
  act('grantMcp', grant)
  act('submit_confirmed_result', post)
  act('submit_confirmed_result', post)
  const r = db.projects.receipts[0]!
  act('grantMcp', grant, 1)
  expect(() => act('submit_confirmed_result', { ...post, body: '异文' }, 1)).toThrow('同号')
  const proof = {
    receipt: r.id,
    version: r.target,
    task: r.task,
    refs: 'r1',
    evidence: 'exec-2',
    environment: '隔离',
    participants: 'product',
    complete: 'on',
  }
  expect(() => act('verifyExternal', proof)).toThrow('不能自验')
  expect(() => act('verifyExternal', { ...proof, participants: 'project,product' }, 1)).toThrow('装配')
  act('verifyExternal', proof, 1)
  const correction = { receipt: r.id, reason: '环境更正', previous: '2' }
  expect(() => act('correctEvidence', { ...correction, previous: '5' }, 1)).toThrow('前序')
  act('correctEvidence', correction, 1)
  act('checkRecovery', { ...proof, reproduced: 'on', failure: '中断后恢复' }, 1)
  expect(db.projects.receipts[0]!.state).toBe('恢复已核证')
  expect(inbox(db, db.people[1]!).items[0]!.body).not.toBe('合成回传')
})
it('单借主件失效必须重新核权，首建只定位本制品', () => {
  const { db, act, grant } = setup()
  act('listPublic', { id: 'order-retry-test', revision: '1.1' })
  act('registerProject', { name: '独立', phase: '本期', mode: '单借', main: 'order-retry-test', basis: '可单借' })
  const p = db.projects.list.at(-1)!
  act('listPublic', { id: 'order-retry-test', revision: '1.1' })
  expect(() => act('bindTask', { id: p.id, task: 't' })).toThrow('失效')
  act('registerProject', { name: '初次', phase: '全部', mode: '首建', origin: 'build' })
  const id = db.projects.list.at(-1)!.id
  act('bindTask', { id, task: 'original-1' })
  act('recordLoad', { id, version: 'build' })
  act('grantMcp', { ...grant, id })
  expect(taskView(db, id, db.people[0]!).items[0]!.revision).toBe('build')
})
it('纠正不能改挂其他执行，非来源人只看回执摘要', () => {
  const { db, act, grant } = setup()
  act('grantMcp', grant, 1)
  expect(taskView(db, 'west', db.people[1]!).receipts[0]!.body).toBe('')
  act('correctEvidence', { receipt: 'case-1', previous: '2', reason: '复核' }, 1)
  const proof = {
    receipt: 'case-1',
    version: 'V1.0',
    task: 'order-01',
    refs: 'r1',
    environment: '隔离样本',
    evidence: 'independent-1',
    participants: 'product',
    complete: 'on',
  }
  for (const change of [{ environment: 'other' }, { evidence: 'other' }, { participants: 'product,member' }]) {
    expect(() => act('verifyExternal', { ...proof, ...change }, 1)).toThrow('原执行')
  }
})
it('整版任务错装一个模块就阻断，单借依赖封存后可按相同清单回传', () => {
  const { act, db, grant, post } = setup()
  act('registerProject', { name: '服务', mode: '整版', release: 'r2', phase: '全部' })
  const project = db.projects.list.at(-1)!
  act('bindTask', { id: project.id, task: 'task-local' })
  act('recordLoad', { id: project.id, version: 'V2.0', refs: 'r2', modules: project.modules!.slice(1).join('~') })
  expect(() => act('grantMcp', { ...grant, id: project.id })).toThrow('实装')
  act('recordLoad', { id: project.id, version: 'V2.0', refs: 'r2', modules: project.modules!.join('~') })
  act('grantMcp', { ...grant, id: project.id })
  act('registerAsset', { name: '单借主件', body: '测试', category: 'test', dependency: 'order-model' })
  const asset = db.assets[0]!
  act('listPublic', { id: asset.id, revision: '1.0' })
  const request = { name: '新单借', mode: '单借', phase: '一期', main: asset.id, basis: '独立批准' }
  expect(() => act('registerProject', request)).toThrow('运行依赖')
  act('listPublic', { id: 'order-model', revision: '1.0' })
  act('registerProject', request)
  const loan = db.projects.list.at(-1)!
  act('bindTask', { id: loan.id, task: 'loan-task' })
  act('recordLoad', { id: loan.id, version: loan.target, refs: loan.refs.join('~') })
  act('grantMcp', { ...grant, id: loan.id })
  expect(taskView(db, loan.id, db.people[0]!).items).toHaveLength(2)
  act('submit_confirmed_result', { ...post, id: loan.id, target: loan.target, asset: asset.id })
  expect(db.projects.receipts[0]!.asset).toBe(asset.id)
})

it('增员答复按授权原文核算，当前、申请、未决口径和固定版本分开', async () => {
  const { answerFromPin } = await import('../../mock/retrieval')
  const q = (number: string) => '群组当前' + number + '人，可以新增1名副号吗'
  expect(answerFromPin(q('3'), '一主三副')).toContain('允许新增')
  expect(answerFromPin(q('四'), '一主三副')).toContain('拒绝新增')
  expect(answerFromPin(q('4'), '一主四副')).toContain('允许新增')
  expect(answerFromPin('群组现有三人，再加两人', '一主三副')).toContain('拒绝新增')
  expect(answerFromPin('群组当前3人，新增副号2个可以吗', '一主三副')).toContain('拒绝新增')
  expect(answerFromPin('群组当前3人，能再加两位副号吗', '一主三副')).toContain('拒绝新增')
  expect(answerFromPin('群组当前3人，人数上限是多少', '一主三副')).not.toContain('允许新增')
  expect(answerFromPin('群组当前3人，申请增加副号', '一主三副')).toContain('请先核实')
  expect(answerFromPin('群组申请新增3人', '一主三副')).toContain('请先说明')
  expect(answerFromPin(q('3'), '一主三副或一主四副')).toContain('待核实')
  expect(answerFromPin(q('3'), '一主三副，待核定')).toContain('待核实')
  expect(answerFromPin('查单为空', '禁止重提')).toBe('禁止重提')
})
