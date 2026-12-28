import { sealedFile } from './assetHttp.ts'
import { randomUUID as uid, createHash } from 'node:crypto'
import { check, need, type Workspace } from './work.ts'
import { resolveReference } from './references.ts'
import { initialReview, invalidateUses, packageView } from './edition.ts'
import { topics } from '../src/product/model.ts'
import type { Person } from '../src/work/types.ts'
import type { Clause, Review, Material } from '../src/studio/model.ts'
import type * as W from '../src/shared/wire.ts'
import type { Call } from './protocol.ts'

export type StoredFile = {
  id: string
  actor: string
  digest: string
  bytes: Uint8Array
  revoked: boolean
  verified?: string[]
}
export type Batch = {
  id: string
  owner: string
  draft: string
  seq: number
  requestId: string
  intakeId: string
  sources: W.Source[]
  revoked: boolean
  first: W.Row[]
  historyLengthBeforeImport: number
  // Capture each independent clause just before the first file for its topic.
  beforeImport: Record<number, Pick<Clause, 'text' | 'source' | 'revision' | 'reference'> | null>
}

function version(v: number | undefined, current: number) {
  check(v === current, '内容已修改', 'VERSION_CHANGED')
}
function status(batch: Batch, review: Review): W.ImportStatus {
  return {
    id: batch.id,
    seq: batch.seq,
    state: batch.revoked ? 'withdrawn' : 'review',
    firstOutputRef: batch.id,
    materials: batch.sources,
    issues: batch.revoked
      ? []
      : (review.conflicts ?? []).map((c) => ({
          id: c.id,
          label: c.key,
          state: c.resolution ? 'resolved' : 'pending',
        })),
    gaps: batch.revoked
      ? []
      : review.clauses
          .filter((c) => !c.text.trim())
          .map((c) => ({ code: 'missing', reason: c.name + ' 待补齐' })),
  }
}
export function readFile(db: Workspace, a: Person, id: string) {
  return need(db.files.find((x) => x.id === id && x.actor === a.id && !x.revoked))
}
function find(db: Workspace, a: Person, id: string, issueId?: string) {
  const batch = need(db.batches.find((x) => x.id === id))
  const view = packageView(db, batch.draft)
  check(
    view.owner === a.id ||
      (issueId && view.review.conflicts?.some((x) => x.id === issueId && x.recipient === a.id)),
    '需要产品授权',
    'ACCESS_DENIED',
  )
  return { batch, view }
}

export function importRead(db: Workspace, a: Person, c: Call) {
  if (c.op === 'readFile' || c.op === 'fileContent') {
    check(!c.params.contextRef)
    const file = sealedFile(db, a, need(c.params.fileRef)) ?? readFile(db, a, need(c.params.fileRef))
    if (c.op === 'readFile')
      return { contentRef: file.id, digest: file.digest, mediaType: 'application/octet-stream' }
    try {
      const text = new TextDecoder('utf8', { fatal: true }).decode(file.bytes)
      const start = Number(c.params.offset ?? 0)
      if (text.includes('\0') || !text.trim() || start >= text.length)
        return { kind: 'document', previewRef: file.id }
      let end = Math.min(text.length, start + 16384)
      if (!text.slice(start, end).trim()) {
        const next = text.slice(end).search(/\S/)
        if (next < 0) return { kind: 'document', previewRef: file.id }
        end += next + 1
      }
      if (end < text.length && !text.slice(end).trim()) end = text.length
      return { kind: 'text', text: text.slice(start, end), nextOffset: text.length > end ? end : undefined }
    } catch {
      return { kind: 'document', previewRef: file.id }
    }
  }
  if (c.op === 'issue') {
    const review = need(
      Object.values(db.reviews).find((x) => x.conflicts?.some((k) => k.id === c.params.issueId)),
    )
    const { batch } = find(db, a, need(review.batchId), c.params.issueId)
    const conflict = need(review.conflicts?.find((x) => x.id === c.params.issueId))
    return {
      id: conflict.id,
      seq: conflict.seq,
      question: conflict.key,
      alternatives: conflict.values.map((value, i) => ({
        id: 'choice-' + i,
        label: value,
        state: 'candidate',
      })),
      sources: batch.sources.filter((s) =>
        review.sources.some(
          (m) =>
            m.sourceId === s.sourceId &&
            m.rows?.some((r) => r.text.split(/[：:|=]/)[0]?.trim() === conflict.key),
        ),
      ),
      ownerRef: conflict.recipient ?? batch.owner,
    }
  }
  const { batch, view } = find(db, a, need(c.params.batchId))
  if (c.op === 'importStatus') return status(batch, view.review)
  return {
    id: batch.id,
    seq: batch.seq,
    state: batch.revoked ? 'withdrawn' : 'ready',
    items: batch.revoked ? [] : batch.first,
  }
}

