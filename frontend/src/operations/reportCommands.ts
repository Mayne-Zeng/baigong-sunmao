import type * as W from '@/shared/wire'
import { request, Failure } from '@/shared/api'
import type { Fields, Person } from '@/work/types'

export async function prepareReport(
  op: string,
  f: Fields,
  a: Person,
  ref: (kind: string, text: string | undefined, subject?: string) => Promise<string>,
) {
  const { id = '', project = '', period = '', revision = '' } = f
  const subject = id + '~' + revision
  const write = (path: string, body: unknown, message: string, scope = id, version?: number) => ({
    path,
    body,
    message,
    scope,
    version,
  })
  const asset = 'assets/' + id
  switch (op) {
    case 'registerCost': {
      const sourceRef = await ref('cost', f.source, period)
      const allocationRef = await ref(
        'allocation',
        JSON.stringify({
          project,
          saved: f.saved,
          maintenance: f.maintenance,
          share: f.share,
          bill: f.bill,
          waiting: f.waiting,
          retry: f.retry,
          quality: f.quality,
          comparison: f.comparison,
        }),
        sourceRef,
      )
      return write(
        'reports/costs',
        { periodId: period, sourceRef, allocationRef } satisfies W.Cost,
        '已记录分摊',
        'collection.registerCost',
      )
    }
    case 'reviewMaturity':
      return write(
        'projects/' + project + '/reviews/maturity',
        {
          periodId: period,
          scopeRef: project,
          evidenceRef: await ref('maturity', JSON.stringify(f), project),
        } satisfies W.ReviewPoint,
        '已登记成熟度复核',
        project,
      )
    case 'assess': {
      if (f.required !== 'on') throw new Failure('EVIDENCE_INSUFFICIENT', '请核实关键正反例，缺少必过项不出分')
      return write(
        asset + '/assessments',
        {
          revision,
          cardRev: '1',
          conversationId: id,
          evidenceRef: await ref('evaluation', JSON.stringify(f), subject),
        } satisfies W.AssessmentStart,
        '已登记同版评价',
      )
    }
    case 'permitTrial': {
      const sealed = await request<W.Revision>(asset + '/revisions/' + revision)
      return write(
        asset + '/trials',
        {
          revision,
          linkId: project,
          userRef: f.person!,
          packageDigest: sealed.digest,
          grantRef: await ref('trial', f.scope, subject),
          validUntil: new Date(f.expires + 'T23:59:59+08:00').toISOString(),
        } satisfies W.Trial,
        '已许可试用，尚未计入复用',
      )
    }
    case 'recordUsage': {
      const permit = (
        JSON.parse(f.permits ?? '[]') as { project: string; person: string; id: string; expires: string }[]
      ).findLast((x) => x.project === project && x.person === a.id && Date.parse(x.expires) > Date.now())
      const trial = f.phase === '具名试用'
      if (trial && !permit) throw new Failure('TRIAL_INELIGIBLE', '请核对本项目具名试用许可与到期日。')
      if (f.accepted !== 'on') throw new Failure('EVIDENCE_INSUFFICIENT', '请核实独立执行和验收记录。')
      const executionRef = await ref('usage', f.proof, subject)
      return write(
        'projects/' + project + '/usage',
        {
          executionRef,
          assetId: id,
          revision,
          targetId: await ref('task-acceptance', f.task, project),
          channel: trial ? 'trial' : 'package',
          permitId: trial ? permit?.id : undefined,
          eligibilityRef: await ref('accepted', f.accepted, executionRef),
        } satisfies W.Usage,
        '已登记独立验收',
        project,
      )
    }
    case 'publishAsset':
    case 'updateQualification': {
      const q = await request<W.Qualification>(
        asset + '/revisions/' + revision + '/qualification?purpose=share&scopeRef=' + id,
      )
      const approvalRef = await ref('sharing', f.basis, subject)
      if (op === 'publishAsset')
        return write(
          asset + '/sharing',
          { revision, reviewRef: q.proofRef, scopeRef: id, approvalRef } satisfies W.PublishAsset,
          '已正式共享',
          id,
          Number(f.epoch),
        )
      const decision = q.state === 'suspended' ? 'resume' : 'suspend'
      return write(
        asset + '/qualification',
        { decision, decisionRef: approvalRef, purpose: 'share', revision, scopeRef: id } satisfies W.SupportChange,
        decision === 'resume' ? '已恢复核对' : '已暂停',
        id,
        Number(f.epoch),
      )
    }
  }
}
