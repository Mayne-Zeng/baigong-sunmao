import { zipSync, strToU8 } from 'fflate'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { exampleContent, initialContent, TypedImport, types, validateContent } from './index'
import { autoMap, propose } from './mapping'
import { parseInput, type Sheet } from './sheets'
import { ddl, parseDDL } from './model'

const load = (name: string, bytes: Uint8Array, type = '01.02') => {
  const parsed = parseInput(type, name, bytes)
  if (!('sheets' in parsed) || !parsed.sheets.length) throw Error('没有表格')
  return parsed.sheets
}
function proposal(type: string, sheet: Sheet, current = initialContent(type)) {
  const columns = sheet.columns ?? sheet.lines[0]!.cells
  return propose(
    type,
    current,
    sheet,
    1,
    sheet.columns ? 1 : 2,
    sheet.lines.at(-1)!.number,
    columns,
    autoMap(type, columns),
  )
}

describe.each(types.filter((t) => t.structured))('$id $name', ({ id }) => {
  it('JSON 导入后保留全部字段和可定版格式', () => {
    const value = exampleContent(id)
    const result = proposal(id, load('内容.json', strToU8(value), id)[0]!)
    expect(result.errors).toEqual([])
    const onApply = vi.fn()
    render(
      <TypedImport
        type={id}
        current={initialContent(id)}
        filename="内容.json"
        bytes={strToU8(value)}
        onApply={onApply}
        onCancel={vi.fn()}
      />,
    )
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    expect(onApply).toHaveBeenCalledWith(result.value, result.explanation)
    expect(validateContent(id, result.value)).toBeUndefined()
    const rows = JSON.parse(result.value)
    JSON.parse(value).forEach((row: unknown, i: number) => expect(rows[i]).toMatchObject(row as object))
  })
})

it('导入前只预览，重新导入按业务键对照，未匹配原条目和未导入字段仍在', () => {
  const onApply = vi.fn(),
    onCancel = vi.fn()
  const current = JSON.stringify([
    { 标准名: '主号', 定义: '旧义', 来源: '原来源' },
    { 标准名: '管理人', 定义: '未替换' },
  ])
  const bytes = strToU8('术语,释义,未匹配列\n主号,新义,备注\n副号,其他成员,备注')
  render(<TypedImport type="01.02" filename="表.csv" {...{ onApply, onCancel, current, bytes }} />)
  expect(screen.getByText('新增 1 · 修改 1 · 未匹配原条目 1 · 未匹配列 1')).toBeInTheDocument()
  const submit = screen.getByRole('button', { name: '确认导入' })
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox'))
  expect(onApply).not.toHaveBeenCalled()
  fireEvent.click(submit)
  expect(onApply).toHaveBeenCalledTimes(1)
  const [value, metadata] = onApply.mock.calls[0]!
  expect(JSON.parse(value)).toEqual([
    { 标准名: '主号', 定义: '新义', 来源: '原来源' },
    { 标准名: '管理人', 定义: '未替换' },
    { 标准名: '副号', 定义: '其他成员' },
  ])
  expect(metadata).toMatch(/工作表「CSV」.*第 2–3 行.*术语」→标准名.*未匹配列 1/)
})

it('异常定位到原行，缩小范围后解除拦截，取消不改现稿', () => {
  const onApply = vi.fn(),
    onCancel = vi.fn()
  render(
    <TypedImport
      type="01.02"
      filename="表.csv"
      current={initialContent('01.02')}
      bytes={strToU8('标准名,定义\n主号,\n副号,已定义')}
      {...{ onApply, onCancel }}
    />,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('第 2 行，请填写定义')
  const submit = screen.getByRole('button', { name: '确认导入' })
  expect(submit).toBeDisabled()
  fireEvent.change(screen.getByLabelText('起始行'), { target: { value: 3 } })
  expect(submit).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: '取消导入' }))
  expect(onCancel).toHaveBeenCalledOnce()
  expect(onApply).not.toHaveBeenCalled()
})

it('同名表头不猜列，CSV 保留引号、换行和公式文本', () => {
  const line = load('x.csv', strToU8('标准名,定义,定义\r\n"甲,乙","第一行\n""二""",=2+2'))[0]!
  expect(line.lines[1]!.cells).toEqual(['甲,乙', '第一行\n"二"', '=2+2'])
  expect(() => proposal('01.02', line)).toThrow('缺少定义')
  expect(() => load('x.csv', strToU8('"未闭合'))).toThrow('引号')
})

