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
function confirmed(id: string) {
  return {
    id,
    typeBasis: '交付清单',
    confirmed0: 'on',
    confirmed1: 'on',
    confirmed2: 'on',
    confirmed3: 'on',
    basis: '字典和用例',
  }
}
it('负责人自行确认，未经授权的协作者不得确认；撤回后先前预览和依据都失效', () => {
  const { db, id, act } = scenario()
  expect(() => act('confirmStandard', confirmed(id), 1)).toThrow('权限')
  act('confirmStandard', confirmed(id))
  expect(packageView(db, id).review.standardBasis).toBe('product · 字典和用例')
  act('preview', { id })
  const preview = String(db.seq)
  act('withdrawImport', { id, index: '1' })
  expect(packageView(db, id).review.sources[1]!.body).toBe('')
  expect(() => act('publish', { id, preview, approval: '确认发布' })).toThrow('预览')
  expect(() => act('confirmStandard', confirmed(id))).toThrow('出处')
})
it('负责人逐用途记录真实结果，失败不能发布，重新通过后才能发布', () => {
  const { db, id, act } = scenario()
  act('confirmStandard', confirmed(id))
  act('syncCode', { id, module: 'group', commit: 'db46290' })
  const view = () => packageView(db, id)
  const [read, write] = view().edition.capabilities.map((cap, i) => ({
    id,
    cap: cap.capabilityId,
    expected: '最多四人',
    observed: '名单四人',
    result: 'pass',
    reason: '不涉及工具和智能体',
    evidence: 'group-' + i,
    ...Object.fromEntries(
      view().edition.pins.flatMap((pin) =>
        pin.uses.filter((u) => u.capabilityId === cap.capabilityId).map((u) => [u.useId, 'on']),
      ),
    ),
  }))
  expect(() => act('submitAssertion', read!, 1)).toThrow('权限')
  expect(() => act('submitAssertion', { ...read, observed: '  ' })).toThrow('实际结果')
  act('submitAssertion', read!)
  expect(() => act('submitAssertion', { ...write, evidence: read!.evidence })).toThrow('不同能力')
  act('submitAssertion', write!)
  expect(view().blockers).toEqual([])
  const use = view()
    .edition.pins.flatMap((p) => p.uses)
    .find((u) => u.capabilityId === read!.cap)!
  const single = {
    id,
    cap: read!.cap,
    evidence: 'group-0',
    reason: read!.reason,
    expected: '最多四人',
    [use.useId]: 'on',
  }
  act('submitAssertion', { ...single, observed: '名单五人', result: 'fail' })
  expect(view().blockers.join('')).toContain('复测')
  act('preview', { id })
  expect(() => act('publish', { id, preview: String(db.seq), approval: '确认发布' })).toThrow('发布检查')
  act('submitAssertion', { ...single, observed: '名单四人', result: 'pass' })
  expect(view().blockers).toEqual([])
  act('preview', { id })
  expect(() => act('publish', { id, preview: String(db.seq), approval: '确认发布' }, 1)).toThrow('权限')
  act('publish', { id, preview: String(db.seq), approval: '确认发布' })
  expect(
    view()
      .review.history.slice(-2)
      .map((h) => [h.actor, h.observed, h.result]),
  ).toEqual([
    ['product', '名单五人', 'fail'],
    ['product', '名单四人', 'pass'],
  ])
  expect(
    view().edition.capabilities.every(
      (c) =>
        ['knowledge', 'model', 'spec'].every((k) => c.checks.some((x) => x.category === k)) &&
        c.checks.every((x) => x.kind === 'required' && x.evidenceRefs.length),
    ),
  ).toBe(true)
  expect(view().review.approval).toContain('product')
})
it('发布时重查产品、标准、能力和用途引用，缺项不落正式清单', () => {
  const db = workspace()
  const act = (op: string, f: Fields) => execute(db, db.people[0]!, op, f, crypto.randomUUID(), db.seq)
  act('createEdition', { productId: 'p-1', version: 'V2.1', parent: 'r2' })
  const id = db.editions.at(-1)!.id
  act('preview', { id })
  const view = packageView(db, id)
  const assertBlocked = (reason: string) => {
    expect(packageView(db, id).blockers.join('')).toContain(reason)
    expect(() => act('publish', { id, preview: String(db.seq), approval: '确认发布' })).toThrow('发布检查')
    expect(db.releases.some((r) => r.draftId === id)).toBe(false)
  }
  const summary = db.summaries.find((s) => s.id === 'p-1')!
  for (const key of ['scope', 'department', 'team'] as const) {
    const saved = summary[key]!
    summary[key] = ' '
    assertBlocked('基本信息')
    summary[key] = saved
  }
  view.review.clauses[0]!.text = '  '
  assertBlocked('项目资料')
  view.review.clauses[0]!.text = '场景说明'
  const cap = view.edition.capabilities[0]!
  cap.definitionRef = 'lost'
  assertBlocked('能力')
  cap.definitionRef = cap.capabilityId
  const use = view.edition.pins[0]!.uses[0]!
  use.purpose = 'other'
  assertBlocked('用途')
  use.purpose = 'knowledge'
  use.assertionIds = ['forged']
  assertBlocked('复测')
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
it('转交争议只允许本人核对该争议，补无关资料不能代替撤回来源', () => {
  const { id, act } = scenario()
  act('resolveIssue', { id, delegate: 'project' })
  expect(() => act('resolveIssue', { id, delegate: 'member' }, 1)).toThrow('权限')
  act('resolveIssue', { id, basis: '复核字典', choice: '一主三副' }, 1)
  expect(() => act('confirmStandard', confirmed(id), 1)).toThrow('权限')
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
it('人数裁定不可由编辑条款绕开，负责人可按用途复测自己登记的资产', () => {
  const { id, act, db } = scenario()
  expect(() =>
    act('editStandard', { id, index: '1', text: '群组最多五人，包含主号。', basis: '测试' }),
  ).toThrow('冲突')
  act('createEdition', { productId: 'p-1', version: 'V2.1', parent: 'r2' })
  const edition = db.editions.at(-1)!.id
  act('registerAsset', { name: '补充技能', category: 'skill', body: 'body' })
  const asset = db.assets[0]!
  act('pin', { id: edition, asset: asset.id, revision: '1.0', 'group-read': 'on' })
  const use = 'group-read.' + asset.id
  act('submitAssertion', {
    id: edition,
    cap: 'group-read',
    evidence: 'proof',
    expected: 'OK',
    observed: 'OK',
    result: 'pass',
    [use]: 'on',
  })
  expect(packageView(db, edition).review.history.at(-1)).toMatchObject({
    actor: 'product',
    use,
    result: 'pass',
  })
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
  act('dependency', { id, kind: 'tool', cap: 'group-read' })
  act('preview', { id })
  const seq = db.seq
  const f = { id, preview: String(seq), approval: 'release' }
  const publish = () => execute(db, db.people[0]!, 'publish', f, 'same', seq)
  expect(publish()).toEqual(publish())
  expect(db.releases.filter((r) => r.draftId === id)).toHaveLength(1)
  expect(() => execute(db, db.people[0]!, 'publish', f, 'other', seq)).toThrow('有更新')
  act('registerAsset', {
    name: '附加说明',
    body: 'test',
    category: 'knowledge',
    dependency: 'order-retry-test',
  })
  const asset = db.assets[0]!
  act('createEdition', { productId: 'p-1', version: 'V1.2', parent: 'r1' })
  const draft = db.editions.at(-1)!.id
  act('pin', { id: draft, asset: asset.id, revision: '1.0', 'order-read': 'on' })
  expect(packageView(db, draft).blockers.join('')).toMatch(/修订冲突.*1.0.*附加说明.*1.1/)
})
it('跨窗口确认使用提交版本，未核分型、同步失败后可恢复', () => {
  const { db, id, act } = scenario()
  const seq = db.seq
  expect(() => act('confirmStandard', { id, basis: '标准' })).toThrow('分型')
  act('editStandard', { id, index: '0', text: '群组业务场景', basis: '需求原文' })
  expect(() => execute(db, db.people[0]!, 'confirmStandard', confirmed(id), 'old', seq)).toThrow('有更新')
  act('confirmStandard', confirmed(id))
  expect(() => act('syncCode', { id, module: 'groups', commit: 'xx' })).toThrow('同步失败')
  act('syncCode', { id, module: 'groups', commit: '1234567' })
  expect(packageView(db, id).edition.code[0]!.commitRef).toBe('1234567')
})
it.each(['whole', 'core', 'interface'] as const)('分型 %s 缺一项则须补证', (mode) => {
  const { id, db, act } = scenario()
  db.products.find((x) => x.id === 'p-2')!.mode = mode
  const proof = {
    id,
    basis: 'standard',
    typeBasis: 'check',
    confirmed0: 'on',
    confirmed1: 'on',
    confirmed2: 'on',
  }
  expect(() => act('confirmStandard', proof)).toThrow('逐项核对')
  act('confirmStandard', { ...proof, confirmed3: 'on' })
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

it('仅换号不能发布，修改依赖后允许沿用有效证据，无关个人操作不影响预览', () => {
  const db = workspace()
  const act = (op: string, f: Fields) => execute(db, db.people[0]!, op, f, crypto.randomUUID(), db.seq)
  act('createEdition', { productId: 'p-1', version: 'V3.0', parent: 'r2' })
  const id = db.editions.at(-1)!.id
  expect(packageView(db, id).blockers.join()).toContain('没有业务变化')
  expect(packageView(db, id).publicAssets).toHaveLength(3)
  act('preview', { id })
  expect(() => act('publish', { id, preview: String(db.seq), approval: '确认发布' })).toThrow('发布检查')
  act('dependency', { id, kind: 'tool', cap: 'group-read' })
  expect(packageView(db, id).blockers).toEqual([])
  act('preview', { id })
  const preview = String(db.seq)
  act('startIntake', { statement: '个人想法' })
  act('publish', { id, preview, approval: '确认发布' })
  expect(db.publicByEdition[id]).toHaveLength(3)
})

it('首发前变更分型须重验，已发布产品锁定', () => {
  const { db, id, act } = scenario()
  act('confirmStandard', confirmed(id))
  act('preview', { id })
  function edit(productId: string) {
    const p = db.products.find((x) => x.id === productId)!
    act('editProduct', { productId, name: p.name, seq: String(p.seq), scope: '范围', mode: 'core' })
  }
  edit('p-2')
  expect(packageView(db, id).review.typeBasis).toBeUndefined()
  expect(packageView(db, id).review.preview).toBeUndefined()
  expect(packageView(db, id).review.clauses.every((c) => !c.approved)).toBe(true)
  expect(() => edit('p-1')).toThrow('分型')
})

it('同一负责人从创建产品、首发、项目授权回传到采纳复测再发布，原绑定不变', () => {
  const db = workspace()
  const productId = crypto.randomUUID()
  const act = (op: string, f: Fields) => execute(db, db.people[0]!, op, f, crypto.randomUUID(), db.seq)
  act('createProduct', {
    productId,
    name: '服务协作',
    scope: '查询、变更',
    department: '业务组',
    team: '研发组',
  })
  const first = db.editions.at(-1)!.id
  act('importMaterials', { id: first })
  act('resolveIssue', { id: first, choice: '一主三副', basis: '字典' })
  act('confirmStandard', confirmed(first))
  act('syncCode', { id: first, module: 'group', commit: 'feed001' })
  function publish(id: string) {
    const view = packageView(db, id)
    for (const c of view.edition.capabilities) {
      const uses = view.edition.pins.flatMap((pin) =>
        pin.uses.filter((u) => u.capabilityId === c.capabilityId),
      )
      act('submitAssertion', {
        id,
        cap: c.capabilityId,
        expected: '核对人数',
        observed: '人数符合规则',
        evidence: 'case-' + id + '-' + c.capabilityId,
        result: 'pass',
        reason: '无需智能体和工具',
        ...Object.fromEntries(uses.map((u) => [u.useId, 'on'])),
      })
    }
    expect(packageView(db, id).blockers).toEqual([])
    act('preview', { id })
    act('publish', { id, preview: String(db.seq), approval: '确认发布' })
    return db.releases.at(-1)!
  }
  const release = publish(first)
  const original = structuredClone(db.editions.find((e) => e.id === first))
  const asset = original!.pins.find((p) => p.uses.some((u) => u.purpose === 'test'))!.assetId
  act('registerProject', { name: '合成服务项目', phase: '首期', mode: '整版', release: release.releaseId })
  const project = db.projects.list.at(-1)!
  const id = project.id
  act('bindTask', { id, task: 'task-same-product' })
  act('recordLoad', { id, version: 'V1.0.0', refs: release.releaseId, modules: project.modules!.join('~') })
  act('grantMcp', { id, consent: 'on', write: 'on' })
  act('submit_confirmed_result', {
    id,
    asset,
    target: 'V1.0.0',
    confirm: 'on',
    share: 'on',
    event: 'case-same-product',
    body: '满员变更后复读名单',
  })
  const receipt = db.projects.receipts[0]!
  expect(receipt.event).toBe('case-same-product')
  expect(receipt.auditor).toBeUndefined()
  act('confirmShare', { id: receipt.id, proposed: '满员变更后复读名单', target: release.releaseId })
  const candidate = db.ops.candidates[0]!
  expect(candidate.sources).toEqual([receipt.id])
  act('claim', { id: candidate.id })
  act('adopt', { id: candidate.id, version: 'V1.1', reason: '补异常路径' })
  const next = db.ops.candidates[0]!.draft!
  expect(packageView(db, next).blockers.join()).toContain('复测')
  expect(publish(next)).toMatchObject({ productId, version: 'V1.1' })
  expect(db.editions.find((e) => e.id === first)).toEqual(original)
  expect(db.projects.list.find((p) => p.id === id)?.refs).toEqual([release.releaseId])
  expect(db.ops.candidates[0]?.sources).toEqual([receipt.id])
})
it('重复保存或改回来源内容不构成新版业务变化', () => {
  const db = workspace()
  const act = (op: string, f: Fields) => execute(db, db.people[0]!, op, f, crypto.randomUUID(), db.seq)
  act('createEdition', { productId: 'p-1', parent: 'r2', version: 'V2.4' })
  const id = db.editions.at(-1)!.id
  const view = () => packageView(db, id)
  const clause = view().review.clauses[0]!
  const data = { id, index: '0', text: clause.text, basis: clause.source }
  act('editStandard', data)
  expect(view().blockers.join()).toContain('没有业务变化')
  act('editStandard', { ...data, text: '新条款' })
  expect(view().blockers.join()).not.toContain('没有业务变化')
  act('editStandard', data)
  expect(view().review.clauses[0]!.revision).toBe(clause.revision)
  expect(view().blockers.join()).toContain('没有业务变化')
})

it('预览按稿件与有效期核对，过期后工作稿可继续预览', async () => {
  const { currentPreview } = await import('../../mock/edition')
  const { db, id, act } = scenario()
  act('preview', { id })
  const view = packageView(db, id)
  const preview = {
    draftId: id,
    seq: view.edition.seq,
    manifestRef: view.edition.manifestRef,
    previewId: 'prior-preview',
    expiresAt: new Date(Date.now() - 1000).toISOString(),
    eligible: false as const,
    blockers: [{ code: 'missing' as const, reason: '待核' }],
  }
  db.previews.push(preview)
  expect(currentPreview(db, view.edition)).toBeUndefined()
  act('preview', { id })
  db.previews.push({
    ...preview,
    previewId: 'new-preview',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  })
  expect(currentPreview(db, packageView(db, id).edition)?.previewId).toBe('new-preview')
  act('confirmStandard', confirmed(id))
  expect(currentPreview(db, packageView(db, id).edition)).toBeUndefined()
})
