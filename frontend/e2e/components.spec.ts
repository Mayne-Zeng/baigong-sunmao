import { test, expect, type Page } from '@playwright/test'
import { login } from './auth'
import { pick } from './select'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const combo = (p: Page, name: string) => p.getByRole('combobox', { name, exact: true })
test.beforeEach(async ({ page }) => {
  await login(page)
})

test('产品筛选共用菜单，键盘退出、清空条件和悬停均不改变选择', async ({ page: p }) => {
  await p.goto('/products')
  const field = combo(p, '产品分型')
  await field.click()
  const list = p.getByRole('listbox')
  await expect(list).toBeVisible()
  await expect(list.getByRole('option')).toHaveCount(4)
  await list.getByRole('option', { name: '核心能力统一型' }).hover()
  await p.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(field).toHaveText('全部分型')
  await pick(field, 'interface')
  await expect(p.locator('.catalog-row')).toHaveCount(1)
  await button(p, '清除筛选').click()
  await expect(field).toHaveText('全部分型')
  await expect(p.locator('.catalog-row')).toHaveCount(2)
  await expect(p.locator('main select:visible')).toHaveCount(0)
})
test('回流行底色贴合容器，展开、收起均保持整行可点', async ({ page: p }) => {
  await p.goto('/operations')
  const row = p.locator('.flow-row').first()
  await row.hover()
  await expect(row).toHaveCSS('background-color', 'rgb(240, 248, 244)')
  const gaps = await row.evaluate((el) => {
    const panel = el.closest('.flow-list')!,
      r = el.getBoundingClientRect(),
      b = panel.getBoundingClientRect()
    return [r.left - b.left, b.right - r.right]
  })
  expect(gaps).toEqual([1, 1])
  await row.click({ position: { x: 3, y: 20 } })
  await expect(row).toContainText('收起差异')
  await expect(row).toHaveCSS('background-color', 'rgb(233, 245, 239)')
  await row.press('Enter')
  await expect(row).toHaveCSS('background-color', 'rgb(240, 248, 244)')
})
test('资产卡切换与临时查看原文保留同一修订的试用输入，日期键盘支持跨月', async ({ page: p }) => {
  await p.goto('/assets')
  await p.getByRole('button', { name: /Skills · 技能/ }).click()
  await button(p, '试用').click()
  const input = p.getByLabel('外部项目标识')
  await input.fill('本地试用草稿')
  const date = p.getByLabel('到期日', { exact: true })
  await date.fill('2028-02-29')
  await date.press('ArrowDown')
  await expect(button(p, '2028-02-29')).toBeFocused()
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Enter')
  await expect(date).toHaveValue('2028-03-01')
  await button(p, '评测').click()
  await expect(p.getByText('成功复用项目')).toBeVisible()
  const eye = button(p, '按住看原文')
  await eye.focus()
  await p.keyboard.down('Space')
  await expect(p.locator('.original-text')).toBeVisible()
  await p.keyboard.up('Space')
  await expect(p.locator('.original-text')).toBeHidden()
  await button(p, '试用').click()
  await expect(input).toHaveValue('本地试用草稿')
  await expect(date).toHaveValue('2028-03-01')
  await input.press('Escape')
  await expect(button(p, '原文')).toBeFocused()
  await expect(p.locator('.original-text')).toBeVisible()
})
test('公共登记可筛出未纳入的原件，不改变已发布版本的固定资产数', async ({ page: p }) => {
  await p.goto('/assets')
  await button(p, '登记资产').click()
  await p.getByLabel('资产名称').fill('新登记的说明')
  await p.getByLabel('原件内容').fill('仅登记公共范围')
  await button(p, '封存并登记').click()
  await p.getByRole('link', { name: /新登记的说明/ }).click()
  await button(p, '登记为公共资产').click()
  await expect(button(p, '取消公共登记')).toBeVisible()
  await p.goto('/products/p-1/releases/r2')
  await button(p, '产品资产').click()
  await button(p, '公共资产').click()
  const row = p.getByRole('row').filter({ hasText: '新登记的说明' })
  await expect(row).toContainText('公共')
  const view = await (await p.request.get('/api/sample/packages/edition-2')).json()
  const dir = await (await p.request.get('/api/sample/directory')).json()
  const item = dir.assets.find((x: { name: string }) => x.name === '新登记的说明')
  expect(view.edition.pins).toHaveLength(31)
  expect(view.edition.pins.some((x: { assetId: string }) => x.assetId === item.id)).toBe(false)
  await pick(combo(p, '选择版本'), 'r1')
  await expect(row).toBeVisible()
})
test('项目条件按关联产品归组，空结果可恢复；助手建议跟随检索产品', async ({ page: p }) => {
  await p.goto('/projects')
  const project = p.getByRole('main').getByRole('link', { name: /高原工作台/ })
  await expect(project).toBeVisible()
  await pick(combo(p, '关联产品筛选'), 'p-2')
  await expect(p.getByText(/没有匹配项目/)).toBeVisible()
  await button(p, '清除筛选').click()
  await expect(project).toBeVisible()
  await p.goto('/assistant')
  const suggestion = button(p, '群组成员查询')
  await expect(suggestion).toBeVisible()
  await pick(combo(p, '检索产品'), 'p-2')
  await expect(suggestion).toHaveCount(0)
  await pick(combo(p, '检索产品'), 'p-1')
  await expect(suggestion).toBeVisible()
})
test('必填偏好为空时聚焦菜单，选择后提交契约值', async ({ page: p }) => {
  await p.goto('/accounts')
  const field = combo(p, '通用偏好')
  await button(p, '明确保存偏好').click()
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await pick(field, '优先查看关联用途')
  await expect(field).not.toHaveAttribute('aria-invalid', 'true')
  await button(p, '明确保存偏好').click()
  await expect(button(p, '更新偏好')).toBeVisible()
  await expect(field).toHaveAttribute('data-value', '优先查看关联用途')
})
test('已选发布版只跟随同一产品的当前会话，返回名录后保留，刷新重置', async ({ page: p }) => {
  await pick(combo(p, '选择版本'), 'r1')
  await expect(p.getByRole('main').locator('.domain').first()).toBeVisible()
  await p.getByRole('complementary').getByRole('link', { name: '产品管理', exact: true }).click()
  const title = p.getByRole('heading', { name: '统一工作台' })
  await title.click()
  await expect(p).toHaveURL(/releases\/r1$/)
  await p.goto('/products')
  await title.click()
  await expect(p).toHaveURL(/releases\/r2$/)
})
test('资产清单分页、历史回退和筛选重置，封存修订可对照', async ({ page: p }) => {
  await p.goto('/assets')
  await p.getByRole('button', { name: /全部资产/ }).click()
  const rows = p.locator('.trace-list>a')
  await expect(rows).toHaveCount(7)
  await pick(combo(p, '选择页码'), '1')
  const name = await rows.first().locator('b').innerText()
  await rows.first().click()
  await expect(p.getByRole('heading', { name, exact: true })).toBeVisible()
  await p.goBack()
  await expect(combo(p, '选择页码')).toHaveAttribute('data-value', '1')
  await expect(rows.first().locator('b')).toHaveText(name)
  await button(p, '展开全部').click()
  await expect(rows).toHaveCount(31)
  await button(p, '分页查看').click()
  await pick(combo(p, '按产品筛选'), 'p-1')
  await expect(combo(p, '选择页码')).toHaveAttribute('data-value', '0')
  await p.getByRole('button', { name: /测试与评测资产/ }).click()
  await pick(combo(p, '选择本类原件'), 'order-retry-test')
  await button(p, '修订').click()
  await button(p, '与当前修订对照').click()
  const texts = p.getByRole('region', { name: '修订对照' }).locator('pre')
  await expect(texts).toHaveCount(2)
  await expect(texts.first()).not.toContainText('补充中断后再次查单')
  await expect(texts.last()).toContainText('补充中断后再次查单')
})
test('运营从进度条进入版本证据，资产按修订去重且切版重置分页', async ({ page: p }) => {
  await p.goto('/operations')
  await button(p, '统一工作台能力齐备明细').click()
  const caps = p.getByRole('region', { name: '能力齐备明细' })
  await expect(caps.locator('details')).toHaveCount(6)
  await pick(combo(p, '核对版本'), 'r1')
  await expect(caps.locator('details')).toHaveCount(4)
  await button(p, '统一工作台资产复用明细').click()
  const evidence = p.getByRole('region', { name: '资产复用明细' })
  await expect(evidence.getByRole('button', { name: '全部 31' })).toBeVisible()
  await expect(evidence.locator('.evidence-list>.line')).toHaveCount(6)
  await button(p, '下一页').click()
  await pick(combo(p, '核对版本'), 'r1')
  await expect(combo(p, '选择页码')).toHaveAttribute('data-value', '0')
  await expect(evidence.getByRole('button', { name: '全部 20' })).toBeVisible()
  await expect(evidence.getByRole('button', { name: '已验证复用 0' })).toBeVisible()
})

