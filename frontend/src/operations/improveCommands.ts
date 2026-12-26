import type * as W from '@/shared/wire'
import { request, Failure } from '@/shared/api'
import type { Fields } from '@/work/types'

export async function improveCommands(
  op: string,
  f: Fields,
  ref: (kind: string, text: string | undefined, subject?: string) => Promise<string>,
) {
  const { id = '', path = '', receipt = '', event = '', project = '', proposalRef = '' } = f
  const seq = Number(f.seq)
  const write = (
    path: string,
    body: unknown,
    message: string,
    scope = id,
    version?: number,
    operationId = op,
  ) => ({ path, body, message, scope, version, operationId })
  const candidate = 'candidates/' + id
  async function comparisonSteps(project: string, event: string, releaseId: string) {
    const path = 'projects/' + project + '/receipts/' + encodeURIComponent(event) + '/compare'
    const scope = project + '~' + event
    const draft = await request<W.Edition>('releases/' + releaseId + '/manifest')
    return [
      write(path, { mode: 'execution' } satisfies W.Compare, '已核对原执行版', scope, undefined, 'compare'),
      write(path, { mode: 'target', draftId: draft.id, draftSeq: draft.seq } satisfies W.Compare,
        '已核对目标修订', scope, undefined, 'compare'),
    ]
  }
  switch (op) {
    case 'verifyExternal':
    case 'correctEvidence': {
      const authorityRef = await ref('execution', JSON.stringify(f))
      if (op === 'correctEvidence')
        return write(
          'projects/' + id + '/corrections',
          { authorityRef, eventId: event, executionRef: receipt, corrects: receipt } satisfies W.Correction,
          '已追加更正，待重核',
        )
      if (f.recovery === 'on')
        return write(
          'projects/' + id + '/links/' + f.linkId + '/recovery',
          { authorityRef } satisfies W.EvidenceRef,
          '装配恢复证据已登记',
          id + '~' + f.linkId,
          undefined,
          'checkRecovery',
        )
      return write(
        'projects/' + id + '/evidence',
        { authorityRef, eventId: event, executionRef: receipt } satisfies W.EvidenceInput,
        '已提交独立核证',
      )
    }
    case 'verifyPause':
      return write(
        'projects/' + id + '/receipts/' + event + '/risks',
        { evidenceRef: await ref('incident', f.basis, receipt), originalActionRef: receipt } satisfies W.Incident,
        '已核实回传风险并暂停本人回传',
        id + '~' + event,
      )
    case 'editItem':
      return write(
        'work-items/' + id,
        { action: 'handoff', evidenceRef: await ref('handoff', f.person) } satisfies W.ItemEdit,
        '已转交核实，原文权限不变',
        id,
        seq,
      )
    case 'compare':
      return write(
        'projects/' + project + '/receipts/' + encodeURIComponent(event) + '/compare',
        { mode: 'execution' } satisfies W.Compare,
        '已核对原执行版',
        project + '~' + event,
      )
    case 'confirmShare': {
      const proposalRef = await ref('proposal', f.proposed)
      return {
        ...write(
          candidate + '/share-confirmations',
          { proposalRef, confirmationRef: await ref('share-target', f.target, proposalRef) } satisfies W.Review,
          '已确认脱敏候选',
          id,
          seq,
        ),
        before: await comparisonSteps(project, event, f.target!),
      }
    }
    case 'appendSource': {
      if (f.confirm !== 'on') throw new Failure('INVALID_INPUT', '请先核实共享范围和用途。')
      const source = f.source!
      const proof = (kind: string) => ref(kind, source, id)
      return {
        ...write(
          candidate + '/contributions',
          {
            comparisonId: source,
            sharingRef: await proof('sharing-source'),
            extractRef: await proof('extract-source'),
            redactionRef: await proof('redaction-source'),
            projectConfirmation: await proof('project-confirmation'),
            mergeConfirmation: await ref('merge', JSON.stringify({ source, sourceSeq: f.sourceSeq, confirm: f.confirm, proposed: f.proposed })),
          } satisfies W.AddSource,
          '已合并来源',
          id,
          seq,
        ),
        before: await comparisonSteps(project, event, f.target!),
      }
    }
    case 'claim': {
      const sources: { project: string; event: string }[] = JSON.parse(f.recompare ?? '[]')
      return {
        ...write(
          candidate + '/review',
          { proposalRef, confirmationRef: await ref('claim', f.proposed || '开始处理') } satisfies W.Review,
          f.proposed ? '已重新核对来源和共享范围' : '可填写采纳理由和新稿版本',
          id,
          seq,
        ),
        before: (await Promise.all(sources.map((x) => comparisonSteps(x.project, x.event, f.target!)))).flat(),
      }
    }
    case 'returnCandidate':
      return write(
        candidate + '/return',
        { proposalRef, reason: f.reason! } satisfies W.ReturnInput,
        '已退回',
        id,
        seq,
      )
    case 'adopt': {
      const target = await request<W.Candidate>(candidate)
      const asset = await request<W.Asset>('assets/' + target.assetId)
      const { draftId, draftSeq, baseRev } = target
      return write(
        candidate + '/adoption',
        {
          proposalRef,
          draftId,
          draftSeq,
          baseRev,
          assetSeq: asset.seq,
          findingIds: target.contributions.map((x) => x.id),
          confirmationRef: await ref('adopt', JSON.stringify(f)),
        } satisfies W.AdoptInput,
        '已采纳到新稿，请按用途复测。',
        id,
        seq,
      )
    }
    case 'checkInclusion': {
      const target = await request<W.Candidate>(candidate)
      const product = await request<W.Product>('products/' + target.reviewScope)
      const published = await Promise.all(product.releases.map((x) => request<W.Release>('releases/' + x.id)))
      const release = published.find((x) => x.draftId === target.draftId)
      if (!release) throw new Failure('BASIS_CHANGED', '请先完成复测并发布新稿。')
      const manifest = await request<W.Edition>('releases/' + release.releaseId + '/manifest')
      const pin = manifest.pins.find((x) => x.assetId === target.assetId)
      const parts = JSON.parse(f.parts!) as string[]
      const rev = pin
        ? (
            await (
              await import('../studio/readAsset')
            ).readAsset('assets/' + pin.assetId + '/revisions/' + pin.revision, new AbortController().signal)
          ).revisions.find((x) => x.revision === pin.revision)
        : undefined
      const included = parts.filter((x) => rev?.body.split('\n').includes(x)).length
      const base = { decisionId: f.decisionId!, releaseId: release.releaseId, evidenceRef: manifest.manifestRef }
      const body: W.InclusionCheck =
        pin && included
          ? {
              ...base,
              outcome: included === parts.length ? 'included' : 'partial',
              revision: pin.revision,
              locatorRef: pin.assetId,
            }
          : { ...base, outcome: 'excluded' }
      return write(
        'findings/' + id + '/inclusions',
        body,
        included === parts.length ? '已纳入' : included ? '部分纳入' : '未纳入',
      )
    }
    case 'disposition': {
      const decision = f.decision
      const body: W.ImpactAction =
        decision === 'affected'
          ? { decision, evidenceRef: await ref('impact', f.basis, path) }
          : { decision: decision === 'excluded' ? 'excluded' : 'pending', reason: f.basis! }
      return write('impacts/' + path + '/decision', body, '已记录影响判断', path, Number(f.pathSeq))
    }
    case 'dispatch':
      return write(
        'impacts/' + path + '/notices',
        { recipientRef: await ref('notification', f.basis, path) } satisfies W.DeliveryInput,
        '已登记通知，送达待核',
        path,
        Number(f.pathSeq),
      )
    case 'respond': {
      if (f.stage === '已复测')
        return write(
          'notices/' + f.notice + '/responses',
          {
            action: 'close',
            deliveryProof: f.deliveryProof!,
            responseRef: f.responseRef!,
            closureRef: await ref('closure', f.basis, path),
          } satisfies W.Reply,
          '该路径已结案',
          f.notice,
          Number(f.noticeSeq),
        )
      const action = f.stage === '待送达' ? 'delivered' : f.stage === '待回复' ? 'acknowledged' : 'retested'
      return write(
        'notices/' + f.notice + '/responses',
        { action, evidenceRef: await ref('response', f.basis, path) } satisfies W.Reply,
        '已登记路径依据',
        f.notice,
        Number(f.noticeSeq),
      )
    }
    case 'recordChoice': {
      const externalRef = await ref('choice', f.basis, path)
      const action = f.choice === '批准升级' ? 'upgrade' : f.choice === '暂缓' ? 'defer' : 'restore'
      const body: W.Upgrade =
        action === 'defer'
          ? { action, externalRef, fromScope: path, reason: f.basis! }
          : {
              action,
              externalRef,
              fromScope: path,
              toScope: f.draft!,
              afterRef: await ref(
                'after-upgrade',
                JSON.stringify({ before: f.before, after: f.after, proof: f.proof, retest: f.retest }),
                path,
              ),
            }
      return write('projects/' + project + '/upgrade-records', body, '已登记外部决定，实际基线未切换', project)
    }
  }
}
