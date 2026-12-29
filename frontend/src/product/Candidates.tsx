import { useRef, useState } from 'react'
import { FormInput, FormArea } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { extract } from '@/studio/extract'
import type { Original } from '@/studio/model'
import { readAsset } from '@/studio/readAsset'
import { CommandForm } from '@/work/Forms'
import type { AssetInfo } from './model'
import { listCandidates, proposalFromAsset, type Candidate, type DraftFunction } from './daily'
import { FileUp, Plus, Split } from 'lucide-react'

export type BatchMode = '导入功能清单' | '从资产提炼' | '新建能力'
type Row = Candidate & { selected: boolean; key: string }
export function Candidates({
  mode,
  singleSentence,
  locked = false,
  caps,
  assets,
  data,
  close,
  done,
  initial,
}: {
  singleSentence?: boolean
  locked?: boolean
  initial?: Candidate[]
  mode: BatchMode
  caps: DraftFunction[]
  assets: AssetInfo[]
  data: Record<string, string>
  close: () => void
  done: (name: string) => void
}) {
  function suggest(row: Candidate): Row {
    const existing = caps.find((c) => c.name === row.name)
    return {
      ...row,
      key: crypto.randomUUID(),
      selected: true,
      target: existing?.id ?? '',
      domain: existing?.domain ?? row.domain,
    }
  }
  const empty = () => suggest({ source: '手动录入', name: '', domain: '', statement: '' })
  const [rows, set] = useState<Row[]>(() => initial?.map(suggest) ?? (mode === '新建能力' ? [empty()] : []))
  const [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [search, filter] = useState('')
  const [chosen, choose] = useState<string[]>([])
  const selected = rows.filter((r) => r.selected)
  const title = (row: Row) => row.name.trim() || [...row.statement.trim()].slice(0, 36).join('')
  function nameConflict() {
    const occupied = new Map(caps.map((c) => [c.name, 0]))
    for (const [i, row] of rows.entries()) {
      if (!row.selected || row.target) continue
      const name = title(row)
      if (!name) continue
      const first = occupied.get(name)
      if (first === 0)
        return (rows.length > 1 ? '第 ' + (i + 1) + ' 条与本稿已有能力重名。' : '本稿已有同名能力。') +
          '请另填名称，或在「归属」中选择已有能力。'
      if (first)
        return '第 ' + (i + 1) + ' 条与第 ' + first + ' 条重名。' +
          (row.name.trim() ? '请修改能力名称。' : '请修改业务说明开头，或填写不同的能力名称。')
      occupied.set(name, i + 1)
    }
  }
  const conflict = singleSentence && nameConflict()
  const update = (key: string, patch: Partial<Row>) =>
    set((old) => old.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  async function prepare(make: () => Promise<Candidate[]>) {
    wait(true)
    fail('')
    try {
      const items = await make()
      if (!items.length) throw Error('没有读到功能行，请核对文件或资产。')
      set((old) => [...old, ...items.map(suggest)])
      choose([])
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const list = useRef<HTMLDivElement>(null)
  const manual = mode === '新建能力'
  const multiple = !manual || rows.length > 1
  function insert(index: number, row: Row) {
    set([...rows.slice(0, index), row, ...rows.slice(index)])
    requestAnimationFrame(() => {
      const section = list.current?.children[index]
      if (manual && section) {
        section.scrollIntoView({ block: 'nearest' })
        section.querySelector<HTMLElement>(singleSentence ? 'textarea' : 'input:not([type=hidden],[type=checkbox])')?.focus()
      }
    })
  }
  const add = (
    <Button type="button" disabled={locked} className="cap-add" variant={manual ? 'subtle' : 'outline'}
      onClick={() => insert(rows.length, empty())}><Plus />再加一条</Button>
  )
  const visible = assets.filter((a) => a.name.includes(search.trim()))
  return (
    <div className="daily-batch stack">
      {!manual && <div className="line">
        <b>核对候选功能</b>
        <Button variant="outline" onClick={close}>
          {initial ? '取消整理' : '取消'}
        </Button>
      </div>}
      {!initial && mode === '导入功能清单' && (
        <div className="daily-upload">
          <label className="link">
            <FileUp size={16} />
            选择功能清单
            <input
              type="file"
              hidden
              aria-label="选择功能清单"
              accept=".xlsx,.tsv,.csv,.txt"
              disabled={busy}
              onChange={(ev) => {
                const file = ev.target.files?.[0]
                ev.target.value = ''
                if (file) void prepare(async () => listCandidates(await extract(file), file.name))
              }}
            />
          </label>
          <p>
            支持 XLSX、CSV 和制表符文本。建议列名为「业务域、功能名称、功能说明」。同一业务域可包含多项功能。
          </p>
        </div>
      )}
      {mode === '从资产提炼' && (
        <div className="stack">
          <div className="actions">
            <FormInput
              type="search"
              aria-label="搜索提炼来源"
              placeholder="搜索资产名称"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={!chosen.length || busy}
              onClick={() =>
                void prepare(async () => {
                  const result: Candidate[] = []
                  for (const id of chosen) {
                    const asset = assets.find((x) => x.id === id)!
                    const record: Original = await readAsset('assets/' + id, new AbortController().signal)
                    const rev = record.revisions.find((r) => r.revision === asset.revision)
                    if (!rev) throw Error('资产修订已变化，请重新选择。')
                    result.push(
                      ...proposalFromAsset(
                        asset.name,
                        rev.body,
                        { id, revision: rev.revision },
                        asset.category,
                      ),
                    )
                  }
                  return result
                })
              }
            >
              提炼候选 · {chosen.length}
            </Button>
          </div>
          <div className="daily-sources">
            {visible.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(a.id)}
                  onChange={(ev) =>
                    choose(ev.target.checked ? [...chosen, a.id] : chosen.filter((x) => x !== a.id))
                  }
                />
                {a.name} · {a.revision}
              </label>
            ))}
            {!visible.length && <p>未找到可用原件</p>}
          </div>
          <small>本机按标题、功能行及资产名称提议，保留原件修订，确认后将原件关联到能力。</small>
        </div>
      )}
      {busy && <p role="status">正在整理候选…</p>}
      {error && <Feedback>{error}</Feedback>}
      {rows.length > 0 && (
        <>
          {multiple && <div className={manual ? 'cap-selection' : 'line'}>
            <b>候选能力 <span>已选 {selected.length} / {rows.length}</span></b>
            <button
              className="link"
              type="button"
              disabled={locked}
              onClick={() => set(rows.map((x) => ({ ...x, selected: selected.length !== rows.length })))}
            >
              {selected.length === rows.length ? '取消全选' : '全选'}
            </button>
          </div>}
          <CommandForm
            op="maintainProduct"
            cancel={manual ? close : undefined}
            footerStart={manual ? add : undefined}
            data={{ ...data, action: 'import', rows: JSON.stringify(selected) }}
            label={multiple ? '确认加入本稿 · ' + selected.length : '加入本稿'}
            disabled={busy || !selected.length || !!conflict}
            onSaved={() => {
              const row = selected[0]!
              done(caps.find((c) => c.id === row.target)?.name ?? title(row))
            }}
          >
            <div className="daily-rows" ref={list}>
              {rows.map((row, i) => {
                const n = i + 1,
                  match =
                    caps.find((c) => c.name === row.name.trim()) ||
                    rows
                      .slice(0, i)
                      .some(
                        (x) =>
                          x.selected && !x.target && x.name.trim() === row.name.trim() && row.name.trim(),
                      )
                const statementField = (
                    <label>
                      {multiple && '业务说明'}
                      <FormArea
                        aria-label={'业务说明 ' + n}
                        placeholder={manual ? '描述这项能力要解决的问题，例如「一个群组最多可添加四名成员」' : undefined}
                        required
                        disabled={locked || !row.selected}
                        maxLength={2000}
                        value={row.statement}
                        onChange={(e) => update(row.key, { statement: e.target.value })}
                      />
                    </label>
                )
                return (
                  <section key={row.key}>
                    <div className="cap-row-heading">
                      {multiple ? (
                        <label>
                          <input type="checkbox" disabled={locked} checked={row.selected}
                            onChange={(e) => update(row.key, { selected: e.target.checked })} />
                          <span>{n}　{row.source}</span>
                        </label>
                      ) : <span>业务说明 <em>必填</em></span>}
                      <button className="link" type="button" disabled={locked} onClick={() => insert(n,
                        { ...row, key: crypto.randomUUID(), name: '', target: '' })}>
                        <Split size={14} />拆分
                      </button>
                    </div>
                    {manual && statementField}
                    <div className="daily-cols">
                      <label>
                        {singleSentence ? '能力名称（选填）' : '能力名称'}
                        <FormInput
                          aria-label={'能力名称 ' + n}
                          placeholder={singleSentence ? '默认取业务说明开头' : '例如，成员上限'}
                          value={row.name}
                          disabled={locked || !row.selected}
                          required={!singleSentence}
                          maxLength={120}
                          onChange={(e) => update(row.key, { name: e.target.value, target: '' })}
                        />
                      </label>
                      <label>
                        {singleSentence ? '业务域（选填）' : '业务域'}
                        <FormInput
                          aria-label={'业务域 ' + n}
                          placeholder={manual ? '例如，群组管理' : undefined}
                          value={row.domain}
                          disabled={locked || !row.selected}
                          required={!singleSentence}
                          maxLength={80}
                          onChange={(e) => update(row.key, { domain: e.target.value })}
                        />
                      </label>
                      <label>
                        归属
                        <Select
                          aria-label={'能力归属 ' + n}
                          disabled={locked || !row.selected}
                          value={row.target ?? ''}
                          onValueChange={(id) => update(row.key, { target: id })}
                        >
                          <option value="">{match && !singleSentence ? '归并同名能力' : '新增能力'}</option>
                          {caps.map((c) => (
                            <option key={c.id} value={c.id}>
                              归入 · {c.name}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </div>
                    {!manual && statementField}
                  </section>
                )
              })}
            </div>
            {conflict && <Feedback tone="warning">{conflict}</Feedback>}
            {!manual && add}
          </CommandForm>
        </>
      )}
    </div>
  )
}
