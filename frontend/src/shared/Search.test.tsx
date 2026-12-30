import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Form } from '@/components/ui/form'
import { Search } from './ui'

afterEach(cleanup)

it.each([true, false])('带图标 %s 的搜索框在失焦后仍能清空，回焦且不提交', (icon) => {
  const submit = vi.fn()
  function Example() {
    const [value, set] = useState('')
    return (
      <Form onSubmit={submit}>
        <Search icon={icon} label="搜索资产" value={value} onChange={set} />
      </Form>
    )
  }
  render(<Example />)
  const input = screen.getByRole('searchbox', { name: '搜索资产' })
  const clear = () => screen.queryByRole('button', { name: '清空搜索' })
  expect(clear()).toBeNull()
  for (const text of ['123', '  ', '数据模型']) {
    input.focus()
    fireEvent.change(input, { target: { value: text } })
    input.blur()
    const button = clear()!
    expect(button).toHaveAttribute('aria-controls', input.id)
    expect(button).toHaveAttribute('type', 'button')
    button.focus()
    fireEvent.click(button)
    expect(input).toHaveFocus()
    expect(input).toHaveValue('')
    expect(clear()).toBeNull()
    expect(submit).not.toHaveBeenCalled()
  }
})
