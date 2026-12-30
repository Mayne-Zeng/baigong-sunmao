// Invoked by dev/verify-assets.py against disposable accounts and APFS volumes only.
import { chromium, expect } from '@playwright/test'
import { zipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { types, fieldsOf, requiredFields } from '../src/studio/typed/catalog.ts'

const { SUNMAO_UI: url, SUNMAO_TEST_PASSWORD: password, SUNMAO_SCREENSHOTS: shots } = process.env
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
assert(password)
const browser = await chromium.launch()
const errors = []
async function sign(user, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  const p = await context.newPage()
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => errors.push(e.name))
  p.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/sample/')) errors.push('sample request')
  })
  await p.goto(url + '/assets')
  await field(p, '账号').fill(user)
  await field(p, '密码').fill(password)
  await field(p, '密码').press('Enter')
  await p.locator('.lib-results').waitFor()
  return p
}
async function snap(p, name) {
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (shots) await p.screenshot({ path: join(shots, name + '.png') })
}
const field = (p, label) => p.getByLabel(label, { exact: true })
const button = (p, label) => p.getByRole('button', { name: label, exact: true })
const click = (p, text) => p.getByText(text, { exact: true }).first().click()
const publish = async (p, why) => {
  await click(p, '保存新版本')
  const suggestion = await p.locator('.version-suggestion strong').innerText()
  if (why) await field(p, '变更说明').fill(why)
  await click(p, '确认保存新版本')
  await p.locator('.lib-reading').waitFor()
  await expect(p.locator('.page-head')).toContainText(suggestion)
}
async function checkLateReceipt(p) {
  await p.goto(url + '/assets/new/01.02')
  await field(p, '资产名称').fill('保存后读取固定快照')
  await field(p, '标准名').fill('示例')
  await field(p, '定义').fill('正式第一版')
  await publish(p, '正式第一版')
  const read = p.url()
  await click(p, '编辑')
  await field(p, '定义').fill('第一版之后的草稿')
  await click(p, '保存草稿')
  await expect(p.getByText(/草稿已保存/)).toBeVisible()
  await field(p, '定义').fill('窗口甲的正式内容')
  const path = '**/api/v1/library/' + read.split('/').at(-1) + '/points'
  let posts = 0
  await p.route(path, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    posts++
    const response = await route.fetch()
    assert(response.ok())
    await route.abort()
  })
  await p.route('**/api/v1/commands/lookup', (route) => route.abort(), { times: 1 })
  await click(p, '保存新版本')
  await click(p, '确认保存新版本')
  await expect(button(p, '核对原操作')).toBeVisible()
  const other = await p.context().newPage()
  try {
    await other.goto(read)
    await expect(other.locator('.lib-reading')).toContainText('窗口甲的正式内容')
    await click(other, '编辑')
    await field(other, '定义').fill('窗口乙的后续版本')
    await publish(other, '再存一版')
    await expect(other.locator('.lib-reading')).toContainText('窗口乙的后续版本')
    const record = '**/api/v1/library/' + read.split('/').at(-1)
    await p.route(
      record,
      async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const second = body.points.find((point) => point.version === 2)
        assert(second && second.key !== second.version)
        second.digest = '0'.repeat(64)
        await route.fulfill({ response, json: body })
      },
      { times: 1 },
    )
    await click(p, '核对原操作')
    await expect(p.getByText(/暂时无法核对对应版本/)).toBeVisible()
    await expect(p.locator('.lib-reading')).toHaveCount(0)
    await click(p, '重新核对')
    await expect(p).toHaveURL(read + '/version/2')
    await expect(p.locator('.lib-reading')).toContainText('窗口甲的正式内容')
    await expect(p.locator('.lib-reading')).not.toContainText('窗口乙的后续版本')
    assert.equal(posts, 1)
    await expect(p.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
    await p.reload()
    await expect(p.locator('.lib-reading')).toContainText('窗口甲的正式内容')
    await click(p, '版本历史')
    await click(p, '返回资产')
    await expect(p).toHaveURL(read + '/version/2')
    await expect(p.locator('.lib-reading')).toContainText('窗口甲的正式内容')
    await click(p, '查看当前版本')
    await expect(p.locator('.lib-reading')).toContainText('窗口乙的后续版本')
    await expect(p.getByRole('link', { name: '编辑', exact: true })).toBeVisible()
    console.log('PASS late receipt returns original publication after draft and concurrent version')
  } finally {
    await other.close()
    await p.unroute(path)
  }
}

