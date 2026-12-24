import { logout } from './auth'
import { expect, test } from '@playwright/test'
import { login, signInHere } from './auth'

test('管理员已登录时，新标签打开根地址和从服务状态返回都能进入账号管理', async ({ page, context }) => {
  await login(page, 'admin')
  await expect(page).toHaveURL(/\/accounts$/)
  const second = await context.newPage()
  const heading = second.getByRole('heading', { name: '系统设置' })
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
  const account = page.getByRole('row').filter({ hasText: 'member' })
  await account.getByRole('button', { name: '赋权' }).click()
  await page.getByLabel('授权依据').fill('本机演练仅保留个人稿')
  await page.getByRole('button', { name: '收回产品协作权限' }).click()
  await expect(account).toContainText('仅个人稿')
  await logout(page)
  await signInHere(page, 'member')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的工作' })).toBeVisible()
  await expect(page).toHaveURL(/\/work$/)
})
