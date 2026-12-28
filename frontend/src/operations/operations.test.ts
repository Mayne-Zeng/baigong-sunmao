import { it, expect } from 'vitest'
import { execute, workspace } from '../../mock/work'
import { inbox } from '../../mock/operations'
import { receiptOf } from '../../mock/receipt'
import { taskView } from '../../mock/projects'
import { projectList } from '../../mock/projects'
import { packageView } from '../../mock/edition'
import type { Fields } from '@/work/types'
function setup() {
  const db = workspace()
  const act = (op: string, f: Fields, person = 0) =>
    execute(db, db.people[person]!, op, f, crypto.randomUUID(), db.seq)
  const share = { id: 'case-1', proposed: '合成改进', target: 'r2' }
  return { db, act, share }
}
const post = {
  id: 'west',
  target: 'V1.0',
  asset: 'order-retry-test',
  confirm: 'on',
  share: 'on',
  event: 'result-A',
  body: '仅供本人核对：客户编号 991',
}
const grant = { id: 'west', consent: 'on', write: 'on' }
it('负责人本人确认的两份成果可直接合并和采纳，不冒充项目独立核证，不改变历史版与绑定', () => {
  const { db, act, share } = setup()
  act('grantMcp', grant)
  act('submit_confirmed_result', post)
  const first = db.projects.receipts[0]!.id
  act('submit_confirmed_result', { ...post, event: 'result-B', body: '追加核实状态' })
  const second = db.projects.receipts[0]!.id
  const original = structuredClone(db.editions)
  const projects = structuredClone(db.projects.list)
  act('confirmShare', { ...share, id: first })
  const id = db.ops.candidates[0]!.id
  act('appendSource', { id, source: second, confirm: 'on', proposed: '追加核实状态' })
  act('claim', { id })
  act('adopt', { id, version: 'V2.3', reason: '补齐查单异常' })
  const c = db.ops.candidates[0]!
  expect(c.sources).toEqual([first, second])
  expect(c.parts.map((part) => part.text)).toEqual(['合成改进', '追加核实状态'])
  expect(db.assets.find((x) => x.id === c.asset)?.revisions.at(-1)?.body).toContain('合成改进\n追加核实状态')
  expect(packageView(db, c.draft!).blockers.some((issue) => issue.includes('复测'))).toBe(true)
  for (const row of db.projects.receipts.slice(0, 2)) {
    expect(row.auditor).toBeUndefined()
    expect(row.comparisons?.map((x) => x.state)).toEqual(['execution', 'target'])
    expect(receiptOf(db, row)).toMatchObject({ progress: [{ state: 'adopted' }] })
  }
  expect(db.ops.qualifications).toEqual([])
  expect(db.editions.slice(0, original.length)).toEqual(original)
  expect(db.projects.list).toEqual(projects)
})
it('跨人只读明确授权的片段，产品侧另存新资产，不改个人原件或项目执行证据', () => {
  const { db, act, share } = setup()
  const source = db.assets.find((x) => x.id === post.asset)!
  source.owner = 'project'
  source.draft = '他人私有工作稿'
  const fixed = structuredClone(source)
  act('grantMcp', grant, 1)
  act('submit_confirmed_result', { ...post, audience: 'maintainer', excerpt: '可共享：核对流水' }, 1)
  const receipt = db.projects.receipts[0]!.id
  const view = inbox(db, db.people[0]!)
  expect(view.items.find((i) => i.id === receipt)?.excerpt).toBe('可共享：核对流水')
  expect(JSON.stringify(view)).not.toContain(post.body)
  expect(JSON.stringify(taskView(db, 'west', db.people[0]!))).not.toContain(post.body)
  expect(JSON.stringify(inbox(db, db.people[2]!))).not.toContain(receipt)
  expect(() => act('confirmShare', { ...share, id: receipt }, 1)).toThrow()
  act('confirmShare', { ...share, id: receipt })
  const id = db.ops.candidates[0]!.id
  expect(() => act('claim', { id }, 1)).toThrow()
  act('claim', { id })
  act('adopt', { id, version: 'V2.4', reason: '完善流水核对' })
  const c = db.ops.candidates[0]!
  expect(c.asset).not.toBe(fixed.id)
  expect(db.assets.find((x) => x.id === fixed.id)).toEqual(fixed)
  const adopted = db.assets.find((x) => x.id === c.asset)!
  expect(adopted.owner).toBe('product')
  expect(JSON.stringify(adopted)).not.toContain('他人私有工作稿')
  expect(adopted.revisions.at(-1)?.body).toContain(share.proposed)
  expect(db.editions.at(-1)?.pins.some((x) => x.assetId === adopted.id)).toBe(true)
  expect(db.projects.receipts[0]!.auditor).toBeUndefined()
  expect(JSON.stringify(inbox(db, db.people[1]!))).not.toContain(c.draft)
  act('withdraw', { id: 'west', receipt }, 1)
  expect(db.assets.find((x) => x.id === fixed.id)).toEqual(fixed)
  expect(JSON.stringify(db.assets)).not.toContain(share.proposed)
  expect(db.projects.receipts[0]!.sharedExcerpt).toBeUndefined()
})
it('无共享许可、无获准片段、未匹配原件或失去原任务授权均不能处理', () => {
  const { db, act, share } = setup()
  act('grantMcp', grant, 1)
  for (const row of [
    { ...post, share: '' },
    { ...post, event: 'no-excerpt' },
  ]) {
    act('submit_confirmed_result', row, 1)
    expect(() => act('confirmShare', { ...share, id: db.projects.receipts[0]!.id })).toThrow()
  }
  act('grantMcp', grant)
  act('submit_confirmed_result', { ...post, event: 'missing', asset: '' })
  expect(() => act('confirmShare', { ...share, id: db.projects.receipts[0]!.id })).toThrow()
  act('submit_confirmed_result', { ...post, event: 'paused' })
  const id = db.projects.receipts[0]!.id
  act('pause', { id: 'west' })
  expect(() => act('confirmShare', { ...share, id })).toThrow()
})
it('撤回来源后，原文、衍生稿、引用与派单都停止', () => {
  const { db, act, share } = setup()
  expect(JSON.stringify(inbox(db, db.people[1]!))).not.toContain(db.projects.receipts[0]!.body)
  act('confirmShare', share)
  const id = db.ops.candidates[0]!.id
  act('claim', { id })
  act('adopt', { id, reason: 'ok', version: 'V2.1' })
  const c = db.ops.candidates[0]!
  act('withdraw', { id: 'west', receipt: share.id })
  expect(JSON.stringify(inbox(db, db.people[0]!))).not.toContain(share.proposed)
  expect(JSON.stringify(db.assets)).not.toContain(share.proposed)
  expect(packageView(db, c.draft!).blockers).toContain('采纳来源已失效，须重新评审')
  expect(() => act('dispatch', { id, path: c.paths[0]!.id, basis: 'n' })).toThrow('失效')
  act('createEdition', { productId: 'p-1', parent: 'r2', version: 'V2.2' })
  expect(() =>
    act('pin', { id: db.editions.at(-1)!.id, asset: c.asset, revision: c.revision!, 'order-retry': 'on' }),
  ).toThrow()
})
it('合并后撤回原来源必须复核剩余贡献', () => {
  const { db, act, share } = setup()
  db.projects.receipts.push({ ...db.projects.receipts[0]!, id: 'second', event: 'other', body: '其他' })
  act('confirmShare', share)
  const id = db.ops.candidates[0]!.id
  act('appendSource', { id, source: 'second', confirm: 'on' })
  act('withdraw', { id: 'west', receipt: share.id })
  expect(() => act('claim', { id })).toThrow('重新确认')
  expect(db.ops.candidates[0]!.proposed).toBe('')
  act('claim', { id, proposed: '其他依据' })
  expect(db.ops.candidates[0]!.state).toBe('待认领')
})
it('共享、单借与推荐使用同一份修订资格，暂停阻止新试用', () => {
  const { db, act } = setup()
  const f = { id: 'group-read-skill', revision: '1.0' }
  act('assess', { ...f, required: 'on', v0: '4', v1: '4', v2: '4', v3: '4', v4: '4', basis: 'score' }, 1)
  act('permitTrial', { ...f, project: 'external', scope: 'scope', expires: '2099-01-01' })
  const use = { ...f, project: 'external', task: 'A', proof: 'exec', phase: '具名试用', accepted: 'on' }
  act('recordUsage', use, 1)
  act('publishAsset', { ...f, basis: 'ok' })
  expect(projectList(db, db.people[0]!).assets.some((a) => a.id === f.id)).toBe(true)
  expect(() =>
    act('recordUsage', { ...use, task: 'B', project: 'different', phase: '正式采用' }, 1),
  ).toThrow()
  act('updateQualification', { ...f, basis: 'suspend' })
  expect(projectList(db, db.people[0]!).assets.some((a) => a.id === f.id)).toBe(false)
  expect(() => act('permitTrial', { ...f, project: 'new', scope: 'scope', expires: '2099-01-01' })).toThrow(
    '暂停',
  )
})
it('原批次更正、跨项目分摊上限及同一期证据不能反复晋级', () => {
  const { db, act } = setup()
  const f = { project: 'west', period: '2026-02', task: 'A' }
  act('recordFirst', { ...f, result: '待验', proof: 'pending' })
  act('recordFirst', { ...f, result: '撤回', proof: 'withdrawn' })
  expect(db.ops.firsts).toHaveLength(1)
  expect(db.ops.firsts[0]!.changes).toHaveLength(1)
  act('registerCost', { ...f, saved: '2', maintenance: '3', share: '80', source: 'time' })
  expect(() =>
    act('registerCost', { ...f, project: 'east', saved: '2', maintenance: '3', share: '25', source: 'time' }),
  ).toThrow('100%')
  const review = { ...f, checked: 'on', basis: 'proof', level: '0' }
  act('reviewMaturity', review, 1)
  expect(() => act('reviewMaturity', { ...review, level: '1' }, 1)).toThrow('观察期')
})
it('五天连续填报不足以从 L0 到 L4', () => {
  const { act } = setup()
  const review = (n: number) =>
    act(
      'reviewMaturity',
      {
        project: 'west',
        level: String(n),
        checked: 'on',
        basis: 'basis-' + n,
        previous: 'basis-' + (n - 1),
        period: '2026-02-0' + (n + 1),
        plugin: 'ok',
        example: 'check',
        environment: 'env',
        tasks: '3',
        weeks: '2',
        pairs: '5',
        quality: 'quality',
        reuse: 'example',
      },
      1,
    )
  review(0)
  review(1)
  review(2)
  expect(() => review(3)).toThrow('不重叠')
})
it('两期不重叠后仍需两种独立任务批准记录，未送达不得跳到结案', () => {
  const { db, act, share } = setup()
  function level(n: number, extra: Fields = {}) {
    return act(
      'reviewMaturity',
      {
        level: String(n),
        period: '2026-0' + (n + 1) + '-01',
        project: 'west',
        checked: 'on',
        basis: 'proof-' + n,
        previous: 'proof-' + (n - 1),
        plugin: 'loaded',
        example: 'case',
        environment: 'local',
        tasks: '3',
        weeks: '2',
        pairs: '5',
        quality: 'report',
        reuse: 'external-review',
        ...extra,
      },
      1,
    )
  }
  for (let n = 0; n <= 3; n++) level(n)
  const evidence = {
    independent: 'member',
    type1: '修复',
    type2: '交付',
    proof1: 'a',
    proof2: 'b',
    domain: '客户服务',
  }
  expect(() => level(4, evidence)).toThrow('两份')
  for (const proof of ['a', 'b'])
    act('recordFirst', { project: 'west', task: proof, period: '2026-04', result: '通过', proof })
  level(4, evidence)
  expect(db.ops.levels.at(-1)!.level).toBe(4)
  act('confirmShare', share)
  const id = db.ops.candidates[0]!.id
  act('claim', { id })
  act('adopt', { id, reason: '核实', version: 'V2.1' })
  const path = db.ops.candidates[0]!.paths[0]!.id
  act('dispatch', { id, path, basis: '外发登记' })
  expect(() => act('respond', { id, path, stage: '待复测', basis: '跳过送达' })).toThrow('送达')
  for (const stage of ['待送达', '待回复', '待复测'])
    act('respond', { id, path, stage, basis: stage + '凭证' })
  act('recordChoice', { id, path, choice: '暂缓', basis: '外部批准' })
  expect(db.ops.candidates[0]!.paths[1]!.stage).toBe('待通知')
  expect(db.projects.list[0]!.target).toBe('V1.0')
})

