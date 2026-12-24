import { expect, type Page } from '@playwright/test'
export async function login(page: Page, id = 'editor', password?: string) {
  await page.goto('/')
  return signInHere(page, id, password)
}
export async function signInHere(page: Page, id: string, password?: string) {
  const secret = password ?? (await page.getByLabel(id + ' 临时示例').innerText())
  await page.getByLabel('账号', { exact: true }).fill(id)
  await page.getByLabel('密码', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '登录' }).click()
  if (id !== 'starter')
    await expect(page.getByRole('complementary').getByRole('link', { name: '我的工作' })).toBeVisible()
}