async function negativeCases(p, original) {
  await p.goto(original)
  await click(p, '继续编辑草稿')
  const target = field(p, '定义')
  await target.fill('重连时保留的定义')
  const id = original.split('/').at(-1)
  const root = '**/api/v1/library/' + id
  for (const [path, changed] of [
    [root, false],
    [root + '/points/*', false],
    [root + '/points/*', true],
  ]) {
    await p.route(
      path,
      (r) =>
        changed
          ? r.fulfill({
              status: 412,
              json: {
                code: 'VERSION_CHANGED',
                action: 'compare',
                message: '内容已被修改',
                traceId: crypto.randomUUID(),
              },
            })
          : r.abort(),
      { times: 1 },
    )
    await p.context().setOffline(true)
    await expect(p.getByText(/连接或权限待核/)).toBeVisible()
    await p.context().setOffline(false)
    await expect(p.getByText(/读取失败，已保留编辑输入/)).toBeVisible()
    await expect(target).toHaveValue('重连时保留的定义')
    await expect(button(p, '保存草稿')).toBeDisabled()
    await click(p, '重新读取')
    await expect(button(p, '保存草稿')).toBeEnabled()
    await expect(target).toHaveValue('重连时保留的定义')
  }
  await click(p, '保存新版本')
  const review = p.getByRole('dialog')
  await field(p, '变更说明').fill('断线重读后继续')
  await expect(button(p, '确认保存新版本')).toBeEnabled()
  await p.route(root, (r) => r.abort(), { times: 1 })
  await p.context().setOffline(true)
  await expect(review).toBeHidden()
  await p.context().setOffline(false)
  await expect(review.getByText(/读取失败，已保留编辑输入/)).toBeVisible()
  await expect(review.locator('button[type=submit]')).toBeDisabled()
  await review.getByText('重新读取').click()
  await expect(button(p, '确认保存新版本')).toBeEnabled()
  await expect(field(p, '变更说明')).toHaveValue('断线重读后继续')
  await click(p, '返回编辑')
  const other = await p.context().newPage()
  other.setDefaultTimeout(10000)
  await other.goto(p.url())
  await field(other, '定义').fill('另一个窗口的新版本')
  await p.route(root + '/points', (r) => r.abort(), { times: 1 })
  await p.route('**/api/v1/commands/lookup', (r) => r.abort(), { times: 1 })
  await click(p, '保存草稿')
  await expect(button(p, '重试原请求')).toBeVisible()
  await publish(other, '单独保存第三版')
  await click(other, '编辑')
  await field(other, '定义').fill('第三版之后的草稿')
  await click(other, '保存草稿')
  await expect(other.getByText(/草稿已保存/)).toBeVisible()
  await other.close()
  await click(p, '重试原请求')
  await expect(p.locator('.lib-diff')).toContainText('第三版之后的草稿')
  await click(p, '核对后保留我的输入')
  await expect(target).toHaveValue('重连时保留的定义')
  await expect(button(p, '保存草稿')).toBeEnabled()
  await p.route(root + '/points/*', (r) => r.abort(), { times: 1 })
  await click(p, '保存新版本')
  await expect(p.getByText('相对 V1.0.2 的变化')).toBeVisible()
  await expect(button(p, '确认保存新版本')).toBeDisabled()
  await click(p, '重试')
  await expect(p.locator('.lib-diff')).toContainText('另一个窗口的新版本')
  await field(p, '变更说明').fill('核对后保存')
  await click(p, '确认保存新版本')
  await expect(p.locator('.lib-reading')).toContainText('重连时保留的定义')
  await expect(p.locator('.page-head')).toContainText('V1.0.3')
  console.log('PASS PC revalidation failures, pending key vs conflict and confirmed V3 comparison')
}

