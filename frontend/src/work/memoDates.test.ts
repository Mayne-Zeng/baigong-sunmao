import { expect, it } from 'vitest'
import { calendarDays, createdDay, localDay, memoTitle, monthStart } from './memoDates'
import type { Note } from './types'

it('本地午夜、跨年和闰月都按创建日分组，修改不换日', () => {
  const createdAt = new Date(2024, 1, 29, 23, 59).toISOString()
  const updatedAt = new Date(2024, 2, 1, 0, 1).toISOString()
  expect(createdDay({ createdAt, updatedAt } as Note)).toBe('2024-02-29')
  expect(createdDay({ updatedAt } as Note)).toBe('')
  expect(localDay(monthStart('2024-12-31', 1))).toBe('2025-01-01')
  const days = calendarDays('2024-02-29')
  expect(days[0]).toBe('2024-01-29')
  expect(days.filter((d) => d.startsWith('2024-02-'))).toHaveLength(29)
  expect(new Set(days).size).toBe(42)
})

it('列表取正文第一行作摘要，标题和任务保留文本', () => {
  expect(memoTitle('\n## **需求核对**\n\n正文')).toBe('需求核对')
  expect(memoTitle('- [ ] 查看版本清单')).toBe('查看版本清单')
})
