import { openMaterials } from './journeys'
import { pick } from './select'
import { test, expect } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { login } from './auth'
const file = (name: string, content: string | Uint8Array) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(content),
})
test('非群组资料按出处准备、暂缓、裁定、补传和撤回', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-2')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('新建版本套餐')
  await click('建立工作稿')
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  const upload = p.getByLabel('选择资料', { exact: true })
  const doc = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>保留时长：10天</w:t></w:r></w:p></w:body></w:document>',
    ),
  })
  await upload.setInputFiles([
    file('报修工单.docx', doc),
    file('售后规则.txt', '保留时长：20天'),
    file('坏文件.xlsx', 'broken'),
  ])
  await expect(p.getByText(/待补传 ·/)).toBeVisible()
  await p.getByLabel('报修工单.docx 能力名称').fill('报修受理')
  await click('确认导入 · 2 份')
  await expect(p.getByText('存在分歧')).toBeVisible()
  const first = p.locator('.initial-outline')
  await first.locator('summary').click()
  await expect(first).toContainText('报修受理')
  await expect(first).toContainText('待核实保留时长')
  await first.locator('summary').click()
  await p.getByText('暂缓或转交核实').click()
  await p.getByLabel('暂缓原因').fill('待查版本')
  await click('暂缓')
  await expect(p.getByText('已暂缓')).toBeVisible()
  await p.reload()
  await openMaterials(p)
  await expect(p.getByText('已暂缓')).toBeVisible()
  await pick(p.getByLabel('保留时长 采用口径'), '20天')
  await click('确认采用')
  await expect(p.getByText(/^采用口径.*20天/)).toBeVisible()
  await p.locator('summary').filter({ hasText: '报修工单.docx' }).click()
  await expect(p.locator('.review-source pre').filter({ hasText: /段落 1.*保留时长/ })).toBeVisible()
  await expect(upload).toBeEnabled()
  await upload.setInputFiles(file('验收.txt', '单据关闭后 20 天内可查询'))
  await click('确认补传 · 1 份')
  await expect(p.getByText(/来源明细.*3 份/)).toBeVisible()
  await expect(p.getByText(/^采用口径.*20天/)).toBeVisible()
  await expect(upload).toBeEnabled()
  await upload.setInputFiles(file('重复.txt', '单据关闭后 20 天内可查询'))
  // Before a file token is returned the batch command itself is not yet busy.
  let finishUpload!: () => void
  const gate = new Promise<void>((resolve) => {
    finishUpload = resolve
  })
  await p.route(
    '**/api/v1/files',
    async (route) => {
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  const started = p.waitForRequest('**/api/v1/files')
  await click('确认补传 · 1 份')
  await started
  const withdraw = p.getByRole('button', { name: '撤回整批资料' })
  try {
    await expect(withdraw).toBeDisabled()
  } finally {
    finishUpload()
  }
  await expect(withdraw).toBeEnabled()
  await expect(p.getByText(/来源明细.*3 份/)).toBeVisible()
  await click('撤回整批资料')
  await p.getByRole('alertdialog').getByRole('button', { name: '确认撤回' }).click()
  await expect(p.getByText(/来源明细.*0 份/)).toBeVisible()
  await expect(p.locator('.review-source pre').filter({ hasText: /段落 1.*保留时长/ })).toHaveCount(0)
})
function pdf() {
  const stream = 'BT /F1 12 Tf 60 720 Td (Refund once) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ]
  let text = '%PDF-1.4\n'
  const offsets = objects.map((src, i) => {
    const pos = text.length
    text += i + 1 + ' 0 obj\n' + src + '\nendobj\n'
    return pos
  })
  const start = text.length
  text +=
    'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map((x) => String(x).padStart(10, '0') + ' 00000 n \n').join('')
  return text + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF'
}
test('表格单元格、公式提示和 PDF 文字页可查原文，撤回后可重新起批', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/p-2')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('新建版本套餐')
  await click('建立工作稿')
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  const upload = p.getByLabel('选择资料', { exact: true })
  const sheet = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="费用" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>返费次数</t></is></c><c r="B2"><f>2+3</f><v>5</v></c></row></sheetData></worksheet>',
    ),
  })
  await upload.setInputFiles([file('费用.xlsx', sheet), file('条款.pdf', pdf())])
  await click('确认导入 · 2 份')
  await expect(p.getByText(/来源明细.*2 份/)).toBeVisible()
  for (const name of ['费用.xlsx', '条款.pdf']) await p.locator('summary').filter({ hasText: name }).click()
  await expect(
    p.locator('.review-source pre').filter({ hasText: /费用.*A2、B2.*公式，需人工核对/ }),
  ).toBeVisible()
  await expect(p.locator('.review-source pre').filter({ hasText: /第 1 页.*Refund once/ })).toBeVisible()
  await click('撤回整批资料')
  await p.getByRole('alertdialog').getByRole('button', { name: '确认撤回' }).click()
  await expect(p.getByText(/来源明细.*0 份/)).toBeVisible()
  await upload.setInputFiles(file('替换条款.txt', '仅原账户可操作'))
  await click('确认导入 · 1 份')
  await expect(p.getByText(/来源明细.*1 份/)).toBeVisible()
  await expect(p.getByText(/费用.xlsx/)).toHaveCount(0)
})
test('负责人自主确认，取消整批协助入口，其他人不能复核、预览、发布或读取本稿', async ({ page: p }) => {
  const { switchUser } = await import('./journeys')
  await login(p)
  await p.goto('/products/p-2')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('新建版本套餐')
  await click('建立工作稿')
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  const docs = ['场景', '知识', '模型', '工程', '质量', '交付']
  await p
    .getByLabel('选择资料', { exact: true })
    .setInputFiles(docs.map((name) => file(name + '.txt', name + '明细')))
  for (const [i, name] of docs.entries()) await pick(p.getByLabel(name + '.txt 资料主题'), String(i))
  await click('确认导入 · 6 份')
  await expect(p.getByText(/来源明细.*6 份/)).toBeVisible()
  await expect(p.getByText('邀请协助复核（可选）')).toHaveCount(0)
  const draft = p.url().split('/').at(-1)
  const standard = '/api/v1/standard-drafts/standard-0-' + draft
  expect((await p.request.get(standard)).status()).toBe(200)
  await expect(p.getByRole('button', { name: '确认六项标准' })).toHaveCount(0)
  await click('整版清单')
  await expect(p.getByRole('button', { name: '预览整版' })).toBeVisible()
  await switchUser(p, 'project')
  await expect(p.getByRole('button', { name: '保存条款' })).toHaveCount(0)
  await expect(p.getByRole('button', { name: '确认六项标准' })).toHaveCount(0)
  await expect(p.getByRole('button', { name: '预览整版' })).toHaveCount(0)
  await expect(p.getByRole('button', { name: '确认发布' })).toHaveCount(0)
  expect((await p.request.get('/api/sample/packages/' + draft)).status()).toBe(403)
  expect((await p.request.get(standard)).status()).toBe(403)
  await expect(p.getByText('场景明细')).toHaveCount(0)
})
test('转交一项争议不扩大到整批或其他争议，撤回后原命令拒绝回显', async ({ page: p }) => {
  const { switchUser } = await import('./journeys')
  await login(p)
  await p.goto('/products/p-2')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('新建版本套餐')
  await click('建立工作稿')
  await expect(p.getByLabel('选择版本')).toHaveText('V1.0.0 · 工作稿')
  await openMaterials(p)
  await p
    .getByLabel('选择资料', { exact: true })
    .setInputFiles([file('受理.txt', '上限：10\n对象：甲方'), file('验收.txt', '上限：20\n对象：乙方')])
  await click('确认导入 · 2 份')
  const first = p.locator('.review-source').filter({ has: p.getByRole('heading', { name: '上限' }) })
  await first.locator('summary').click()
  await pick(first.getByLabel('核实人'), 'project')
  const sent = p.waitForRequest((r) => r.url().includes('/api/v1/issues/') && r.method() === 'POST')
  await first.getByRole('button', { name: '转交', exact: true }).click()
  const original = await sent
  const key = original.headers()['idempotency-key']
  const scope = original.url().split('/').at(-2)
  await expect(first.getByText(/^核实人\s+项目负责人$/)).toBeVisible()
  await switchUser(p, 'project')
  await expect(p.getByLabel('上限 采用口径')).toBeVisible()
  await expect(p.getByLabel('对象 采用口径')).toHaveCount(0)
  await expect(p.getByText(/甲方|乙方/)).toHaveCount(0)
  await switchUser(p, 'product')
  await openMaterials(p)
  await click('撤回整批资料')
  await p.getByRole('alertdialog').getByRole('button', { name: '确认撤回' }).click()
  await expect(p.getByText(/来源明细.*0 份/)).toBeVisible()
  const request = p.request
  const headers = { 'X-CSRF-TOKEN': (await (await request.get('/api/v1/session')).json()).csrfToken }
  const lookup = await request.post('/api/v1/commands/lookup', {
    headers,
    data: { operationId: 'resolveIssue', key, scope },
  })
  expect(lookup.status()).toBe(403)
  const replay = await request.post(original.url(), {
    headers: { ...headers, 'Idempotency-Key': key!, 'If-Match': original.headers()['if-match']! },
    data: original.postDataJSON(),
  })
  expect(replay.status()).toBe(403)
})