async function directoryChecks(p) {
  const select = async (label, value) => {
    await field(p, label).click()
    await p.getByRole('option', { name: value, exact: true }).click()
  }
  await field(p, '筛选二级类型').click()
  const search = field(p, '搜索筛选二级类型')
  await search.fill('无此内容')
  await expect(p.getByText('没有匹配项，请换个关键词')).toBeVisible()
  await search.fill('术语')
  await expect(p.getByRole('listbox')).toContainText('业务知识与本体')
  await search.press('Enter')
  await expect(field(p, '筛选二级类型')).toContainText('业务术语表')
  await field(p, '搜索资产').fill('不会命中的资产名')
  await expect(button(p, '清除筛选')).toHaveCount(1)
  await button(p, '清空搜索').click()
  await expect(field(p, '筛选二级类型')).toContainText('业务术语表')
  await field(p, '筛选二级类型').click()
  await p.keyboard.press('Escape')
  await expect(field(p, '筛选二级类型')).toBeFocused()
  await select('资产范围', '产品原件')
  await expect(p.locator('.lib-row:not(.lib-head)').first()).toBeVisible()
  await select('按产品筛选', '群组管理')
  await click(p, '原始资料')
  await click(p, '资产目录')
  await expect(field(p, '按产品筛选')).toContainText('群组管理')
  await select('资产范围', '全部资产')
  await expect(field(p, '筛选二级类型')).toContainText('全部类型')
  await expect(p.locator('.lib-row:not(.lib-head)').first()).toBeVisible()
  console.log('PASS scope switch clears hidden type and restores product filter')
}

