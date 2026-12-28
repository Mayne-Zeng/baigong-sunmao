import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'
import { pick } from './select'
import { publishFirst, grant } from './journeys'

test.describe('产品负责人在同一个产品上完成首版、回传和再发布', () => {
  test.describe.configure({ mode: 'serial' })
  let p: Page
  let product: string
  let first: string
  let project: string
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const fill = (name: string, text: string) => p.getByLabel(name, { exact: true }).fill(text)
  test.beforeAll(async ({ browser, baseURL }) => {
    p = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } })
  })
  test.afterAll(async () => {
    await p?.context().close()
  })
  test('发布并固定本产品首版', async () => {
    await login(p)
    await publishFirst(p)
    const parts = new URL(p.url()).pathname.split('/')
    product = parts[2]!
    first = parts[4]!
    expect(product).not.toBe('p-1')
    expect(first).toBeTruthy()
  })
  test('按首版登记项目和原任务，只回传一条明确授权的片段', async () => {
    await p.goto('/projects')
    await click('创建项目')
    await fill('项目名称', '业务服务试点')
    await fill('本期范围', '首期')
    await pick(p.getByLabel('接收整版'), first)
    await click('核对并登记')
    await p.locator('main').getByText('业务服务试点', { exact: true }).click()
    await p.getByText(/整版接收与组合核对/).click()
    project = p.url()
    await click('核对组合')
    await expect(p.getByText('当前组合核对通过')).toBeVisible()
    await fill('外部签收凭据', 'scope-service')
    await fill('凭据版本', 'V1.0')
    await p.getByLabel('同时核对本期批准范围').check()
    await fill('外部范围依据', 'phase-1')
    for (const name of ['群组成员查询', '群组成员变更']) await pick(p.getByLabel(name + ' 本期处理'), 'build')
    await click('登记接收依据')
    await click('确认本期固定范围')
    await fill('原任务编号', 'service-task')
    await click('绑定任务')
    await p.locator('summary').filter({ hasText: '核对实装' }).click()
    const modules = await p.getByText(/^仓库与提交/).innerText()
    await fill('实际加载版本', 'V1.0')
    await fill('实际加载标识', first)
    await fill('实装模块与提交', modules.replace(/^仓库与提交\s*/, ''))
    await click('登记实装')
    await expect(p.getByText('实装一致', { exact: true })).toBeVisible()
    await grant(p)
    await fill('原任务事件号', 'service-event')
    await fill('回传正文', '满员后再读取当前人数')
    await pick(p.getByLabel('涉及原件'), 'group-read-test')
    await p.getByLabel('允许提炼共享稿').check()
    await fill('允许共享的片段', '满员后再读取当前人数')
    await p.getByLabel('已在原任务确认').check()
    await click('确认回传成果')
    await p.getByRole('button', { name: /^回流记录/ }).click()
    await expect(p.getByText(/service-event · V1.0/)).toBeVisible()
  })
  test('采纳原回执，完成两项能力复测', async () => {
    await p.goto('/operations')
    await p.locator('summary').filter({ hasText: 'service-event' }).click()
    await p
      .locator('details[open]')
      .filter({ hasText: 'service-event' })
      .getByLabel('共享稿', { exact: true })
      .fill('满员后再读取当前人数')
    await click('确认脱敏候选')
    await click('开始处理')
    await fill('采纳理由', '补齐满员查询')
    await fill('新稿版本', 'V1.1')
    await click('采纳到新稿')
    await p.getByText(/打开采纳稿/).click()
    await expect(p.locator('main h1')).toHaveText('群组服务')
    await click('整版清单')
    for (const [i, name] of ['群组成员查询', '群组成员变更'].entries()) {
      const form = p.locator('form').filter({ has: p.getByLabel(name + '用例编号') })
      await form.waitFor()
      for (const box of await form.getByRole('checkbox').all()) await box.check()
      await pick(form.getByLabel('核验结论'), 'pass')
      await form.getByLabel('预期行为').fill('四人')
      await form.getByLabel('实际结果').fill('仍为四人')
      await fill(name + '用例编号', 'cycle-' + i)
      await form.getByRole('button', { name: '登记本能力复测' }).click()
      await expect(
        form
          .locator('..')
          .getByText('cycle-' + i)
          .first(),
      ).toBeVisible()
    }
    await expect(p.getByText('0 项待处理')).toBeVisible()
  })
  test('暂停来源时的预览在恢复后仍须重做，再发布后项目仍绑定首版', async () => {
    const draft = p.url()
    await p.goto(project)
    await click('交付智能体')
    await click('暂停回传')
    await expect(p.getByText('已暂停', { exact: true })).toBeVisible()
    await p.goto(draft)
    await click('整版清单')
    await expect(p.getByText(/采纳来源已失效/)).toBeVisible()
    const blocked = p.waitForResponse((r) => r.url().endsWith('/previews'))
    await click('预览整版')
    expect((await (await blocked).json()).eligible).toBe(false)
    await expect(p.getByText(/已预览 V1.1/)).toBeVisible()
    await p.goto(project)
    await grant(p)
    await expect(p.getByRole('button', { name: '暂停回传', exact: true })).toBeVisible()
    await p.goto(draft)
    await click('整版清单')
    await expect(p.getByText('0 项待处理')).toBeVisible()
    await expect(p.getByRole('button', { name: '确认发布', exact: true })).toHaveCount(0)
    await expect(p.getByText(/上次预览未通过.*重新预览/)).toBeVisible()
    const fresh = p.waitForResponse((r) => r.url().endsWith('/previews'))
    await click('预览整版')
    expect((await (await fresh).json()).eligible).toBe(true)
    await click('确认发布')
    await expect(p).toHaveURL(new RegExp('/products/' + product + '/releases/'))
    await expect(p.getByLabel('选择版本')).toHaveText('V1.1')
    await p.goto(project)
    await expect(
      p.locator('main a[href="/products/' + product + '/releases/' + first + '"]').first(),
    ).toContainText('V1.0')
  })
})
