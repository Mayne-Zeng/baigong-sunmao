import { openMaterials } from './journeys'
import { pick } from './select'
import { test, expect } from '@playwright/test'
import { login } from './auth'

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
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  await p.getByText('手工补充来源资料').click()
  await p.getByLabel('首条原文').fill('已支付订单可发起一次退款')
  await click('建立资料草稿')
  const section = p.locator('.draft-standard').nth(1)
  await section.locator('summary').first().click()
  await section.getByLabel('条款内容').fill('一笔原支付只有一个退款账户')
  await section.getByLabel('修改依据').fill('对账记录')
  await click('保存条款')
  await expect(section.getByText(/依据.*对账记录/)).toBeVisible()
  await p.reload()
  await openMaterials(p)
  await expect(p.getByText('一笔原支付只有一个退款账户').first()).toBeVisible()
  await expect(p.getByText('已支付订单可发起一次退款').first()).toBeVisible()
})
test('负责人登记六类退款原件，按文件定义能力、自测修正后发布', async ({ page: p }) => {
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
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  await p.getByLabel('选择资料', { exact: true }).setInputFiles(
    materials.map(([, name, text]) => ({
      name: name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })),
  )
  for (const [i, [, name]] of materials.entries()) await pick(p.getByLabel(name + '.txt 资料主题'), String(i))
  await p.getByLabel('退款对象.txt 能力名称').fill('按照原支付记录处理退款，幂等返回处理单号')
  await click('确认导入 · 6 份')
  const clause = p.locator('.draft-standard').first()
  await clause.locator('summary').first().click()
  await clause.getByText('引用已封存原件').click()
  await pick(clause.getByLabel('选择已封存原件'), { label: '退款对象 · 1.0' })
  await clause.getByRole('button', { name: '引用固定修订' }).click()
  await expect(clause.getByText('查看固定依据 · 1.0')).toBeVisible()
  await expect(p.getByRole('button', { name: '确认六项标准' })).toHaveCount(0)
  await p.getByRole('button', { name: /核对 1 项能力草稿/ }).click()
  await p.getByLabel('能力名称', { exact: true }).fill('原路退款')
  await click('确认并纳入本版')
  await expect(p.getByRole('button', { name: '编辑功能' })).toBeVisible()
  await expect(p.getByRole('button', { name: '纳入 原路退款' })).toHaveCount(0)
  await click('产品资产')
  await click('从资产中心引入')
  for (const [, name] of materials) {
    const row = p.locator('.library-picker .line').filter({ hasText: name })
    await row.getByRole('button', { name: '加入本产品' }).click()
    await expect(row.getByRole('button', { name: '加入本产品' })).toHaveCount(0)
  }
  await click('能力与资产')
  await p.getByText('批量调整引用与运行依赖').click()
  for (const [, name] of materials) {
    await pick(p.getByLabel('选择原件', { exact: true }), { label: name })
    await p.getByRole('checkbox', { name: '原路退款', exact: true }).check()
    await click('纳入本版')
  }
  await click('产品资产')
  for (const [, name] of materials)
    await expect(p.getByRole('row').filter({ hasText: name })).toContainText('1.0')
  await click('能力与资产')
  await p
    .getByRole('button', { name: /^影响范围 · / })
    .first()
    .click()
  await expect(p.getByRole('dialog', { name: '影响范围' }).getByText(/原路退款.*修订 1.0/)).toBeVisible()
  await p.keyboard.press('Escape')
  await click('代码与仓库')
  await p.getByLabel('仓库模块').fill('refund')
  await p.getByLabel('提交标识').fill('bf13456')
  await click('同步固定提交')
  await p
    .getByText(/refund.git/)
    .first()
    .waitFor()
  await p.getByRole('button', { name: /^发布检查/ }).click()
  await expect(p.getByRole('button', { name: '核对资料与标准' })).toHaveCount(0)
  await expect(p.getByRole('button', { name: '登记复测', exact: true })).toBeVisible()
  for (const checkbox of await p.getByRole('checkbox').all()) await checkbox.check()
  await p.getByLabel('预期行为').fill('一笔退款')
  await pick(p.getByLabel('核验结论'), 'fail')
  await p.getByLabel('原路退款用例编号').fill('refund-case')
  await click('登记本能力复测')
  await expect(p.getByLabel('实际结果', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await p.getByLabel('实际结果').fill('重复生成两笔')
  await click('登记本能力复测')
  await expect(p.getByText('上次未通过，请复测')).toHaveCount(6)
  await click('预览整版')
  await expect(p.getByText(/已预览 V1.0/)).toBeVisible()
  await expect(p.getByRole('button', { name: '确认发布' })).toHaveCount(0)
  await p.getByLabel('实际结果').fill('重复提交仅生成一笔')
  await pick(p.getByLabel('核验结论'), 'pass')
  await click('登记本能力复测')
  await p.getByText('0 项待处理').waitFor()
  await click('预览整版')
  await expect(p.getByLabel('发布批准依据')).toHaveCount(0)
  await click('确认发布')
  await expect(p).toHaveURL(/\/releases\//)
  await p.reload()
  await expect(p.getByText('原路退款', { exact: true })).toBeVisible()
  await openMaterials(p)
  await expect(p.getByText(/负责人确认发布/)).toBeVisible()
  await p.getByText('用途复测记录').click()
  await expect(p.getByText(/实测.*重复生成两笔/)).toHaveCount(6)
  await expect(p.getByText(/实测.*重复提交仅生成一笔/)).toHaveCount(6)
})
