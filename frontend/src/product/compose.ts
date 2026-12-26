import type { Fields } from '@/work/types'
import { Failure, request } from '@/shared/api'
import type * as W from '@/shared/wire'
import { standardTopics, standardDraft } from './topics'
import { categories } from './model'

export async function compose(
  op: string,
  f: Fields,
  ref: (kind: string, text: string | undefined, subject?: string) => Promise<string>,
) {
  const id = f.id ?? ''
  const path = 'editions/' + id
  const seq = Number(f.seq)
  const write = (path: string, body: unknown, message: string, scope = id, version: number | undefined = seq) => ({
    path,
    body,
    message,
    scope,
    version,
  })
  const batch = (steps: ReturnType<typeof write>[]) => {
    const last = steps.pop()
    if (!last) throw new Failure('INVALID_INPUT', '请先选择需要处理的内容。')
    return { ...last, before: steps }
  }
  switch (op) {
    case 'syncCode': {
      const repositoryRef = await ref('repository', f.module, 'module')
      const scopeRef = await ref('sync-scope', JSON.stringify({ id, seq }), repositoryRef)
      if (!/^[a-f0-9]{7,40}$/.test(f.commit ?? ''))
        throw new Failure('INVALID_INPUT', '请核对提交标识，需填写 7 到 40 位十六进制字符。')
      return {
        path: 'code/sync',
        scope: 'collection.syncCode',
        body: { repositoryRef, scopeRef, commitRef: f.commit! } satisfies W.GitSync,
        message: '已模拟同步固定提交。代码有变化时需重新复测。',
      }
    }
    case 'draftStandard': {
      const p = await request<W.Product>('products/' + f.productId)
      return write(
        'products/' + p.id + '/standards',
        {
          targetDraft: id,
          targetSeq: seq,
          topic: f.topic as W.Topic,
          text: f.text!,
          sourceRefs: [],
        } satisfies W.StandardInput,
        '已建立六项标准工作稿',
        p.id,
        p.seq,
      )
    }
    case 'editStandard': {
      const draft = standardDraft(id, Number(f.index))
      const url = 'standard-drafts/' + draft
      const c = await request<W.Standard>(url)
      let text = f.text!
      let source: W.Source
      if (f.external) {
        const [assetId, revision] = f.external.split('@')
        const orig = await request<W.RawAsset>('assets/' + assetId + '/revisions/' + revision + '/original')
        const entry = await (
          await import('../studio/readAsset')
        ).readAsset('assets/' + assetId + '/revisions/' + revision, new AbortController().signal)
        const record = entry.revisions.find((x) => x.revision === revision)
        if (!record || orig.original.sourceId !== assetId || orig.original.revision !== revision)
          throw new Failure('BASIS_CHANGED', '无法核对固定修订')
        text = record.body
        source = orig.original
      } else
        source = {
          sourceId: draft,
          revision: c.contentRef,
          locationRef: await ref('standard-source', f.basis, draft),
        }
      return write(
        url,
        {
          topic: c.topic,
          text,
          targetDraft: id,
          targetSeq: seq,
          sourceRefs: [...c.sources, source],
        } satisfies W.StandardInput,
        '已更新标准，相关用途待复测',
        draft,
        Number(f.standardSeq),
      )
    }
    case 'confirmStandard': {
      const rows = await Promise.all(
        standardTopics.map((_, i) => request<W.Standard>('standard-drafts/' + standardDraft(id, i))),
      )
      if (rows.map((x) => x.contentRef).join('~') !== f.revisions)
        throw new Failure('VERSION_CHANGED', '标准已变化，请载入最新条款后确认。')
      const confirmedCount = String(rows.filter((c) => c.state === 'confirmed').length)
      const decisionRef = await ref('standard-approval', JSON.stringify({ ...f, confirmedCount }))
      const refs = JSON.parse(f.references ?? '[]') as (W.Source | null)[]
      function confirm(c: W.Standard): W.ConfirmStandard {
        const x = refs[standardTopics.indexOf(c.topic)]
        return x
          ? { kind: 'external', decisionRef, assetId: x.sourceId, revision: x.revision, locatorRef: x.locationRef }
          : { kind: 'managed', contentRef: c.contentRef, decisionRef }
      }
      return batch(
        rows
          .filter((c) => c.state !== 'confirmed')
          .map((c) => write('standard-drafts/' + c.id + '/confirm', confirm(c), '已确认六项标准', c.id, c.seq)),
      )
    }
    case 'editEdition': {
      const e = await request<W.Edition>(path)
      const capabilityId = f.cap!
      const next = {
        capabilityId,
        definitionRef: capabilityId,
        conditionRef: 'general',
        checks: categories.map((category) => ({ category, kind: 'pending' as const })),
      }
      return write(
        path + '/composition',
        {
          capabilities: [...e.capabilities, next],
          standards: e.standards,
          code: e.code,
          edges: e.edges,
        } satisfies W.EditionChange,
        '已纳入能力',
      )
    }
    case 'pin': {
      const assetId = f.asset!
      const e = await request<W.Edition>(path)
      const uses = e.capabilities
        .filter((c) => f[c.capabilityId] === 'on')
        .map(({ capabilityId }) => ({
          capabilityId,
          useId: capabilityId + '.' + assetId,
          locatorRef: assetId,
          purpose: f.category!,
          conditionRef: 'general',
          assertionIds: [],
        }))
      if (!uses.length && !e.pins.some((x) => x.assetId === assetId))
        throw new Failure('INVALID_INPUT', '请选择引用能力')
      const body: W.PinChange = uses.length
        ? { action: 'replace', assetId, revision: f.revision!, uses }
        : { action: 'remove', assetId, confirmationRef: await ref('remove', assetId) }
      return write(path + '/pins', body, '已替换整版用途，变更引用需复核')
    }
    case 'submitAssertion': {
      const e = await request<W.Edition>(path)
      const selected = e.pins.flatMap((x) => x.uses.filter((u) => u.capabilityId === f.cap && f[u.useId] === 'on'))
      if (!selected.length) throw new Failure('INVALID_INPUT', '请选择已核验的具体用途。')
      const scenarioRef = await ref('scenario', f.cap)
      const expectedRef = await ref('expected', f.expected)
      const actualProofRef = await ref(
        'actual',
        JSON.stringify({ result: f.result, reason: f.reason ?? '', observed: f.observed }),
      )
      return batch(
        selected.map((u, i) =>
          write(
            path + '/assertions',
            {
              useId: u.useId,
              assertionId: f.evidence!,
              scenarioRef,
              expectedRef,
              actualProofRef,
            } satisfies W.AssertionInput,
            '已记录该能力的用途依据',
            id,
            seq + i,
          ),
        ),
      )
    }
  }
}
