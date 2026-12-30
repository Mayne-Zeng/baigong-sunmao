import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '@/components/ui/confirm'
import { types, fieldsOf, requiredFields } from './catalog'
import { TypedEditor } from './Rows'
import { initialContent, template } from './content'
import { layouts, rowLabel, editorKind } from './editing'
import { inputFormat, outline, outlineGaps, guidance } from './writing'

describe.each(types)('$id · $name', ({ id, structured }) => {
  it('新建时按维护对象展示，保留每个字段与原内容', () => {
    const update = vi.fn()
    const value = initialContent(id)
    const { container } = render(
      <ConfirmProvider disabled={false}>
        <TypedEditor type={id} value={value} onChange={update} />
      </ConfirmProvider>,
    )
    if (structured) {
      const { groups, noun } = layouts[id]!
      expect(groups.flatMap((row) => row.keys).sort()).toEqual(fieldsOf(id).sort())
      expect(container.querySelector('.typed-list')).toBeNull()
      expect(screen.getByRole('button', { name: '添加' + noun })).toBeEnabled()
      for (const key of fieldsOf(id)) {
        const input = screen.getByLabelText(key)
        if (requiredFields(id).includes(key)) expect(input.closest('details:not([open])')).toBeNull()
        if (input instanceof HTMLButtonElement) continue
        const changed = editorKind(id, key) === 'short' ? '修改' : '多行\n测试'
        fireEvent.change(input, { target: { value: changed } })
        expect(JSON.parse(update.mock.lastCall![0])).toEqual([{ ...JSON.parse(value)[0], [key]: changed }])
      }
    } else {
      expect(guidance[id]).toBeTruthy()
      const box = screen.getByRole('textbox')
      expect(box).toHaveValue(value)
      if (!value) {
        fireEvent.click(screen.getByRole('button', { name: '插入模板' }))
        expect(update).toHaveBeenLastCalledWith(template(id))
        expect(template(id).trim()).not.toEqual('')
      }
      fireEvent.click(screen.getByRole('button', { name: '预览' }))
      expect(screen.queryByRole('textbox')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '编辑' }))
      expect(screen.getByRole('textbox')).toHaveValue(value)
    }
  })
})

it('按表和字段、转换方向和版本定位，不用通用序号替代条目名称', () => {
  expect(rowLabel('02.01', { 表名: 'member', 字段名: 'id' })).toBe('member · id')
  expect(rowLabel('02.03', { 源字段: 'x', 目标字段: 'y' })).toBe('x → y')
  expect(rowLabel('09.05', { 来源版本: '1.1.0', 目标版本: '2.0.0' })).toBe('1.1.0 → 2.0.0')
})
it('追加缺少的章节不重写已有的标题和代码块', () => {
  const text = '# 决定记录\n\n## 理由\n已有说明\n~~~md\n## 问题\n~~~'
  expect(outline(text).map((x) => x.title)).toEqual(['决定记录', '理由'])
  expect(outlineGaps('04.03', outline(text)).map((x) => x.title)).not.toContain('理由')
  const update = vi.fn()
  render(<TypedEditor type="04.03" value={text} onChange={update} />)
  fireEvent.click(screen.getByRole('button', { name: '添加章节 问题' }))
  expect(update).toHaveBeenCalledWith(text + '\n\n## 问题\n')
  expect(screen.queryByRole('button', { name: '插入模板' })).toBeNull()
})
it('附件只按明确的格式解析，技能包说明不作为入口维护', () => {
  expect(inputFormat('05.03', '包/SKILL.md', true)).toBe('05.03')
  expect(inputFormat('05.03', 'examples/说明.md', false)).toBe('01.01')
  expect(inputFormat('03.05', 'openapi.yaml', true)).toBe('03.05')
  expect(inputFormat('03.05', 'settings.json', false)).toBeUndefined()
  expect(inputFormat('04.01', 'diagram.mmd', false)).toBe('03.02')
  expect(inputFormat('03.01', 'spec.md', true)).toBe('03.01')
})
