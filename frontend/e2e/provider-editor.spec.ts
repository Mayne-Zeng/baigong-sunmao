import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'
import { pick } from './select'

function controls(p: Page) {
  return {
    button: (name: string) => p.getByRole('button', { name, exact: true }),
    field: (name: string) => p.getByLabel(name, { exact: true }).filter({ visible: true }),
    tab: (name: string) => p.locator('.settings-tabs').getByRole('link', { name, exact: true }),
  }
}
test.beforeEach(async ({ page }) => {
  await login(page, 'admin')
  await controls(page).tab('供应商与模型').click()
})

test('第三方预设与自定义切换、取消保护和批量模型折叠回读', async ({ page: p }) => {
  const { button, field } = controls(p)
  const external: string[] = []
  p.on('request', (req) => {
    if (!req.url().startsWith(new URL(p.url()).origin)) external.push(req.method())
  })
  await button('添加供应商').click()
  await expect(button('获取可用模型')).toBeDisabled()
  await button('第三方模型提供商').click()
  await button('智谱 GLM').click()
  await expect(field('Provider ID')).toHaveValue('zhipu')
  await expect(field('服务地址')).toHaveValue(/bigmodel.cn/)
  await expect(field('凭据环境变量名')).toHaveValue('ZHIPU_API_KEY')
  await button('自定义模型 API').click()
  await field('Provider ID').fill('acme-gateway')
  await field('供应商名称').fill('研发网关')
  await expect(field('凭据环境变量名')).toHaveValue('ACME_GATEWAY_API_KEY')
  await field('服务地址').fill('https://models.example.org/v1')
  await button('第三方模型提供商').click()
  await button('继续编辑').click()
  await expect(field('供应商名称')).toHaveValue('研发网关')
  await button('获取可用模型').click()
  for (const model of ['glm-5.3', 'glm-5.3-flash', 'glm-5.4']) {
    await button(model).click()
    await expect(button(model)).toBeDisabled()
  }
  await button('收起可用模型').click()
  const row = p.locator('.draft-card').first()
  await row.locator('summary').click()
  await row.getByLabel('上下文窗口').fill('1M')
  await row.getByLabel('最大输出').fill('128K')
  await row.getByLabel('图片').check()
  await row.getByLabel('支持工具调用').check()
  await row.getByRole('switch').click()
  await row.getByLabel('high 的 API 参数值').fill('deep')
  await row.getByRole('button', { name: '添加档位' }).click()
  await row.getByRole('button', { name: '删除档位 minimal' }).click()
  await row.locator('summary').click()
  await button('保存供应商').click()
  await expect(p.locator('.provider-model')).toHaveCount(3)
  await p.reload()
  await p.locator('.registry aside').getByText('研发网关').click()
  await p.locator('.model-toggle').first().click()
  await expect(field('上下文窗口')).toHaveValue('1M')
  await expect(field('最大输出')).toHaveValue('128K')
  await expect(field('图片')).toBeChecked()
  await expect(field('支持工具调用')).toBeChecked()
  await expect(field('high 的 API 参数值')).toHaveValue('deep')
  await expect(field('档位 1')).toHaveAttribute('data-value', 'low')
  await button('移除模型 GLM-5.4').click()
  await p.getByRole('alertdialog').getByRole('button', { name: '移除模型' }).click()
  await expect(p.locator('.provider-model')).toHaveCount(2)
  expect(external).toEqual([])
})
test('手动添加与修改模型参数，校验长度、推理映射与引用保护', async ({ page: p }) => {
  const { button, field } = controls(p)
  await expect(button('移除模型 本机主模型')).toBeDisabled()
  await button('添加模型').click()
  await field('模型显示名称').fill('自定义模型')
  await field('模型标识').fill('custom-model')
  await field('上下文窗口').fill('32k')
  await field('最大输出').fill('128K')
  await button('保存模型').click()
  await expect(field('最大输出')).toHaveAccessibleDescription('最大输出不能超过上下文窗口。')
  await field('最大输出').fill('8192')
  await p.getByRole('switch').click()
  await button('保存模型').click()
  // The unsaved row already has this identifier while the save is in flight.
  const toggle = p.locator('.provider-model .model-toggle').filter({ hasText: 'custom-model' })
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(field('最大输出')).toHaveValue('8K')
  await button('添加档位').click()
  await pick(field('档位 4'), 'xhigh')
  await field('xhigh 的 API 参数值').fill('maximum')
  await button('保存模型').click()
  await expect(toggle).toContainText('4 档推理')
  await toggle.click()
  await expect(field('xhigh 的 API 参数值')).toHaveValue('maximum')
  await p.getByRole('switch').click()
  await button('保存模型').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(p.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
})
test('多模型错误自动展开定位，重复标识阻止保存', async ({ page: p }) => {
  const { button, field } = controls(p)
  await button('添加供应商').click()
  await field('Provider ID').fill('Demo Space')
  await field('供应商名称').fill('重复案例')
  await field('服务地址').fill('https://example.org/v1')
  await button('保存供应商').click()
  await expect(field('Provider ID')).toHaveAttribute('aria-invalid', 'true')
  await field('Provider ID').fill('demo-gateway')
  for (const name of ['模型一', '模型二']) {
    await button('添加模型').click()
    const card = p.locator('.draft-card').last()
    await card.getByLabel('模型显示名称').fill(name)
    await card.getByLabel('模型标识').fill('same-model')
    await card.locator('summary').click()
  }
  await button('保存供应商').click()
  await expect(p.locator('.draft-card').first().getByLabel('模型标识')).toBeFocused()
  await expect(p.getByText('供应商下的模型标识不能重复。', { exact: true }).first()).toBeVisible()
  await p
    .locator('.draft-card')
    .last()
    .getByRole('button', { name: /删除草稿/ })
    .click()
  await button('保存供应商').click()
  await expect(p.getByRole('heading', { name: '重复案例' })).toBeVisible()
})
test('模型策略与工作台配置沿用设置页签栏宽度', async ({ page: p }) => {
  const { tab } = controls(p)
  for (const width of [1024, 1440, 1920]) {
    await p.setViewportSize({ width, height: 900 })
    for (const label of ['模型策略', '工作台配置']) {
      await tab(label).click()
      await p.locator('.settings-config>.panel').first().waitFor()
      const { diff, overflow } = await p.evaluate(() => {
        const rect = document.querySelector('.settings-tabs')!.getBoundingClientRect()
        const diff = [...document.querySelectorAll('.settings-config>.panel')].map((panel) => {
          const b = panel.getBoundingClientRect()
          return Math.max(Math.abs(b.left - rect.left), Math.abs(b.right - rect.right))
        })
        return { diff, overflow: document.documentElement.scrollWidth > innerWidth }
      })
      expect(diff.length).toBeGreaterThan(0)
      expect(Math.max(...diff)).toBeLessThan(1)
      expect(overflow).toBe(false)
    }
  }
})
