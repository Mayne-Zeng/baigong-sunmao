import { openMaterials } from './journeys'
import { test, expect, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { login } from './auth'
import { pick } from './select'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const input = (p: Page, name: string) => p.getByLabel(name, { exact: true }).filter({ visible: true })
const width = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
async function product(p: Page) {
  await login(p)
  await p.goto('/products/new')
  for (const [field, value] of Object.entries({
    产品名称: '售后办理',
    业务范围: '查询及退款',
    归属部门: '客户服务',
    维护团队: '售后组',
  }))
    await input(p, field).fill(value)
  await button(p, '创建产品').click()
  await button(p, '能力与资产').click()
}
function workbook() {
  const rows = [
    ['业务域', '功能名称', '功能说明'],
    ['售后', '售后查询', '按凭证查询'],
    ['售后', '原路退款', '核对金额后原路退回'],
  ]
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="业务功能" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData>' +
        rows
          .map(
            (row, i) =>
              '<row r="' +
              (i + 1) +
              '">' +
              row
                .map(
                  (text, j) =>
                    '<c r="' + 'ABC'[j] + (i + 1) + '" t="inlineStr"><is><t>' + text + '</t></is></c>',
                )
                .join('') +
              '</row>',
          )
          .join('') +
        '</sheetData></worksheet>',
    ),
  })
}
test('在同一版本草稿导入清单、按类新增规则、逐条修订并回读', async ({ page: p }) => {
  await p.setViewportSize({ width: 1024, height: 800 })
  await product(p)
  await button(p, '导入功能清单').click()
  await p.getByLabel('选择功能清单').setInputFiles({
    name: '售后.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(workbook()),
  })
  await expect(input(p, '能力名称 2')).toHaveValue('原路退款')
  await expect(p.getByText('存在分歧')).toHaveCount(0)
  await width(p)
  await button(p, '确认加入本稿 · 2').click()
  await p.locator('.cap-group').getByText('原路退款').click()
  await p.locator('.function-categories button').filter({ hasText: '规则' }).click()
  await button(p, '新增并关联').click()
  await input(p, '资产名称').fill('退款规则集')
  for (const n of [1, 2]) {
    await button(p, '添加规则').click()
    await input(p, '规则 ' + n + ' 规则名称').fill(n === 1 ? '不得重复退款' : '账户一致')
    await input(p, '规则 ' + n + ' 适用条件').fill('已支付')
  }
  await width(p)
  await button(p, '新建并关联本稿').click()
  await button(p, '修订 · 退款规则集').click()
  await expect(input(p, '规则 2 规则名称')).toHaveValue('账户一致')
  await input(p, '规则 1 规则名称').fill('禁止重复退费')
  await button(p, '保存修订并用于本稿').click()
  await p.getByRole('alertdialog').getByText('确认修订', { exact: true }).click()
  await expect(p.locator('.function-assets')).toContainText('1.1')
  await button(p, '修订 · 退款规则集').click()
  await expect(input(p, '规则 1 规则名称')).toHaveValue('禁止重复退费')
  await expect(input(p, '规则 2 规则名称')).toHaveValue('账户一致')
  await p.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await expect(p.locator('.function-assets')).toContainText('退款规则集')
  await expect(p.locator('.function-categories button')).toHaveCount(8)
  await expect(p.locator('.function-categories button').filter({ hasText: '规则' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await button(p, '整版清单').click()
  await expect(button(p, '确认发布')).toHaveCount(0)
})
test('从发布版选择草稿，保留功能与分类，取消不建稿，已发布版只读', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-1/releases/r2')
  await expect(button(p, '日常维护')).toHaveCount(0)
  await button(p, '能力与资产').click()
  await p.locator('.cap-group').getByText('群组成员变更').click()
  await p.locator('.function-categories button').filter({ hasText: '模型' }).click()
  await button(p, '编辑功能').click()
  await button(p, '取消').click()
  await expect(p.locator('.draft-leaf')).toHaveCount(0)
  await button(p, '编辑功能').click()
  await input(p, '目标版本').fill('V3.2')
  await button(p, '新建并继续').click()
  await expect(input(p, '功能名称')).toHaveValue('群组成员变更')
  await input(p, '统一要求').fill('主号不可删除')
  await input(p, '地方可调整范围').fill('上限可配置')
  await button(p, '保存到本稿').click()
  await expect(p.locator('.cap-body')).toContainText('上限可配置')
  await expect(p.locator('.function-categories button').filter({ hasText: '模型' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await width(p)
  await p.goto('/products/p-1/releases/r2')
  await button(p, '能力与资产').click()
  await p.locator('.cap-group').getByText('群组成员变更').click()
  await expect(p.locator('.cap-body')).not.toContainText('上限可配置')
  await button(p, '编辑功能').click()
  await p.getByRole('button', { name: /V3.2.*继续编辑/ }).click()
  await expect(input(p, '统一要求')).toHaveValue('主号不可删除')
})
test('按资产提炼，拆分后确认，接口参数和技能目录原样回读', async ({ page: p }) => {
  await product(p)
  await button(p, '从资产提炼').click()
  await p.locator('.daily-sources input').first().check()
  await button(p, '提炼候选 · 1').click()
  await input(p, '能力名称 1').fill('退款申请')
  await button(p, '拆分').first().click()
  await input(p, '能力名称 2').fill('退款核对')
  await button(p, '确认加入本稿 · 2').click()
  await p.locator('.function-categories button').filter({ hasText: '规格' }).click()
  await button(p, '新增并关联').click()
  await input(p, '资产名称').fill('退款接口')
  for (const kind of ['入参', '出参']) {
    await button(p, '添加' + kind).click()
    await input(p, kind + ' 1 参数名').fill(kind === '入参' ? 'amount' : 'code')
    await input(p, kind + ' 1 类型').fill('number')
    await input(p, kind + ' 1 说明与约束').fill('非负')
  }
  await button(p, '新建并关联本稿').click()
  await button(p, '修订 · 退款接口').click()
  await expect(input(p, '出参 1 说明与约束')).toHaveValue('非负')
  await expect(input(p, '入参 1 参数名')).toHaveValue('amount')
  await p.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await p.locator('.function-categories button').filter({ hasText: '技能' }).click()
  await button(p, '新增并关联').click()
  await input(p, '资产名称').fill('退款技能包')
  await button(p, '新建文件').click()
  await input(p, '编辑 SKILL.md').fill('# 退款技能')
  await input(p, '新增文件路径').fill('references/example.md')
  await button(p, '新建文件').click()
  await input(p, '编辑 references/example.md').fill('核对退款凭证')
  await button(p, '新建并关联本稿').click()
  await p.locator('.function-assets button.identity').filter({ hasText: '退款技能包' }).click()
  const files = p.getByRole('dialog', { name: '原件预览' })
  await expect(files.getByRole('heading', { name: '退款技能', exact: true })).toBeVisible()
  await files.getByText('查看原文', { exact: true }).click()
  await expect(files).toContainText('# 退款技能')
  await pick(files.getByLabel('查看原件文件'), { label: 'references/example.md' })
  await expect(files).toContainText('核对退款凭证')
  await p.keyboard.press('Escape')
  await button(p, '修订 · 退款技能包').click()
  await button(p, 'references/example.md').click()
  await expect(input(p, '编辑 references/example.md')).toHaveValue('核对退款凭证')
  await width(p)
})
test('只关联知识、模型和规格，补齐代码后单人自测、发布并复读固定清单', async ({ page: p }) => {
  await product(p)
  await button(p, '新建能力').click()
  await input(p, '业务域 1').fill('查询')
  await input(p, '能力名称 1').fill('查询订单归属')
  await input(p, '业务说明 1').fill('查询当前客户名下订单')
  await button(p, '确认加入本稿 · 1').click()
  await button(p, '编辑功能').click()
  await input(p, '统一要求').fill('只展示本人的订单')
  await input(p, '地方可调整范围').fill('渠道展示名')
  await button(p, '保存到本稿').click()
  await p.locator('.function-categories button').filter({ hasText: '知识' }).click()
  await button(p, '新增并关联').click()
  await input(p, '资产名称').fill('订单术语集')
  await button(p, '添加术语').click()
  await input(p, '术语 1 术语').fill('归属人')
  await input(p, '术语 1 定义').fill('受理凭证中登记的客户')
  await button(p, '新建并关联本稿').click()
  for (const k of ['模型', '规格']) {
    await p.locator('.function-categories button').filter({ hasText: k }).click()
    await button(p, '关联已有资产').click()
    await expect(p.getByText('本产品当前分类没有匹配的原件。')).toBeVisible()
    await button(p, '新增并关联').click()
    await input(p, '资产名称').fill('查询订单归属' + k)
    await input(p, '原件内容').fill('查询时核对客户标识与订单归属')
    await button(p, '新建并关联本稿').click()
    await expect(p.locator('.function-assets')).toContainText('查询订单归属' + k)
  }
  await expect(p.locator('.function-categories button').filter({ hasText: '规则' })).toContainText('0')
  await button(p, '代码与仓库').click()
  await input(p, '仓库模块').fill('orders')
  await input(p, '提交标识').fill('abcd123')
  await button(p, '同步固定提交').click()
  await expect(p.getByText('orders.git').first()).toBeVisible()
  await expect(button(p, '产品标准')).toHaveCount(0)
  await expect(button(p, '确认六项标准')).toHaveCount(0)
  await button(p, '整版清单').click()
  const checked = p.locator('#use-checks')
  await expect(checked.getByRole('checkbox')).toHaveCount(3)
  for (const box of await checked.getByRole('checkbox').all()) await box.check()
  await input(p, '预期行为').fill('只返回当前客户订单')
  await input(p, '实际结果').fill('只返回当前客户订单')
  await expect(input(p, '按需项不适用依据')).toHaveCount(0)
  await pick(checked.getByLabel('核验结论'), 'pass')
  await input(p, '查询订单归属用例编号').fill('orders-1')
  await button(p, '登记本能力复测').click()
  await expect(p.getByText('0 项待处理')).toBeVisible()
  await button(p, '预览整版').click()
  await button(p, '确认发布').click()
  await expect(p).toHaveURL(/\/releases\//)
  await p.reload()
  await button(p, '能力与资产').click()
  await expect(p.locator('.cap-body')).toContainText('只展示本人的订单')
  await button(p, '代码与仓库').click()
  await expect(p.getByText(/abcd123/).first()).toBeVisible()
  await button(p, '能力与资产').click()
  await p.locator('.function-categories button').filter({ hasText: '知识' }).click()
  await p
    .locator('.cap-body')
    .getByRole('button', { name: /^订单术语集/ })
    .click()
  const preview = p.getByRole('dialog', { name: '原件预览' })
  await expect(preview.getByRole('cell', { name: '受理凭证中登记的客户' })).toBeVisible()
  await expect(preview.locator('input,textarea')).toHaveCount(0)
  await preview.getByRole('link', { name: '到资产中心编辑' }).click()
  await expect(input(p, '术语 1 定义')).toHaveValue('受理凭证中登记的客户')
})

test('在原标准资料入口选择功能表，也按行整理候选而不报同域争议', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-2')
  await button(p, '新建版本套餐').click()
  await button(p, '建立工作稿').click()
  await openMaterials(p)
  await p.getByLabel('选择资料', { exact: true }).setInputFiles({
    name: '功能目录.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(workbook()),
  })
  await expect(input(p, '能力名称 2')).toHaveValue('原路退款')
  await expect(p.getByText('存在分歧')).toHaveCount(0)
  await button(p, '确认加入本稿 · 2').click()
  await expect(p.locator('.cap-group')).toContainText('原路退款')
  await expect(p.locator('.cap-group')).toContainText('售后查询')
  await openMaterials(p)
  await expect(p.getByText('存在分歧')).toHaveCount(0)
})

test('公共资产独立于功能与版本，新建时保护输入，切换版本后同一原件只出现一次', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-1/releases/r2')
  await button(p, '产品资产').click()
  await button(p, '公共资产').click()
  await button(p, '新建公共资产').click()
  const dialog = p.getByRole('dialog')
  await dialog.getByLabel('资产名称').fill('统一数据格式约定')
  await dialog.getByLabel('原件内容', { exact: true }).fill('所有套餐共用本说明')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await p.getByRole('alertdialog').getByText('继续编辑').click()
  await expect(dialog.getByLabel('资产名称')).toHaveValue('统一数据格式约定')
  await dialog.getByRole('button', { name: '登记为公共资产' }).click()
  await expect(p.locator('.library-content tbody tr').filter({ hasText: '统一数据格式约定' })).toHaveCount(1)
  for (const id of ['r1', 'r2']) {
    await pick(p.getByLabel('选择版本'), id)
    await expect(p.locator('.library-content tbody tr').filter({ hasText: '统一数据格式约定' })).toHaveCount(
      1,
    )
    await expect(p.locator('.library-content')).not.toContainText('引用能力')
  }
})

test('发布版分类引导到指定工作稿，按产品范围关联、取消和解除，另稿与已发布不变', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-1/releases/r2')
  await button(p, '能力与资产').click()
  const select = async () => {
    await p.locator('.cap-group').getByText('群组成员变更').click()
    await p.locator('.function-categories button').filter({ hasText: '知识' }).click()
  }
  await select()
  const original = await p.locator('.function-assets button.identity').count()
  await button(p, '关联已有资产').click()
  await input(p, '目标版本').fill('V2.6')
  await button(p, '新建并继续').click()
  await expect(p.getByRole('dialog')).toContainText('群组成员变更')
  await expect(p.getByRole('dialog')).toContainText('业务知识与本体')
  const row = p.locator('.feature-library-row').filter({ hasText: '订单管理知识' })
  await row.getByRole('button', { name: '订单管理知识' }).click()
  const candidate = p.getByRole('dialog', { name: '原件预览' })
  await expect(candidate).toContainText('查单为空时先核实受理回执')
  await expect(candidate.getByRole('link')).toHaveCount(0)
  await candidate.getByRole('button', { name: '关闭预览' }).click()
  await row.getByRole('button', { name: '关联此原件' }).click()
  await expect(p.locator('.function-assets button.identity')).toHaveCount(original + 1)
  const remove = button(p, '解除关联 · 订单管理知识')
  await remove.click()
  await p.getByRole('alertdialog').getByText('取消', { exact: true }).click()
  await expect(remove).toBeVisible()
  await remove.click()
  await p.getByRole('alertdialog').getByText('解除关联', { exact: true }).click()
  await expect(p.locator('.function-assets button.identity')).toHaveCount(original)
  await p.goto('/products/p-1/releases/r2')
  await button(p, '能力与资产').click()
  await select()
  await expect(p.locator('.function-assets button.identity')).toHaveCount(original)
})