async function binaryCheck(p) {
  await p.goto(url + '/assets/new')
  await click(p, '业务知识文档')
  await field(p, '资产名称').fill('目录替换核对')
  await click(p, '上传文件')
  const entry = { name: '原图.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 128, 255]) }
  const input = field(p, '选择本地文件')
  await input.setInputFiles([entry, { ...entry, buffer: Buffer.from([0, 1, 2]) }])
  await expect(p.getByText(/同批文件存在重名/)).toBeVisible()
  const packed = zipSync({ 'nested/原图.bin': entry.buffer, '原图.bin': new Uint8Array([0, 5]) })
  await input.setInputFiles({ name: 'files.zip', mimeType: 'application/zip', buffer: Buffer.from(packed) })
  await click(p, '解包并预览目录')
  await expect(p.locator('.lib-tree button')).toHaveCount(2)
  await publish(p, '归档原文件')
  const link = p.url()
  await click(p, '编辑')
  await p.locator('.lib-tree button').filter({ hasText: 'nested/原图.bin' }).click()
  await expect(p.locator('.lib-article textarea')).toHaveCount(0)
  await click(p, '上传替换')
  const next = Buffer.from([255, 1, 2, 3])
  const release = Promise.withResolvers()
  await p.route(
    '**/api/v1/library/sources',
    async (r) => {
      await release.promise
      await r.continue()
    },
    { times: 1 },
  )
  try {
    await field(p, '选择替换文件').setInputFiles({ ...entry, buffer: next })
    await expect(field(p, '默认入口')).toBeDisabled()
    await expect(p.locator('.lib-tree button').first()).toBeDisabled()
    await expect(button(p, '保存草稿')).toBeDisabled()
  } finally {
    release.resolve()
  }
  await p.getByRole('alertdialog').getByText('替换', { exact: true }).click()
  await expect(p.locator('.feedback-success')).toBeVisible()
  await click(p, '保存新版本')
  await expect(p.locator('.lib-change-list ins')).toContainText(['原图.bin · 4 B'])
  await expect(p.locator('.lib-change-list ins').last()).toContainText(/librarian/)
  await expect(p.getByRole('dialog')).not.toContainText(/摘要|SHA-256/)
  await expect(p.locator('.version-suggestion strong')).toHaveText('V1.0.1')
  await field(p, '变更范围').click()
  await p.getByRole('option', { name: '主版本升级' }).click()
  await expect(p.locator('.version-suggestion strong')).toHaveText('V2.0.0')
  await field(p, '变更说明').fill('只替换子目录文件')
  await click(p, '确认保存新版本')
  await p.locator('.lib-reading').waitFor()
  await expect(p.locator('.page-head')).toContainText('V2.0.0')
  await expect(p.locator('.lib-article')).not.toContainText('原始压缩包')
  await expect(p.locator('.lib-tree button')).toHaveCount(2)
  await p.locator('.lib-tree button').filter({ hasText: 'nested/原图.bin' }).click()
  const download = p.waitForEvent('download')
  await p.locator('.lib-article').getByText('下载原件').click()
  assert.deepEqual(await readFile(await (await download).path()), next)
  await p.goto(link + '/version/1')
  await click(p, '版本历史')
  await p.locator('.lib-timeline button').first().click()
  await click(p, '返回资产')
  await expect(p).toHaveURL(link + '/version/1')
  const previous = p.waitForEvent('download')
  await p.locator('.lib-article').getByText('下载原件').click()
  assert.deepEqual(await readFile(await (await previous).path()), Buffer.from(packed))
  await click(p, '版本历史')
  await p.locator('.lib-diff').waitFor()
  const assetId = link.split('/').at(-1)
  const history = await (await p.request.get(url + '/api/v1/library/' + assetId)).json()
  const key = history.points.find((point) => point.version === 1).key
  await click(p, '从此版起草')
  await expect(button(p, '载入编辑稿')).toBeVisible()
  const unavailable = '**/api/v1/library/' + assetId + '/points/' + key
  await p.route(unavailable, (r) => r.abort())
  await p.reload()
  await expect(button(p, '重试')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.unroute(unavailable)
  await expect(button(p, '保存草稿')).toBeEnabled()
  await expect(field(p, '资产名称')).toHaveValue('目录替换核对')
  console.log('PASS PC same-name refusal, ZIP, locked replacement, digest, fixed return and restore failure')
}

async function checkDirectoryReturn(p) {
  const first = p.locator('.lib-grid .lib-title-link').first()
  await first.waitFor()
  await button(p, '下一页').click()
  const row = p.locator('.lib-grid .lib-row').nth(4)
  const name = await row.locator('.lib-title-link').innerText()
  for (const action of ['阅读', '编辑', '历史']) {
    const target =
      action === '阅读'
        ? row.locator('.lib-title-link')
        : row.locator('.action-icon').nth(action === '编辑' ? 0 : 1)
    await target.focus()
    await target.press('Enter')
    await p
      .locator(action === '阅读' ? '.lib-reading' : action === '编辑' ? '.lib-editor' : '.lib-history')
      .waitFor()
    await p.locator('main .lib-back').first().click()
    await expect(row.locator('.lib-title-link')).toHaveText(name)
    await expect(row.locator('.lib-title-link')).toBeFocused()
    await expect(field(p, '选择页码')).toHaveAttribute('data-value', '1')
  }
  await button(p, '上一页').click()
  await field(p, '搜索资产').fill('不会命中的资产名')
  await expect(p.getByText('没有匹配的资产')).toBeVisible()
  await expect(button(p, '清除筛选')).toHaveCount(0)
  await button(p, '清空搜索').click()
  await expect(field(p, '搜索资产')).toBeFocused()
  await first.waitFor()
  console.log('PASS catalog keyboard activation, page and focus restoration for read, edit and compare')
}
async function checkReview(p, id) {
  await p.goto(url + '/assets/new/01.03')
  await field(p, '资产名称').fill('家庭群组本体')
  await field(p, '对象').fill('家庭群组')
  await field(p, '定义').fill('一组家庭成员')
  for (const [key, missing] of [
    ['关系', '目标对象'],
    ['目标对象', '关系'],
  ]) {
    await field(p, key).fill(key === '关系' ? '上级' : '家庭群组')
    await click(p, '保存新版本')
    await expect(field(p, missing)).toBeFocused()
    await expect(field(p, missing)).toHaveAttribute('aria-invalid', 'true')
    await field(p, key).fill('')
  }
  await click(p, '保存新版本')
  await expect(field(p, '变更说明')).toBeVisible()
  await click(p, '返回编辑')
  await p.goto(url + '/assets/new/08.01')
  await field(p, '资产名称').fill('仓库定位')
  await field(p, '仓库').fill('工作台示例')
  await field(p, '完整提交号').fill('main')
  await click(p, '保存新版本')
  await expect(field(p, '完整提交号')).toBeFocused()
  await expect(field(p, '完整提交号')).toHaveAttribute('aria-invalid', 'true')
  await p.goto(url + '/assets/edit/' + id)
  const dialog = p.getByRole('dialog')
  for (const action of ['取消', '应用到编辑稿']) {
    await click(p, '引用资产')
    await expect(dialog).toContainText('还没有引用')
    await field(dialog, '引用资产').click()
    await p
      .getByRole('option', { name: /数据模型（二版）/ })
      .first()
      .click()
    await field(dialog, '引用版本').click()
    await p.getByRole('option', { name: 'V1.1.0', exact: true }).click()
    await click(p, '添加引用')
    await expect(dialog.locator('.lib-related')).toContainText('数据模型')
    await click(p, action)
  }
  await click(p, '保存新版本')
  await expect(dialog.locator('.lib-change-list')).toContainText('固定引用')
  await expect(dialog.locator('.version-suggestion strong')).toHaveText('V1.2.0')
  await expect(dialog.locator('.lib-change-list ins')).toContainText(['数据模型（二版）'])
  await click(p, '返回编辑')
  await expect(button(p, '保存新版本')).toBeFocused()
  console.log('PASS PC repository field focus and staged, discarded and applied whole-version links')
}

async function suspendedDownload(p) {
  await p.goto(url + '/assets')
  await click(p, '原始资料')
  const row = p.locator('tbody tr').first()
  const height = (await row.boundingBox()).height
  await row.locator('.lib-title-link').click()
  await expect(p.getByRole('dialog')).toContainText('上传人')
  await expect(p.getByRole('dialog')).not.toContainText('SHA-256')
  await p.keyboard.press('Escape')
  await expect(row.locator('.lib-title-link')).toBeFocused()
  assert.equal((await row.boundingBox()).height, height)
  const downloads = []
  const downloaded = (d) => downloads.push(d.suggestedFilename())
  p.on('download', downloaded)
  const ready = Promise.withResolvers(),
    release = Promise.withResolvers()
  await p.route(
    '**/api/v1/library/sources/*',
    async (r) => {
      const response = await r.fetch()
      ready.resolve()
      await release.promise
      await r.fulfill({ response }).catch(() => {})
    },
    { times: 1 },
  )
  try {
    const first = p.getByRole('button', { name: /下载原件/ }).first()
    await first.click()
    await Promise.race([
      ready.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('下载请求未到达')), 9500).unref()),
    ])
    await p.evaluate(() => window.dispatchEvent(new Event('offline')))
    await expect(p.getByText(/连接或权限待核/)).toBeVisible()
    release.resolve()
    await p.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(first).toBeEnabled()
    await expect(first).toBeVisible()
    const downloadedAgain = p.waitForEvent('download')
    await first.click()
    await downloadedAgain
    assert.equal(downloads.length, 1)
  } finally {
    release.resolve()
    p.off('download', downloaded)
  }
  console.log('PASS PC suspended download drops late data, fresh request succeeds')
}
async function presentation(p) {
  await click(p, '保存草稿')
  await expect(field(p, '资产名称')).toBeFocused()
  await expect(field(p, '资产名称')).toHaveAttribute('aria-invalid', 'true')
  await field(p, '资产名称').fill('群组业务术语示范')
  await click(p, '保存新版本')
  await expect(field(p, '标准名')).toBeFocused()
  await expect(field(p, '定义')).toHaveAttribute('aria-invalid', 'true')
  await field(p, '标准名').fill('手填保留')
  await field(p, '定义').fill('取消导入仍保留内容')
  await click(p, '引用资产')
  const dialog = p.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(button(p, '引用资产')).toBeFocused()
  await click(p, '导入内容')
  await field(p, '选择本地文件').setInputFiles({
    name: '原件.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('标准名,定义\n主号,订购人'),
  })
  await expect(dialog.locator('.typed-import')).toBeVisible()
  await expect(p.locator('main .object-actions button').filter({ hasText: '保存草稿' })).toBeDisabled()
  await expect(p.locator('main .object-actions button').filter({ hasText: '保存新版本' })).toBeDisabled()
  await click(p, '取消导入')
  await expect(field(p, '定义')).toHaveValue('取消导入仍保留内容')
  await field(p, '标准名').fill('')
  await field(p, '定义').fill('')
  console.log('PASS validation focus, pending import blocks both saves and cancellation preserves input')
}

