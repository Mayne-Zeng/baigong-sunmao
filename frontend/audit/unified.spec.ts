import { test, expect } from '@playwright/test'
import { login } from '../e2e/auth'
import { pick } from '../e2e/select'
import { writeFileSync, mkdirSync } from 'node:fs'
const folder = process.env.PC_SAMPLE_RESULTS
if (!folder) throw new Error('请通过 node audit/sample.mjs 在独立目录生成演示记录')
mkdirSync(folder, { recursive: true })
import { join } from 'node:path'
const records = (name: string, r: unknown) =>
  writeFileSync(join(folder, name + '.json'), JSON.stringify(r, null, 2))
const shot = (p: import('@playwright/test').Page, name: string) =>
  p.screenshot({ path: join(folder, name + '.png') })
const tab = (p: import('@playwright/test').Page, name: string) =>
  p.locator('.product-tabs').getByText(name, { exact: true }).click()
const btn = (p: import('@playwright/test').Page | import('@playwright/test').Locator, name: string) =>
  p.getByRole('button', { name, exact: true })
test.beforeEach(async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-1/releases/r1')
  await expect(p.locator('.metrics')).toContainText('104')
})
test('Z01 首页十组、回流和项目交接', async ({ page: p }) => {
  const groups = p.locator('.panorama-domain')
  await expect(groups).toHaveCount(10)
  let features = []
  for (const g of await groups.all()) {
    const b = g.locator('.domain-trigger')
    if ((await b.getAttribute('aria-expanded')) === 'false') await b.click()
    const items = g.locator('.pick')
    features.push(...(await items.locator('b').allInnerTexts()))
    await b.click()
    await expect(items.first()).toBeHidden()
  }
  expect(features.length).toBe(44)
  await p.getByText(/查看全部 4 条回流/).click()
  await expect(p.locator('.feedback-row')).toHaveCount(4)
  await btn(p, '收起回流').click()
  await expect(p.locator('.feedback-row')).toHaveCount(3)
  await p.locator('a.vfact').click()
  await expect(p).toHaveURL(/projects\/guizhou/)
  await p.goBack()
  await p.locator('.related-row').first().click()
  await expect(p).toHaveURL(/projects\/guizhou/)
  records('domains', features)
})
for (let k = 0; k < 4; k++)
  test('Z02 功能明细第 ' + (k + 1) + ' 组', async ({ page: p }) => {
    await tab(p, '能力与资产')
    const f = p.locator('.cap-group button')
    await expect(f).toHaveCount(44)
    const data = []
    for (let i = k * 11; i < k * 11 + 11; i++) {
      const name = await f.nth(i).innerText()
      await f.nth(i).click()
      await expect(p.locator('.function-body h2')).toHaveText(name)
      const domain = await p
        .locator('.function-group:has(button[aria-pressed=true]) .group-toggle b')
        .innerText()
      const text = await p.locator('.function-definition p').first().innerText()
      expect(text.length).toBeGreaterThan(1)
      const kinds = p.locator('.function-categories button')
      await expect(kinds).toHaveCount(8)
      const counts = []
      for (let j = 0; j < 8; j++) {
        const b = kinds.nth(j)
        const n = Number(await b.locator('b').innerText())
        await b.click()
        await expect(p.locator('.function-assets .function-asset')).toHaveCount(n)
        if (!n) await expect(p.locator('.function-assets .function-empty')).toBeVisible()
        counts.push(n)
      }
      data.push({ domain, name, counts })
    }
    records('features' + k, data)
  })
for (let k = 0; k < 15; k++)
  test('Z03 原件预览第 ' + (k + 1) + ' 页', async ({ page: p }) => {
    await tab(p, '产品资产')
    if (k) await pick(p.getByLabel('选择页码'), String(k))
    const items = p.locator('.library-content tbody tr')
    await expect(items).toHaveCount(k === 14 ? 6 : 7)
    const data = []
    for (const row of await items.all()) {
      const action = row.locator('button.identity'),
        name = await action.locator('b').innerText()
      const category = await action.locator('small').innerText()
      const version = await row.locator('td').nth(1).innerText()
      const scope = await row.locator('td').nth(2).innerText()
      await action.click()
      const dialog = p.getByRole('dialog', { name: /原件预览/ })
      await expect(dialog.locator('.preview-scroll')).toBeVisible()
      await expect(dialog.locator('.preview-header')).toContainText(name)
      await expect(dialog.locator('.preview-header p')).toContainText(category)
      await expect(dialog.locator('.preview-header p')).toContainText('修订 ' + version)
      await expect(dialog.locator('input,textarea')).toHaveCount(0)
      const length = (await dialog.locator('.preview-scroll').innerText()).trim().length
      expect(length).toBeGreaterThan(0)
      const editor = dialog.getByRole('link', { name: '到资产中心编辑' })
      await expect(editor).toHaveCount(1)
      const href = await editor.getAttribute('href')
      await btn(dialog, '关闭预览').click()
      const editMatch = (await row.locator('a.action-icon').getAttribute('href')) === href && !!href
      expect(editMatch).toBe(true)
      await expect(action).toBeFocused()
      const focused = await action.evaluate((el) => el === document.activeElement)
      data.push({
        name,
        category,
        version,
        scope,
        editableTarget: editMatch,
        focused,
        readable: length > 0,
        page: k + 1,
      })
    }
    records('records' + k, data)
  })
test('Z04 引导、编辑返回、分类与公共原件间距截图', async ({ page: p }) => {
  await tab(p, '产品资产')
  await p.mouse.move(620, 111)
  await shot(p, 'library')
  await btn(p, '新建公共资产').click()
  const dialog = p.getByRole('dialog')
  await expect(dialog.getByText('关系', { exact: true })).toBeVisible()
  await shot(p, 'form')
  await btn(dialog, '取消').click()
  await btn(p, '选原件设为公共').click()
  await p.locator('.library-picker .candidate-name').first().click()
  await expect(p.locator('.preview-scroll')).toBeVisible()
  await btn(p, '关闭预览').click()
  await btn(p, '收起选择').click()
  await tab(p, '能力与资产')
  await p.locator('.cap-group').getByText('群组成员变更', { exact: true }).click()
  await p.locator('.function-assets button.identity').first().click()
  const entry = p.getByRole('link', { name: '到资产中心编辑' })
  await expect(entry).toBeVisible()
  await shot(p, 'reader')
  await entry.click()
  await expect(p.getByLabel('编辑原文')).toBeVisible()
  await shot(p, 'editor')
  await p.getByRole('link', { name: '返回产品详情' }).click()
  await expect(p.locator('.function-body h2')).toHaveText('群组成员变更')
  await p.goto('/assets')
  await btn(p, '登记资产').click()
  await expect(p.getByLabel('资产名称')).toBeVisible()
  await shot(p, 'center')
})
