import { logout } from './auth'
import { expect, test } from '@playwright/test'
import { login, loginHome, signInHere } from './auth'

test('管理员登录、重开根地址和从设置返回都进入我的工作', async ({ page, context }) => {
  await loginHome(page, 'admin')
  const second = await context.newPage()
  const heading = second.getByRole('heading', { name: '我的工作', exact: true })
  await second.goto('/')
  await expect(heading).toBeVisible()
  await expect(second).toHaveURL(/\/work$/)
  await second.reload()
  await expect(heading).toBeVisible()
  await second.getByRole('main').getByRole('link', { name: '账号管理' }).click()
  await expect(second).toHaveURL(/\/accounts$/)
  await second.getByRole('link', { name: '服务状态' }).click()
  await second.locator('header').getByRole('link', { name: '工作台', exact: true }).click()
  await expect(heading).toBeVisible()
  await expect(second).toHaveURL(/\/work$/)
})

test('未登录打开根地址可直接使用个人账号', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tab', { name: '个人账号' })).toBeVisible()
  await expect(page.getByLabel('账号', { exact: true })).toHaveValue('admin')
})

test('协作成员重新打开根地址仍可浏览产品名录', async ({ page }) => {
  await loginHome(page, 'product')
  await page.goto('/')
  await expect(page).toHaveURL(/\/work$/)
  await expect(page.getByRole('main')).not.toContainText(/最近操作|查看操作记录|记录想法/)
  await expect(page.getByLabel('新的想法')).toHaveCount(0)
  await page.locator('nav').getByRole('link', { name: '产品管理' }).click()
  await expect(page.getByRole('heading', { name: '统一工作台' })).toBeVisible()
  await expect(page).toHaveURL(new URL('/products', page.url()).href)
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
  const back = page.getByRole('button', { name: '返回登录页' })
  await expect(back).toBeVisible()
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/v1/session/logout',
    async (route) => {
      await hold
      await route.continue()
    },
    { times: 1 },
  )
  await back.click()
  try {
    await expect(page.getByRole('button', { name: '正在返回…' })).toBeDisabled()
    await expect(page.getByRole('button', { name: '修改密码并进入工作台' })).toBeDisabled()
    await expect(page.getByText('正在保存…')).toHaveCount(0)
  } finally {
    release()
  }
  await page.getByLabel('账号', { exact: true }).fill('new-member')
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '登录工作台' }).click()
  const next = crypto.randomUUID()
  await page.getByLabel('新密码', { exact: true }).fill(next)
  await page.getByLabel('确认新密码', { exact: true }).fill(next)
  await page.getByRole('button', { name: '修改密码并进入工作台' }).click()
  await expect(page.getByRole('navigation').getByRole('link', { name: '我的工作', exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的工作' })).toBeVisible()
  await expect(page).toHaveURL(/\/work$/)
})

test('退出请求尚未返回时已读到匿名会话，换号仍进入我的工作', async ({ page }) => {
  await login(page, 'admin')
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(page.getByRole('button', { name: '新增账号' })).toBeVisible()
  let finish!: () => void
  const hold = new Promise<void>((resolve) => { finish = resolve })
  await page.route('**/api/v1/session/logout', async (route) => {
    const result = await route.fetch()
    expect(result.status()).toBe(200)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await hold
    await route.fulfill({ response: result })
  }, { times: 1 })
  try {
    await logout(page)
    await expect(page).toHaveURL(/\/work$/)
  } finally {
    finish()
  }
  await signInHere(page, 'member')
  await expect(page.getByRole('heading', {name: '我的工作', exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: '账号管理'})).toHaveCount(0)
})