async function optionalImport(p) {
  await p.goto(url + '/assets/new/01.02')
  await expect(field(p, '地方名称')).toBeHidden()
  await click(p, '导入内容')
  await field(p, '选择本地文件').setInputFiles({
    name: '地方术语.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('标准名,定义,地方名称\n主号,订购人,家庭主号'),
  })
  await click(p, '确认导入')
  await expect(field(p, '地方名称')).toBeVisible()
  await expect(field(p, '地方名称')).toHaveValue('家庭主号')
  console.log('PASS same-size import reveals populated optional fields')
}
async function editTyped(tab, type) {
  const editor = tab.locator('.lib-files .typed-root').first()
  if (fieldsOf(type).length) {
    const key = requiredFields(type)[0]
    const field = editor.getByLabel(key, { exact: true })
    const value = await field.inputValue()
    await field.fill(value + '校对')
    await expect(field).toHaveValue(value + '校对')
    const add = editor.getByRole('button', { name: /^添加/ }).first()
    await add.click()
    const rows = editor.locator('.typed-list button')
    await expect(rows.last()).toHaveAttribute('aria-pressed', 'true')
    await rows.first().click()
    await expect(field).toHaveValue(value + '校对')
    if (type === '08.01' || type === '08.03') {
      const code = editor.locator('.code-field').first()
      assert(await code.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'visible code')
    }
  } else {
    const input = editor.locator('textarea').first()
    const original = await input.inputValue()
    await input.fill(original + '\n')
    await button(editor, '预览').click()
    await expect(input).not.toBeVisible()
    await button(editor, '分栏预览').click()
    await expect(editor.locator('.source-preview')).toBeVisible()
    await expect(input).toHaveValue(original + '\n')
    await button(editor, '编辑').click()
    if (type === '04.03') {
      const option = editor.locator('.source-outline button[aria-label^=添加章节]').first()
      if (await option.count()) {
        await option.click()
        assert((await input.inputValue()).startsWith(original))
      }
    }
  }
  await expect(tab.locator('.lib-editor .object-state')).toHaveText('未保存')
}

