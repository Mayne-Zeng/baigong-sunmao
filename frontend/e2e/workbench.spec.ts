import { serviceStatus } from './auth'
import { login } from './auth'
test.beforeEach(async ({ page }) => {
  await login(page)
})
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/internal/health/ready', (route) =>
    route.fulfill({ json: { status: 'UP', assistant: 'UNAVAILABLE' } }),
  )
})

test('键盘打开与关闭、错误聚焦、固定地址刷新和后退', async ({ page }) => {
  await page.goto('/products')
  const open = page.getByRole('button', { name: '版本链接', exact: true })
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('版本或工作稿链接')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await open.click()
  await page.getByRole('button', { name: '按编号定位' }).click()
  await page.getByLabel('产品标识').fill('p-1')
  await page.getByRole('button', { name: '打开版本', exact: true }).click()
  await expect(page.getByLabel('发布标识')).toBeFocused()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('发布标识').fill('r_13')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/products\/p-1\/releases\/r_13$/)
  await page.reload()
  await expect(page.getByText('p-1', { exact: true })).toBeVisible()
  await expect(page.getByText('r_13', { exact: true })).toBeVisible()
  await serviceStatus(page)
  await expect(page.getByText('未接入', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByText('r_13', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '产品标准与资产工作台' })).toBeVisible()
})

test('残缺路径、非法标识和额外参数不会降级为最新版', async ({ page }) => {
  for (const url of ['/products/p/releases/', '/products/p/releases/%20', '/products/p/releases/v1?rev=x']) {
    await page.goto(url)
    await expect(page.getByRole('heading', { name: '版本地址无效' })).toBeVisible()
    await expect(page.getByText('已定位固定地址')).toHaveCount(0)
    await expect(page).toHaveURL(new URL(url, page.url()).href)
  }
})

test('断线后重新检查，地址和标识保留', async ({ page }) => {
  // The dev build can cancel and repeat its initial probe under StrictMode.
  let disconnected = true
  await page.route('**/internal/health/ready', (route) => (disconnected ? route.abort() : route.fallback()))
  await page.goto('/products/pin/releases/v9')
  await serviceStatus(page)
  await expect(page.getByText('连接失败')).toBeVisible()
  disconnected = false
  await page.getByRole('button', { name: '重新检查' }).click()
  await expect(page.getByText('已就绪')).toBeVisible()
  await page.goBack()
  await expect(page.getByText('v9', { exact: true })).toBeVisible()
})

test('浏览器离线时清除旧的就绪提示', async ({ page, context }) => {
  await page.goto('/services')
  await expect(page.getByText('已就绪')).toBeVisible()
  await context.setOffline(true)
  try {
    await expect(page.getByRole('button', { name: '浏览器离线' })).toBeDisabled()
    await expect(page.getByText('已就绪')).toHaveCount(0)
  } finally {
    await context.setOffline(false)
  }
  await expect(page.getByText('已就绪')).toBeVisible()
})