test('资料中声明的两项功能同用一份字典，首次整理保留两条用例和引用，不替人采用', async ({ page: p }) => {
  await login(p)
  await p.goto('/products/new')
  await p.getByLabel('产品名称').fill('库存核对')
  await p.getByLabel('业务范围').fill('门店收货与盘点')
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  await click('创建产品')
  await openMaterials(p)
  await p
    .getByLabel('选择资料', { exact: true })
    .setInputFiles([
      file('入库.txt', '功能名称：门店收货\n引用字典：库存 1.2\n用例：扫码后库存加一'),
      file('清点.txt', '功能名称：门店盘点\n引用字典：库存 1.2\n用例：差额为零时不调整'),
    ])
  await expect(p.getByLabel('清点.txt 能力名称')).toHaveValue('门店盘点')
  for (const label of await p.getByLabel('允许本次模型使用', { exact: true }).all()) await label.check()
  await click('确认导入 · 2 份')
  const first = p.locator('.initial-outline')
  await first.locator('summary').click()
  await expect(first.getByText('待核引用 · 库存 1.2')).toHaveCount(1)
  await expect(first.getByText('门店收货、门店盘点', { exact: true })).toBeVisible()
  await expect(first.getByText(/用例草稿/)).toHaveCount(2)
  await expect(p.getByLabel('工作定义', { exact: true })).toHaveCount(2)
  await p.reload()
  await openMaterials(p)
  await first.locator('summary').click()
  await expect(first).toContainText('尚未固定到本稿')
  await expect(first).toContainText('差额为零时不调整')
})
