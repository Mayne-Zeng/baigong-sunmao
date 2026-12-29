import { serviceStatus } from './auth'
import { pick } from './select'
import { login } from './auth'
test.beforeEach(async ({ page }) => {
  await login(page)
  // Install each one-shot fault after the login redirect has read its own manifest.
  await expect(page.getByRole('main').locator('.domain').first()).toBeVisible()
})
import { expect, test } from '@playwright/test'

const url = '/products/p-1/releases/'
test('产品列表、固定清单、复制、历史和筛选上下文', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/products')
  await page.getByRole('heading', { name: '统一工作台' }).click()
  await page.getByText(/V2.0.*当前发布/).click()
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '版本链接', exact: true }).click()
  await page.getByRole('button', { name: '复制版本链接' }).click()
  await expect(page.getByRole('dialog')).toContainText('已复制')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())
  await page.getByRole('button', { name: '产品资产', exact: true }).click()
  await page.getByLabel('搜索资产').fill('订单续办测试')
  await expect(page.getByText('1.1', { exact: true })).toBeVisible()
  await pick(page.getByLabel('选择版本'), 'r1')
  // The product catalogue follows the original, while each version fixes its own use.
  await expect(page.locator('.library-content').getByText('1.1', { exact: true })).toBeVisible()
  await expect(page.getByLabel('搜索资产')).toHaveValue('订单续办测试')
  await page.locator('.product-tabs').getByText('能力与资产').click()
  await page.locator('.cap-group').getByText('订单续办', { exact: true }).click()
  await page.locator('.function-categories button').filter({ hasText: '测试用例' }).click()
  await page.locator('.cap-body button.identity').filter({ hasText: '订单续办测试用例' }).click()
  const drawer = page.getByRole('dialog', { name: '原件预览' })
  await expect(drawer).toContainText('修订 1.0 · 本版固定')
  await expect(drawer).toContainText('查单为空时先核实受理回执')
  await expect(drawer).not.toContainText('补充中断后再次查单')
  await expect(drawer.getByRole('link')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator('.product-tabs').getByText('产品资产').click()
  await page.goBack()
  await expect(page.getByText('1.1', { exact: true })).toBeVisible()
  await page.goForward()
  await page.reload()
  await expect(page.getByText('群组成员查询')).toHaveCount(0)
  await page.getByRole('button', { name: '整版清单', exact: true }).first().click()
  await expect(page.getByText('manifest-1', { exact: true })).toBeVisible()
})
test('先隐藏旧版，迟到响应不能改写当前选择', async ({ page }) => {
  await page.goto(url + 'r2')
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
  let finished!: () => void
  const done = new Promise<void>((r) => {
    finished = r
  })
  let resume!: () => void
  const pause = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/releases/r1/manifest', async (route) => {
    const response = await route.fetch()
    await pause
    await route.fulfill({ response })
    finished()
  })
  const request = page.waitForRequest('**/releases/r1/manifest')
  await pick(page.getByLabel('选择版本'), 'r1')
  await request
  await expect(page.getByText('群组成员查询')).toHaveCount(0)
  await pick(page.getByLabel('选择版本'), 'r2')
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
  resume()
  await done
  // The comparison view may also read r1. Drain all handlers before the fixture closes this page.
  await page.unrouteAll({ behavior: 'wait' })
  await expect(page.getByLabel('选择版本')).toHaveAttribute('data-value', 'r2')
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
})
for (const mode of ['归属错误', '清单错配', '无权', '中断']) {
  test(mode + ' 阻止回退，原址重试', async ({ page }) => {
    await page.route(
      '**/api/v1/releases/r2' + (mode === '清单错配' ? '/manifest' : ''),
      async (route) => {
        if (mode === '无权') return route.fulfill({ status: 403, json: {} })
        if (mode === '中断') return route.abort()
        const response = await route.fetch()
        await route.fulfill({
          json: { ...(await response.json()), [mode === '归属错误' ? 'productId' : 'manifestRef']: 'other' },
        })
      },
      { times: 1 },
    )
    await page.goto(url + 'r2')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByText('群组成员查询')).toHaveCount(0)
    await page.getByRole('button', { name: '重试' }).click()
    await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
  })
}
test('无版本和失效链接分开处理', async ({ page }) => {
  await page.goto('/products/p-2')
  await expect(page.getByRole('heading', { name: '准备首版' })).toBeVisible()
  await page.goto('/products/p-2/releases/r1')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('订单查询')).toHaveCount(0)
})
test('键盘切版后焦点保留，Esc 不会离开选择框', async ({ page }) => {
  await page.goto(url + 'r2')
  const picker = page.getByRole('combobox', { name: '选择版本', exact: true })
  await picker.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/releases\/r2$/)
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
  await expect(picker).toHaveAttribute('data-value', 'r2')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByText('订单续办', { exact: true })).toBeVisible()
  await expect(picker).toHaveAttribute('data-value', 'r1')
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
})
test('两侧都缺工作稿标识，拒绝展示并可重新读取', async ({ page }) => {
  for (const [path, key] of [
    ['r2', 'draftId'],
    ['r2/manifest', 'id'],
  ] as const) {
    await page.route(
      '**/api/v1/releases/' + path,
      async (route) => {
        const body = await (await route.fetch()).json()
        delete body[key]
        await route.fulfill({ json: body })
      },
      { times: 1 },
    )
  }
  await page.goto(url + 'r2')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('群组成员查询')).toHaveCount(0)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByText('群组成员查询', { exact: true })).toBeVisible()
})
test('列表失败时仍可诊断', async ({ page }) => {
  await page.route('**/api/v1/products', (r) => r.fulfill({ status: 403, json: {} }))
  await page.route('**/internal/health/ready', (r) =>
    r.fulfill({ json: { status: 'UP', assistant: 'UNAVAILABLE' } }),
  )
  await page.goto('/products')
  await expect(page.getByRole('alert')).toBeVisible()
  await serviceStatus(page)
  await expect(page.getByText('已就绪')).toBeVisible()
})
