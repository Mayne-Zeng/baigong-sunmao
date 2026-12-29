import { expect, test } from '@playwright/test'
import { login } from './auth'
import { localPasswords } from '../mock/localAccounts'

test('登录页在 PC 上居中，两种方式等分，企业登录不提交账号', async ({ page }) => {
  let writes = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/session/login')) writes++
  })
  await page.goto('/')
  const personal = page.getByRole('tab', { name: '个人账号' })
  const company = page.getByRole('tab', { name: '企业登录' })
  const name = page.getByLabel('账号', { exact: true }),
    pass = page.getByLabel('密码', { exact: true })
  await expect(name).toHaveValue('admin')
  await expect(pass).toHaveValue('')
  await expect(page.getByText('工作台管理员')).toBeVisible()
  await expect(page.getByText(/临时示例|预置账号|本机体验账号|复制临时密码/)).toHaveCount(0)
  const submit = page.getByRole('button', { name: '登录工作台' })
  await expect(submit.locator('svg')).toHaveCount(0)
  await expect(submit).toHaveCSS('height', '48px')
  for (const width of [960, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    const box = await submit.boundingBox(),
      a = await personal.boundingBox(),
      b = await company.boundingBox()
    expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThan(1)
    expect(Math.abs(a!.width - b!.width)).toBeLessThan(0.1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await name.fill('member')
  await pass.fill('preview-only')
  await page.getByRole('button', { name: '显示密码' }).click()
  await expect(pass).toHaveAttribute('type', 'text')
  await personal.press('ArrowRight')
  await expect(company).toBeFocused()
  await expect(page.getByText('企业登录暂未开放')).toBeVisible()
  await expect(submit).toBeHidden()
  await company.press('Enter')
  await page.getByRole('button', { name: '使用个人账号' }).click()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('member')
  await expect(pass).toHaveValue('preview-only')
  await expect(pass).toHaveAttribute('type', 'password')
  expect(writes).toBe(0)
})
test('个人账号按契约登录，失败时不合榫，管理员不隐式取得产品权限', async ({ page }) => {
  await page.goto('/')
  const pass = page.getByLabel('密码', { exact: true })
  await pass.fill('invalid-password')
  await pass.press('Enter')
  await expect(page.getByRole('alert')).toContainText('无效')
  await expect(page.locator('.joined')).toHaveCount(0)
  await pass.fill(localPasswords().admin)
  const call = page.waitForRequest((r) => r.url().endsWith('/session/login'))
  await pass.press('Enter')
  expect((await call).postDataJSON().method).toBe('personal')
  await page.locator('.login-page.joined').waitFor({ state: 'attached' })
  await expect(page).toHaveURL(/\/work$/)
  await page.getByRole('main').getByRole('link', { name: '账号管理' }).click()
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(page.getByRole('row').filter({ hasText: /工作台管理员.*admin.*系统管理员/ })).toBeVisible()
  const ctx = await (await page.request.get('/api/sample/context')).json()
  expect(ctx.actor).toMatchObject({ role: 'admin', admin: true, writer: false })
  expect(ctx.actor).not.toHaveProperty('digest')
  expect(ctx).not.toHaveProperty('samples')
  expect((await page.request.get('/api/v1/products/p-1')).status()).toBe(403)
  await expect(page.getByRole('link', { name: '产品管理', exact: true })).toHaveCount(0)
})
for (const actor of ['product', 'project', 'member'] as const) {
  test(actor + ' 以个人账号登录并回读独立身份，减少动效时跳过合榫', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    let joined = false
    await page.exposeFunction('recordJoin', () => {
      joined = true
    })
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('.login-page.joined'))
          (window as unknown as { recordJoin: () => void }).recordJoin()
      }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true })
    })
    await login(page, actor)
    const result = await (await page.request.get('/api/sample/context')).json()
    expect(result.actor).toMatchObject({
      id: actor,
      role: 'member',
      businessRoles: actor === 'member' ? [] : actor === 'project' ? ['project', 'product'] : ['product', 'project'],
      kind: 'personal',
      admin: false,
    })
    expect((await page.request.get('/api/v1/login-policy')).status()).toBe(403)
    await page.goto('/accounts')
    await expect(page.getByRole('heading', { name: '个人中心' })).toBeVisible()
    await expect(page.getByRole('button', { name: '创建账号' })).toHaveCount(0)
    expect(joined).toBe(false)
  })
}

test('标志加载完成后登录操作保持原位', async ({ page }) => {
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/sunmao-lockup.svg', async (route) => {
    await hold
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const submit = page.getByRole('button', { name: '登录工作台' })
  const before = await submit.boundingBox()
  release()
  await page.locator('.login-box h1 img').evaluate((image: HTMLImageElement) => image.decode())
  expect(await submit.boundingBox()).toEqual(before)
})