function workbook(body: string) {
  const data = (text: string) => new Uint8Array(strToU8(text))
  return zipSync({
    'xl/workbook.xml': data(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="清单" r:id="rId2"/><sheet name="其他" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': data(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': data(
      '<sst><si><t>标准名</t></si><si><t>定义</t></si><si><r><t>主</t></r><r><t>号</t></r></si></sst>',
    ),
    'xl/worksheets/sheet1.xml': data('<worksheet/>'),
    'xl/worksheets/sheet2.xml': data(body),
  })
}
it('XLSX 按关系选择工作表，保留跳列、真实行号，拒绝公式与外部实体', () => {
  const bytes = workbook(
    '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3" t="inlineStr"><is><t>负责人</t></is></c></row><row r="8"><c r="A8"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>',
  )
  const sheets = load('表.xlsx', bytes)
  expect(sheets.map((sheet) => sheet.name)).toEqual(['清单', '其他'])
  expect(sheets[0]!.lines[1]).toMatchObject({ number: 3, cells: ['主号', '', '负责人'] })
  expect(proposal('01.02', sheets[0]!).errors.join()).toContain('第 8 行，含公式')
  expect(() => load('表.xlsx', workbook('<!DOCTYPE worksheet><worksheet/>'))).toThrow('实体')
  expect(() => load('表.xlsx', workbook('<worksheet><row><c r="XFD1"/></row></worksheet>'))).toThrow('100 列')
})

it('DDL 仅抽取声明，保留方言未解析提示，字段和显式外键可往返', () => {
  const source =
    "CREATE TABLE team (id bigint PRIMARY KEY); CREATE TABLE member (id BIGINT, team_id bigint NOT NULL, amount DECIMAL(10, 2), PRIMARY KEY(id), CONSTRAINT fk_team FOREIGN KEY(team_id) REFERENCES team(id)); CREATE INDEX ix_member ON member(team_id); COMMENT ON TABLE team IS '群组';"
  const { rows, warnings } = parseDDL(source)
  expect(rows[2]).toMatchObject({
    表名: 'member',
    字段名: 'team_id',
    索引: 'ix_member',
    外键: 'team.id',
    非空: '是',
  })
  expect(rows[3]?.类型).toBe('DECIMAL(10, 2)')
  expect(warnings).toEqual(['第 4 条语句未解析'])
  expect(parseDDL(ddl(rows))).toEqual({ rows, warnings: [] })
  expect(() => parseDDL('SELECT 1;')).toThrow('CREATE TABLE')
})

it('无效编码、二进制、超量、YAML 别名和无效 JSONL 均不进入结构编辑', () => {
  expect(() => load('表.csv', new Uint8Array([0xff]))).toThrow('UTF-8')
  expect(() => load('表.xlsx', strToU8('坏包'))).toThrow('XLSX')
  expect(() => load('表.json', new Uint8Array(12 * 1024 * 1024 + 1))).toThrow('12 MiB')
  expect(() => load('表.yaml', strToU8('name: &item value\nfield: *item'))).toThrow('别名')
  expect(() => load('表.jsonl', strToU8('{"input":"提问"}\nplain'))).toThrow('第 2 行')
})

it('表名与上传文件名相同不改变映射要求，重新选择原件清除之前的确认', () => {
  const current = initialContent('01.02')
  const missing = { name: '检查脚本', columns: ['定义'], lines: [{ number: 1, cells: ['定义内容'] }] }
  expect(() => proposal('01.02', missing)).toThrow('缺少标准名')
  const props = { type: '01.02', filename: '材料.csv', current, onApply: vi.fn(), onCancel: vi.fn() }
  const view = render(<TypedImport {...props} bytes={strToU8('标准名,定义,额外列\n成员,定义,内容')} />)
  fireEvent.click(screen.getByRole('checkbox'))
  expect(screen.getByRole('button', { name: '确认导入' })).toBeEnabled()
  view.rerender(<TypedImport {...props} bytes={strToU8('标准名,定义,其他列\n成员,定义,内容')} />)
  expect(screen.getByRole('button', { name: '确认导入' })).toBeDisabled()
})

it('导入原生文本在替换已有正文前要求核对，两份同名来源不能沿用上次的确认', () => {
  const props = { type: '03.01', filename: '规格.md', current: '现稿', onApply: vi.fn(), onCancel: vi.fn() }
  const view = render(<TypedImport {...props} bytes={strToU8('# 第一稿')} />)
  const apply = screen.getByRole('button', { name: '确认导入' })
  expect(apply).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox'))
  expect(apply).toBeEnabled()
  view.rerender(<TypedImport {...props} bytes={strToU8('# 第二稿')} />)
  expect(apply).toBeDisabled()
  expect(props.onApply).not.toHaveBeenCalled()
})

describe.each(types.filter((t) => !t.structured))('$id $name', ({ id }) => {
  it('原生文本导入预览后确认写入编辑稿', () => {
    const text = exampleContent(id)
    const onApply = vi.fn()
    const name = id === '03.02' ? '流程.mmd' : id === '03.05' ? '接口.json' : '正文.md'
    render(
      <TypedImport
        type={id}
        filename={name}
        current={initialContent(id)}
        bytes={strToU8(text)}
        onApply={onApply}
        onCancel={vi.fn()}
      />,
    )
    expect(onApply).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    expect(onApply).toHaveBeenCalledWith(text, expect.stringContaining('UTF-8 全文'))
  })
})

it.each([
  ['重复.json', '[{"标准名":"主号","定义":"首义","定义":"次义"}]', /重复字段/],
  ['转义.json', '[{"标准名":"主号","定义":"首义","\\u5b9a\\u4e49":"次义"}]', /重复字段/],
  ['嵌套.json', '[{"标准名":"主号","定义":[{"nested":{"a":1,"\\u0061":2}}]}]', /重复字段/],
  [
    '行集.jsonl',
    '{"标准名":"主号","定义":"有效"}\r\n{"标准名":"副号","定义":{"🚀":"甲","\\ud83d\\ude80":"乙"}}',
    /第 2 行.*重复字段/,
  ],
] as const)('拒绝同一对象的重复字段，不能确认导入 %s', (filename, source, message) => {
  const onApply = vi.fn()
  render(
    <TypedImport
      type="01.02"
      current={initialContent('01.02')}
      filename={filename}
      bytes={strToU8(source)}
      onApply={onApply}
      onCancel={vi.fn()}
    />,
  )
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(screen.getByRole('button', { name: '确认导入' })).toBeDisabled()
  expect(onApply).not.toHaveBeenCalled()
})

it('不同对象可以有同名字段，引号、转义与冒号等字符串保持 JSON 原义', () => {
  const entries = [
    { 标准名: '主号', 定义: '{"a":"同名","a":"字符串"}\\\n\t":{}' },
    { 标准名: '副号', 定义: [{ 'a"b': '\\u0041' }, { 'a"b': 'A' }] },
  ]
  for (const ext of ['json', 'jsonl']) {
    const text =
      ext === 'json' ? JSON.stringify(entries) : entries.map((e) => JSON.stringify(e)).join('\n') + '\n'
    const sheet = load('表.' + ext, strToU8(text))[0]!
    expect(sheet.lines.map((r) => r.cells[1])).toEqual([entries[0]!.定义, JSON.stringify(entries[1]!.定义)])
  }
})

it('复合主键和索引按各自声明保留列序，经导入、行重排和重新生成仍保持原序', () => {
  const sql = 'CREATE TABLE m(a int,b int,c int,PRIMARY KEY(b,a)); CREATE INDEX ix_m ON m(c,a,b);'
  const { rows, warnings } = parseDDL(sql)
  expect(warnings).toEqual([])
  expect(rows.map((r) => r.字段名)).toEqual(['a', 'b', 'c'])
  const result = proposal('02.01', load('字段.sql', strToU8(sql), '02.01')[0]!)
  expect(result.errors).toEqual([])
  expect(ddl(JSON.parse(result.value))).toBe(ddl(rows))
  for (const model of [rows, rows.slice().reverse()]) {
    const generated = ddl(model)
    expect(generated).toContain('PRIMARY KEY ("b", "a")')
    expect(generated).toContain('CREATE INDEX "ix_m" ON "m" ("c", "a", "b")')
    expect(parseDDL(generated)).toEqual({ rows: model, warnings: [] })
  }
})

it('有缺项、冲突或不支持的复合声明整项提示，不得缩减成有效的单列约束', () => {
  const sql =
    'CREATE TABLE m(a int,b int, PRIMARY KEY(a,missing), UNIQUE(b,a)); CREATE INDEX idx ON m(a DESC,b); CREATE INDEX first_idx ON m(a); CREATE INDEX conflict ON m(b,a);'
  const { rows, warnings } = parseDDL(sql)
  expect(warnings).toHaveLength(4)
  const generated = ddl(rows)
  expect(generated).not.toMatch(/PRIMARY KEY|UNIQUE|"idx"|"conflict"/)
  expect(generated).toContain('CREATE INDEX "first_idx" ON "m" ("a")')
  const removed = parseDDL(
    'CREATE TABLE m(a int,b int,PRIMARY KEY(b,a)); CREATE INDEX ix_m ON m(b,a);',
  ).rows.slice(0, 1)
  expect(ddl(removed)).toContain('待核')
  expect(ddl(removed)).not.toMatch(/PRIMARY KEY|CREATE INDEX/)
})