let page
try {
  page = await sign('librarian', 1440)
  const p = page
  const result = await p.request.get(url + '/api/v1/library')
  assert(result.ok())
  const { items } = await result.json()
  const ids = types.map((t) => items.find((x) => x.name === t.name + '（二版）' && t.id === x.type))
  assert.equal(ids.filter(Boolean).length, 50)
  await snap(p, 'nine-library')
  await checkDirectoryReturn(p)
  await click(p, '新建资产')
  await expect(field(p, '资产名称')).toHaveCount(0)
  await expect(field(p, '原件所属产品')).toHaveCount(0)
  await expect(p.locator('.lib-groups button')).toHaveCount(9)
  await snap(p, 'nine-choose')
  await click(p, '业务术语表')
  await presentation(p)
  await field(p, '资产名称').fill('群组业务术语示范')
  await click(p, '导入内容')
  const input = field(p, '选择本地文件')
  const upload = (name, data) =>
    input.setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(data) })
  await upload('术语.csv', '标准名,定义\n主号,套餐订购人\n副号,家庭成员')
  await expect(button(p, '确认导入')).toBeEnabled()
  await snap(p, 'nine-import')
  await click(p, '确认导入')
  await expect(field(p, '标准名')).toHaveValue('主号')
  const keys = []
  await p.route('**/api/v1/library', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length === 1) return route.abort()
    assert((await route.fetch()).ok())
    await route.abort()
  })
  await click(p, '保存草稿')
  await click(p, '重试原请求')
  await p.waitForURL('**/assets/edit/*')
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  await p.unroute('**/api/v1/library')
  await p.reload()
  await expect(field(p, '定义')).toHaveValue('套餐订购人')
  const restore = field(p, '草稿恢复点')
  const recover = async () => {
    await restore.click()
    await p.getByRole('option', { name: /第 1 次保存/ }).click()
  }
  await recover()
  await expect(p.getByRole('dialog')).toContainText('无需恢复')
  await expect(button(p, '载入编辑稿')).toHaveCount(0)
  await snap(p, 'restore-identical')
  await click(p, '关闭并返回')
  await expect(restore).toBeFocused()
  await field(p, '定义').fill('未保存的编辑')
  await recover()
  await expect(p.getByRole('dialog')).toContainText('未保存的编辑')
  await snap(p, 'restore-changes')
  await p.keyboard.press('Escape')
  await expect(restore).toBeFocused()
  await expect(field(p, '定义')).toHaveValue('未保存的编辑')
  await field(p, '定义').fill('套餐订购人')
  await publish(p, '')
  const original = p.url()
  await expect(p.locator('.lib-reading')).toContainText('主号')
  await expect(field(p, '定义')).toHaveCount(0)
  await snap(p, 'nine-reading')
  await click(p, '编辑')
  await expect(field(p, '定义')).toHaveValue('套餐订购人')
  await click(p, '保存新版本')
  await expect(p.getByRole('dialog')).toContainText('两份内容一致')
  await expect(button(p, '确认保存新版本')).toBeDisabled()
  await click(p, '返回编辑')
  const alternate = await p.context().newPage()
  alternate.setDefaultTimeout(9000)
  await alternate.goto(p.url())
  await field(alternate, '定义').fill('另一窗口保留的定义')
  await field(p, '定义').fill('家庭群组的唯一订购人')
  await click(p, '保存草稿')
  await expect(p.getByText(/草稿已保存/)).toBeVisible()
  await click(alternate, '保存草稿')
  await expect(button(alternate, '核对后保留我的输入')).toBeVisible()
  await expect(field(alternate, '定义')).toHaveValue('另一窗口保留的定义')
  await snap(alternate, 'nine-conflict')
  await click(alternate, '载入已保存内容')
  await alternate.getByRole('alertdialog').getByText('确认载入', { exact: true }).click()
  await expect(field(alternate, '定义')).toHaveValue('家庭群组的唯一订购人')
  await alternate.close()
  await publish(p, '限定主号唯一')
  await click(p, '版本历史')
  await expect(p.locator('.history-range strong')).toHaveText('V1.0.1')
  await expect(field(p, '对比基准')).toContainText('V1.0.0')
  for (const width of [1024, 1440]) {
    await p.setViewportSize({ width, height: 850 })
    const tabs = p.locator('.history-modes')
    const at = await tabs.boundingBox()
    for (const title of ['版本信息', '阅读此版', '版本比较']) {
      await click(p, title)
      await expect(tabs.locator('button[aria-pressed=true]')).toHaveText(title)
      assert.deepEqual(await tabs.boundingBox(), at)
      await expect(p.locator('.history-range')).toHaveCount(title === '版本比较' ? 1 : 0)
    }
  }
  await p.setViewportSize({ width: 1024, height: 860 })
  await expect(p.locator('.lib-diff')).toContainText('唯一订购人')
  await snap(p, 'nine-history')
  await p.locator('.lib-timeline button').last().click()
  await click(p, '从此版起草')
  await click(p, '载入编辑稿')

  await expect(field(p, '定义')).toHaveValue('套餐订购人')
  await click(p, '保存草稿')
  await expect(p.getByText(/草稿已保存/)).toBeVisible()
  await p.goto(original)
  await expect(p.locator('.lib-reading')).toContainText('唯一订购人')
  await click(p, '版本信息')
  await expect(p.locator('.lib-reading')).not.toContainText(/本地存储|SHA-256|主卷|文件摘要/)
  await p.locator('.source-row .lib-title-link').first().click()
  await expect(p.getByRole('dialog')).toContainText('librarian')
  await expect(p.getByRole('dialog')).toContainText('导入位置')
  await p.keyboard.press('Escape')
  await expect(p.locator('.source-row .lib-title-link').first()).toBeFocused()
  await click(p, '副本管理')
  await click(p, '建立本地副本')
  await expect(button(p, '重新核对副本')).toBeVisible()
  await p.keyboard.press('Escape')
  const other = await sign('colleague', 1024)
  await expect(other.getByText('群组业务术语示范')).toHaveCount(0)
  await other.goto(original)
  await expect(other.locator('.feedback-error')).toBeVisible()
  await expect(other.getByText('家庭群组的唯一订购人')).toHaveCount(0)
  await other.context().close()
  console.log(
    'PASS PC independent create, import, lost request and receipt, conflict, restore, permissions and replica',
  )
  await negativeCases(p, original)
  await checkLateReceipt(p)
  await optionalImport(p)
  await binaryCheck(p)
  await suspendedDownload(p)
  await checkReview(p, ids[0].id)
  const participant = await sign('producer', 1440)
  await directoryChecks(participant)
  await participant.context().close()
  // Three actual app routes per type. Reuse the single authenticated context.
  const pages = await Promise.all(
    [1024, 1440, 1024].map(async (width) => {
      const tab = await p.context().newPage()
      tab.setDefaultTimeout(10000)
      await tab.setViewportSize({ width, height: 900 })
      tab.on('pageerror', (e) => errors.push(e.message))
      return tab
    }),
  )
  await Promise.all(
    pages.map(async (tab, n) => {
      for (const record of ids.filter((_, i) => i % pages.length === n)) {
        const { id, type } = record
        for (const [path, selector] of [
          ['view', '.lib-reading .typed-root'],
          ['edit', '.lib-files .typed-root'],
          ['history', '.lib-diff .typed-root'],
        ]) {
          await tab.goto(url + '/assets/' + path + '/' + id)
          await tab.locator(selector).first().waitFor()
          await expect(tab.locator('main .feedback-error')).toHaveCount(0)
          for (const width of [1024, 1440]) {
            await tab.setViewportSize({ width, height: width === 1024 ? 768 : 900 })
            const layout = await tab.evaluate(() => {
              const visible = Array.from(
                document.querySelectorAll(
                  'main :is(button,input:not([type=hidden]),textarea,.form-field,.object-actions)',
                ),
              ).filter((x) => x.getClientRects().length)
              const clipped = visible.filter(
                (el) => el.getBoundingClientRect().right > innerWidth + 2 && !el.closest('.typed-scroll'),
              )
              return {
                page: document.documentElement.scrollWidth <= innerWidth,
                overflow: clipped.map((el) => el.getAttribute('aria-label') || el.className),
              }
            })
            assert(layout.page, type + ' ' + path + ' ' + width)
            assert.deepEqual(
              layout.overflow,
              [],
              type + ' ' + path + ' ' + width + ' overflow ' + layout.overflow.join(),
            )
          }
          if (type === '02.01' && path === 'view') {
            await tab.getByRole('button', { name: /^ER 图/ }).click()
            await expect(tab.locator('.schema-pair')).toBeVisible()
            await snap(tab, 'nine-model-graph')
            await click(tab, 'DDL 预览')
            await expect(tab.locator('.typed-model pre')).toContainText('CREATE TABLE')
          }
          if (['02.01', '03.02', '05.03', '05.01', '07.04'].includes(type))
            await snap(tab, 'nine-' + type + '-' + path)
          if (path === 'edit') await editTyped(tab, type)
        }
        console.log('PASS PC', type, 'read edit history')
      }
    }),
  )
  assert.deepEqual(errors, [])
  console.log('PASS 50 types on authenticated PC routes')
} catch (error) {
  if (page && shots) await page.screenshot({ path: join(shots, 'nine-error.png') })
  throw error
} finally {
  await browser.close()
}
