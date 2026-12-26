import { Feedback } from '@/components/ui/feedback'
import { FormArea, FormInput } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { useLookup } from '@/shared/api'
import { standardTopics } from './topics'
import { topics } from './model'
import { ImportFiles } from '@/studio/ImportFiles'
import { BatchReview, Conflict } from '@/studio/BatchReview'
import { Files } from 'lucide-react'
import { useConfirm } from '@/components/ui/confirm'
import { Link } from '@tanstack/react-router'
import type { Tab } from './views'
import { UnsavedTabs } from './DraftEdits'
import { useContext, useEffect, useState } from 'react'
import { useRead } from '@/shared/api'
import { State, Panel } from '@/shared/ui'
import { useWork } from '@/work/Session'
import { Act, Input, CommandForm } from '@/work/Forms'
import { kinds, releaseRequirements, type Directory } from './model'
import type { PackageView, Original } from '@/studio/model'

function SampleDecision({ view }: { view: PackageView }) {
  const data = { id: view.edition.id, seq: String(view.edition.seq) }
  if (!view.example) return null
  return (
    <>
      <p>{view.example.title}</p>
      <CommandForm op="resolveIssue" label="确认裁定" data={data}>
        <Select field name="choice" aria-label={view.example.question}>
          {view.example.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
        <Input name="basis" label="裁定依据" />
      </CommandForm>
    </>
  )
}

export function Materials({ view, go }: { view: PackageView; go: (t: Tab) => void }) {
  const { a, w } = useWork()
  const { review: r, edition: e, owner } = view
  const data = { id: e.id, seq: String(e.seq) }
  if (e.parentRelease && !r.batchId && !r.sources.length) return null
  return (
    <>
      <Panel
        title={
          <span className="actions">
            <Files size={17} />
            首批资料与争议
          </span>
        }
        action={<small>{r.decision ?? '人工核对'}</small>}
      >
        <ImportFiles view={view} />
        {r.batchId && (
          <BatchReview openCapabilities={() => go('能力与资产')} view={view} batchId={r.batchId} />
        )}
        {!r.sources.length && !r.clauses.length && !e.parentRelease && a.id === owner && (
          <>
            <details>
              <summary>从空白编制标准</summary>
              <CommandForm op="draftStandard" data={{ ...data, productId: e.productId }} label="建立标准草稿">
                <Select field name="topic" aria-label="首条标准">
                  {standardTopics.map((k, i) => (
                    <option key={k} value={k}>
                      {topics[i]}
                    </option>
                  ))}
                </Select>
                <FormArea
                  name="text"
                  aria-label="首条原文"
                  placeholder="填写第一条产品标准，其他条款可分次补充"
                  required
                />
              </CommandForm>
            </details>
            {view.example && (
              <details>
                <summary>使用{view.example.name}演练</summary>
                <CommandForm op="importMaterials" label={view.example.label} data={data}>
                  <label>
                    <input type="checkbox" name="permission" /> 允许模型读取本批资料
                  </label>
                </CommandForm>
              </details>
            )}
          </>
        )}
        {!r.batchId &&
          r.sources.map((s, index) => (
            <div className="line" key={index}>
              <b>{s.name}</b>
              <span>{s.withdrawn ? '已撤回' : s.body}</span>
              {!s.withdrawn && a.id === owner && (
                <Act op="sourcePermission" data={{ ...data, index: String(index) }}>
                  {s.allowed ? '收回模型授权' : '仅人工 · 允许模型使用'}
                </Act>
              )}
              {!s.withdrawn && a.id === owner && (
                <Act op="withdrawImport" data={{ ...data, index: String(index) }}>
                  撤回
                </Act>
              )}
            </div>
          ))}
        {r.sample && (
          <>
            <SampleDecision view={view} />
            {a.id === owner && (
              <details>
                <summary>转交核实或补传</summary>
                <CommandForm op="resolveIssue" label="转交" data={data}>
                  <Select field name="delegate" aria-label="核实人">
                    {w.people
                      .filter((x) => x.writer && x.enabled)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.displayName}
                        </option>
                      ))}
                  </Select>
                </CommandForm>
                <CommandForm op="supplement" label="补传资料" data={data}>
                  <Input name="name" label="补传出处" />
                  <Input name="body" label="补传原文" />
                </CommandForm>
              </details>
            )}
          </>
        )}
      </Panel>
    </>
  )
}