function restoreManualDraft(review: Review, batch: Batch): Review {
  const restored = initialReview(batch.owner)
  restored.batchId = batch.id
  restored.mandatory = review.mandatory
  // Earlier observations remain readable. They do not qualify the restored draft for publication.
  restored.history = review.history.slice(0, batch.historyLengthBeforeImport)
  restored.clauses = review.clauses.map((current, topic) => {
    const prior = Object.hasOwn(batch.beforeImport, topic) ? batch.beforeImport[topic] : current
    return {
      name: current.name,
      text: prior?.text ?? '',
      source: prior?.source ?? '待填写',
      reference: prior?.reference,
      revision: prior?.revision ?? uid(),
      seq: (current.seq ?? 1) + 1,
      approved: false,
    }
  })
  batch.beforeImport = {}
  return restored
}

function collect(review: Review) {
  const active = review.sources.filter((s) => !s.withdrawn && s.rows)
  const rules = new Map<string, Set<string>>()
  for (const src of active)
    for (const row of src.rows ?? []) {
      const match = row.text.match(/^\s*([^：:|=]{1,48}?)\s*[：:|=]\s*(.+)$/u)
      if (match && !['功能名称', '能力名称', '用例', '测试用例', '验收用例'].includes(match[1]!.trim())) {
        const key = need(match[1]).trim()
        const values = rules.get(key) ?? new Set()
        values.add(need(match[2]).trim())
        rules.set(key, values)
      }
    }
  const old = review.conflicts ?? []
  review.conflicts = [...rules]
    .filter(([, v]) => v.size > 1)
    .map(([key, v]) => {
      const values = [...v]
      const prior = old.find((x) => x.key === key && x.values.join('\n') === values.join('\n'))
      return prior ?? { id: uid(), seq: 1, key, values }
    })
  const prev = review.clauses
  review.clauses = topics.map((name, i) => {
    const sources = active.filter((s) => s.topic === i)
    const source = sources.map((s) => s.name + ' · ' + s.rows?.[0]?.position).join('、')
    const prior = prev[i]
    const lines = sources.flatMap((s) => s.rows ?? [])
    const text = lines.slice(0, 8).map((row) => {
      const key = row.text.split(/[：:|=]/)[0]?.trim()
      const decision = review.conflicts?.find((x) => x.key === key)
      return decision
        ? decision.resolution
          ? key + ' · ' + decision.resolution
          : '待核对 · ' + key
        : row.text
    })
    const proposed = [...new Set(text)].join('\n')
    const basis = sources.map((s) => s.sourceId).join(',')
    if (prior && prior.basis === basis && prior.suggestion === proposed) return prior
    const independent = !!prior?.text && prior.basis === undefined
    if (independent && !sources.length) return prior
    const manuallyEdited = !!prior?.text && prior.text !== prior.suggestion
    return {
      name,
      seq: (prior?.seq ?? 1) + 1,
      text: manuallyEdited && sources.length ? prior.text : proposed,
      revision: 'rev-' + uid(),
      approved: false,
      source: manuallyEdited && sources.length ? prior.source : source || '待补传',
      reference: manuallyEdited && sources.length ? prior.reference : undefined,
      suggestion: proposed,
      basis,
      needsReview: !!manuallyEdited,
    }
  })
  review.decision =
    active.length && !review.conflicts.length
      ? '已确认来源'
      : review.conflicts.every((x) => x.resolution) && active.length
        ? '争议已核实'
        : undefined
  delete review.preview
  delete review.standardBasis
  for (const c of review.clauses) {
    if (c.approved) c.seq = (c.seq ?? 1) + 1
    c.approved = false
  }
}
function incoming(db: Workspace, a: Person, draft: string, x: W.Source): Material {
  const file = readFile(db, a, x.sourceId)
  check(file.digest === x.revision, '原件修订不一致')
  check(file.verified?.includes(x.locationRef), '摘录与原文不符')
  const data = JSON.parse(resolveReference(db, a, 'excerpt', draft, x.locationRef)) as Omit<
    Material,
    'body' | 'withdrawn'
  >
  check(
    typeof data.name === 'string' &&
      Number.isInteger(data.topic) &&
      topics[data.topic!] &&
      typeof data.allowed === 'boolean' &&
      typeof data.capability === 'string' &&
      Array.isArray(data.rows) &&
      data.rows.length &&
      data.rows.every((x) => typeof x.position === 'string' && typeof x.text === 'string' && x.text.trim()),
    '资料定位无效',
  )
  return {
    name: data.name,
    sourceId: x.sourceId,
    revision: x.revision,
    locationRef: x.locationRef,
    topic: data.topic,
    rows: data.rows,
    capability: data.capability,
    allowed: data.allowed,
    withdrawn: false,
    body: data.rows.map((x) => x.text).join('\n'),
  }
}
export function importWrite(db: Workspace, a: Person, c: Call, traceId: string) {
  if (c.op === 'stageFile') {
    const bytes = c.body as Buffer
    check(
      bytes.length <= 8 * 1024 * 1024 &&
        db.files.reduce((n, x) => n + x.bytes.length, 0) + bytes.length <= 32 * 1024 * 1024,
      '超过工作区限额',
      'FILE_REJECTED',
    )
    check(bytes.length > 0)
    const file = {
      id: uid(),
      actor: a.id,
      bytes,
      digest: createHash('sha256').update(bytes).digest('hex'),
      revoked: false,
    }
    db.files.push(file)
    return { fileRef: file.id, digest: file.digest, size: bytes.length, scan: 'verified' }
  }
  if (c.op === 'resolveIssue') {
    const review = need(
      Object.values(db.reviews).find((x) => x.conflicts?.some((k) => k.id === c.params.issueId)),
    )
    const { batch, view } = find(db, a, need(review.batchId), c.params.issueId)
    const item = need(review.conflicts?.find((k) => k.id === c.params.issueId))
    check(view.owner === a.id || item.recipient === a.id, '没有裁定权限', 'ACCESS_DENIED')
    check(view.edition.state === 'editing' && !batch.revoked)
    version(c.version, item.seq)
    const f = c.body as W.IssueAction
    if (f.action === 'decide') {
      item.resolution = resolveReference(db, a, 'resolution', item.id, f.decisionRef)
      check(item.values.includes(item.resolution), '无对应来源')
      item.actor = a.id
      review.resolvedBy = a.id
      delete item.deferred
    } else if (f.action === 'defer') {
      item.deferred = f.reason
      delete item.resolution
    } else {
      check(view.owner === a.id, '请由维护人转交', 'ACCESS_DENIED')
      item.recipient = need(db.people.find((p) => p.id === f.recipientRef && p.enabled && p.writer)).id
    }
    item.seq++
    collect(review)
    batch.seq++
    view.edition.seq++
    invalidateUses(view.edition)
    return importRead(db, a, { ...c, op: 'issue' })
  }
  if (c.op === 'withdrawImport') {
    const { batch, view } = find(db, a, need(c.params.batchId))
    check(!batch.revoked && view.edition.state === 'editing' && view.owner === a.id)
    version(c.version, batch.seq)
    batch.revoked = true
    batch.seq++
    for (const x of db.receipts)
      if (x.operationId === 'resolveIssue' && view.review.conflicts?.some((k) => k.id === x.scope))
        x.result = null
    for (const s of view.review.sources)
      if (batch.sources.some((b) => b.sourceId === s.sourceId)) {
        s.withdrawn = true
        s.allowed = false
        s.body = ''
        delete s.rows
        const file = need(db.files.find((f) => f.id === s.sourceId && !f.revoked))
        file.revoked = true
        file.bytes = new Uint8Array()
        delete file.verified
        db.references = db.references.filter((r) => r.id !== s.locationRef)
      }
    db.proposals = db.proposals.filter((p) => !batch.sources.some((x) => x.sourceId === p.source))
    db.reviews[batch.draft] = restoreManualDraft(view.review, batch)
    view.edition.seq++
    invalidateUses(view.edition)
    return { id: batch.id, seq: batch.seq, state: 'withdrawn', traceId }
  }
  const input = c.body as W.ImportInput
  const draft = need(input.targetDraft)
  const view = packageView(db, draft)
  const e = view.edition
  check(view.owner === a.id && e.state === 'editing' && !e.parentRelease, '仅限首版维护人', 'ACCESS_DENIED')
  const origin = originOf(db, e.productId)
  check(
    origin &&
      origin.id === (c.params.intakeId ?? db.batches.find((b) => b.id === c.params.batchId)?.intakeId),
    '资料与产品不一致',
    'ACCESS_DENIED',
  )
  const active = db.batches.find((b) => !b.revoked && b.draft === draft)
  version(input.targetSeq, e.seq)
  if (c.op === 'importMaterials') {
    version(c.version, origin.seq)
    check(!active, '批次已存在', 'BASIS_CHANGED')
  } else {
    check(active && active.id === c.params.batchId)
    version(c.version, active.seq)
  }
  const batch: Batch = active ?? {
    id: uid(),
    intakeId: origin.id,
    owner: a.id,
    seq: 0,
    draft,
    sources: [],
    revoked: false,
    requestId: uid(),
    first: [],
    historyLengthBeforeImport: view.review.history.length,
    beforeImport: {},
  }
  const review = view.review
  check(!review.sample, '请在已有批次中补传')
  const product = need(db.products.find((p) => p.id === e.productId))
  resolveReference(db, a, 'purpose', draft, input.purposeRef)
  const count = batch.sources.length
  for (const src of input.materials) {
    const material = incoming(db, a, draft, src)
    check(!db.batches.some((b) => b.id !== batch.id && b.sources.some((s) => s.sourceId === src.sourceId)))
    if (batch.sources.some((s) => s.revision === src.revision)) continue
    const topic = material.topic
    check(topic !== undefined, '请选择对应标准')
    if (!Object.hasOwn(batch.beforeImport, topic)) {
      const prior = review.clauses[topic]
      batch.beforeImport[topic] = prior?.text
        ? { text: prior.text, source: prior.source, revision: prior.revision, reference: prior.reference }
        : null
    }
    for (const k of review.conflicts ?? [])
      if (material.rows?.some((r) => r.text.split(/[：:|=]/)[0]?.trim() === k.key)) k.seq++
    batch.sources.push(src)
    review.sources.push(material)
    if (
      material.capability &&
      !db.proposals.some((x) => x.productId === product.id && x.statement === material.capability) &&
      !db.definitions.some((x) => x.name === material.capability && product.capabilityIds.includes(x.id))
    ) {
      db.proposals.push({
        seq: 1,
        id: uid(),
        productId: product.id,
        statement: material.capability,
        source: src.sourceId,
      })
    }
  }
  if (count === batch.sources.length)
    return { batchId: batch.id, requestId: batch.requestId, state: 'accepted', traceId }
  batch.seq++
  review.batchId = batch.id
  db.reviews[draft] = review
  collect(review)
  if (!active) {
    origin.seq++
    // Keep the first local extraction separate from corrections, manual text and later supplements.
    const uses = new Map<string, Set<string>>()
    const examples: { title: string; source: string; text: string }[] = []
    for (const material of review.sources) {
      if (!material.capability || !material.allowed) continue
      for (const row of material.rows ?? []) {
        const reference = row.text.match(/^\s*(?:引用字典|共用模型|数据字典)\s*[:：]\s*(.+)$/)
        if (reference?.[1]) {
          const group = reference[1].trim()
          const names = uses.get(group) ?? new Set<string>()
          names.add(material.capability)
          uses.set(group, names)
        }
        const example = row.text.match(/^\s*(?:测试用例|验收用例|用例)\s*[:：]\s*(.+)$/)
        if (example?.[1])
          examples.push({
            title: material.capability + ' · 用例草稿',
            source: material.name + ' · ' + row.position,
            text: example[1].trim(),
          })
      }
    }
    review.initial = {
      time: new Date().toISOString(),
      product: product.name,
      version: e.version,
      sources: review.sources.map((s) => s.name),
      capabilities: [...new Set(review.sources.flatMap((s) => (s.capability ? [s.capability] : [])))],
      sections: [
        ...review.clauses.flatMap((c) =>
          c.suggestion ? [{ title: c.name, text: c.suggestion, source: c.source }] : [],
        ),
        ...[...uses].map(([model, names]) => ({
          title: '待核引用 · ' + model,
          text: [...names].join('、'),
          source: '首批资料声明，尚未固定到本稿',
        })),
        ...examples,
      ],
      gaps: [
        ...review.clauses.filter((c) => !c.suggestion).map((c) => '待补充' + c.name),
        ...(review.conflicts ?? []).map((issue) => '待核实' + issue.key),
      ],
    }
    batch.first = review.sources.map((m) => ({ id: need(m.sourceId), label: m.name, state: 'received' }))
    db.batches.push(batch)
  }
  invalidateUses(e)
  e.seq++
  return { batchId: batch.id, requestId: batch.requestId, state: 'accepted', traceId }
}
export function originOf(db: Workspace, productId: string) {
  return db.origins.find((x) => x.productId === productId)
}
