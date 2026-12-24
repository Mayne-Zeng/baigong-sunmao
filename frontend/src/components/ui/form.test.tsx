import { afterEach, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { Form, FormInput, FormArea } from './form'
afterEach(cleanup)
it('提交拦截空值，按显示顺序聚焦，逐项修复后才允许提交', () => {
  const submit = vi.fn()
  const { container } = render(
    <Form onSubmit={submit}>
      <FormInput required name="title" aria-label="标题" placeholder="原占位" />
      <FormArea required name="body" aria-label="正文" />
      <button>保存</button>
    </Form>,
  )
  const form = container.querySelector('form')!,
    title = screen.getByLabelText('标题')
  expect(form.noValidate).toBe(true)
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.submit(form)
  expect(title).toHaveFocus()
  expect(title).toHaveAccessibleDescription('请输入标题')
  expect(title).toHaveAttribute('placeholder', '请输入标题')
  expect(screen.getByRole('alert')).toHaveTextContent('2 项')
  fireEvent.change(title, { target: { value: '  ' } })
  expect(title).toHaveValue('  ')
  expect(title).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(title, { target: { value: '有效' } })
  expect(title).toHaveAttribute('placeholder', '原占位')
  expect(title).not.toHaveAttribute('aria-invalid')
  fireEvent.submit(form)
  expect(screen.getByLabelText('正文')).toHaveFocus()
  expect(submit).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('正文'), { target: { value: '内容' } })
  fireEvent.submit(form)
  expect(submit).toHaveBeenCalledOnce()
})
it('不覆盖密码，确认框、只读、禁用和收起条件按当前表单核对', () => {
  const submit = vi.fn()
  const { container } = render(
    <Form onSubmit={submit}>
      <FormInput type="password" required minLength={8} aria-label="密码" defaultValue="short" />
      <FormInput type="checkbox" name="accept" aria-label="核对" required />
      <FormInput name="readonly" readOnly required />
      <FormInput name="disabled" disabled required />
      <section hidden>
        <FormArea required name="detail" />
      </section>
    </Form>,
  )
  const form = container.querySelector('form')!,
    pass = screen.getByLabelText('密码')
  fireEvent.submit(form)
  expect(pass).toHaveValue('short')
  expect(pass).toHaveAccessibleDescription('至少输入 8 个字符')
  expect(screen.getByLabelText('核对')).toHaveAccessibleDescription('请勾选确认')
  expect(form.querySelectorAll('[aria-invalid=true]')).toHaveLength(2)
  fireEvent.reset(form)
  expect(screen.queryByRole('alert')).toBeNull()
})
it('动态切换会移除不可用字段的旧错误，字段规则保留输入', () => {
  const submit = vi.fn()
  const scene = (show: boolean) => (
    <Form checks={{ ratio: (s) => (Number(s) > 0 ? undefined : '必须大于零') }} onSubmit={submit}>
      <FormInput name="ratio" type="number" defaultValue="0" aria-label="比例" />
      {show && <FormArea required name="basis" aria-label="依据" />}
    </Form>
  )
  const { container, rerender } = render(scene(true))
  const form = container.querySelector('form')!
  fireEvent.submit(form)
  expect(screen.getByLabelText('比例')).toHaveAccessibleDescription('必须大于零')
  fireEvent.change(screen.getByLabelText('比例'), { target: { value: '1' } })
  expect(screen.getByLabelText('依据')).toHaveAttribute('aria-invalid', 'true')
  rerender(scene(false))
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.submit(form)
  expect(submit).toHaveBeenCalledOnce()
})