test('登录页原位检查服务，刷新、Esc 和点击外部均保留输入', async ({ page }) => {
  let probes = 0
  let submissions = 0
  let ready = true
  page.on('request', (request) => {
    if (request.method() === 'POST') submissions++
  })
  await page.route('**/internal/health/ready', async (route) => {
    probes++
    await route.fulfill({
      status: ready ? 200 : 503,
      json: { status: ready ? 'UP' : 'DOWN', assistant: 'UNAVAILABLE' },
    })
  })
  await page.goto('/accounts')
  const address = page.url()
  const name = page.getByLabel('账号', { exact: true })
  const password = page.getByLabel('密码', { exact: true })
  await name.fill('member')
  await password.fill('preview-only')
  const trigger = page.getByRole('button', { name: '服务状态' })
  const panel = page.getByRole('dialog', { name: '服务状态' })
  expect(probes).toBe(0)
  await trigger.press('Enter')
  await expect(panel.getByText('已就绪')).toBeVisible()
  await expect(panel).toContainText('未接入')
  await expect(panel).toContainText('上次检查')
  await expect(page).toHaveURL(address)
  for (const width of [1440, 1024, 960]) {
    await page.setViewportSize({ width, height: 768 })
    await expect
      .poll(async () => {
        const box = await panel.boundingBox()
        const anchor = await trigger.boundingBox()
        const form = await page.locator('.login-box').boundingBox()
        return (
          !!box &&
          !!anchor &&
          !!form &&
          box.y >= 0 &&
          box.y + box.height <= anchor.y &&
          Math.abs(box.x + box.width - anchor.x - anchor.width) < 1 &&
          box.x > form.x + form.width &&
          box.width <= 300
        )
      })
      .toBe(true)
  }
  const refresh = panel.getByRole('button', { name: '刷新' })
  await refresh.hover()
  await expect(page.getByRole('tooltip')).toHaveText('重新检查服务状态')
  ready = false
  await refresh.click()
  await expect(panel.getByText('连接异常')).toBeVisible()
  await expect(panel.getByRole('alert')).toContainText('数据库或缓存暂不可用')
  await expect(panel).not.toContainText('已就绪')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(trigger).toBeFocused()
  ready = true
  const count = probes
  await trigger.click()
  await expect(panel.getByText('已就绪')).toBeVisible()
  expect(probes).toBeGreaterThan(count)
  await name.click()
  await expect(panel).toHaveCount(0)
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('member')
  await expect(password).toHaveValue('preview-only')
  await expect(page).toHaveURL(address)
  expect(submissions).toBe(0)
})

test('登录浮层区分请求失败、浏览器离线和未配置，恢复后重新检查', async ({ page, context }) => {
  let available = false
  await page.route('**/internal/health/ready', (route) =>
    available
      ? route.fulfill({ status: 503, json: { status: 'UNCONFIGURED', assistant: 'UNAVAILABLE' } })
      : route.abort(),
  )
  await page.goto('/')
  await page.getByRole('button', { name: '服务状态' }).click()
  const panel = page.getByRole('dialog', { name: '服务状态' })
  await expect(panel.getByText('连接失败')).toBeVisible()
  await expect(panel).toContainText('无法连接后端')
  available = true
  await panel.getByRole('button', { name: '刷新' }).click()
  await expect(panel.getByText('未配置')).toBeVisible()
  await context.setOffline(true)
  try {
    await expect(panel).toContainText('浏览器离线')
    await expect(panel.getByRole('button', { name: '刷新' })).toBeDisabled()
    await expect(panel).not.toContainText('已连接')
  } finally {
    await context.setOffline(false)
  }
  await expect(panel.getByText('已连接')).toBeVisible()
  await expect(panel.getByText('未配置')).toBeVisible()
})

test('重新检查期间清除上次失败原因及更早的就绪状态', async ({ page }) => {
  const endpoint = '**/internal/health/ready'
  await page.route(endpoint, (route) => route.fulfill({ json: { status: 'UP', assistant: 'AVAILABLE' } }))
  await page.goto('/')
  await page.getByRole('button', { name: '服务状态' }).click()
  const panel = page.getByRole('dialog', { name: '服务状态' })
  const refresh = panel.getByRole('button', { name: '刷新' })
  await expect(panel.getByText('已就绪')).toBeVisible()
  await page.route(endpoint, (route) => route.abort(), { times: 1 })
  await refresh.click()
  await expect(panel.getByText('连接失败')).toBeVisible()
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    endpoint,
    async (route) => {
      await wait
      await route.fallback()
    },
    { times: 1 },
  )
  await refresh.click()
  try {
    await expect(panel.getByRole('button', { name: '检查中' })).toBeDisabled()
    expect(await panel.innerText()).not.toMatch(/连接失败|无法连接后端|已就绪/)
    await expect(panel.getByText('正在检查')).toHaveCount(3)
  } finally {
    release()
  }
  await expect(panel.getByText('已就绪')).toBeVisible()
})
