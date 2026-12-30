import { fireEvent, render, screen } from '@testing-library/react'
import { ConfirmProvider } from '@/components/ui/confirm'
import { describe, expect, it, vi } from 'vitest'
import {
  categories,
  types,
  requiredFields,
  initialContent,
  exampleContent,
  revisedExampleContent,
  validateContent,
  TypedEditor,
  TypedReader,
  TypedDiff,
} from './index'

it('九类五十型按正式编号有序，示例只用于验收', () => {
  expect(categories.map((c) => types.filter((t) => t.category === c.id).length)).toEqual([
    4, 4, 7, 5, 9, 4, 6, 4, 7,
  ])
  expect(types.map((t) => t.id)).toEqual(Array.from(new Set(types.map((t) => t.id))).sort())
})
describe.each(types)('$id $name', ({ id, structured }) => {
  it('允许空白起草，按类型校验、读、改和比较，禁止把结构存储格式当正文', () => {
    const value = exampleContent(id)
    expect(validateContent(id, initialContent(id))).toBeTruthy()
    expect(validateContent(id, value)).toBeUndefined()
    const revised = revisedExampleContent(id)
    expect(validateContent(id, revised)).toBeUndefined()
    const first = structured ? JSON.parse(value)[0][requiredFields(id)[0]!] : undefined
    const onChange = vi.fn()
    const view = render(
      <ConfirmProvider disabled={false}>
        <TypedEditor type={id} value={value} onChange={onChange} />
      </ConfirmProvider>,
    )
    const control = screen
      .getAllByRole('textbox')
      .find((el) => (el as HTMLInputElement).value === (first ?? value))
    expect(control).toBeDefined()
    const changedText = (first ?? value) + '补充'
    fireEvent.change(control!, { target: { value: changedText } })
    const after = onChange.mock.lastCall![0] as string
    expect(after).toContain('补充')
    view.rerender(<TypedReader type={id} value={value} />)
    expect(screen.queryByRole('textbox', { name: /正文|内容|源码/ })).not.toBeInTheDocument()
    if (structured) {
      expect(view.container.textContent).toContain(first)
      expect(view.container.textContent).not.toContain('[{"')
    }
    expect(view.container.textContent).not.toContain('无法解析')
    view.rerender(<TypedDiff type={id} before={value} after={after} />)
    expect(view.container.textContent).toContain('补充')
    if (structured) expect(view.container.textContent).not.toContain('[{"')
    const changes = structured
      ? Object.entries(JSON.parse(revised)[0]).filter(([k, v]) => JSON.parse(value)[0][k] !== v)
      : []
    view.rerender(
      <ConfirmProvider disabled={false}>
        <TypedEditor type={id} value={value} onChange={onChange} />
      </ConfirmProvider>,
    )
    const field = structured ? screen.getByLabelText(changes[0]![0]) : screen.getByRole('textbox')
    const next = structured ? (changes[0]![1] as string) : revised
    fireEvent.change(field, { target: { value: next } })
    expect(onChange.mock.lastCall![0]).toEqual(revised)
    view.rerender(<TypedDiff type={id} before={value} after={revised} />)
    const changeText = structured ? next : next.split('\n').find((line) => !value.includes(line))!
    expect(changeText).toBeTruthy()
    expect(view.container.textContent).toContain(changeText)
    if (structured) expect(view.container.textContent).toContain('修改 1')
  })
})

it('标准术语、同范围代码和悬空关系会在定版前拦截', () => {
  const validate = (id: string, rows: unknown[]) => validateContent(id, JSON.stringify(rows))
  expect(
    validate('01.02', [
      { 标准名: '主号', 定义: '管理员' },
      { 标准名: '主号', 定义: '所有号码' },
    ]),
  ).toContain('同名')
  expect(
    validate('02.02', [
      { 代码: 'A', 名称: '正常' },
      { 代码: 'A', 名称: '待核' },
    ]),
  ).toContain('重复')
  expect(validate('01.03', [{ 对象: '主号', 定义: '管理号码', 关系: '属于', 目标对象: '成员' }])).toContain(
    '目标对象',
  )
  expect(validate('02.03', [{ 源字段: '副号上限', 目标字段: '总上限' }])).toBeUndefined()
  expect(validate('08.01', [{ 仓库: 'groups', 完整提交号: 'latest' }])).toContain('提交号')
  expect(validate('08.03', [{ 制品: '镜像', 版本: '1.0', 摘要: 'latest' }])).toContain('摘要')
})

it('支持 Mermaid 分支、连续连线、状态与时序，对错误定位到行，不激活交互指令', () => {
  const source = 'flowchart LR\n A[提交] -->|超时| B[查单] --> C[结束]'
  expect(validateContent('03.02', source)).toBeUndefined()
  expect(validateContent('03.02', 'stateDiagram-v2\n [*] --> 申请\n 申请 --> 完结: 办结')).toBeUndefined()
  expect(validateContent('03.02', 'sequenceDiagram\n用户->>系统: 提交\n系统-->>用户: 返回')).toBeUndefined()
  expect(validateContent('03.02', 'flowchart TD\nA-->B\nclick A "https://invalid.example"')).toContain(
    '第 3 行',
  )
  const { container } = render(<TypedReader type="03.02" value={source} />)
  expect(screen.getByText('结束')).toBeInTheDocument()
  expect(container.querySelector('a')).toBeNull()
})

