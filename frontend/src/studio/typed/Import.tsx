import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { firstPage, paginate, Pagination } from '@/components/ui/pagination'
import { fieldsOf, requiredFields } from './catalog'
import { keyFields, validateContent, initialContent } from './content'
import { TypedDiff } from './Diff'
import { SourceReader } from './Source'
import { autoMap, propose, type Mapping } from './mapping'
import { parseInput, type Sheet } from './sheets'

type ImportProps = {
  type: string
  filename: string
  bytes: Uint8Array
  current: string
  onApply: (value: string, mapping?: string) => void
  onCancel: () => void
}

function Actions({ onCancel, onSubmit }: { onCancel: () => void; onSubmit?: () => void }) {
  return (
    <div className="typed-tools import-actions" data-fn>
      <Button type="button" variant="outline" onClick={onCancel}>
        取消导入
      </Button>
      <Button
        type="button"
        disabled={!onSubmit}
        data-fn-tip={onSubmit ? '只更新编辑稿，不保存新版本' : '请先处理导入问题'}
        onClick={onSubmit}
      >
        确认导入
      </Button>
    </div>
  )
}

function Plain({ source, props }: { source: string; props: ImportProps }) {
  const problem = validateContent(props.type, source)
  const replacing =
    props.current.trim() && props.current !== initialContent(props.type) && props.current !== source
  const [confirmed, setAccepted] = useState<{ current: string; bytes: Uint8Array }>()
  const accepted = confirmed?.bytes === props.bytes && confirmed?.current === props.current
  return (
    <>
      <small>确认后用此文件的完整文本替换编辑稿，已保存版本及原件保持不变。</small>
      {problem ? (
        <Feedback>{problem}</Feedback>
      ) : replacing ? (
        <TypedDiff type={props.type} before={props.current} after={source} />
      ) : (
        <SourceReader type={props.type} value={source} />
      )}
      {replacing && !problem && (
        <label className="typed-ack">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) =>
              setAccepted(e.target.checked ? { current: props.current, bytes: props.bytes } : undefined)
            }
          />
          已核对差异，允许替换当前正文
        </label>
      )}
      <Actions
        onCancel={props.onCancel}
        onSubmit={
          problem || (replacing && !accepted)
            ? undefined
            : () => props.onApply(source, 'UTF-8 全文 · 共 ' + source.split('\n').length + ' 行')
        }
      />
    </>
  )
}
function SheetPreview({ sheet, props }: { sheet: Sheet; props: ImportProps }) {
  const { type, current } = props
  const header = sheet.lines[0]!
  const [headerRow, pickHeader] = useState(String(header.number))
  const line = sheet.lines.find((row) => row.number === Number(headerRow))
  const columns = sheet.columns ?? line?.cells ?? []
  const [mapping, setMapping] = useState<Mapping>(() => autoMap(type, columns))
  const [start, setStart] = useState(String(sheet.columns ? header.number : header.number + 1))
  const [end, setEnd] = useState(String(sheet.lines.at(-1)!.number))
  const [choice, changePage] = useState(firstPage)
  const [confirmed, setAccepted] = useState<{ sheet: Sheet; current: string }>()
  const accepted = confirmed?.sheet === sheet && confirmed.current === current
  const reset = () => {
    changePage(firstPage)
    setAccepted(undefined)
  }
  const required = requiredFields(type)
  const updateHeader = (value: string) => {
    pickHeader(value)
    const row = sheet.lines.find((r) => r.number === Number(value))
    setStart(String(Number(value) + 1))
    setMapping(autoMap(type, row?.cells ?? []))
    reset()
  }
  const candidate = useMemo(() => {
    try {
      if (!sheet.columns && line?.error) throw Error('表头' + line.error)
      return propose(type, current, sheet, Number(headerRow), Number(start), Number(end), columns, mapping)
    } catch (error) {
      return { message: (error as Error).message }
    }
  }, [type, current, sheet, line, headerRow, start, end, columns, mapping])
  const preview = 'preview' in candidate ? candidate : undefined
  const page = paginate(preview?.preview ?? [], choice, 8)
  const active = fieldsOf(type).filter((field) => mapping[field]! >= 0)
  const attention = Boolean(
    preview &&
    (preview.partial ||
      preview.unmatched.length ||
      sheet.warnings?.length ||
      preview.preview.some((row) => row.action === '修改')),
  )
  const apply =
    preview && !preview.errors.length && (!attention || accepted)
      ? () => props.onApply(preview.value, preview.explanation)
      : undefined
  return (
    <>
      <div className="typed-range">
        {!sheet.columns && (
          <label>
            表头行
            <FormInput
              aria-label="表头行"
              type="number"
              min={1}
              value={headerRow}
              onChange={(e) => updateHeader(e.target.value)}
            />
          </label>
        )}
        <label>
          起始行
          <FormInput
            aria-label="起始行"
            type="number"
            min={1}
            value={start}
            onChange={(e) => {
              setStart(e.target.value)
              reset()
            }}
          />
        </label>
        <label>
          结束行
          <FormInput
            aria-label="结束行"
            type="number"
            min={1}
            value={end}
            onChange={(e) => {
              setEnd(e.target.value)
              reset()
            }}
          />
        </label>
      </div>
      <h3>字段对应</h3>
      <div className="typed-fields typed-mappings">
        {fieldsOf(type).map((field) => (
          <div key={field}>
            <Select
              field
              aria-label={field + (required.includes(field) ? ' *' : '')}
              value={mapping[field] ?? -1}
              onValueChange={(next) => {
                setMapping({ ...mapping, [field]: Number(next) })
                reset()
              }}
            >
              <option value={-1}>不导入</option>
              {columns.map((name, i) => (
                <option value={i} key={i}>
                  {i + 1} 列 · {name.slice(0, 80) || '未命名'}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </div>
      <small>
        按{keyFields(type).join('、')}匹配。已选列会覆盖对应字段，空单元格也会写入。未匹配的原条目保留。
      </small>
      {'message' in candidate ? (
        <Feedback>{candidate.message}</Feedback>
      ) : (
        <>
          <b>{candidate.summary}</b>
          {candidate.errors.length > 0 && (
            <Feedback>
              <ul className="typed-issues">
                {candidate.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Feedback>
          )}
          {candidate.unmatched.length > 0 && (
            <small>未匹配列 · {candidate.unmatched.map((col) => col.name).join('、')}</small>
          )}
          {candidate.unknown.length > 0 && (
            <details>
              <summary>未匹配的原条目 · {candidate.unknown.length}</summary>
              <ul className="typed-issues">
                {candidate.unknown.map((r, i) => (
                  <li key={i}>
                    {keyFields(type)
                      .map((field) => r[field])
                      .join(' / ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {candidate.partial && (
            <Feedback tone="warning">仅导入正文，请在编辑稿内补充其余必填字段。</Feedback>
          )}
          {Boolean(sheet.warnings?.length) && (
            <Feedback tone="warning">
              <ul className="typed-issues">
                {sheet.warnings!.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </Feedback>
          )}
          <div className="typed-scroll">
            <table>
              <thead>
                <tr>
                  <th>行</th>
                  <th>变化</th>
                  {active.map((field) => (
                    <th key={field}>{field}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.rows.map(({ number, action, row }) => (
                  <tr key={number}>
                    <td>{number}</td>
                    <td>{action}</td>
                    {active.map((field) => (
                      <td key={field}>{row[field] || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.info.pages > 1 && <Pagination info={page.info} change={changePage} />}
          {candidate.preview.some((row) => row.action === '修改') && (
            <details open>
              <summary>核对修改前后</summary>
              <TypedDiff type={type} before={current} after={candidate.value} />
            </details>
          )}
          {attention && (
            <label className="typed-ack">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked ? { sheet, current } : undefined)}
              />
              已核对变更及未匹配项，仅导入预览中的内容
            </label>
          )}
        </>
      )}
      <Actions onCancel={props.onCancel} onSubmit={apply} />
    </>
  )
}

function Workbook({ sheets, props }: { sheets: Sheet[]; props: ImportProps }) {
  const [selection, select] = useState({ sheets, current: props.current, generation: 0, index: 0 })
  if (selection.sheets !== sheets || selection.current !== props.current) {
    select({ sheets, current: props.current, generation: selection.generation + 1, index: 0 })
    return null
  }
  const sheet = sheets[selection.index]
  return (
    <>
      {sheets.length > 1 && (
        <Select
          field
          aria-label="工作表"
          value={selection.index}
          onValueChange={(value) => select({ ...selection, index: Number(value) })}
        >
          {sheets.map(({ name }, i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </Select>
      )}
      {props.filename.toLowerCase().endsWith('.xlsx') && (
        <small>按原始单元格值预览，不套用日期或数字格式。含公式的行需转成静态值。</small>
      )}
      {sheet?.lines.length ? (
        <SheetPreview key={selection.generation + '-' + selection.index} sheet={sheet} props={props} />
      ) : (
        <>
          <Feedback>当前工作表没有可导入的内容，请换表或核对原件。</Feedback>
          <Actions onCancel={props.onCancel} />
        </>
      )}
    </>
  )
}

export function TypedImport(props: ImportProps) {
  const { type, filename, bytes } = props
  const parsed = useMemo(() => {
    try {
      return parseInput(type, filename, bytes)
    } catch (error) {
      return { message: (error as Error).message }
    }
  }, [type, filename, bytes])
  return (
    <section className="typed-root typed-import" aria-label="导入预览">
      <b>导入预览 · {filename}</b>
      {'message' in parsed ? (
        <>
          <Feedback>{parsed.message} 已接收的原件保留，可取消后重新选择。</Feedback>
          <Actions onCancel={props.onCancel} />
        </>
      ) : 'text' in parsed ? (
        <Plain source={parsed.text} props={props} />
      ) : (
        <Workbook key={type} sheets={parsed.sheets} props={props} />
      )}
    </section>
  )
}
