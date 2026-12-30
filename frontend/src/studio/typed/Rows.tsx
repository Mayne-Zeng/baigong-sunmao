import { useId, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { FormArea, FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { Search } from '@/shared/ui'
import { fieldsOf, requiredFields } from './catalog'
import { blank, overlappingRules, emptyRow, limit, readRows, rowIssues, type Row } from './content'
import { ddl, dictionary, yes } from './model'
import { Graph, Prose, SourceEditor, SourceReader, type EditProps, type SourceProps } from './Source'
import { isObject, readData } from './formats'
import './typed.css'

const nouns: Record<string, string> = {
  '01.02': '术语',
  '01.03': '对象',
  '01.04': '案例',
  '02.01': '字段',
  '02.02': '代码',
  '02.03': '映射',
  '02.04': '检查项',
  '03.03': '规则',
  '03.04': '页面状态',
  '03.06': '事件',
  '03.07': '指标',
  '05.01': '条款',
  '05.04': '角色',
  '05.05': '提示词',
  '05.06': '步骤',
  '07.01': '用例',
  '07.03': '样本',
  '07.04': '任务',
  '08.04': '组件',
  '09.02': '参数',
  '09.04': '阶段',
}
const hints: Record<string, string> = {
  '01.02': '地方对应关系请在单独的术语表里填写，并选择标准表的固定版本。',
  '01.03': '同一对象可分条维护多种关系。目标对象也需要定义。',
  '01.04': '请仅记录已脱敏、获准使用的案例。尚未核实的经验请标明。',
  '02.01': '每行一个字段。外键写作 表名.字段名，导入的复合主键和索引保留列序，未标序号时按条目顺序生成。',
  '02.03': '可独立维护。组合或拆分请写明转换前提，有疑问时标为待核。',
  '02.04': '非空、长度等基础检查由模型派生。这里只写复杂条件和例外。',
  '03.03': '编号用于定位规则。按优先级和条目顺序核对条件，无须逐条定版。',
  '05.05': '变量用双花括号标注，如 {{地区}}。示例和默认值可填 JSON 对象。',
  '05.08': '只声明能力需求，请勿填写连接凭据。',
  '05.09': '只维护模型需求，不填写实际连接或个人密钥。',
  '07.03': '使用合成或获准的脱敏样本。事件序列每行一步。',
  '08.01': '记录完整的固定提交号。本地模式不会同步仓库或提供源码下载。',
  '08.03': '登记制品的 SHA-256 摘要。实际取件和校验需另行授权。',
  '09.02': '只填写配置模板，不收集生产参数和密钥。',
}
const choices: Record<string, string[]> = {
  案例类型: ['典型', '特殊', '异常', '易错', '跨省差异', '问答'],
  核实状态: ['待核', '已核实'],
  主键: ['是', '否'],
  非空: ['是', '否'],
  唯一: ['是', '否'],
  用途: ['研发辅助', '业务运行', '研发辅助与业务运行'],
}
const longFields = new Set(
  '定义 问题 结论 处理 条件 脚本 指令 预期 预期结果 请求 样例 模板 参数模板 输出结构 示例 转换说明 操作步骤 判断方法 动作 参考结果 事件序列 载荷 原型'.split(
    ' ',
  ),
)
const has = (row: Row, term: string) =>
  !term || Object.values(row).some((v) => v.toLowerCase().includes(term.toLowerCase()))

function renderVariables(row: Row) {
  const variables = new Map<string, string>()
  for (const source of [row.默认值, row.示例]) {
    if (!source) continue
    try {
      const data: unknown = readData(source, true)
      if (!isObject(data)) throw Error()
      for (const [key, v] of Object.entries(data))
        variables.set(key, typeof v === 'string' ? v : JSON.stringify(v))
    } catch {
      return <Feedback tone="warning">请用 JSON 对象填写示例和默认值以预览变量。</Feedback>
    }
  }
  return (
    <div>
      <b>变量替换预览</b>
      <pre>
        {row.指令?.replace(
          /\{\{([^{}]+)\}\}/g,
          (_, key: string) => variables.get(key.trim()) ?? '〔待补 ' + key.trim() + '〕',
        )}
      </pre>
    </div>
  )
}

function Model({
  rows,
  filter = '',
  locate,
}: {
  rows: Row[]
  filter?: string
  locate?: (index: number) => void
}) {
  const tables = dictionary(rows.filter((row) => has(row, filter)))
  const positions = new Map(rows.map((r, index) => [r, index]))
  const keys = new Set(rows.map((r) => r.表名 + '.' + r.字段名))
  const links = rows.filter((row) => row.外键 || row.逻辑关系)
  return (
    <div className="typed-model">
      <details open>
        <summary>字段字典 · {tables.length} 张表</summary>
        {filter && <small>搜索仅筛选字段字典，ER 图和 DDL 根据完整模型生成。</small>}
        {tables.map((t) => (
          <details key={t.name} open={tables.length <= 3}>
            <summary>
              {t.name} · {t.columns.length} 个字段
            </summary>
            <div className="typed-scroll">
              <table>
                <thead>
                  <tr>
                    <th>字段</th>
                    <th>类型</th>
                    <th>约束与检查</th>
                    <th>含义</th>
                    {locate && <th>操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {t.columns.map((r, i) => (
                    <tr key={i}>
                      <td>{r.字段名}</td>
                      <td>{r.类型 || '待补'}</td>
                      <td>
                        {[
                          yes(r.主键) && '主键' + (r.主键?.startsWith('是（') ? r.主键.slice(1) : ''),
                          (yes(r.主键) || yes(r.非空)) && '非空',
                          yes(r.唯一) && '唯一',
                          r.类型?.match(/^(?:var)?char\s*\((\d+)\)$/i) &&
                            '长度上限 ' + r.类型.match(/\d+/)?.[0],
                          r.枚举 && '枚举 ' + r.枚举,
                          r.索引 && '索引 ' + r.索引,
                          r.外键 && '外键 ' + r.外键,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </td>
                      <td>{r.含义}</td>
                      {locate && (
                        <td data-fn>
                          <Button
                            type="button"
                            variant="subtle"
                            size="compact"
                            aria-label={'查看第 ' + (positions.get(r)! + 1) + ' 条详情'}
                            onClick={() => locate(positions.get(r)!)}
                          >
                            详情
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </details>
      <details open>
        <summary>ER 图 · {links.length} 条关系</summary>
        {links.length ? (
          <Graph
            edges={links.map((r) => ({
              from: r.表名 + '.' + r.字段名,
              to: r.外键 || r.逻辑关系!,
              condition: r.外键 ? (keys.has(r.外键) ? '外键' : '外键 · 目标待核') : '逻辑关系',
            }))}
          />
        ) : (
          <small>填写外键或逻辑关系后显示连线。</small>
        )}
      </details>
      <details>
        <summary>DDL 预览</summary>
        <small>根据已填字段生成通用 SQL 草稿。缺失类型、方言及约束须人工核对，不执行。</small>
        <pre>{ddl(rows)}</pre>
      </details>
    </div>
  )
}

function Extras({ type, rows, locate }: { type: string; rows: Row[]; locate?: (index: number) => void }) {
  if (type === '02.01') return <Model rows={rows} />
  if (type === '01.03') {
    const relations = rows.filter((row) => row.关系 && row.目标对象)
    return relations.length ? (
      <Graph
        edges={relations.map((row) => ({ from: row.对象!, to: row.目标对象!, condition: row.关系! }))}
        onLocate={
          locate
            ? (name) => {
                const index = rows.findIndex((row) => row.对象 === name)
                if (index !== -1) locate(index)
              }
            : undefined
        }
      />
    ) : null
  }
  if (type === '05.06' && rows.length > 1)
    return (
      <Graph
        edges={rows.slice(1).map((r, i) => ({
          from: rows[i]!.步骤!,
          to: r.步骤!,
          condition: rows[i]!.分支 || rows[i]!.暂停 || '下一步',
        }))}
      />
    )
  if (type === '03.03') {
    const collisions = overlappingRules(rows)
    return collisions.length ? (
      <Feedback tone="warning">
        {collisions.join('、')} 的条件重叠，请核实优先级和例外。复杂表达式需人工核对。
      </Feedback>
    ) : null
  }
  return null
}

function Supplement({ type, row }: { type: string; row: Row }) {
  if (type === '05.05' && row.指令) return renderVariables(row)
  if (type === '07.03' && row.事件序列)
    return (
      <ol className="typed-timeline">
        {row.事件序列.split('\n').map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ol>
    )
  if (type === '02.03' && row.源字段 && !row.转换条件) return <small>转换前提待核，不自动执行换算。</small>
  if (type === '01.04' && row.核实状态 !== '已核实') return <small>经验待核</small>
  return null
}

const caseGuide: Record<string, string> = {
  典型: '写明常见办理场景、标准步骤和结果。',
  特殊: '写明适用人群、例外条件和特殊处理依据。',
  异常: '记录异常信号、核查顺序和恢复结果。',
  易错: '指出常见误解及正确做法。',
  跨省差异: '说明各省口径和差异生效范围。',
  问答: '直接填写问题和答复。已有背景和处理说明会保留。',
}
function RowEditor({ type, rows, onChange, modelFields = [] }: Omit<EditProps, 'value'> & { rows: Row[] }) {
  const listId = useId()
  const hasFields = type === '02.03' && modelFields.length > 0
  const [index, select] = useState(0)
  const [filter, setFilter] = useState('')
  const ask = useConfirm()
  const box = useRef<HTMLDivElement>(null)
  const active = Math.min(index, Math.max(0, rows.length - 1)),
    row = rows[active]
  const fields = fieldsOf(type),
    required = requiredFields(type)
  const noun = nouns[type] ?? '条目'
  const options = rows.map((r, i) => ({ r, i })).filter(({ r }) => has(r, filter))
  const change = (next: Row[], at: number) => {
    setFilter('')
    onChange(JSON.stringify(next))
    select(at)
  }
  const patch = (field: string, value: string) =>
    onChange(JSON.stringify(rows.map((r, i) => (i === active ? { ...r, [field]: value } : r))))
  function move(to: number) {
    const next = rows.slice()
    next.splice(active, 1)
    next.splice(to, 0, row!)
    change(next, to)
  }
  const add = () => {
    change([...rows, blank(type)], rows.length)
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('input,textarea')?.focus())
  }
  const remove = async () => {
    if (
      row &&
      (emptyRow(row) ||
        (await ask({
          title: '移除第 ' + (active + 1) + ' 条' + noun + '？',
          detail: '只移除编辑中的条目。已保存的版本和原件保持不变。',
          action: '移除',
        })))
    ) {
      change(
        rows.filter((_, i) => i !== active),
        Math.max(0, active - 1),
      )
    }
  }
  const issues = rowIssues(type, rows).filter((issue) => !emptyRow(rows[issue.row]!) && !issue.missing)
  return (
    <div className="typed-root">
      <div className="typed-tools" data-fn>
        <b>
          {noun} · {rows.length}
        </b>
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={rows.length >= limit}
          data-fn-tip={rows.length >= limit ? '最多 2,000 条' : undefined}
          onClick={add}
        >
          <Plus />
          添加{noun}
        </Button>
      </div>
      {hints[type] && <small>{hints[type]}</small>}
      {hasFields && (
        <>
          <small>源字段和目标字段可从已引用的模型版本选择，也可直接输入。</small>
          <datalist id={listId}>
            {Array.from(new Set(modelFields)).map((name) => (
              <option value={name} key={name} />
            ))}
          </datalist>
        </>
      )}
      <div className="typed-work">
        <aside>
          <Search value={filter} label={'检索' + noun} onChange={setFilter} />
          <div className="typed-list">
            {options.map(({ r, i }) => (
              <button type="button" key={i} aria-pressed={i === active} onClick={() => select(i)}>
                <small>{i + 1}</small>
                <span>
                  {required
                    .slice(0, 2)
                    .map((k) => r[k])
                    .filter(Boolean)
                    .join(' · ')
                    .slice(0, 80) || '待填写'}
                </span>
              </button>
            ))}
            {!options.length && <small>{rows.length ? '无匹配项' : '请添加' + noun}</small>}
          </div>
        </aside>
        {row && (
          <section>
            <div className="typed-tools" data-fn>
              <b>第 {active + 1} 条</b>
              <Button
                type="button"
                size="compact"
                variant="subtle"
                aria-label="上移条目"
                disabled={!active}
                onClick={() => move(active - 1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                size="compact"
                variant="subtle"
                aria-label="下移条目"
                disabled={active >= rows.length - 1}
                onClick={() => move(active + 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                size="compact"
                variant="subtle"
                aria-label={'移除' + noun}
                onClick={remove}
              >
                <Trash2 />
              </Button>
            </div>
            {type === '01.04' && row.案例类型 && Object.hasOwn(caseGuide, row.案例类型) && (
              <small>{caseGuide[row.案例类型]}</small>
            )}
            <div ref={box} className="typed-fields">
              {fields.map((key) => {
                const mandatory = required.includes(key)
                const cell = row[key] ?? ''
                if (type === '01.04' && row.案例类型 === '问答' && ['背景', '处理'].includes(key) && !cell)
                  return null
                const update = (value: string) => patch(key, value)
                const options = choices[key]
                if (options)
                  return (
                    <div key={key}>
                      <Select field aria-label={key} value={cell} onValueChange={update}>
                        <option value="">请选择</option>
                        {cell && !options.includes(cell) && <option value={cell}>{cell}</option>}
                        {options.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )
                const props = {
                  'aria-label': key,
                  'aria-required': mandatory,
                  required: mandatory,
                  value: cell,
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    update(e.target.value),
                }
                return (
                  <label key={key}>
                    {key}
                    {mandatory ? ' *' : ''}
                    {longFields.has(key) || cell.includes('\n') ? (
                      <FormArea rows={3} {...props} />
                    ) : (
                      <FormInput
                        {...props}
                        list={hasFields && ['源字段', '目标字段'].includes(key) ? listId : undefined}
                      />
                    )}
                  </label>
                )
              })}
            </div>
            <Supplement type={type} row={row} />
          </section>
        )}
      </div>
      {issues.length > 0 && (
        <Feedback tone="warning">
          第 {issues[0]!.row + 1} 条，{issues[0]!.message}
        </Feedback>
      )}
      <Extras type={type} rows={rows} locate={select} />
    </div>
  )
}

function RowReader({ type, rows }: { type: string; rows: Row[] }) {
  const [filter, setFilter] = useState('')
  const [selected, select] = useState<number>()
  const [choice, change] = useState(firstPage)
  const trigger = useRef<HTMLElement | null>(null)
  const page = paginate(
    rows.map((r, i) => ({ r, i })).filter(({ r }) => has(r, filter)),
    choice,
    10,
  )
  const fields = fieldsOf(type).filter((f) => rows.some((r) => r[f]))
  const row = selected !== undefined ? rows[selected] : undefined
  const priority: Record<string, string[]> = {
    '01.02': ['标准名', '定义', '地方名称', '语义差异'],
    '02.02': ['代码', '名称', '状态', '业务含义'],
    '02.03': ['源字段', '目标字段', '转换条件', '转换说明'],
    '03.03': ['规则编号', '条件', '动作', '优先级'],
  }
  const summaries = Array.from(new Set([...(priority[type] ?? []), ...fields]))
    .filter((key) => fields.includes(key))
    .slice(0, 4)
  const locate = (i: number) => {
    trigger.current = document.activeElement as HTMLElement
    select(i)
  }
  return (
    <div className="typed-root">
      {type !== '02.01' && <Extras type={type} rows={rows} locate={locate} />}
      <div className="typed-tools">
        <b>
          {nouns[type] ?? '条目'} · {page.info.total}
        </b>
        <Search
          icon
          label="检索全部字段"
          value={filter}
          onChange={(s) => {
            setFilter(s)
            change(firstPage)
            select(undefined)
          }}
        />
      </div>
      {type === '02.01' ? (
        <Model rows={rows} filter={filter} locate={locate} />
      ) : page.rows.length ? (
        <>
          <div className="typed-scroll">
            <table>
              <thead>
                <tr>
                  {summaries.map((key) => (
                    <th key={key}>{key}</th>
                  ))}
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map(({ r, i }) => (
                  <tr key={i}>
                    {summaries.map((key) => (
                      <td key={key}>{r[key] || '—'}</td>
                    ))}
                    <td data-fn>
                      <Button
                        type="button"
                        variant="subtle"
                        size="compact"
                        aria-label={'查看第 ' + (i + 1) + ' 条详情'}
                        onClick={(e) => {
                          trigger.current = e.currentTarget
                          select(i)
                        }}
                      >
                        详情
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.info.pages > 1 && <Pagination info={page.info} change={change} />}
        </>
      ) : (
        <small>{rows.length ? '无匹配项' : '暂无条目'}</small>
      )}
      {page.rows.length === 1 && <Supplement type={type} row={page.rows[0]!.r} />}
      <Dialog.Root
        open={!!row}
        onOpenChange={(open) => {
          if (!open) select(undefined)
        }}
      >
        {row && (
          <Dialog.Portal>
            <Dialog.Overlay className="overlay" />
            <Dialog.Content
              className="dialog product-info product-info-drawer typed-detail"
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                trigger.current?.focus({ preventScroll: true })
              }}
            >
              <div className="typed-tools" data-fn>
                <Dialog.Title>{nouns[type] ?? '条目'}详情</Dialog.Title>
                <Dialog.Close type="button" aria-label="关闭详情">
                  <X size={18} />
                </Dialog.Close>
              </div>
              <dl>
                {fields
                  .filter((f) => row[f])
                  .map((f) => (
                    <div key={f}>
                      <dt>{f}</dt>
                      <dd>{type === '01.04' && longFields.has(f) ? <Prose text={row[f]!} /> : row[f]}</dd>
                    </div>
                  ))}
              </dl>
              <Supplement type={type} row={row} />
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </div>
  )
}

export function TypedEditor(props: EditProps) {
  if (!fieldsOf(props.type).length) return <SourceEditor key={props.type} {...props} />
  const rows = readRows(props.type, props.value)
  return rows ? (
    <RowEditor
      key={props.type}
      type={props.type}
      rows={rows}
      onChange={props.onChange}
      modelFields={props.modelFields}
    />
  ) : (
    <Feedback>此稿表格结构无法解析，请核对版本后重试。原文保留。</Feedback>
  )
}

export function TypedReader(props: SourceProps) {
  if (!fieldsOf(props.type).length) return <SourceReader key={props.type} {...props} />
  const rows = readRows(props.type, props.value)
  return rows ? (
    <RowReader key={props.type} type={props.type} rows={rows} />
  ) : (
    <Feedback>此版本的表格结构无法解析，请核对类型或重新读取。</Feedback>
  )
}