it('撤回主回执后，接替的兄弟回执仍可进入负责人的回流列表', () => {
  const { db, act } = setup()
  act('grantMcp', grant)
  act('submit_confirmed_result', post)
  const first = db.projects.receipts[0]!
  db.projects.receipts.unshift({ ...first, id: 'sibling', body: '同号另一份来源', duplicateOf: first.id })
  act('withdraw', { id: 'west', receipt: first.id })
  const promoted = db.projects.receipts.find((x) => x.id === 'sibling')!
  expect(promoted.duplicateOf).toBeUndefined()
  expect(promoted.state).toBe('已收件')
  expect(inbox(db, db.people[0]!).items.some((x) => x.id === 'sibling')).toBe(true)
})

it('采纳后的来源暂停会阻止发布，恢复授权后重新核对', () => {
  const { db, act, share } = setup()
  act('grantMcp', grant)
  act('submit_confirmed_result', post)
  const receipt = db.projects.receipts[0]!
  act('confirmShare', { ...share, id: receipt.id })
  const id = db.ops.candidates[0]!.id
  act('claim', { id })
  act('adopt', { id, version: 'V2.2', reason: '复测订单' })
  const draft = db.ops.candidates[0]!.draft!
  const blocked = () => packageView(db, draft).blockers.includes('采纳来源已失效，须重新评审')
  expect(blocked()).toBe(false)
  act('pause', { id: 'west' })
  expect(blocked()).toBe(true)
  act('grantMcp', grant)
  expect(blocked()).toBe(false)
})