export function ClauseEditor({ view, dir, index: i }: { view: PackageView; dir: Directory; index: number }) {
  const { a } = useWork()
  const { review: r, owner, edition: e } = view
  const c = r.clauses[i]
  const [local, change] = useState<{ text: string; revision: string }>()
  const ask = useConfirm()
  if (!c) return null
  const data = { id: e.id, seq: String(e.seq) }
  return (
    <>
      {c.needsReview && <Feedback tone="warning">来源有变化，请对照建议重新确认人工稿。</Feedback>}
      {c.suggestion && c.suggestion !== c.text && (
        <details>
          <summary>查看来源建议</summary>
          <pre>{c.suggestion}</pre>
        </details>
      )}
      {c.reference && (
        <Link
          className="link"
          to="/assets/$assetId/$revision"
          params={{ assetId: c.reference.sourceId, revision: c.reference.revision }}
        >
          查看固定依据 · {c.reference.revision}
        </Link>
      )}
      {a.id === owner && !r.membership && (
        <details>
          <summary>引用已封存原件</summary>
          <p>读取所选修订原文作为标准，保留原件权属。修改条款后需重新确认。</p>
          <CommandForm
            op="editStandard"
            data={{ ...data, index: String(i), standardSeq: String(c.seq ?? 1) }}
            label="引用固定修订"
          >
            <Select field aria-label="选择已封存原件" name="external" required defaultValue="">
              <option value="">选择原件和修订</option>
              {dir.assets.map((x) => (
                <option key={x.id} value={x.id + '@' + x.revision}>
                  {x.name} · {x.revision}
                </option>
              ))}
            </Select>
          </CommandForm>
        </details>
      )}
      {r.membership && [1, 2, 4].includes(i) ? (
        <p>
          固定人数口径　主号 {r.membership.primary} · 副号上限 {r.membership.secondary} ·
          含主号。变更须回到来源重新裁定。
        </p>
      ) : (
        a.id === owner && (
          <CommandForm
            op="editStandard"
            label="保存条款"
            clear
            onSaved={(f) => change((old) => (old?.text.trim() === f.text ? undefined : old))}
            confirm={
              local && local.revision !== c.revision && local.text !== c.text
                ? () =>
                    ask({
                      title: '以本地内容更新条款？',
                      detail:
                        '条款在编辑期间有新修订。已保存的内容为「' + c.text + '」。请确认要用当前输入更新。',
                      action: '确认更新',
                    })
                : undefined
            }
            data={{ ...data, index: String(i), standardSeq: String(c.seq ?? 1) }}
          >
            {local && local.revision !== c.revision && local.text !== c.text && (
              <Feedback tone="warning">条款已更新。你的输入已保留，请与上方已保存的内容核对。</Feedback>
            )}
            <FormArea
              name="text"
              aria-label="条款内容"
              value={local?.text ?? c.text}
              required
              onChange={(event) => {
                const text = event.currentTarget.value
                change((old) =>
                  text === c.text ? undefined : { text, revision: old?.revision ?? c.revision },
                )
              }}
            />
            <Input name="basis" label="修改依据" />
          </CommandForm>
        )
      )}
    </>
  )
}

