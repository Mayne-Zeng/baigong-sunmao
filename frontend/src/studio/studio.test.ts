import { expect, it } from 'vitest'
import { workspace, execute } from '../../mock/work'
import { packageView } from '../../mock/edition'
import type { Fields } from '@/work/types'
function scenario() {
  const db = workspace()
  function act(op: string, f: Fields = {}, actor = 0) {
    return execute(db, db.people[actor]!, op, f, crypto.randomUUID(), db.seq)
  }
  act('createEdition', { productId: 'p-2', version: 'V1.0' })
  const id = db.editions.at(-1)!.id
  act('importMaterials', { id })
  act('resolveIssue', { id, choice: '一主三副', basis: '字典' })
  return { db, id, act }
}
it('来源撤回、禁止自验及迟到预览', () => {
  const { db, id, act } = scenario()
  expect(() =>
    act('confirmStandard', {
      id,
      typeBasis: 'proof',
      confirmed0: 'on',
      confirmed1: 'on',
      confirmed2: 'on',
      confirmed3: 'on',
      basis: 'a',
    }),
  ).toThrow('独立核验')
  act(
    'confirmStandard',
    { id, typeBasis: 'proof', confirmed0: 'on', confirmed1: 'on', confirmed2: 'on', confirmed3: 'on', basis: 'b' },
    1,
  )
  act('preview', { id })
  const preview = String(db.seq)
  act('withdrawImport', { id, index: '1' })
  expect(packageView(db, id).review.sources[1]!.body).toBe('')
  expect(() => act('publish', { id, preview, approval: 'a' })).toThrow('预览')
  expect(() =>
    act(
      'confirmStandard',
      {
        id,
        typeBasis: 'proof',
        confirmed0: 'on',
        confirmed1: 'on',
        confirmed2: 'on',
        confirmed3: 'on',
        basis: 'b',
      },
      1,
    ),
  ).toThrow('出处')
})
it('按需项变必需、错误提交和来源去重', () => {
  const { db, id, act } = scenario()
  expect(() => act('importMaterials', { id })).toThrow('已导入')
  expect(() => act('syncCode', { id, module: 'group', commit: 'unknown' })).toThrow('同步失败')
  act('dependency', { id, kind: 'tool' })
  expect(packageView(db, id).blockers.filter((x) => x.includes('缺工具'))).toHaveLength(2)
})
it('停止后不能接纳旧运行', () => {
  const { db, act } = scenario()
  act('ask', { question: '查询', permission: 'on' })
  const args = { id: db.ai.chats[0]!.id, attempt: '1' }
  act('stop', args)
  act('stop', args)
  expect(() => act('run', args)).toThrow('迟到')
  expect(() => act('rerun', args)).toThrow('停止后')
})
it('裁定者不能自审，补无关资料不能代替撤回来源', () => {
  const { id, act } = scenario()
  act('resolveIssue', { id, delegate: 'project' })
  act('resolveIssue', { id, basis: '复核字典', choice: '一主三副' }, 1)
  expect(() =>
    act(
      'confirmStandard',
      {
        id,
        typeBasis: 'proof',
        confirmed0: 'on',
        confirmed1: 'on',
        confirmed2: 'on',
        confirmed3: 'on',
        basis: '核定',
      },
      1,
    ),
  ).toThrow('独立核验')
  expect(() =>
    act('editStandard', { id, index: '1', text: '一主 4 副，主号不计入四人上限。', basis: '记录' }),
  ).toThrow('冲突')
  act('withdrawImport', { id, index: '2' })
  act('supplement', { id, name: '无关', body: '其他资料' })
  expect(() => act('resolveIssue', { id, basis: '补件', choice: '一主三副' })).toThrow('证据不完整')
})
it('继承按需依赖，删除工具不能自动放行', () => {
  const db = workspace(),
    a = db.people[0]!
  const act = (op: string, f: Fields) => execute(db, a, op, f, crypto.randomUUID(), db.seq)
  act('createEdition', { productId: 'p-1', version: 'V2.1', parent: 'r2' })
  const id = db.editions.at(-1)!.id
  act('dependency', { id, kind: 'tool', cap: 'group-read' })
  act('preview', { id })
  act('publish', { id, preview: String(db.seq), approval: '依据' })
  act('createEdition', { productId: 'p-1', version: 'V2.2', parent: db.releases.at(-1)!.releaseId })
  const child = db.editions.at(-1)!.id
  act('pin', { id: child, asset: 'group-read-tool', revision: '1.0' })
  expect(packageView(db, child).blockers).toContain('群组成员查询 缺工具')
})
it('人数裁定不可由编辑条款绕开，登记人不能核验自己新增的用途', () => {
  const { id, act, db } = scenario()
  expect(() => act('editStandard', { id, index: '1', text: '群组最多五人，包含主号。', basis: '测试' })).toThrow(
    '冲突',
  )
  act('createEdition', { productId: 'p-1', version: 'V2.1', parent: 'r2' })
  const edition = db.editions.at(-1)!.id
  act('registerAsset', { name: '补充技能', category: 'skill', body: 'body' }, 1)
  const asset = db.assets[0]!
  act('pin', { id: edition, asset: asset.id, revision: '1.0', 'group-read': 'on' })
  expect(() =>
    act(
      'submitAssertion',
      {
        id: edition,
        cap: 'group-read',
        evidence: 'proof',
        expected: 'OK',
        observed: 'OK',
        result: 'pass',
        ['group-read.' + asset.id]: 'on',
      },
      1,
    ),
  ).toThrow('原件作者')
})
it('文件按固定版本恢复，旧位置不漂移', () => {
  const { db, act } = scenario()
  const id = 'order-retry-test',
    old = db.assets.find((x) => x.id === id)!.revisions.at(-1)!
  act('addLocation', { id, revision: '1.1', ref: 'second', body: old.body })
  act('stageFile', { id, revision: '1.1', path: 'cases/read.md', body: '  复测内容\n' })
  act('revise', { id, revision: '1.1', body: old.body })
  const revisions = db.assets.find((x) => x.id === id)!.revisions
  expect(revisions.at(-2)!.external).toBe('second')
  expect(revisions.at(-1)!.files![0]!.body).toBe('  复测内容\n')
})
it('指定模型被收权时禁止回落默认与运行中切备，历史引用可回读', () => {
  const { act, db } = scenario()
  act(
    'saveAgent',
    { primary: 'a', backup: 'b', override: 'c', denied: 'c' },
    db.people.findIndex((a) => a.admin),
  )
  expect(() => act('ask', { permission: 'on', question: '群组', fail: 'on' })).toThrow('失权')
  act(
    'saveAgent',
    { primary: 'a', backup: 'b', override: 'c' },
    db.people.findIndex((a) => a.admin),
  )
  act('ask', { permission: 'on', question: '群组' })
  const id = db.ai.chats[0]!.id
  for (let attempt = 1; attempt <= 4; attempt++) {
    const data = { id, attempt: String(attempt) }
    for (let i = 0; i < 3; i++) act('run', data)
    act('followUp', { ...data, permission: 'on', question: '群组' })
  }
  const job = db.ai.chats[0]!
  expect(job.compressed).toContain('群组')
  expect(job.turns[0]!.citations[0]!.revision).toBe('1.0')
  act('run', { id, attempt: '5' })
  act('partial', { id, attempt: '5', cursor: '0' })
  expect(() => act('partial', { id, attempt: '5', cursor: '0' })).toThrow('序号过期')
  act(
    'saveAgent',
    { primary: 'a', backup: 'b', denied: 'c' },
    db.people.findIndex((a) => a.admin),
  )
  expect(() => act('run', { id, attempt: '5' })).toThrow('收回')
})
it('间接依赖修订冲突显示两路来源，命令重放不重复发布', () => {
  const db = workspace()
  const act = (op: string, f: Fields) => execute(db, db.people[0]!, op, f, crypto.randomUUID(), db.seq)
  act('createEdition', { productId: 'p-1', version: 'V2.1', parent: 'r2' })
  const id = db.editions.at(-1)!.id
  act('preview', { id })
  const seq = db.seq
  const f = { id, preview: String(seq), approval: 'release' }
  const publish = () => execute(db, db.people[0]!, 'publish', f, 'same', seq)
  expect(publish()).toEqual(publish())
  expect(db.releases.filter((r) => r.draftId === id)).toHaveLength(1)
  expect(() => execute(db, db.people[0]!, 'publish', f, 'other', seq)).toThrow('有更新')
  act('registerAsset', { name: '附加说明', body: 'test', category: 'knowledge', dependency: 'order-retry-test' })
  const asset = db.assets[0]!
  act('createEdition', { productId: 'p-1', version: 'V1.2', parent: 'r1' })
  const draft = db.editions.at(-1)!.id
  act('pin', { id: draft, asset: asset.id, revision: '1.0', 'order-read': 'on' })
  expect(packageView(db, draft).blockers.join('')).toMatch(/修订冲突.*1.0.*附加说明.*1.1/)
})
it('跨窗口核准使用提交版本，未核分型、同步失败后可恢复', () => {
  const { db, id, act } = scenario()
  const seq = db.seq
  expect(() => act('confirmStandard', { id, basis: '标准' }, 1)).toThrow('分型')
  act('editStandard', { id, index: '0', text: '群组业务场景', basis: '需求原文' })
  expect(() =>
    execute(db, db.people[1]!, 'confirmStandard', { id, basis: '标准', typeBasis: '类型' }, 'old', seq),
  ).toThrow('有更新')
  act(
    'confirmStandard',
    {
      id,
      basis: '标准',
      typeBasis: '整套软件包',
      confirmed0: 'on',
      confirmed1: 'on',
      confirmed2: 'on',
      confirmed3: 'on',
    },
    1,
  )
  expect(() => act('syncCode', { id, module: 'groups', commit: 'xx' })).toThrow('同步失败')
  act('syncCode', { id, module: 'groups', commit: '1234567' })
  expect(packageView(db, id).edition.code[0]!.commitRef).toBe('1234567')
})
it.each(['whole', 'core', 'interface'] as const)('分型 %s 缺一项则须补证', (mode) => {
  const { id, db, act } = scenario()
  db.products.find((x) => x.id === 'p-2')!.mode = mode
  const proof = { id, basis: 'standard', typeBasis: 'check', confirmed0: 'on', confirmed1: 'on', confirmed2: 'on' }
  expect(() => act('confirmStandard', proof, 1)).toThrow('逐项核对')
  act('confirmStandard', { ...proof, confirmed3: 'on' }, 1)
  expect(packageView(db, id).review.typeBasis).toContain('check')
})
it('必要环缺独立复现时拒绝，说明互引不参与版本判定', async () => {
  const { dependencies } = await import('../../mock/dependencies')
  const { assets } = workspace()
  const [one, two] = assets
  const a = one!.revisions[0]!,
    b = two!.revisions[0]!
  const left = { assetId: one!.id, revision: a.revision },
    right = { assetId: two!.id, revision: b.revision }
  a.dependencies = [right]
  b.dependencies = [left]
  expect(dependencies(assets, [left]).issues.join('')).toContain('必要依赖成环')
  a.reproduction = { checkedBy: 'project', proof: 'proof', order: [one!.id, two!.id] }
  expect(dependencies(assets, [left]).issues).toHaveLength(0)
  delete a.reproduction
  b.dependencies = [{ ...left, kind: '说明引用' }]
  expect(dependencies(assets, [left]).issues).toHaveLength(0)
  expect(dependencies(assets, [left]).references).toHaveLength(1)
})
