import { logout } from './auth'
import { expect, test } from '@playwright/test'
import { login } from './auth'

test('管理员已登录时，新标签打开根地址和从服务状态返回都能进入账号管理', async ({ page, context }) => {
  await login(page, 'admin')
  await expect(page).toHaveURL(/\/accounts$/)
  const second = await context.newPage()
  const heading = second.getByRole('heading', { name: '设置', exact: true })
  await second.goto('/')
  await expect(heading).toBeVisible()
  await expect(second).toHaveURL(/\/accounts$/)
  await second.reload()
  await expect(heading).toBeVisible()
  await second.getByRole('link', { name: '服务状态' }).click()
  await second.locator('header').getByRole('link', { name: '工作台', exact: true }).click()
  await expect(heading).toBeVisible()
  await expect(second).toHaveURL(/\/accounts$/)
})

test('未登录打开根地址可直接使用个人账号', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tab', { name: '个人账号' })).toBeVisible()
  await expect(page.getByLabel('账号', { exact: true })).toHaveValue('admin')
})

test('协作成员重新打开根地址仍可浏览产品名录', async ({ page }) => {
  await login(page, 'product')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '统一工作台' })).toBeVisible()
  await expect(page).toHaveURL(new URL('/', page.url()).href)
})

test('仅有个人稿权限的成员重新打开根地址进入我的工作', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('button', { name: '新增账号' }).click()
  const secret = crypto.randomUUID()
  await page.getByLabel('登录名', { exact: true }).fill('new-member')
  await page.getByLabel('显示名称', { exact: true }).fill('新人员')
  await page.getByLabel('临时密码', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '创建账号' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'new-member' })).toContainText('普通成员')
  await logout(page)
  await page.getByLabel('账号', { exact: true }).fill('new-member')
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '登录工作台' }).click()
  await page.getByLabel('新密码', { exact: true }).fill(crypto.randomUUID())
  await page.getByRole('button', { name: '改密并进入' }).click()
  await expect(page.getByRole('link', { name: '我的工作', exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的工作' })).toBeVisible()
  await expect(page).toHaveURL(/\/work$/)
})
