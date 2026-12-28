// Invoked by dev/verify-identity.py against its disposable deployment. No trace stores form data.
import { chromium, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const { SUNMAO_UI: url, SUNMAO_TEST_PASSWORD: password, SUNMAO_SCREENSHOTS: shots } = process.env
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
assert(password)
const browser = await chromium.launch()
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const fill = (page, name, text) => page.getByLabel(name, { exact: true }).fill(text)
const samples = []
const errors = []
function watch(page) {
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/sample/')) samples.push(r.method())
  })
}
async function sign(page, user, secret) {
  await page.goto(url + '/accounts')
  await fill(page, '账号', user)
  await fill(page, '密码', secret)
  await page.getByLabel('密码', { exact: true }).press('Enter')
}
async function snap(page, name) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (shots) await page.screenshot({ path: join(shots, name + '.png') })
}
try {
  const admin = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  watch(admin)
  await sign(admin, 'lead', password)
  await expect(admin.getByRole('table', { name: '成员账号' })).toBeVisible()
  await expect(admin.getByText('企业目录', { exact: true })).toHaveCount(0)
  await expect(admin.getByRole('row').filter({ hasText: 'preset1' })).toContainText('限制待核')
  await snap(admin, 'accounts')
  await button(admin, '新增账号')
  await button(admin, '创建账号')
  await expect(admin.getByLabel('登录名', { exact: true })).toBeFocused()
  await snap(admin, 'validation')
  const temporary = randomUUID()
  await fill(admin, '登录名', 'pc-user')
  await fill(admin, '显示名称', '协作成员')
  let creations = 0
  admin.on('request', (r) => {
    if (r.url().endsWith('/people') && r.method() === 'POST') creations++
  })
  await fill(admin, '责任人编号', 'invalid owner')
  await fill(admin, '临时密码', '长'.repeat(25))
  await button(admin, '创建账号')
  await expect(admin.getByText(/最多 160 位/)).toBeVisible()
  await expect(admin.getByLabel('临时密码', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(admin.locator('.field-hint').filter({ hasText: '最多 72 字节' })).toBeVisible()
  assert.equal(creations, 0)
  await fill(admin, '责任人编号', 'pc-owner')
  await fill(admin, '临时密码', temporary)
  await button(admin, '创建账号')
  const row = admin.getByRole('row').filter({ hasText: 'pc-user' })
  await expect(row).toContainText('待改密')
  await row.getByText('编辑').click()
  await fill(admin, '显示名称', '联验成员')
  await button(admin, '保存修改')
  await expect(row).toContainText('联验成员')
  // Drop the response after a real commit. The PC must consult the original key once.
  let lookups = 0
  admin.on('request', (r) => {
    if (r.url().endsWith('/commands/lookup')) lookups++
  })
  await admin.route(
    '**/people/*/roles',
    async (route) => {
      assert.equal((await route.fetch()).status(), 200)
      await route.abort()
    },
    { times: 1 },
  )
  await row.getByText('赋权').click()
  await fill(admin, '授权依据', '联验协作')
  await button(admin, '授权产品协作')
  await expect(row).toContainText('产品协作')
  assert.equal(lookups, 1)
  await row.getByText('赋权').click()
  await button(admin, '独立核验')
  await fill(admin, '授权依据', '核实资格')
  const keys = []
  await admin.route('**/people/*/roles', async (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length === 1) await route.abort()
    else await route.continue()
  })
  await button(admin, '授权独立核验')
  await expect(admin.getByText(/结果待核。恢复连接后/)).toBeVisible()
  assert.equal(keys.length, 1)
  await button(admin, '核对原回执')
  await expect.poll(() => lookups).toBe(3)
  assert.equal(keys.length, 1)
  await button(admin, '原键补投')
  await expect.poll(() => keys.length).toBe(2)
  assert(keys[0] && keys[0] === keys[1])
  await expect(row).toContainText('独立核验')
  await row.getByText('赋权').click()
  await fill(admin, '授权依据', '收回协作')
  let withdrawals = 0
  admin.on('request', (r) => {
    if (r.url().endsWith('/restrictions')) withdrawals++
  })
  await button(admin, '收回产品协作权限')
  const warning = admin.getByRole('alertdialog')
  await expect(warning.getByText('取消')).toBeFocused()
  await admin.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  assert.equal(withdrawals, 0)
  await button(admin, '收回产品协作权限')
  await button(warning, '确认收回')
  await expect.poll(() => withdrawals).toBe(1)
  await expect(row).not.toContainText('独立核验')
  const members = await browser.newContext({ viewport: { width: 1024, height: 768 } })
  const member = await members.newPage()
  watch(member)
  await sign(member, 'pc-user', temporary)
  await expect(member.getByText('首次使用，请修改密码')).toBeVisible()
  await snap(member, 'first-change')
  await fill(member, '新密码', '长'.repeat(25))
  await button(member, '改密并进入')
  await expect(member.getByLabel('新密码', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(member.locator('.field-hint').filter({ hasText: '最多 72 字节' })).toBeVisible()
  await fill(member, '新密码', randomUUID())
  await button(member, '改密并进入')
  await expect(member.getByRole('heading', { name: '个人中心', exact: true })).toBeVisible()
  await snap(member, 'profile')
  await member.reload()
  await expect(member.getByText('登录安全', { exact: true }).first()).toBeVisible()
  await expect(member.getByRole('table', { name: '成员账号' })).toHaveCount(0)
  const tab = await member.context().newPage()
  watch(tab)
  await tab.goto(url + '/profile')
  await expect(tab.getByRole('heading', { name: '个人中心', exact: true })).toBeVisible()
  await button(tab, '个人菜单 · 联验成员')
  await button(tab, '退出登录')
  for (const page of [member, tab])
    await expect(page.getByRole('button', { name: '登录工作台' })).toBeVisible()
  await admin.reload()
  await expect(row).toContainText('已启用')
  for (const state of ['停用', '启用', '停用']) {
    await button(admin, '更多操作 · pc-user')
    await button(admin, state + '账号')
    await fill(admin, '审批依据', '账号状态核对')
    await button(admin, state)
    await expect(row).toContainText('已' + state)
  }
  await button(admin, '更多操作 · pc-user')
  await button(admin, '删除账号')
  await fill(admin, '删除依据', '联验账号退出')
  await admin.getByLabel(/已核对账号及维护责任/).check()
  await button(admin, '确认删除')
  await expect(row).toHaveCount(0)
  await admin.getByRole('link', { name: '操作记录', exact: true }).click()
  await admin.getByText('核对操作', { exact: true }).first().click()
  await expect(admin.getByText(/已留存/)).toBeVisible()
  await snap(admin, 'history')
  await admin.getByRole('link', { name: '工作台配置', exact: true }).click()
  await fill(admin, '工作台名称', '联验工作台')
  await button(admin, '保存配置')
  await expect(admin.getByRole('link', { name: '联验工作台', exact: true })).toBeVisible()
  await button(admin, '关闭入口')
  await button(admin.getByRole('alertdialog'), '关闭入口')
  await expect(admin.getByRole('button', { name: '开启入口' })).toBeVisible()
  await admin.reload()
  await expect(admin.getByRole('button', { name: '开启入口' })).toBeVisible()
  await button(admin, '开启入口')
  await expect(admin.getByRole('button', { name: '关闭入口' })).toBeVisible()
  assert.deepEqual(samples, [])
  assert.deepEqual(errors, [])
  console.log('PC identity, lost response, grant, withdrawal, lifecycle and two-tab logout passed')
} finally {
  await browser.close()
}
