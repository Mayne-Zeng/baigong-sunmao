import { expect, test, type Locator, type Page } from '@playwright/test'
import { login } from './auth'

// Force only Chromium's autofill CSS state, without a browser profile or any saved passwords.
// Chromium reports its original blue background even when the rendered surface is correct.
async function compareAutofill(page: Page, field: Locator) {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { root } = await session.send('DOM.getDocument')
    const id = await field.getAttribute('id')
    expect(id).toBeTruthy()
    const { nodeId } = await session.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '[id="' + id + '"]',
    })
    // Compare the complete editable surface and the top/bottom focus rings.
    // Skip outer rounded corners: the browser antialiases their edge differently.
    const region = page.locator('.login-field').filter({ has: field })
    const target = (await region.count()) ? region : field
    const snapshot = async () => {
      const options = { caret: 'hide', animations: 'disabled' } as const
      await target.scrollIntoViewIfNeeded()
      const box = await target.boundingBox()
      if (!box) throw Error('未找到输入框')
      return page.screenshot({
        ...options,
        clip: { x: box.x + 9, y: box.y - 4, width: box.width - 18, height: box.height + 8 },
      })
    }
    expect(await field.evaluate((el) => el.matches(':autofill'))).toBe(false)
    const baseline = await snapshot()
    await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] })
    expect(await field.evaluate((el) => el.matches(':autofill'))).toBe(true)
    const filled = await snapshot()
    expect(filled.equals(baseline), '自动填充应保留整条控件的底色、文字和边框').toBe(true)
  } finally {
    await session.detach()
  }
}

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '使用 Chromium 的自动填充伪类模拟')
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('登录账号和密码自动填充与手填的外观一致，包含悬停、焦点和显示密码', async ({ page }) => {
  await page.goto('/')
  const name = page.getByLabel('账号', { exact: true })
  const password = page.getByLabel('密码', { exact: true })
  await password.fill('visual-example')
  await password.hover()
  await compareAutofill(page, password)
  await name.focus()
  await compareAutofill(page, name)
  await page.getByRole('button', { name: '显示密码' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await compareAutofill(page, password)
})

test('独立输入框自动填充不会盖住焦点环和错误提示', async ({ page }) => {
  await login(page)
  await page.goto('/accounts')
  const field = page.getByLabel('新密码', { exact: true })
  await field.fill('short')
  await compareAutofill(page, field)
  await page.getByRole('button', { name: '修改密码' }).click()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toBeFocused()
  const button = page.getByRole('button', { name: '修改密码', exact: true })
  expect(Math.abs((await field.boundingBox())!.y - (await button.boundingBox())!.y)).toBeLessThanOrEqual(1)
  await compareAutofill(page, field)
})
