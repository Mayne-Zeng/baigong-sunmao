import { test, expect, type Page } from '@playwright/test'
import { login, userMenu, logout } from './auth'
import { pick } from './select'
function actions(p: Page) {
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const link = (name: string) => p.locator('.settings-tabs').getByRole('link', { name, exact: true }).click()
  const fill = (name: string, text: string) => p.getByLabel(name, { exact: true }).fill(text)
  const choose = (name: string, value: string) => pick(p.getByRole('combobox', { name, exact: true }), value)
  const row = (name: string) => p.getByRole('row').filter({ hasText: name })
  return { click, link, fill, choose, row }
}
test('设置页的个人卡片悬停和展开时只显示一层底色', async ({ page }) => {
  await login(page, 'admin')
  const card = page.locator('.user-card')
  const trigger = card.getByRole('button')
  const gear = card.getByRole('link', { name: '系统设置' })
  const transparent = 'rgba(0, 0, 0, 0)'
  await expect(gear).toHaveAttribute('data-active', 'true')
  await trigger.hover()
  await expect(card).not.toHaveCSS('background-color', transparent)
  await expect(trigger).toHaveCSS('background-color', transparent)
  await expect(gear).toHaveCSS('background-color', transparent)
  await userMenu(page)
  await gear.hover()
  await expect(card).not.toHaveCSS('background-color', transparent)
  await expect(gear).toHaveCSS('background-color', transparent)
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(card).toHaveCSS('background-color', transparent)
  await expect(gear).not.toHaveCSS('background-color', transparent)
})
test('个人卡片快捷操作、收起归焦和系统设置直达，普通成员无管理入口', async ({ page: p }) => {
  await login(p, 'member')
  const card = p.locator('.user-card')
  await expect(card.getByRole('button')).toHaveCount(1)
  await expect(card.getByRole('link')).toHaveCount(1)
  await expect(p.getByRole('button', { name: '退出登录' })).toHaveCount(0)
  const menu = await userMenu(p)
  await expect(menu.getByRole('button', { name: '退出登录' })).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(card.getByRole('button')).toBeFocused()
  await (await userMenu(p)).getByRole('link', { name: '修改密码' }).click()
  await expect(p.getByLabel('新密码', { exact: true })).toBeVisible()
  await card.getByRole('link', { name: '系统设置' }).click()
  await expect(p.getByRole('heading', { name: '设置', exact: true })).toBeVisible()
  await expect(p.getByRole('button', { name: '保存配置' })).toHaveCount(0)
  await expect(p.getByRole('link', { name: '账号管理' })).toHaveCount(0)
  await p.goto('/settings/models')
  await expect(p.getByRole('alert')).toContainText('管理权限')
  expect((await p.request.get('/api/sample/registry')).status()).toBe(403)
  await logout(p)
})
test('个人账号创建、按角色检索、编辑、授权、启停与删除并保留历史登录名', async ({ page: p }) => {
  const { click, fill, row, choose } = actions(p)
  await login(p, 'admin')
  await click('新增账号')
  await fill('登录名', 'sample-person')
  await fill('显示名称', '新协作者')
  await fill('临时密码', 'sample-phrase')
  await click('创建账号')
  const record = row('sample-person')
  await expect(record).toContainText('待改密')
  await record.getByText('编辑').click()
  await fill('显示名称', '联验专员')
  await click('保存修改')
  await expect(record).toContainText('联验专员')
  await record.getByText('赋权').click()
  await choose('系统角色', 'admin')
  await p.getByRole('checkbox', { name: '项目负责人' }).check()
  await fill('授权依据', '指定项目职责')
  await click('保存角色')
  await expect(record).toContainText('系统管理员')
  await expect(record).toContainText('项目负责人')
  await choose('业务角色筛选', 'project')
  await fill('搜索账号', '联验')
  await expect(p.locator('tbody tr')).toHaveCount(1)
  await record.getByText('赋权').click()
  await p.getByRole('checkbox', { name: '产品负责人' }).check()
  await fill('授权依据', '同时负责产品')
  await click('保存角色')
  await expect(record).toContainText('产品负责人')
  await expect(record).toContainText('项目负责人')
  await record.getByText('赋权').click()
  await expect(p.getByRole('dialog')).not.toContainText('独立核验')
  await choose('系统角色', 'member')
  await p.getByRole('checkbox', { name: '产品负责人' }).uncheck()
  await fill('授权依据', '只保留项目角色')
  await click('保存角色')
  await click('确认收回')
  await expect(record).not.toContainText('产品负责人')
  await expect(record).not.toContainText('系统管理员')
  await expect(record).toContainText('项目负责人')
  for (const action of ['停用', '启用']) {
    await click('更多操作 · sample-person')
    await click(action + '账号')
    await fill('操作依据', '状态联验')
    await click(action)
    await expect(record).toContainText(action === '停用' ? '已停用' : '待改密')
  }
  await click('更多操作 · sample-person')
  await click('删除账号')
  await fill('删除依据', '合成账号退出')
  await p.getByLabel(/已核对账号及维护责任/).check()
  await click('确认删除')
  await expect(p.getByText('没有匹配的账号。', { exact: false })).toBeVisible()
  await p.reload()
  await expect(record).toHaveCount(0)
  await expect(p.getByText('sample-person', { exact: true })).toHaveCount(0)
  await click('新增账号')
  await fill('登录名', 'sample-person')
  await fill('显示名称', '历史同名')
  await fill('临时密码', 'sample-phrase')
  await click('创建账号')
  await expect(p.getByRole('dialog').getByRole('alert')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.getByRole('alert')).toHaveCount(0)
})
test('LDAP 目录同步幂等，企业账号隐藏生命周期操作，只能调整本地授权', async ({ page: p }) => {
  const { click, choose, row, fill } = actions(p)
  await login(p, 'admin')
  for (let i = 0; i < 2; i++) {
    await click('企业目录')
    await p.getByLabel(/已核对演示账号/).check()
    await click('同步演示账号')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await expect(p.locator('tbody tr')).toHaveCount(6)
  }
  await choose('账号类型筛选', 'ldap')
  await expect(p.locator('tbody tr')).toHaveCount(2)
  const user = row('ldap-delivery')
  await expect(user.getByRole('button', { name: /编辑|删除|更多操作|重置|停用/ })).toHaveCount(0)
  await user.getByText('赋权').click()
  await expect(p.getByRole('dialog')).toContainText('由企业目录维护')
  await expect(p.getByRole('combobox', { name: '系统角色' })).toBeDisabled()
  await p.getByRole('checkbox', { name: '项目负责人' }).check()
  await fill('授权依据', '参与项目')
  await click('保存角色')
  await expect(user).toContainText('项目负责人')
  await p.reload()
  await expect(user).toContainText('企业账号')
  await logout(p)
  await login(p, 'product')
  await p.goto('/products/p-2')
  await p.getByRole('button', { name: '更多', exact: true }).click()
  await p.getByText('移交维护责任').click()
  await p.getByLabel('接任人').click()
  await expect(p.getByRole('option').filter({ hasText: '项目负责人' })).toBeVisible()
  await expect(p.getByRole('listbox').locator('[data-value="ldap-delivery"]')).toHaveCount(0)
})
test('供应商下登记模型，按组选择主备，使用中的模型不能停供，工作台配置刷新回读', async ({ page: p }) => {
  const { click, fill, link, choose } = actions(p)
  await login(p, 'admin')
  await link('供应商与模型')
  await click('添加供应商')
  await fill('Provider ID', 'review-gateway')
  await fill('供应商名称', '本机测试网关')
  await fill('服务地址', 'https://example.org/v1?test=invalid')
  await click('保存供应商')
  await expect(p.getByLabel('服务地址', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await fill('服务地址', 'https://models.example.org/v1')
  await fill('凭据环境变量名', 'MODEL_API_KEY')
  await click('保存供应商')
  await expect(p.getByRole('heading', { name: '本机测试网关' })).toBeVisible()
  await click('添加模型')
  await fill('模型显示名称', '评审模型')
  await fill('模型标识', 'review-model')
  await fill('上下文窗口', '8192')
  await fill('最大输出', '1024')
  await p.getByLabel('支持工具调用').check()
  await click('保存模型')
  await expect(p.locator('.provider-model')).toContainText('review-model')
  let duplicateRegistrations = 0
  p.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/models')) duplicateRegistrations++
  })
  await link('模型策略')
  await choose('默认主模型', '评审模型')
  const written = p.waitForResponse(
    (r) => r.url().endsWith('/api/v1/models/default') && r.request().method() === 'POST',
  )
  await click('更新配置')
  expect((await written).ok()).toBeTruthy()
  await expect(p.locator('.effective-policy')).toContainText(/当前模型.*评审模型/)
  await p.reload()
  await expect(p.locator('.effective-policy')).toContainText(/当前模型.*评审模型/)
  expect(duplicateRegistrations).toBe(0)
  await link('供应商与模型')
  await p.locator('.registry aside').getByText('本机测试网关').click()
  await click('停用供应商')
  await expect(p.getByRole('alert')).toContainText('正在使用的模型')
  await link('工作台配置')
  await fill('工作台名称', '样例事业部')
  await fill('工作台公告', '本周核对版本清单')
  await choose('会话有效期', '120')
  await click('保存配置')
  await expect(p.getByRole('link', { name: '样例事业部' })).toBeVisible()
  await p.reload()
  await expect(p.getByLabel('会话有效期')).toHaveAttribute('data-value', '120')
  await expect(p.locator('.workspace-announcement')).toHaveText('本周核对版本清单')
})
test('新增个人账号首次改密后可登录，撤销账号后历史登录不再生效', async ({ page: p }) => {
  const { click, fill, row } = actions(p)
  await login(p, 'admin')
  await click('新增账号')
  await fill('登录名', 'new-person')
  await fill('显示名称', '个人账号联验')
  await fill('临时密码', 'sample-initial-only')
  await click('创建账号')
  await expect(row('new-person')).toContainText('待改密')
  await logout(p)
  await p.goto('/')
  await fill('账号', 'new-person')
  await fill('密码', 'sample-initial-only')
  await click('登录工作台')
  await fill('新密码', 'sample-changed-only')
  await click('改密并进入')
  await expect(p.getByRole('heading', { name: '我的工作' })).toBeVisible()
  await expect(p.getByRole('link', { name: '产品管理', exact: true })).toHaveCount(0)
  await logout(p)
  await login(p, 'admin')
  await click('更多操作 · new-person')
  await click('删除账号')
  await fill('删除依据', '联验结束')
  await p.getByLabel(/已核对账号及维护责任/).check()
  await click('确认删除')
  await expect(row('new-person')).toHaveCount(0)
  await logout(p)
  await fill('账号', 'new-person')
  await fill('密码', 'sample-changed-only')
  await click('登录工作台')
  await expect(p.getByRole('alert')).toContainText('无效')
})

