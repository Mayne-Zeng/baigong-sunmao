import { expect, it } from 'vitest'
import type { Original } from './model'
import { writeEntries } from './entries'
import { originalChanges, sameFiles } from './originalChanges'
import { matchesSavedDraft } from './draftReceipt'
import { lineChanges } from './typed/Diff'

const file = (path: string, body = '材料') => ({ fileId: 'file-' + path, path, body })
const version = (body: string, files = [file('a.md')]) => ({ files, body })

it('产品原件按稳定条目标识核对字段和顺序，增删决定建议版本', () => {
  const rule = (id: string, name: string) => ({
    id,
    type: '规则',
    cells: [name, '群组', '存在', '允许', '无'],
  })
  const source = (rows: ReturnType<typeof rule>[]) => version(writeEntries('rule', '说明', rows))
  const one = rule('1', '验证'),
    two = rule('2', '核对')
  const old = source([one])
  expect(originalChanges('rule', old, old).suggestion).toBeUndefined()
  const changed = originalChanges('rule', old, source([rule('1', '改名')]))
  expect(changed.suggestion?.level).toBe('patch')
  expect(changed.rows[0]?.changes).toEqual([{ field: '规则名称', oldValue: '验证', newValue: '改名' }])
  expect(originalChanges('rule', old, source([one, two])).suggestion?.level).toBe('feature')
  expect(originalChanges('rule', source([one, two]), old).suggestion?.level).toBe('major')
  expect(originalChanges('rule', source([one, two]), source([two, one])).rows[0]?.changes[0]?.field).toBe(
    '位置',
  )
})

it('按相对路径区分原件文件的新增、修改与移除，比较保留空白', () => {
  const source = version('原文', [file('a.md'), file('b.md')])
  const next = version('原文', [file('a.md', '  说明\n'), file('c.md')])
  const result = originalChanges('skill', source, next)
  expect(result.files.map((x) => x.action)).toEqual(['修改', '移除', '新增'])
  expect(result.suggestion?.level).toBe('major')
  expect(sameFiles(source.files, [...source.files].reverse())).toBe(true)
  expect(sameFiles(source.files, next.files)).toBe(false)
  expect(lineChanges('原文', '原文\n追加')).toEqual([{ add: true, number: 2, text: '追加' }])
  expect(lineChanges('', '新增')).toEqual([{ add: true, number: 1, text: '新增' }])
  expect(lineChanges('段落', '段落\n')).toEqual([{ add: true, number: 2, text: '' }])
})

it('只有已确认输入、已保存回执和最新授权草稿完全吻合才可继续', () => {
  const initial: Original = {
    id: 'item',
    seq: 4,
    owner: 'x',
    editable: true,
    category: 'knowledge',
    name: '原件',
    revision: '3',
    shared: false,
    productIds: ['p'],
    revisions: [],
  }
  const receipt = { id: 'draft', seq: 1, contentRef: 'content' }
  const working = { ...receipt, assetId: 'item', state: 'editing' as const, points: [], baseRev: '3' }
  const fresh: Original = {
    ...initial,
    seq: 5,
    working,
    draft: '新内容',
    draftDigest: 'digest',
    draftFiles: [file('a.md')],
  }
  const check = (edit: Partial<Original>) =>
    matchesSavedDraft(initial, { ...fresh, ...edit }, receipt, '新内容', [file('a.md')], true)
  expect(check({})).toBe(true)
  for (const change of [
    { seq: 6 },
    { editable: false },
    { productIds: ['q'] },
    { revision: '4' },
    { draft: '不同' },
    { draftFiles: [] },
    { draftUnavailable: true },
    { draftDigest: '' },
  ]) {
    expect(check(change)).toBeFalsy()
  }
  for (const change of [
    { id: 'another' },
    { seq: 2 },
    { baseRev: '2' },
    { contentRef: 'other' },
    { assetId: 'other' },
  ]) {
    expect(check({ working: { ...working, ...change } })).toBeFalsy()
  }
  expect(matchesSavedDraft(initial, fresh, undefined, '新内容', [file('a.md')], true)).toBeFalsy()
  const edit = { ...receipt, seq: 2 }
  expect(
    matchesSavedDraft(
      fresh,
      { ...fresh, working: { ...working, ...edit } },
      edit,
      '新内容',
      [file('a.md')],
      true,
    ),
  ).toBe(true)
})
