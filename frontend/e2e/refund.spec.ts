import { pick } from './select'
import { test, expect } from '@playwright/test'
import { login } from './auth'
import { switchUser } from './journeys'

const materials = [
  ['knowledge', '退款对象', '一笔原支付只能对应一次有效退款'],
  ['model', '退款流水', '支付标识与原账户组合唯一'],
  ['spec', '退款受理接口', '受理时查询原支付状态，返回处理单号'],
  ['rule', '退款判定', '已退款时返回原处理单号'],
  ['skill', '核实账单', '调取原订单，核对支付账户和退款记录'],
  ['test', '退款重复受理', '重复提交两次，仅生成一条流水'],
] as const
test('从空白建立标准、补条款并在重新进入后读取', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-2')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('新建版本套餐')
  await click('建立工作稿')
  await p.getByText('V1.0 · 版本工作稿 →').click()
  await p.getByText('从空白编制标准').click()
  await p.getByLabel('首条原文').fill('已支付订单可发起一次退款')
  await click('建立标准草稿')
  const section = p.locator('.draft-standard').nth(1)
  await section.locator('summary').first().click()
  await section.getByLabel('条款内容').fill('一笔原支付只有一个退款账户')
  await section.getByLabel('修改依据').fill('对账记录')
  await click('保存条款')
  await expect(section.getByText(/依据.*对账记录/)).toBeVisible()
  await p.reload()
  await expect(p.getByText('一笔原支付只有一个退款账户').first()).toBeVisible()
  await expect(p.getByText('已支付订单可发起一次退款').first()).toBeVisible()
})
test('独立登记六类退款原件，从文件定义能力，逐项核准并发布', async ({ page: p }) => {
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await login(p)
  await p.goto('/assets')
  for (const [kind, name, text] of materials) {
    await click('登记资产')
    await pick(p.getByLabel('登记类别'), kind)
    await p.getByLabel('资产名称').fill(name)
    await p.getByLabel('原件内容').fill(text)
    await click('封存并登记')
    await expect(p.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible()
  }
  await p.goto('/products/p-2')
  await click('新建版本套餐')
  await click('建立工作稿')
  await p.getByText('V1.0 · 版本工作稿 →').click()
  await p.getByLabel('选择资料', { exact: true }).setInputFiles(
    materials.map(([, name, text]) => ({
      name: name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })),
  )
  for (const [i, [, name]] of materials.entries()) await pick(p.getByLabel(name + '.txt 对应标准'), String(i))
  await p.getByLabel('退款对象.txt 能力名称').fill('按照原支付记录处理退款，幂等返回处理单号')
  await click('确认导入 · 6 份')
  const clause = p.locator('.draft-standard').first()
  await clause.locator('summary').first().click()
  await clause.getByText('引用已封存原件').click()
  await pick(clause.getByLabel('选择已封存原件'), { label: '退款对象 · 1.0' })
  await clause.getByRole('button', { name: '引用固定修订' }).click()
  await expect(clause.getByText('查看固定依据 · 1.0')).toBeVisible()
  await pick(p.getByLabel('核准人', { exact: true }), 'reviewer')
  await click('指定核准人')
  await expect(p.getByText(/已指定.*独立核验人/)).toBeVisible()
  await p.getByRole('link', { name: /核对 1 项能力草稿/ }).click()
  await p.getByLabel('能力名称', { exact: true }).fill('原路退款')
  await click('确认能力')
  await expect(p.locator('.line').filter({ hasText: '原路退款' })).toBeVisible()
  await p.getByText('V1.0 · 版本工作稿 →').click()
  await click('能力与引用')
  await click('纳入 原路退款')
  for (const [, name] of materials) {
    await pick(p.getByLabel('选择原件', { exact: true }), { label: name })
    await p.getByRole('checkbox', { name: '原路退款', exact: true }).check()
    await click('替换全部用途')
    await expect(p.getByRole('link', { name: new RegExp(name + ' · 1.0') })).toBeVisible()
  }
  const affected = p
    .locator('details')
    .filter({ has: p.getByText('影响范围', { exact: true }) })
    .first()
  await affected.locator('summary').first().click()
  await expect(affected.getByText(/原路退款.*修订 1.0/)).toBeVisible()
  await p.getByLabel('仓库模块').fill('refund')
  await p.getByLabel('提交标识').fill('bf13456')
  await click('同步固定提交')
  await p
    .getByText(/refund.git/)
    .first()
    .waitFor()
  await switchUser(p, 'reviewer')
  await p.getByLabel('核准依据', { exact: true }).fill('退款六项标准复核记录')
  await p.getByLabel('分型交付依据').fill('退款交付清单')
  for (const label of ['整体软件包', '主干和架构说明', '环境配置', '扩展点'])
    await p.getByRole('checkbox', { name: label, exact: true }).check()
  await click('独立核准六项标准')
  await p.getByText('6 / 6 已核准').waitFor()
  await click('核验与发布')
  for (const checkbox of await p.getByRole('checkbox').all()) await checkbox.check()
  await p.getByLabel('预期行为').fill('一笔退款')
  await p.getByLabel('实际结果').fill('重复提交仅生成一笔')
  await pick(p.getByLabel('核验结论'), 'pass')
  await p.getByLabel('按需项不适用依据').fill('无智能体和工具调用')
  await p.getByLabel('原路退款独立用例编号').fill('refund-case')
  await click('登记本能力复测')
  await p.getByText('0 项待处理').waitFor()
  await switchUser(p, 'editor')
  await click('核验与发布')
  await click('预览整版')
  await p.getByLabel('发布批准依据').fill('首版交付核对单')
  await click('确认发布')
  await p.getByText('打开固定清单 →').click()
  await p.reload()
  await expect(p.getByText('原路退款', { exact: true })).toBeVisible()
  await click('产品标准')
  await expect(p.getByText(/首版交付核对单/)).toBeVisible()
})
