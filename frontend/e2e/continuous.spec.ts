import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'
import { publishFirst, originalTask, adopt, qualify, switchUser } from './journeys'

// Keep the browser, cookies, workspace and version history for the entire journey.
// Each business stage has the normal test timeout. Later stages require all prior steps.
test.describe('同一工作区连续发布、查用、改进和复用，不重置数据', () => {
  test.describe.configure({ mode: 'serial' })
  let page: Page
  test.beforeAll(async ({ browser, baseURL }) => {
    page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } })
  })
  test.afterAll(async () => {
    await page?.context().close()
  })

  test('首版发布', async () => {
    await login(page)
    await publishFirst(page)
  })
  test('项目读取绑定版', async () => {
    await originalTask(page)
  })
  test('复核采纳再发布', async () => {
    await adopt(page)
  })
  test('独立复用和更正，并回读最初发布的产品', async () => {
    await switchUser(page, 'project')
    await qualify(page)
    await page.goto('/products')
    await expect(page.getByRole('heading', { name: '群组服务' })).toBeVisible()
  })
})