test('协作成员可在助手查看本人用量，不能修改系统模型策略', async ({ page }) => {
  await login(page, 'member')
  await page.getByRole('button', { name: '智能助手', exact: true }).click()
  await page.getByRole('link', { name: '完整会话' }).click()
  const usage = page.waitForResponse((r) => r.url().endsWith('/api/v1/models/usage'))
  await page.getByRole('button', { name: '模型与智能体' }).click()
  expect((await usage).status()).toBe(200)
  await expect(page.getByText(/本人发起.*次调用/)).toBeVisible()
  await expect(page.getByRole('button', { name: '更新配置' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '管理模型配置' })).toHaveCount(0)
})

test('工作台配置冲突时保留本页改动，并载入其他标签页更新的字段', async ({ page, context }) => {
  await login(page, 'admin')
  const { link, fill, choose, click } = actions(page)
  await link('工作台配置')
  await fill('工作台名称', '本页待保存')
  await choose('会话有效期', '120')
  const other = await context.newPage()
  await other.goto('/settings/workspace')
  await actions(other).fill('工作台名称', '另一页已提交')
  await actions(other).fill('工作台公告', '另一页公告')
  await actions(other).click('保存配置')
  await expect(other.getByRole('link', { name: '另一页已提交' })).toBeVisible()
  await click('保存配置')
  await click('载入更新并保留输入')
  await expect(page.getByRole('link', { name: '另一页已提交' })).toBeVisible()
  await expect(page.getByLabel('工作台名称', { exact: true })).toHaveValue('本页待保存')
  await expect(page.getByLabel('会话有效期')).toHaveAttribute('data-value', '120')
  await expect(page.getByLabel('工作台公告')).toHaveValue('另一页公告')
  let release!: () => void
  const saving = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/sample/actions/workspace-config',
    async (route) => {
      await saving
      await route.continue()
    },
    { times: 1 },
  )
  await click('保存配置')
  try {
    await expect(page.getByLabel('工作台名称')).toBeDisabled()
    await expect(page.getByLabel('会话有效期')).toBeDisabled()
  } finally {
    release()
  }
  await expect(page.getByRole('link', { name: '本页待保存' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('会话有效期')).toHaveAttribute('data-value', '120')
  await expect(page.locator('.workspace-announcement')).toHaveText('另一页公告')
})

test('模型策略收到其他页面的更新时保留尚未提交的选择', async ({ page, context }) => {
  await login(page, 'admin')
  await actions(page).link('模型策略')
  await actions(page).choose('助手指定模型', '本机主模型')
  const other = await context.newPage()
  await other.goto('/settings/policy')
  await actions(other).choose('备用模型', '')
  await actions(other).click('更新配置')
  await expect(other.locator('.effective-policy')).toContainText(/备用模型.*未配置/)
  await expect(page.locator('.effective-policy')).toContainText(/备用模型.*未配置/)
  await expect(page.getByLabel('备用模型', { exact: true })).toHaveAttribute('data-value', '')
  await expect(page.getByLabel('助手指定模型', { exact: true })).toHaveAttribute('data-value', '本机主模型')
})

test('账号弹窗断网遮蔽，恢复后保留非敏感输入，关闭时丢弃草稿', async ({ page, context }) => {
  await login(page, 'admin')
  const { click, fill, choose } = actions(page)
  await click('新增账号')
  await fill('登录名', 'sample-operator')
  await fill('显示名称', '测试操作员')
  await fill('临时密码', 'example-only')
  await choose('人员归属', 'member')
  await context.setOffline(true)
  await expect(page.locator('.offline-feedback')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByLabel('登录名', { exact: true })).toHaveValue('sample-operator')
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue('测试操作员')
  await expect(page.getByLabel('人员归属', { exact: true })).toHaveAttribute('data-value', 'member')
  await expect(page.getByLabel('临时密码', { exact: true })).toHaveValue('')
  await page.keyboard.press('Escape')
  await click('新增账号')
  await expect(page.getByLabel('登录名', { exact: true })).toHaveValue('')
})

test('账号编辑待核后断网重连，可在弹窗内核对并使用原键补投', async ({ page, context }) => {
  await login(page, 'admin')
  const { row, click, fill } = actions(page)
  await row('普通成员').filter({ hasText: 'member' }).getByText('编辑').click()
  await fill('显示名称', '核对后生效')
  await page.route('**/api/sample/actions/edit-account', (r) => r.abort(), { times: 1 })
  await click('保存修改')
  const dialog = page.getByRole('dialog')
  const lookup = dialog.getByRole('button', { name: '核对原回执' })
  const retry = dialog.getByRole('button', { name: '原键补投' })
  await expect(lookup).toBeVisible()
  await context.setOffline(true)
  await expect(dialog).toHaveCount(0)
  await context.setOffline(false)
  await expect(lookup).toBeVisible()
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route(
    '**/api/sample/actions/lookup',
    async (route) => {
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  await lookup.click()
  try {
    await expect(lookup).toBeDisabled()
    await expect(retry).toBeDisabled()
  } finally {
    resume()
  }
  await retry.click()
  await expect(dialog).toHaveCount(0)
  await expect(row('member')).toContainText('核对后生效')
})

test('另一标签更新同一账号后，重新载入可在原弹窗保留并提交姓名', async ({ page, context }) => {
  await login(page, 'admin')
  const edit = async (p: Page, name: string) => {
    await actions(p).row('member').getByText('编辑').click()
    await actions(p).fill('显示名称', name)
  }
  await edit(page, '本页姓名')
  const other = await context.newPage()
  await other.goto('/accounts')
  await edit(other, '另一标签姓名')
  await actions(other).click('保存修改')
  await expect(actions(other).row('member')).toContainText('另一标签姓名')
  await context.setOffline(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue('本页姓名')
  await actions(page).click('保存修改')
  await expect(page.getByRole('button', { name: '载入更新并保留输入' })).toBeVisible()
  let resume!: () => void
  const release = new Promise<void>((done) => {
    resume = done
  })
  await page.route(
    '**/api/sample/work',
    async (route) => {
      await release
      await route.continue()
    },
    { times: 1 },
  )
  try {
    await actions(page).click('载入更新并保留输入')
    await expect(page.getByRole('button', { name: '保存修改' })).toBeDisabled()
  } finally {
    resume()
  }
  await expect(page.getByRole('dialog')).toContainText('另一标签姓名')
  await expect(page.getByRole('button', { name: '保存修改' })).toBeEnabled()
  await expect(page.getByLabel('显示名称', { exact: true })).toHaveValue('本页姓名')
  await actions(page).click('保存修改')
  await expect(actions(page).row('member')).toContainText('本页姓名')
})

test('提交时锁定临时密码和确认，删除已生效但回执丢失时在原弹窗核对', async ({ page, context }) => {
  await login(page, 'admin')
  const { click, fill, row } = actions(page)
  const dialog = page.getByRole('dialog')
  const block = async (
    path: string,
    submit: string,
    field: ReturnType<Page['getByLabel']>,
    loseResponse = false,
  ) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      path,
      async (route) => {
        await gate
        if (!loseResponse) return route.continue()
        const reply = await route.fetch()
        expect(reply.ok()).toBeTruthy()
        await route.abort()
      },
      { times: 1 },
    )
    await click(submit)
    try {
      await expect(field).toBeDisabled()
    } finally {
      release()
    }
  }
  await click('新增账号')
  await fill('登录名', 'review-only')
  await fill('显示名称', '回执验证')
  await fill('临时密码', 'sample-only')
  await block('**/api/v1/people', '创建账号', page.getByLabel('临时密码', { exact: true }))
  await expect(row('review-only')).toBeVisible()
  await click('更多操作 · review-only')
  await click('删除账号')
  await fill('删除依据', '合成核验完成')
  const confirmation = page.getByLabel(/已核对账号及维护责任/)
  await confirmation.check()
  await page.route('**/api/sample/actions/lookup', (r) => r.abort(), { times: 1 })
  await block('**/api/sample/actions/delete-account', '确认删除', confirmation, true)
  const lookup = dialog.getByRole('button', { name: '核对原回执' })
  await expect(lookup).toBeVisible()
  await context.setOffline(true)
  await expect(dialog).toHaveCount(0)
  await context.setOffline(false)
  await expect(lookup).toBeVisible()
  await lookup.click()
  await expect(dialog).toHaveCount(0)
  await expect(row('review-only')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('已查到原回执')
})