export function ConfirmStandards({ view }: { view: PackageView }) {
  const { a, w } = useWork()
  const { review: r, owner, edition: e } = view
  const data = { id: e.id, seq: String(e.seq) }
  if (!r.clauses.length) return null
  return (
    <Panel title="标准确认" action={<small>{r.clauses.filter((c) => c.approved).length} / 6 已确认</small>}>
      {r.clauses.every((c) => c.approved) && r.standardBasis ? (
        <p>标准确认依据　{r.standardBasis}</p>
      ) : a.id === owner || a.id === r.delegate ? (
        <CommandForm
          op="confirmStandard"
          label="确认六项标准"
          data={{
            ...data,
            revisions: r.clauses.map((c) => c.revision).join('~'),
            references: JSON.stringify(r.clauses.map((x) => x.reference)),
          }}
        >
          <Input name="basis" label="标准确认依据" />
          {releaseRequirements[view.mode].map((name, i) => (
            <label key={name}>
              <FormInput type="checkbox" name={'confirmed' + i} required /> {name}
            </label>
          ))}
          <Input name="typeBasis" label="分型交付依据" />
        </CommandForm>
      ) : null}
      {a.id === owner && r.batchId && r.sources.some((x) => !x.withdrawn) && (
        <details>
          <summary>邀请协助复核（可选）</summary>
          <p>协助人可查看本批资料和工作稿、确认标准并登记复测。发布仍由你确认。</p>
          <CommandForm op="assignReview" label="指定协助人" data={data}>
            <Select field aria-label="协助人" name="delegate" defaultValue={r.delegate ?? ''} required>
              <option value="">选择协助人</option>
              {w.people
                .filter((x) => x.writer && x.enabled && x.id !== owner)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.displayName}
                  </option>
                ))}
            </Select>
          </CommandForm>
          {r.delegate && (
            <div className="actions">
              <small>已指定　{w.people.find((x) => x.id === r.delegate)?.displayName ?? '账号不可用'}</small>
              <Act op="assignReview" data={{ ...data, delegate: '' }}>
                取消协助复核
              </Act>
            </div>
          )}
        </details>
      )}
    </Panel>
  )
}
export function PinEditor({ id, view }: { id: string; view: PackageView }) {
  const ask = useConfirm()
  const item = useRead<Original>('assets/' + id)
  if (item.isError || !item.data) return <State error={item.error} retry={() => void item.refetch()} />
  const e = view.edition
  const pin = e.pins.find((p) => p.assetId === id)
  return (
    <CommandForm
      op="pin"
      data={{ id: e.id, seq: String(e.seq), asset: id, category: item.data.category }}
      label={pin ? '替换全部用途' : '纳入本版'}
      confirm={async (f) => {
        const removed = pin?.uses.filter((u) => f[u.capabilityId] !== 'on') ?? []
        const empty = !e.capabilities.some((c) => f[c.capabilityId] === 'on')
        const changed = pin && (empty || removed.length || pin.revision !== f.revision)
        if (!changed) return true
        const names = pin.uses
          .map((u) => view.definitions.find((d) => d.id === u.capabilityId)?.name)
          .join('、')
        return ask({
          title: empty ? '从本版移除「' + item.data.name + '」？' : '替换本版资产用途？',
          detail:
            '影响能力：' + (names || '本版公共资产') + '。相关用途需要重新核验，原件与已发布版本保持不变。',
          action: empty ? '从本版移除' : '确认替换',
          cancel: '取消',
        })
      }}
    >
      <Select field aria-label="固定修订" name="revision" defaultValue={pin?.revision ?? item.data.revision}>
        {item.data.revisions.map((r) => (
          <option key={r.revision}>{r.revision}</option>
        ))}
      </Select>
      {e.capabilities.map((c) => (
        <label key={c.capabilityId}>
          <input
            type="checkbox"
            name={c.capabilityId}
            defaultChecked={!!pin?.uses.some((u) => u.capabilityId === c.capabilityId)}
          />{' '}
          {view.definitions.find((d) => d.id === c.capabilityId)?.name}
        </label>
      ))}
    </CommandForm>
  )
}
export function Affected({ id, assetId, revision }: { id: string; assetId: string; revision: string }) {
  const { s } = useWork()
  const [show, open] = useState(false)
  const q = useLookup<import('@/shared/wire').Page>(
    'impact/resolve',
    s.csrfToken,
    show ? { origin: { sourceId: assetId, revision, locationRef: assetId }, proposedRef: id } : undefined,
  )
  return (
    <details onToggle={(e) => open(e.currentTarget.open)}>
      <summary>影响范围</summary>
      {q.error ? (
        <State error={q.error} retry={() => void q.refetch()} />
      ) : q.data?.items.length === 0 ? (
        <p>没有直接或间接引用</p>
      ) : (
        q.data?.items.map((row) => (
          <p key={row.id}>
            {row.label}　·　修订 {row.revision}
          </p>
        ))
      )}
    </details>
  )
}
export function BundleCapabilities({ view, dir }: { view: PackageView; dir: Directory }) {
  const { a } = useWork()
  const [asset, setAsset] = useState('')
  const { edition: e, owner, review: r, definitions } = view
  const data = { id: e.id, seq: String(e.seq) }
  const edit = owner === a.id
  return (
    <Panel title="能力、原件与引用范围">
      {edit && (
        <div className="actions command">
          <Select aria-label="选择原件" value={asset} onValueChange={(next) => setAsset(next)}>
            <option value="">选择原件，核对全部用途</option>
            {dir.assets.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
          {asset && <PinEditor id={asset} key={asset} view={view} />}
        </div>
      )}
      {edit && (
        <div className="actions">
          <details>
            <summary>逐能力核对运行依赖</summary>
            {e.capabilities.map((c) => (
              <div className="line" key={c.capabilityId}>
                {definitions.find((x) => x.id === c.capabilityId)?.name}
                {['agent', 'tool'].map((k) => (
                  <Act key={k} op="dependency" data={{ ...data, cap: c.capabilityId, kind: k }}>
                    {k === 'agent' ? '智能体' : '工具'} ·{' '}
                    {r.mandatory.includes(c.capabilityId + '.' + k) ? '必需' : '按需'}
                  </Act>
                ))}
              </div>
            ))}
          </details>
          {['agent', 'tool'].map((k) => (
            <Act key={k} op="dependency" data={{ ...data, kind: k }}>
              {k === 'agent' ? '智能体' : '工具'} ·{' '}
              {r.mandatory.includes(k) ? '当前必需，取消依赖' : '按需，设为必需'}
            </Act>
          ))}
        </div>
      )}
    </Panel>
  )
}
export function BundleCode({ view }: { view: PackageView }) {
  const { a } = useWork()
  const { edition: e, owner } = view
  const data = { id: e.id, seq: String(e.seq) }
  return (
    <div className="stack">
      <small>手动同步 · 本机模拟</small>
      {owner === a.id && (
        <CommandForm op="syncCode" label="同步固定提交" data={data}>
          <Input name="module" label="仓库模块" />
          <Input name="commit" label="提交标识" />
        </CommandForm>
      )}
    </div>
  )
}
export function ReleaseCheck({
  view,
  go,
  editInfo,
}: {
  view: PackageView
  go: (tab: Tab) => void
  editInfo?: () => void
}) {
  const { edition: e, blockers } = view
  const { a } = useWork()
  const { owner, review: r } = view
  const unsaved = useContext(UnsavedTabs)
  const [now, tick] = useState(Date.now)
  const expiry = Date.parse(view.previewExpiresAt ?? '')
  const valid = !!view.previewId && expiry > now
  const eligible = valid && view.previewEligible === true && !blockers.length
  const groups = new Map<import('@/studio/model').CheckArea, string[]>()
  blockers.forEach((message, i) => {
    const area = view.checkAreas?.[i] ?? 'compare'
    const list = groups.get(area) ?? []
    list.push(message)
    groups.set(area, list)
  })
  const targets = {
    info: ['完善产品信息', editInfo],
    standards: ['核对资料与标准', () => go('产品标准')],
    capabilities: ['核对能力与依赖', () => go('能力与资产')],
    assets: ['核对资产引用', () => go('产品资产')],
    code: ['同步代码', () => go('代码与仓库')],
    compare: ['对照版本变化', () => go('版本记录')],
    review: ['核对回流来源', undefined],
    tests: ['登记复测', () => document.getElementById('use-checks')?.scrollIntoView({ block: 'start' })],
  } as const
  useEffect(() => {
    if (!view.previewExpiresAt) return
    const timer = setTimeout(() => tick(Date.now()), Math.max(0, expiry - Date.now() + 1))
    return () => clearTimeout(timer)
  }, [expiry, view.previewExpiresAt])
  const data = { id: e.id, seq: String(e.seq) }
  return (
    <>
      <Panel title="发布检查" action={<small>{blockers.length} 项待处理</small>}>
        {a.id === owner && !blockers.length && !r.preview && <p>检查通过，请预览整版。</p>}
        <p>分型交付　{r.typeBasis ?? '待核对'}</p>
        <p>标准确认　{r.standardBasis ?? '待确认'}</p>
        {!!blockers.length && (
          <>
            <div className="check-actions">
              {[...groups].map(([area, items]) => {
                const destination = targets[area]
                return (
                  <div key={area} className="line">
                    <div>
                      {items.length > 3 ? (
                        <details>
                          <summary>
                            {items[0]} 等 {items.length} 项
                          </summary>
                          {items.map((item, i) => (
                            <p key={i}>{item}</p>
                          ))}
                        </details>
                      ) : (
                        items.map((item, i) => <p key={i}>{item}</p>)
                      )}
                    </div>
                    {area === 'review' ? (
                      <Link className="link" to="/operations">
                        核对回流来源
                      </Link>
                    ) : (
                      (area !== 'info' || a.id === owner) && (
                        <button className="link" type="button" onClick={destination[1]}>
                          {destination[0]}
                        </button>
                      )
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}
        {a.id === owner ? (
          <>
            <Act op="preview" data={{ ...data, manifestRef: e.manifestRef }}>
              预览整版
            </Act>
            {r.preview && (
              <p>
                {!valid
                  ? '预览已过期，请重新预览'
                  : !blockers.length && !eligible
                    ? '上次预览未通过。当前缺项已补齐，请重新预览。'
                    : `已预览 ${e.version} · ${e.pins.length} 份资产 · ${e.capabilities.length} 项能力 · ${e.code.length} 个仓库`}
              </p>
            )}
            {unsaved.length > 0 && (
              <p role="note">以下页签有未保存内容，请在发布前核对：{unsaved.join('、')}</p>
            )}
            {eligible && view.previewId && !unsaved.length && (
              <CommandForm
                op="publish"
                label="确认发布"
                data={{ ...data, manifestRef: e.manifestRef, previewId: view.previewId }}
              >
                <p>发布后将固定本版标准、资产修订与代码，已绑定的项目仍使用原版。</p>
              </CommandForm>
            )}
          </>
        ) : (
          <p>复测完成后，由产品负责人预览并发布。</p>
        )}
      </Panel>
    </>
  )
}
export function CapabilityChecks({ view, dir }: { view: PackageView; dir: Directory }) {
  const { a } = useWork()
  const { edition: e, owner, review: r } = view
  const data = { id: e.id, seq: String(e.seq) }
  return (
    <>
      <div id="use-checks" className="stack">
        {e.capabilities.map((c) => {
          const def = view.definitions.find((d) => d.id === c.capabilityId)
          // Proof and selection must be renewed if the tested material changed.
          const basis = JSON.stringify([
            c.definitionRef,
            c.conditionRef,
            e.code,
            e.edges,
            r.mandatory,
            view.mode,
            r.clauses.map((clause) => clause.revision),
            e.pins.flatMap((p) =>
              p.uses
                .filter((u) => u.capabilityId === c.capabilityId)
                .map((u) => [p.assetId, p.revision, u.useId, u.purpose, u.conditionRef]),
            ),
          ])
          return (
            <Panel key={c.capabilityId} title={def?.name}>
              <p>{def?.statement}</p>
              {e.pins.map((pin) => {
                const u = pin.uses.find((u) => u.capabilityId === c.capabilityId),
                  x = dir.assets.find((x) => x.id === pin.assetId)
                return u && x ? (
                  <div className="line" key={x.id}>
                    <span>
                      {kinds[x.category]}　{x.name} · {pin.revision}
                    </span>
                    <small>
                      {u.assertionIds.join('、') ||
                        (r.history.findLast((h) => h.use === u.useId && h.revision === pin.revision)
                          ?.result === 'fail'
                          ? '上次未通过，请复测'
                          : '待复测')}
                    </small>
                  </div>
                ) : null
              })}
              {(a.id === owner || a.id === r.delegate) &&
                e.pins.some((p) => p.uses.some((u) => u.capabilityId === c.capabilityId)) && (
                  <CommandForm
                    op="submitAssertion"
                    data={{ ...data, cap: c.capabilityId }}
                    label="登记本能力复测"
                  >
                    <small>
                      标准、引用或代码变化后，请重新勾选实测用途并选择结论。不同能力使用不同的用例编号。
                    </small>
                    {e.pins.flatMap((p) =>
                      p.uses
                        .filter((u) => u.capabilityId === c.capabilityId)
                        .map((u) => (
                          <label key={basis + u.useId}>
                            <FormInput type="checkbox" name={u.useId} />{' '}
                            {dir.assets.find((x) => x.id === p.assetId)?.name}
                          </label>
                        )),
                    )}
                    <Select key={basis} field name="result" aria-label="核验结论" defaultValue="" required>
                      <option value="">选择核验结论</option>
                      <option value="fail">未通过</option>
                      <option value="pass">通过</option>
                    </Select>
                    <Input name="reason" label="按需项不适用依据" optional />
                    <Input name="expected" label="预期行为" />
                    <Input name="observed" label="实际结果" />
                    <Input
                      name="evidence"
                      label={def?.name + '用例编号'}
                      pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,159}"
                      formatHint="以字母或数字开头，可含点、下划线和短横线，最多 160 个字符"
                    />
                  </CommandForm>
                )}
            </Panel>
          )
        })}
      </div>
    </>
  )
}

export function DelegatedIssues({ view }: { view: PackageView }) {
  return (
    <Panel title="转交给我的争议">
      {view.delegatedIssues?.map((item) => (
        <Conflict key={item.id} item={item} view={view} />
      ))}
      {view.review.delegate && (
        <>
          {view.review.sources
            .filter((s) => !s.withdrawn)
            .map((s) => (
              <p key={s.name}>
                {s.name}　{s.body}
              </p>
            ))}
          <SampleDecision view={view} />
        </>
      )}
    </Panel>
  )
}