it('只读 Markdown 和接口预览不加载外链、脚本和上传原生 HTML', () => {
  const view = render(
    <TypedReader
      type="01.01"
      value={
        '![图片](https://example.invalid/photo) [资料](https://example.invalid)\n\n<script>void(0)</script>\n<img src="https://example.invalid">'
      }
    />,
  )
  expect(view.container.querySelector('a,img,script,iframe')).toBeNull()
  const source =
    'openapi: 3.0.0\npaths:\n  /groups:\n    get:\n      parameters:\n        - in: query\n          name: groupId\n          required: true\n      responses:\n        400:\n          description: 参数错误'
  view.rerender(<TypedReader type="03.05" value={source} />)
  expect(view.container.textContent).toMatch(/GET.*groups.*groupId.*400.*参数错误/s)
  expect(validateContent('03.05', 'openapi: 3.0.2\npaths: {}')).toContain('至少')
  view.rerender(<TypedDiff type="03.05" before={source} after={source.replace('true', 'false')} />)
  expect(view.container.textContent).toContain('GET /groups')
})

it('技能入口前置元信息、非空正文和技能命名校验', () => {
  const source = exampleContent('05.03')
  expect(validateContent('05.03', source.replace('check-group', '--'))).toContain('name')
  expect(validateContent('05.03', source.replace(/description:.+/, 'description: ""'))).toContain(
    'description',
  )
  expect(validateContent('05.03', source.slice(0, source.lastIndexOf('---') + 3))).toContain('步骤')
})

it('规则调整顺序保留编号，重叠范围提示人工核对', () => {
  const value = JSON.stringify([
    { 规则编号: 'R-1', 条件: '人数 >= 4', 动作: '拒绝' },
    { 规则编号: 'R-2', 条件: '人数 > 3', 动作: '继续' },
  ])
  const onChange = vi.fn()
  const { container } = render(
    <ConfirmProvider disabled={false}>
      <TypedEditor type="03.03" value={value} onChange={onChange} />
    </ConfirmProvider>,
  )
  expect(container.textContent).toContain('重叠')
  fireEvent.click(screen.getByRole('button', { name: '下移条目' }))
  expect(JSON.parse(onChange.mock.lastCall![0])[0].规则编号).toBe('R-2')
})

it('提示词预览局部替换变量，保留缺项标识', () => {
  const value = JSON.stringify([{ 场景: '人数确认', 指令: '核对{{地区}}的{{人数}}', 示例: '{"地区":"B省"}' }])
  const { container } = render(<TypedReader type="05.05" value={value} />)
  expect(container.textContent).toContain('核对B省的〔待补 人数〕')
})

it('选定版模型可带入映射字段，派生非空、字符上限和复合主键检查', async () => {
  const { modelFields, qualityRows } = await import('./index')
  const model = JSON.stringify([
    { 表名: 'team', 字段名: 'id', 主键: '是' },
    { 表名: 'team', 字段名: 'tenant', 主键: '是', 类型: 'varchar(12)' },
  ])
  const fields = modelFields(model)
  expect(fields).toEqual(['team.id', 'team.tenant'])
  const quality = qualityRows(model)
  expect(validateContent('02.04', quality)).toBeUndefined()
  expect(JSON.parse(quality)).toHaveLength(4)
  expect(quality).toContain('字符数超过 12')
  expect(quality).toContain('id、tenant 的组合值重复')
  expect(qualityRows('invalid')).toBe('[]')
  const { container } = render(
    <ConfirmProvider disabled={false}>
      <TypedEditor type="02.03" modelFields={fields} value={initialContent('02.03')} onChange={vi.fn()} />
    </ConfirmProvider>,
  )
  expect(container.querySelectorAll('datalist option')).toHaveLength(2)
  expect(screen.getByLabelText('源字段')).toHaveAttribute('list')
  expect(screen.getByLabelText('目标字段')).toHaveAttribute('list')
})

it('字段字典筛选只改变列表，详情可回看，完整模型的 ER 图与 DDL 保持一致', () => {
  const { container } = render(<TypedReader type="02.01" value={exampleContent('02.01')} />)
  expect(container.querySelectorAll('table')).toHaveLength(2)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'group_id' } })
  expect(container.querySelectorAll('table')).toHaveLength(1)
  expect(container.textContent).toContain('family_group.id')
  expect(container.textContent).toContain('CREATE TABLE "family_group"')
  fireEvent.click(screen.getByRole('button', { name: '查看第 2 条详情' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('member')
})

it('切换案例模板保留已有的详细背景与处理，不清空原稿', () => {
  const value = JSON.stringify([
    { 问题: '主号数量', 结论: '一名', 案例类型: '问答', 背景: '已确认身份', 处理: '核对记录' },
  ])
  render(
    <ConfirmProvider disabled={false}>
      <TypedEditor type="01.04" value={value} onChange={vi.fn()} />
    </ConfirmProvider>,
  )
  expect(screen.getByLabelText('背景')).toHaveValue('已确认身份')
  expect(screen.getByLabelText('处理')).toHaveValue('核对记录')
})

it('质量规则派生超过行数时不截断写回', async () => {
  const { qualityRows } = await import('./index')
  const model = JSON.stringify(
    Array.from({ length: 1001 }, (_, i) => ({
      表名: 'sample',
      字段名: 'item_' + i,
      类型: 'varchar(30)',
      非空: '是',
    })),
  )
  expect(qualityRows(model)).toBe('[]')
})
