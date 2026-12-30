import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'

const input = (p: Page, label: string) => p.getByLabel(label, { exact: true })
const button = (p: Page, label: string) => p.getByRole('button', { name: label, exact: true })
test('空密码与空账号在框内提示，不弹原生提示，焦点和回车可修正', async ({ page: p }) => {
  let attempts = 0
  p.on('request', (r) => {
    if (r.url().endsWith('/session/login')) attempts++
  })
  await p.goto('/')
  const submit = button(p, '登录工作台')
  const name = input(p, '账号'),
    pass = input(p, '密码')
  await expect(pass).not.toHaveAttribute('aria-invalid', 'true')
  await p.evaluate(() => document.addEventListener('invalid', () => (document.body.dataset.native = 'true'), true))
  const rect = await submit.boundingBox()
  await submit.click()
  await expect(pass).toBeFocused()
  await expect(pass).toHaveAccessibleDescription('请输入密码')
  await expect(pass).toHaveAttribute('aria-invalid', 'true')
  await expect(pass.locator('..')).toHaveCSS('border-color', 'rgb(200, 80, 67)')
  expect(await submit.boundingBox()).toEqual(rect)
  await name.clear()
  await name.press('Enter')
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('请输入账号')
  await name.fill('admin')
  await expect(name).not.toHaveAttribute('aria-invalid', 'true')
  await expect(pass).toHaveAttribute('aria-invalid', 'true')
  await expect(p.locator('body')).not.toHaveAttribute('data-native', 'true')
  expect(attempts).toBe(0)
  await pass.fill('invalid-example')
  await expect(pass).not.toHaveAttribute('aria-invalid', 'true')
  await pass.press('Enter')
  await expect(submit).toHaveAttribute('data-failed', 'true')
  await expect(p.getByRole('alert')).toContainText('账号或密码无效')
  await expect(pass).toHaveValue('invalid-example')
  await pass.fill('revising')
  await expect(p.getByRole('alert')).toHaveCount(0)
  await expect(submit).not.toHaveAttribute('data-failed', 'true')
})
test('表单内格式提示不遮挡内容，日期和数字范围错误能原位订正', async ({ page: p }) => {
  await login(p)
  await p.goto('/operations')
  await button(p, '投入与成熟度').click()
  const date = input(p, '首次提交批次'),
    task = input(p, '任务标识')
  await date.fill('2026-13')
  await button(p, '登记或更正首验').click()
  await expect(date).toBeFocused()
  await expect(date).toHaveValue('2026-13')
  await expect(date).toHaveAccessibleDescription(/有效月份/)
  await expect(task).toHaveAttribute('aria-invalid', 'true')
  await date.fill('2026-03')
  await expect(date).not.toHaveAttribute('aria-invalid', 'true')
  await expect(task).toHaveAttribute('aria-invalid', 'true')
  const share = input(p, '分摊百分比')
  await share.fill('101')
  await button(p, '登记分摊').click()
  await expect(share).toHaveAccessibleDescription('不能大于 100')
  await share.fill('0')
  await expect(share).toHaveAccessibleDescription('分摊比例须大于 0')
  await share.fill('12.5')
  await expect(share).not.toHaveAttribute('aria-invalid', 'true')
})
test('弹窗内的业务错误归属当前操作，点击提交只发送一次，编辑后清除', async ({ page: p }) => {
  await login(p)
  await button(p, '新建版本套餐').click()
  const dialog = p.getByRole('dialog')
  const version = input(p, '目标版本')
  const submit = button(p, '建立工作稿')
  await expect(version).toHaveValue(/^V\d+\.\d+\.\d+$/)
  await version.fill('')
  await submit.click()
  await expect(version).toBeFocused()
  await expect(version).toHaveAccessibleDescription('请输入目标版本')
  await version.fill('V'+'9'.repeat(157)+'.1')
  await submit.click()
  await expect(version).toHaveAccessibleDescription('完整三段版号最多 160 个字符')
  await version.fill('V2.0')
  let requests = 0
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  await p.route('**/api/v1/products/p-1/editions', async (route) => {
    requests++
    await gate
    await route.continue()
  })
  await submit.click()
  try {
    await expect(submit).toHaveAttribute('aria-busy', 'true')
    await expect(submit).toBeDisabled()
    await version.press('Enter')
  } finally {
    release()
  }
  await expect(dialog.getByRole('alert')).toContainText('目标版本已存在，请换一个版本号。')
  expect(requests).toBe(1)
  await expect(submit).toHaveAttribute('data-failed', 'true')
  await expect(version).toHaveValue('V2.0')
  await expect(p.locator('.notice[role=alert]')).toHaveCount(0)
  await version.fill('V2.5')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(submit).toBeEnabled()
})
test('复位使用站内确认，取消与 Esc 都不写入并归还焦点', async ({ page: p }) => {
  await login(p, 'admin')
  await p.goto('/settings/workspace')
  const reset = button(p, '复位本机样本')
  let writes = 0
  p.on('request', (r) => {
    if (r.url().endsWith('/api/sample/reset')) writes++
  })
  for (const escape of [true, false]) {
    await reset.click()
    const dialog = p.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect(button(p, '取消')).toBeFocused()
    if (escape) await p.keyboard.press('Escape')
    else await button(p, '取消').click()
    await expect(dialog).toHaveCount(0)
    await expect(reset).toBeFocused()
  }
  expect(writes).toBe(0)
})
test('项目多字段校验与重名提交错误保留在原表单', async ({ page: p }) => {
  await login(p)
  await p.goto('/projects')
  await button(p, '创建项目').click()
  const form = p.locator('form[data-operation=registerProject]')
  const name = input(p, '项目名称'),
    scope = input(p, '本期范围')
  await button(p, '核对并登记').click()
  await expect(name).toBeFocused()
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(2)
  await name.fill('高原工作台')
  await expect(scope).toHaveAttribute('aria-invalid', 'true')
  await scope.fill('演示核对')
  await button(p, '核对并登记').click()
  await expect(form.getByRole('alert')).toContainText('项目名称已存在，请换一个名称。')
  await expect(scope).toHaveValue('演示核对')
  await name.fill('更换后的项目名称')
  await expect(form.getByRole('alert')).toHaveCount(0)
})
