import { expect, type Page } from '@playwright/test'
import { localPasswords } from '../mock/localAccounts'
import type { Role } from '../src/work/types'

export async function login(page: Page, id: Role = 'product', password?: string) {
  await page.goto('/')
  return signInHere(page, id, password)
}
export async function signInHere(page: Page, id: Role, password?: string) {
  await page.getByLabel('账号', { exact: true }).fill(id)
  await page.getByLabel('密码', { exact: true }).fill(password ?? localPasswords()[id])
  await page.getByRole('button', { name: '登录工作台', exact: true }).click()
  if (!password)
    await expect(page.getByRole('complementary').getByRole('link', { name: '我的工作' })).toBeVisible()
}

export async function userMenu(page: Page) {
  await page.getByRole('button', { name: /^个人菜单 ·/ }).click()
  const panel = page.getByRole('dialog', { name: '个人快捷操作' })
  await expect(panel).toBeVisible()
  return panel
}
export async function logout(page: Page) {
  const panel = await userMenu(page)
  await panel.getByRole('button', { name: '退出登录' }).click()
  await expect(page.getByRole('tab', { name: '个人账号' })).toBeVisible()
}
export async function serviceStatus(page: Page) {
  const panel = await userMenu(page)
  await panel.getByRole('link', { name: '服务状态' }).click()
}