// Design language (frontend/DESIGN.md): self-highlighting items never touch each other.
test('相邻可高亮条目之间保留间距', async ({ page }) => {
  const scan = () => {
    const out: string[] = []
    const skip = (el: Element) =>
      !!el.closest(
        '[role=listbox],[role=menu],table,.segmented,.tabs,.product-tabs,.settings-tabs,[role=tablist],.calendar-menu,.select-menu',
      )
    const groups = new Map<Element, Element[]>()
    for (const el of document.querySelectorAll(
      'a,button,summary,[role=button],[aria-pressed],.line,.identity',
    )) {
      if (skip(el)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 24 || r.height < 20 || r.height > 140) continue
      const cs = getComputedStyle(el)
      if (parseFloat(cs.borderTopLeftRadius) < 4 || cs.visibility === 'hidden') continue
      const key = el.parentElement
      if (!key) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(el)
    }
    let measured = 0
    for (const [parent, els] of groups) {
      for (let i = 1; i < els.length; i++) {
        const prev = els[i - 1]!
        const cur = els[i]!
        const a = prev.getBoundingClientRect()
        const c = cur.getBoundingClientRect()
        measured++
        const sameRow = Math.abs(a.top - c.top) < 4
        const gap = sameRow ? c.left - a.right : c.top - a.bottom
        const sizeOk = sameRow ? Math.abs(a.height - c.height) < 6 : Math.abs(a.width - c.width) < 80
        if (gap < 3 && sizeOk && (sameRow ? c.left >= a.left : c.top >= a.top))
          out.push(
            parent.tagName.toLowerCase() +
              '.' +
              [...parent.classList].join('.') +
              ' «' +
              prev.textContent?.trim().slice(0, 14) +
              '» | «' +
              cur.textContent?.trim().slice(0, 14) +
              '»',
          )
      }
    }
    if (!measured) out.push('没有测量到相邻条目')
    return out
  }
  const ready: Record<string, string> = {
    '/': '.work-products',
    '/products': '.catalog-row',
    '/products/new': 'form .modal-footer',
    '/products/p-1/releases/r2': '.domain',
    '/assets': '.kind-list button',
    '/projects': '.project-row:not(.list-heading)',
    '/projects/west': '.project-detail .page-head',
    '/operations': '.ops-row',
    '/work': '.work-products .work-product-open',
    '/work/notes': '.memo-source .cm-content',
    '/profile': '.profile-basics',
    '/settings/workspace': '.settings-config .panel',
    能力与资产: '.cap-group button',
    产品资产: '.library-content tbody tr',
    代码与仓库: 'summary',
    变更影响: '.relation-map',
    项目实例: '.related-row',
    整版清单: '.manifest-rows button',
    版本记录: '.change-lines',
  }
  const pages: [string, string[]][] = [
    ['/', []],
    ['/products', []],
    ['/products/new', []],
    [
      '/products/p-1/releases/r2',
      ['能力与资产', '产品资产', '代码与仓库', '变更影响', '项目实例', '整版清单', '版本记录'],
    ],
    ['/assets', []],
    ['/projects', []],
    ['/projects/west', []],
    ['/operations', []],
    ['/work', []],
    ['/work/notes', []],
    ['/profile', []],
    ['/settings/workspace', []],
  ]
  const findings: string[] = []
  for (const [url, tabs] of pages) {
    await page.goto(url)
    await expect(page.locator('main').locator(ready[url]!).first()).toBeVisible()
    await expect(page.locator('aside nav .nav')).toHaveCount(5)
    if (tabs.length) await expect(page.locator('.product-tabs > button')).toHaveCount(8)
    findings.push(...(await page.evaluate(scan)).map((f) => url + ' ' + f))
    for (const tab of tabs) {
      await page
        .locator('.product-tabs')
        .getByRole('button', { name: new RegExp('^' + tab) })
        .click()
      await expect(page.locator('main').locator(ready[tab]!).filter({ visible: true }).first()).toBeVisible()
      findings.push(...(await page.evaluate(scan)).map((f) => url + '#' + tab + ' ' + f))
    }
    findings.push(...(await page.evaluate(scan)).map((f) => url + ' ' + f))
  }
  expect(findings).toEqual([])
})
