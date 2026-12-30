import { expect, it } from 'vitest'
import { canonicalVersion, nextVersion, checkVersion } from '@/shared/version'
import { impact } from './impact'
import type { Form } from './service'

function glossary(...rows: Record<string, string>[]): Form {
  return {
    name: '词典',
    description: '',
    links: [],
    content: {
      schema: 1,
      imports: [],
      entry: 'data.json',
      files: [{ kind: 'typed', path: 'data.json', body: JSON.stringify(rows), source: '', member: '' }],
    },
  }
}
const row = { 标准名: '主号', 定义: '办理人' }
const second = { 标准名: '副号', 定义: '家庭成员' }
const form = glossary(row)

it('生成三段编号，补零并按数值避让旧稿，不受浮点精度影响', () => {
  expect(checkVersion('V' + '9'.repeat(157) + '.1')).toContain('160')
  expect(checkVersion('V' + '9'.repeat(155) + '.1')).toBeUndefined()
  expect(canonicalVersion('V01.02')).toBe('V1.2.0')
  expect(nextVersion('V1.9.8', 'feature', ['V1.10', 'V01.011.00'])).toBe('V1.12.0')
  expect(nextVersion('V2.0.8', 'major')).toBe('V3.0.0')
  expect(nextVersion('V2.0.8', 'patch')).toBe('V2.0.9')
  expect(nextVersion('V9007199254740993.1', 'major')).toBe('V9007199254740994.0.0')
  expect(nextVersion('V' + '9'.repeat(155) + '.0.0', 'major')).toBe('')
})
it('结构变更按稳定业务键检查，单纯调整字段顺序不发版', () => {
  const scope = (a: Form, b: Form) => impact('01.02', a, b)?.level
  expect(scope(form, glossary({ 定义: '办理人', 标准名: '主号' }))).toBeUndefined()
  expect(scope(form, glossary({ ...row, 定义: '订购方' }))).toBe('patch')
  expect(scope(form, glossary(row, second))).toBe('feature')
  expect(scope(glossary(row, second), glossary(second, row))).toBe('patch')
  expect(scope(glossary(row, second), form)).toBe('major')
  expect(scope(form, glossary(second))).toBe('major')
  expect(scope(form, glossary({ ...row, 范围: '异地' }))).toBe('major')
  expect(scope(form, { ...form, description: '新用途' })).toBe('patch')
})
it('引用整份版本、附件与入口的变化按影响最大的范围建议版号', () => {
  const linked = { ...form, links: [{ asset: 'b', version: 1, purpose: 'runtime' }] }
  expect(impact('01.02', form, linked)?.level).toBe('feature')
  expect(impact('01.02', linked, { ...linked, links: [{ ...linked.links[0]!, version: 2 }] })?.level).toBe(
    'feature',
  )
  expect(impact('01.02', linked, glossary(row, second))?.level).toBe('major')
  const attached = glossary(row)
  attached.content.files.push({ path: '正文.pdf', kind: 'binary', body: '', member: '', source: 'a' })
  expect(impact('01.02', form, attached)?.level).toBe('feature')
  expect(impact('01.02', attached, form)?.level).toBe('major')
  const replacement = structuredClone(attached)
  replacement.content.files[1]!.source = 'b'
  expect(impact('01.02', attached, replacement)?.level).toBe('patch')
  replacement.content.entry = '正文.pdf'
  expect(impact('01.02', attached, replacement)?.level).toBe('major')
})