it('费用与工时不混算，分摊按同源账单，缺费用、零分母和质量退化不推断提效', async () => {
  const { costSummary } = await import('./model')
  const { db, act } = setup()
  const common = { period: '2026-01', source: 'T-05', saved: '2', maintenance: '3', share: '50', bill: '200' }
  act('registerCost', { ...common, project: 'west', quality: '质量退化' })
  const summary = () => costSummary(db.ops, 'west', common.period)
  expect(summary()).toMatchObject({ passed: 0, unit: undefined, amount: 100, comparable: false })
  expect(() => act('registerCost', { ...common, project: 'east', bill: '210' })).toThrow()
  act('registerCost', { ...common, project: 'east' })
  act('recordFirst', { project: 'west', period: common.period, task: 'T1', result: '通过', proof: 'verify' })
  expect(summary().unit).toBe(100)
  act('registerCost', { ...common, project: 'west', source: 'T-06', bill: '' })
  expect(summary().unit).toBeUndefined()
})

it('跨账号只读取明确共享片段的首次比对，暂停不可见，重新核权保留原时间', () => {
  const { db, act } = setup()
  act('grantMcp', grant, 1)
  act('submit_confirmed_result', { ...post, excerpt: '共享核实条件' }, 1)
  const read = () => inbox(db, db.people[0]!).items.find((item) => item.receipt === post.event)
  const first = read()?.firstAnalysis
  expect(first).toMatchObject({ shared: true, actual: 'V1.0', target: 'V2.0', match: 'proposed' })
  expect(first?.suggestion).toBeUndefined()
  expect(JSON.stringify(read())).not.toContain('991')
  act('pause', { id: 'west' }, 1)
  expect(read()).toBeUndefined()
  act('grantMcp', grant, 1)
  expect(read()?.firstAnalysis).toEqual(first)
  act('submit_confirmed_result', { ...post, event: 'no-share' }, 1)
  expect(inbox(db, db.people[0]!).items.some((i) => i.receipt === 'no-share')).toBe(false)
})

it('首次处理已包含本地适用条件，不把地方要求判作通用候选', () => {
  const { db, act } = setup()
  act('grantMcp', grant)
  act('submit_confirmed_result', { ...post, condition: '仅限本省', excerpt: '本地要求' })
  const item = inbox(db, db.people[0]!).items.find((x) => x.receipt === post.event)
  expect(item?.firstAnalysis?.match).toBe('review')
  expect(item?.firstAnalysis?.suggestion).toBeUndefined()
  expect(item?.match).toBe('review')
})
