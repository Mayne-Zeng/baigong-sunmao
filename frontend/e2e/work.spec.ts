import { logout } from './auth'
import { pick } from './select'
import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'
export const fill = (p: Page, name: string, value: string) =>
  p.getByLabel(name, { exact: true }).filter({ visible: true }).fill(value)
export const press = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
test('错误密码、管理员重置后首次改密和跨窗口退出', async ({ page, context }) => {
  await page.goto('/')
  await fill(page, '账号', 'product')
  await fill(page, '密码', 'wrong')
  await press(page, '登录工作台')
  await expect(page.getByRole('alert')).toContainText('无效')
  await login(page, 'admin')
  await press(page, '更多操作 · member')
  await press(page, '重置密码')
  await fill(page, '重置依据', '合成账号重置')
  await fill(page, '新临时密码', 'initial-member')
  await press(page, '重置密码')
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('待改密')
  await logout(page)
  await expect(page.getByLabel('账号', { exact: true })).toBeVisible()
  await login(page, 'member', 'initial-member')
  await fill(page, '新密码', 'synthetic-only')
  await press(page, '改密并进入')
  await expect(page.getByText('统一工作台').first()).toBeVisible()
  const tab = await context.newPage()
  await tab.goto('/products/p-1/releases/r2')
  await expect(tab.getByText('群组成员查询', { exact: true })).toBeVisible()
  // A background query can discover the ended session before this page receives the logout response.
  await page.route(
    '**/api/v1/session/logout',
    async (route) => {
      const response = await route.fetch()
      await page.evaluate(() => window.dispatchEvent(new Event('session-ended'))).catch(() => {})
      await route.fulfill({ response }).catch(() => {})
    },
    { times: 1 },
  )
  await logout(page)
  await expect(tab.getByRole('button', { name: '登录工作台', exact: true })).toBeVisible()
  await expect(tab.getByText('群组成员查询')).toHaveCount(0)
})
test('丢响应后按原命令查，旧稿合并前保留输入', async ({ page, context }) => {
  await login(page)
  await page.goto('/work')
  await page.route(
    '**/api/v1/intakes',
    async (route) => {
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  await fill(page, '新的想法', '一主三副')
  await press(page, '保存个人稿')
  await expect(page.getByText(/已查到原回执/)).toBeVisible()
  await expect(page.getByLabel('原话')).toHaveCount(1)
  const tab = await context.newPage()
  await tab.goto('/work')
  await fill(tab, '原话', '保留输入')
  await fill(page, '原话', '已有三名副号')
  await press(page, '保存修改')
  await expect(page.getByRole('status')).toContainText('已更新')
  await press(tab, '保存修改')
  await expect(tab.getByRole('alert')).toContainText('有更新')
  await press(tab, '载入更新并保留输入')
  await expect(tab.getByLabel('原话')).toHaveValue('保留输入')
  await tab.reload()
  await expect(tab.getByLabel('原话')).toHaveValue('已有三名副号')
})
test('产品管理内新建直达初始工作稿，负责人可在页签内定义能力', async ({ page }) => {
  await login(page)
  await page.goto('/')
  await page.getByRole('link', { name: '新建产品', exact: true }).first().click()
  await expect(page).toHaveURL(/products\/new$/)
  await fill(page, '产品名称', '成员服务')
  await fill(page, '业务范围', '成员上限')
  await expect(page.locator('header').first()).toContainText('新建产品')
  await press(page, '创建产品')
  await expect(page).toHaveURL(/\/editions\//)
  await expect(page.getByRole('heading', { name: '成员服务', exact: true })).toBeVisible()
  await expect(page.getByLabel('选择版本')).toHaveText('V1.0 · 工作稿')
  await expect(page.locator('header').first()).toContainText('产品管理')
  await press(page, '编辑基本信息')
  await fill(page, '业务范围', '群组内限定一主三副')
  await fill(page, '归属部门', '合成产品部')
  await fill(page, '维护团队', '产品组')
  await press(page, '保存修改')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('main')).toContainText('群组内限定一主三副')
  await press(page, '能力与资产')
  await fill(page, '一句话描述能力', '按群组查成员')
  await press(page, '起草能力')
  await fill(page, '能力名称', '成员查询')
  await press(page, '仅存入产品目录')
  await expect(page.getByRole('button', { name: '纳入 成员查询' })).toBeVisible()
})
test('管理员新增、授权和停用，个人登录不展示预置入口', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/accounts')
  await press(page, '新增账号')
  await fill(page, '登录名', 'local-one')
  await fill(page, '显示名称', '协作者')
  await fill(page, '临时密码', 'synthetic-only')
  await pick(page.getByLabel('人员归属'), 'product')
  await press(page, '创建账号')
  const summary = page.getByRole('row').filter({ hasText: '协作者' })
  for (const [reason, label, result] of [
    ['样例申请', '授权产品协作', '产品协作'],
    ['调整工作范围', '收回产品协作权限', '仅个人稿'],
    ['重新授权', '授权产品协作', '产品协作'],
  ] as const) {
    await summary.getByRole('button', { name: '赋权' }).click()
    await fill(page, '授权依据', reason)
    await press(page, label)
    await expect(summary).toContainText(result)
  }
  await press(page, '更多操作 · local-one')
  await press(page, '停用账号')
  await fill(page, '审批依据', '权限到期')
  await press(page, '停用')
  await expect(summary).toContainText('停用')
  await page.locator('.settings-tabs').getByText('操作记录').click()
  await page.getByRole('button', { name: '核对操作' }).first().click()
  await expect(page.getByText(/已留存 · grantRole/)).toBeVisible()
  await expect(page.getByText(/预置入口/)).toHaveCount(0)
})
test('未送达时可按原文原键重投，离线遮蔽', async ({ page, context }) => {
  await login(page)
  await page.goto('/work')
  await page.route('**/api/v1/intakes', (r) => r.abort(), { times: 1 })
  await fill(page, '新的想法', '核对原文')
  await press(page, '保存个人稿')
  await press(page, '原键补投')
  await expect(page.getByLabel('原话')).toHaveValue('核对原文')
  await expect(page.getByLabel('新的想法')).toHaveValue('')
  await context.setOffline(true)
  await expect(page.getByLabel('原话')).not.toBeVisible()
  await context.setOffline(false)
  await expect(page.getByLabel('原话')).toBeVisible()
})
test('未保存定义不能直接确认，跨窗口编辑同一产品保留原输入', async ({ page, context }) => {
  await login(page)
  await page.goto('/products/p-2')
  await fill(page, '一句话描述能力', '初稿')
  await press(page, '起草能力')
  await fill(page, '工作定义', '未保存的新输入')
  await expect(page.getByRole('button', { name: '确认能力' })).toHaveCount(0)
  const tab = await context.newPage()
  await tab.goto('/products/p-2')
  await press(tab, '编辑基本信息')
  await fill(tab, '业务范围', '暂存内容')
  await press(page, '编辑基本信息')
  await fill(page, '业务范围', '已保存的新范围')
  await press(page, '保存修改')
  await expect(page.locator('main')).toContainText('已保存的新范围')
  await press(tab, '保存修改')
  await expect(tab.getByRole('alert').first()).toContainText(/更新|冲突|修改/)
  await expect(tab.getByLabel('业务范围', { exact: true })).toHaveValue('暂存内容')
  await expect(tab.getByLabel('工作定义')).toHaveValue('初稿')
})
test('保存期间继续输入，原回执不清空新稿', async ({ page }) => {
  await login(page)
  await page.goto('/work')
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  await page.route('**/api/v1/intakes', async (route) => {
    await gate
    await route.continue()
  })
  await fill(page, '新的想法', '第一稿')
  await press(page, '保存个人稿')
  await fill(page, '新的想法', '第二稿')
  release()
  await expect(page.getByLabel('原话')).toHaveValue('第一稿')
  await expect(page.getByLabel('新的想法')).toHaveValue('第二稿')
})

test('首页登录只跳转一次，导航数据延迟时不被本标签身份刷新覆盖', async ({ page }) => {
  let roots = 0
  page.on('request', (req) => {
    if (req.isNavigationRequest() && new URL(req.url()).pathname === '/') roots++
  })
  await page.route(
    '**/api/sample/navigation',
    async (route) => {
      const response = await route.fetch()
      await new Promise((resolve) => setTimeout(resolve, 180))
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await login(page)
  await expect(page).toHaveURL(/\/products\/p-1\/releases\/r2$/)
  await expect(page.getByRole('main').getByRole('button', { name: /^产品公共/ })).toBeVisible()
  expect(roots).toBe(1)
})
test('本人通用偏好独立于项目，切换用户不显示，清除后旧记录无法恢复', async ({ page: p }) => {
  await login(p)
  await p.goto('/accounts')
  await pick(p.getByLabel('通用偏好', { exact: true }), '优先查看原文位置')
  await press(p, '明确保存偏好')
  await expect(p.getByRole('button', { name: '删除偏好' })).toBeVisible()
  await pick(p.getByLabel('通用偏好', { exact: true }), '显示原文定位和修订')
  await press(p, '更新偏好')
  await expect(p.getByRole('status')).toContainText('修改本人')
  await p.reload()
  await expect(p.getByLabel('通用偏好', { exact: true })).toHaveAttribute('data-value', '显示原文定位和修订')
  await p.goto('/assets')
  await expect(p.getByRole('main').getByRole('button', { name: '修订', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await p.goto('/accounts')
  const { switchUser } = await import('./journeys')
  await switchUser(p, 'project')
  await expect(p.getByLabel('通用偏好', { exact: true })).toHaveAttribute('data-value', '')
  await switchUser(p, 'product')
  await press(p, '删除偏好')
  await expect(p.getByRole('button', { name: '明确保存偏好' })).toBeVisible()
  await p.reload()
  await expect(p.getByLabel('通用偏好', { exact: true })).toHaveAttribute('data-value', '')
})
test('工作定义可更新，责任移交后旧维护人失去写入入口', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-2')
  await fill(p, '一句话描述能力', '订单核对')
  await press(p, '起草能力')
  await fill(p, '工作定义', '付款后核对原订单')
  await press(p, '更新定义')
  await expect(p.getByRole('button', { name: '确认能力' })).toBeVisible()
  await p.locator('.product-more > summary').click()
  await p.getByText('移交维护责任').click()
  await pick(p.getByLabel('接任人'), 'project')
  await fill(p, '交接依据', '轮值变更')
  await press(p, '确认移交')
  await press(p, '取消')
  await expect(p.getByRole('button', { name: '起草能力' })).toBeVisible()
  await press(p, '确认移交')
  await press(p, '移交产品')
  await expect(p.locator('.notice[role=status]')).toContainText('已移交')
  await expect(p.getByRole('button', { name: '起草能力' })).toHaveCount(0)
})
