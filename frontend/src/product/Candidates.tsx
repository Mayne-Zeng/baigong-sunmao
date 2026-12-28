import { useState } from 'react'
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
  caps,
  assets,
  data,
  close,
  done,
  initial,
}: {
  singleSentence?: boolean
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
  const occupied = new Set(caps.map((c) => c.name))
  const collision = singleSentence && selected.some((row) => {
    if (row.target || !title(row)) return false
    if (occupied.has(title(row))) return true
    occupied.add(title(row))
    return false
  })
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
  const visible = assets.filter((a) => a.name.includes(search.trim()))
  return (
    <div className="daily-batch stack">
      <div className="line">
        <b>核对候选功能</b>
        <Button variant="outline" onClick={close}>
          {initial ? '取消整理' : '取消'}
        </Button>
      </div>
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
          <div className="line">
            <b>
              候选能力 · 已选 {selected.length} / {rows.length}
            </b>
            <button
              className="link"
              type="button"
              onClick={() => set(rows.map((x) => ({ ...x, selected: selected.length !== rows.length })))}
            >
              {selected.length === rows.length ? '取消全选' : '全选'}
            </button>
          </div>
          {singleSentence && <p>只填业务说明即可保存。未填写名称时，取说明开头作为名称。分组可稍后补充。</p>}
          {collision && <Feedback tone="warning">本稿已有同名功能或说明开头相同。请另填名称，或在归属中明确选择已有功能。</Feedback>}
          <CommandForm
            op="maintainProduct"
            data={{ ...data, action: 'import', rows: JSON.stringify(selected) }}
            label={'确认加入本稿 · ' + selected.length}
            disabled={busy || !selected.length || collision}
            onSaved={() => {
              const row = selected[0]!
              done(caps.find((c) => c.id === row.target)?.name ?? (title(row)))
            }}
          >
            <div className="daily-rows">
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
                return (
                  <section key={row.key}>
                    <div className="line">
                      <label>
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) => update(row.key, { selected: e.target.checked })}
                        />{' '}
                        {n}　{row.source}
                      </label>
                      <button
                        className="link"
                        type="button"
                        onClick={() =>
                          set([
                            ...rows.slice(0, n),
                            { ...row, key: crypto.randomUUID(), name: '', target: '' },
                            ...rows.slice(n),
                          ])
                        }
                      >
                        <Split size={14} />
                        拆分
                      </button>
                    </div>
                    <div className="daily-cols">
                      <label>
                        业务域
                        <FormInput
                          aria-label={'业务域 ' + n}
                          value={row.domain}
                          disabled={!row.selected}
                          required={!singleSentence}
                          maxLength={80}
                          onChange={(e) => update(row.key, { domain: e.target.value })}
                        />
                      </label>
                      <label>
                        能力名称
                        <FormInput
                          aria-label={'能力名称 ' + n}
                          value={row.name}
                          disabled={!row.selected}
                          required={!singleSentence}
                          maxLength={120}
                          onChange={(e) => update(row.key, { name: e.target.value, target: '' })}
                        />
                      </label>
                      <label>
                        归属
                        <Select
                          aria-label={'能力归属 ' + n}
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
                    <label>
                      业务说明
                      <FormArea
                        aria-label={'业务说明 ' + n}
                        required
                        disabled={!row.selected}
                        maxLength={2000}
                        value={row.statement}
                        onChange={(e) => update(row.key, { statement: e.target.value })}
                      />
                    </label>
                  </section>
                )
              })}
            </div>
            <Button type="button" variant="outline" onClick={() => set([...rows, empty()])}>
              <Plus />
              再加一条
            </Button>
          </CommandForm>
        </>
      )}
    </div>
  )
}
