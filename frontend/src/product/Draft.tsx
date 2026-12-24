import { Feedback } from '@/components/ui/feedback'
import { FormArea, FormInput } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useLookup } from '@/shared/api'
import { standardTopics } from './topics'
import { topics } from './model'
import { ImportFiles } from '@/studio/ImportFiles'
import { BatchReview, Conflict } from '@/studio/BatchReview'
import { useNavigation, modeNames } from '@/shared/navigation'
import { Box, ChevronDown, Files, ClipboardCheck } from 'lucide-react'
import { CodeView } from './Code'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useRead } from '@/shared/api'
import { State, Panel } from '@/shared/ui'
import { useWork } from '@/work/Session'
import { Act, Input, CommandForm } from '@/work/Forms'
import { kinds, releaseRequirements, type Directory } from './model'
import type { PackageView, Original } from '@/studio/model'

function Materials({ view, dir }: { view: PackageView; dir: Directory }) {
  const { a, w } = useWork()
  const { review: r, edition: e, owner } = view
  const data = { id: e.id, seq: String(e.seq) }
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
        {view.delegatedIssues?.map((item) => (
          <Conflict key={item.id} item={item} view={view} />
        ))}
        {r.batchId && <BatchReview view={view} batchId={r.batchId} />}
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
            <details>
              <summary>使用群组样本演练</summary>
              <CommandForm op="importMaterials" label="导入群组样本" data={data}>
                <label>
                  <input type="checkbox" name="permission" /> 允许模型读取本批资料
                </label>
              </CommandForm>
            </details>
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
            <p>查询与变更共用一处争议。四人上限是否包含主号？</p>
            {(owner === a.id || a.id === r.delegate) && (
              <CommandForm op="resolveIssue" label="确认裁定" data={data}>
                <Select field name="choice" aria-label="人数口径">
                  <option>一主三副</option>
                  <option>一主四副</option>
                </Select>
                <Input name="basis" label="裁定依据" />
              </CommandForm>
            )}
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
      <Panel title="六项公共标准" action={<small>{r.clauses.filter((c) => c.approved).length} / 6 已核准</small>}>
        {r.clauses.map((c, i) => (
          <details key={c.name} className="draft-standard">
            <summary>
              <small>{String(i + 1).padStart(2, '0')}</small>
              <b>{c.name}</b>
              <span>{c.text || '待补充原文与依据'}</span>
              <span className={'chip ' + (c.approved ? 'green' : '')}>{c.approved ? '已核准' : '待核准'}</span>
              <ChevronDown size={15} />
            </summary>
            <pre>{c.text}</pre>
            {c.needsReview && <Feedback tone="warning">来源有变化，请对照建议重新确认人工稿。</Feedback>}
            {c.suggestion && c.suggestion !== c.text && (
              <details>
                <summary>查看来源建议</summary>
                <pre>{c.suggestion}</pre>
              </details>
            )}
            <p>
              修订　{c.revision}　依据　{c.source}
            </p>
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
                <p>读取所选修订原文作为标准，保留原件权属。修改条款后需重新核准。</p>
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
                  data={{ ...data, index: String(i), standardSeq: String(c.seq ?? 1) }}
                >
                  <FormArea key={c.revision} name="text" aria-label="条款内容" defaultValue={c.text} required />
                  <Input name="basis" label="修改依据" />
                </CommandForm>
              )
            )}
          </details>
        ))}
        {!r.clauses.length ? (
          <State>请先核对来源和争议</State>
        ) : r.clauses.every((c) => c.approved) ? (
          <p>本次核准依据　{r.standardBasis}</p>
        ) : a.id !== owner ? (
          <CommandForm
            op="confirmStandard"
            label="独立核准六项标准"
            data={{
              ...data,
              revisions: r.clauses.map((c) => c.revision).join('~'),
              references: JSON.stringify(r.clauses.map((x) => x.reference)),
            }}
          >
            <Input name="basis" label="核准依据" />
            {releaseRequirements[view.mode].map((name, i) => (
              <label key={name}>
                <FormInput type="checkbox" name={'confirmed' + i} required /> {name}
              </label>
            ))}
            <Input name="typeBasis" label="分型交付依据" />
          </CommandForm>
        ) : (
          <>
            <p>编制人与核验人分开。请由另一位协作者复核并填写核准依据。</p>
            {r.batchId && (
              <CommandForm op="assignReview" label="指定核准人" data={data}>
                <Select field aria-label="核准人" name="delegate" defaultValue={r.delegate}>
                  {w.people
                    .filter((x) => x.writer && x.enabled && x.id !== owner)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.displayName}
                      </option>
                    ))}
                </Select>
                {r.delegate && <small>已指定　{w.people.find((x) => x.id === r.delegate)?.displayName}</small>}
              </CommandForm>
            )}
          </>
        )}
      </Panel>
    </>
  )
}
function PinEditor({ id, view }: { id: string; view: PackageView }) {
  const item = useRead<Original>('assets/' + id)
  if (item.isError || !item.data) return <State error={item.error} retry={() => void item.refetch()} />
  const e = view.edition
  const pin = e.pins.find((p) => p.assetId === id)
  return (
    <CommandForm
      op="pin"
      data={{ id: e.id, seq: String(e.seq), asset: id, category: item.data.category }}
      label="替换全部用途"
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
function Affected({ id, assetId, revision }: { id: string; assetId: string; revision: string }) {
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
function Bundle({ view, dir }: { view: PackageView; dir: Directory }) {
  const { a } = useWork()
  const [asset, setAsset] = useState('')
  const { edition: e, owner, definitions, review: r } = view
  const data = { id: e.id, seq: String(e.seq) }
  const edit = owner === a.id
  return (
    <>
      <Panel title="能力、原件与引用范围">
        {edit &&
          definitions
            .filter((d) => !e.capabilities.some((c) => c.capabilityId === d.id))
            .map((d) => (
              <Act key={d.id} op="editEdition" data={{ ...data, cap: d.id }}>
                纳入 {d.name}
              </Act>
            ))}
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
        <details>
          <summary>查看引用与依赖路径</summary>
          {view.impact.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </details>
        {e.pins.map((pin) => (
          <div key={pin.assetId} className="line">
            <Link
              className="link"
              to="/assets/$assetId/$revision"
              params={{ assetId: pin.assetId, revision: pin.revision }}
            >
              {dir.assets.find((x) => x.id === pin.assetId)?.name} · {pin.revision}
            </Link>
            <small>{pin.uses.map((u) => definitions.find((d) => d.id === u.capabilityId)?.name).join('、')}</small>
            <Affected id={e.id} assetId={pin.assetId} revision={pin.revision} />
          </div>
        ))}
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
      <Panel title="代码与仓库" action={<small>手动同步 · 本机模拟</small>}>
        <CodeView edition={e} />
        {edit && (
          <CommandForm op="syncCode" label="同步固定提交" data={data}>
            <Input name="module" label="仓库模块" />
            <Input name="commit" label="提交标识" />
          </CommandForm>
        )}
      </Panel>
    </>
  )
}
function Checks({ view, dir }: { view: PackageView; dir: Directory }) {
  const { a, w } = useWork()
  const { edition: e, owner, review: r, blockers } = view
  const data = { id: e.id, seq: String(e.seq) }
  return (
    <>
      {e.capabilities.map((c) => {
        const def = view.definitions.find((d) => d.id === c.capabilityId)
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
                  <small>{u.assertionIds.join('、') || '待复测'}</small>
                </div>
              ) : null
            })}
            {a.id !== owner && (
              <CommandForm op="submitAssertion" data={{ ...data, cap: c.capabilityId }} label="登记本能力复测">
                {e.pins.flatMap((p) =>
                  p.uses
                    .filter((u) => u.capabilityId === c.capabilityId)
                    .map((u) => (
                      <label key={u.useId}>
                        <input type="checkbox" name={u.useId} /> {dir.assets.find((x) => x.id === p.assetId)?.name}
                      </label>
                    )),
                )}
                <Select field name="result" aria-label="核验结论">
                  <option value="fail">未通过</option>
                  <option value="pass">通过</option>
                </Select>
                <Input name="reason" label="按需项不适用依据" optional />
                <Input name="expected" label="预期行为" />
                <Input name="observed" label="实际结果" />
                <Input name="evidence" label={def?.name + '独立用例编号'} />
              </CommandForm>
            )}
          </Panel>
        )
      })}
      <Panel title="发布检查" action={<small>{blockers.length} 项待处理</small>}>
        <p>分型交付　{r.typeBasis ?? '待核'}</p>
        <p>标准核准　{r.standardBasis ?? '待核'}</p>
        {blockers.map((b, i) => (
          <p key={i}>{b}</p>
        ))}
        {a.id === owner ? (
          <>
            <Act op="preview" data={{ ...data, seq: String(e.seq), manifestRef: e.manifestRef }}>
              预览整版
            </Act>
            {r.preview && (
              <p>
                {r.preview === w.seq
                  ? '已预览 ' +
                    e.version +
                    ' · ' +
                    e.pins.length +
                    ' 份资产 · ' +
                    e.capabilities.length +
                    ' 项能力'
                  : '预览已过期，请重新预览'}
              </p>
            )}
            {r.preview === w.seq && !blockers.length && (
              <CommandForm
                op="publish"
                label="确认发布"
                data={{ ...data, seq: String(e.seq), manifestRef: e.manifestRef, previewId: view.previewId ?? '' }}
              >
                <Input name="approval" label="发布批准依据" />
              </CommandForm>
            )}
          </>
        ) : (
          <p>请由产品维护人在核验完成后预览并发布。</p>
        )}
      </Panel>
    </>
  )
}
export function Draft({ id }: { id: string }) {
  const query = useRead<PackageView>('packages/' + id)
  const dir = useRead<Directory>('directory')
  const [tab, set] = useState(0)
  const nav = useNavigation()
  const view = query.data
  if (query.isError || dir.isError || !view || !dir.data || view.edition.id !== id)
    return (
      <State
        error={query.error ?? dir.error}
        retry={() => {
          void query.refetch()
          void dir.refetch()
        }}
      />
    )
  const e = view.edition
  const info = nav.data?.products.find((p) => p.id === e.productId)
  return (
    <div className="stack draft-page">
      <div className="product-head">
        <span className="tile">
          <Box />
        </span>
        <div className="headline">
          <div className="actions">
            <h1>{info?.name ?? '产品工作稿'}</h1>
            <span className="chip">{modeNames[view.mode]}</span>
            <span className={'chip ' + (view.published ? 'green' : 'warn')}>
              {e.version} · {view.published ? '已发布' : '版本工作稿'}
            </span>
          </div>
          <p>
            {e.capabilities.length} 项能力　{e.pins.length} 份固定资产　{e.code.length} 个仓库
          </p>
        </div>
        <div className="actions">
          <Link className="link" to="/products/$productId" params={{ productId: e.productId }}>
            返回产品
          </Link>
          {!view.published && (
            <Button type="button" onClick={() => set(2)}>
              <ClipboardCheck size={16} />
              发布检查 {view.blockers.length || ''}
            </Button>
          )}
        </div>
      </div>
      {view.review.approval && <p>批准依据　{view.review.approval}</p>}
      {view.published ? (
        <Link
          className="pick"
          to="/products/$productId/releases/$releaseId"
          params={{ productId: e.productId, releaseId: view.published }}
        >
          打开固定清单 →
        </Link>
      ) : (
        <>
          <div className="tabs">
            {['资料与标准', '能力与引用', '核验与发布'].map((t, i) => (
              <button key={t} aria-pressed={tab === i} onClick={() => set(i)}>
                {t}
              </button>
            ))}
          </div>
          {tab === 0 ? (
            <Materials view={view} dir={dir.data} />
          ) : tab === 1 ? (
            <Bundle view={view} dir={dir.data} />
          ) : (
            <Checks view={view} dir={dir.data} />
          )}
        </>
      )}
    </div>
  )
}
