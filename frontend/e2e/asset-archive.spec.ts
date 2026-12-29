import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { login } from './auth'
import type { Inventory } from '../src/projects/assetArchive'

const download = (page: Page) => page.getByRole('button', { name: '下载资产包', exact: true })

async function openArchive(page: Page) {
  const pending = page.waitForEvent('download')
  await download(page).click()
  const file = await pending
  const entries = unzipSync(await readFile(await file.path()))
  const manifest: Inventory = JSON.parse(strFromU8(entries['manifest.json']!))
  expect(entries['资产清单.html']).toBeTruthy()
  expect(entries['restore.mjs']).toBeTruthy()
  for (const asset of manifest.assets) {
    for (const entry of asset.files) expect(entries[entry.path]?.length).toEqual(entry.bytes)
  }
  return { entries, manifest, name: file.suggestedFilename() }
}

test('新建整版项目后无需绑定原任务即可一键下载，历史版不漂移', async ({ page }) => {
  await login(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: '创建项目' }).click()
  await page.getByLabel('项目名称').fill('整版交付验证')
  await page.getByLabel('本期范围').fill('分期上线')
  await page.getByRole('button', { name: '核对并登记' }).click()
  await page.getByRole('main').getByRole('link', { name: /整版交付验证.*V1.0/ }).click()
  await expect(page.getByText('实装待核', { exact: true })).toBeVisible()
  const { entries, manifest, name } = await openArchive(page)
  expect(name).toBe('整版交付验证-V1.0-资产包.zip')
  expect(manifest.packages).toMatchObject([{ releaseId: 'r1', version: 'V1.0' }])
  expect(manifest.assets).toHaveLength(manifest.packages[0]!.pins.length)
  const asset = manifest.assets.find((x) => x.id === 'order-retry-test')!
  expect(asset.revision).toBe('1.0')
  expect(strFromU8(entries[asset.files[0]!.path]!)).not.toContain('补充中断后再次查单')
  expect(manifest.assets.some((x) => x.id.startsWith('group-'))).toBe(false)
  await expect(page.getByRole('status').filter({ hasText: '已发起下载' })).toBeVisible()
})

test('原件失权不给残包，恢复后可重试，多个请求期间按钮互斥', async ({ page }) => {
  await login(page)
  await page.goto('/projects/west')
  let downloads = 0
  page.on('download', () => downloads++)
  await page.route(
    '**/api/sample/project-delivery/west',
    async (route) => {
      await expect(page.getByRole('button', { name: /读取资产/ })).toBeDisabled()
      await route.fulfill({ status: 403, json: { code: 'ACCESS_DENIED' } })
    },
    { times: 1 },
  )
  await download(page).click()
  await expect(page.getByRole('alert')).toContainText('未能取得完整资产包')
  expect(downloads).toBe(0)
  await openArchive(page)
  expect(downloads).toBe(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('核对绑定时项目引用已改变则停止下载', async ({ page }) => {
  await login(page)
  await page.goto('/projects/west')
  await expect(download(page)).toBeVisible()
  let checks = 0
  await page.route('**/api/v1/projects/west', async (route) => {
    if (++checks === 1) return route.continue()
    const response = await route.fetch()
    const data = await response.json()
    data.scopes[0].id = 'r2'
    await route.fulfill({ response, json: data })
  })
  let downloaded = false
  page.on('download', () => {
    downloaded = true
  })
  await download(page).click()
  await expect(page.getByRole('alert')).toContainText('项目绑定')
  expect(checks).toBe(2)
  expect(downloaded).toBe(false)
})

test('缺个人连接凭据时保留项目套餐，隐藏任务原件和回传正文', async ({ page }) => {
  await login(page)
  await page.route('**/api/sample/projects/west', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    data.connection.read = true
    data.connection.write = true
    data.items = [{ name: '未授权原件', body: '私有正文' }]
    data.receipts[0].body = '未授权回传'
    await route.fulfill({ response, json: data })
  })
  await page.goto('/projects/west')
  await expect(download(page)).toBeVisible()
  await page.getByRole('button', { name: /^引用资产/ }).click()
  await expect(page.getByText(/请先核实实装/)).toBeVisible()
  await page.getByRole('button', { name: /^回流记录/ }).click()
  await expect(page.getByText(/未授权原件|未授权回传/)).toHaveCount(0)
})

test('首建项目没有套餐下载入口', async ({ page }) => {
  await login(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: '创建项目' }).click()
  await page.getByLabel('项目名称').fill('首建验证')
  await page.getByLabel('本期范围').fill('首期')
  await page.getByLabel('采用方式', { exact: true }).click()
  await page.getByRole('option', { name: '首建', exact: true }).click()
  await page.getByLabel('首建来源及制品').fill('origin-a')
  await page.getByRole('button', { name: '核对并登记' }).click()
  await page.getByRole('main').getByRole('link', { name: /首建验证/ }).click()
  await expect(page.getByRole('heading', { name: '首建验证' })).toBeVisible()
  await expect(download(page)).toHaveCount(0)
})
