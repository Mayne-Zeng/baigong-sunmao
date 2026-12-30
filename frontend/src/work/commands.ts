import { matchesAssetReceipt } from '@/shared/identityResponse'
import { localCheck } from '../projects/returnPolicy'
import { auxiliaryPath } from '@/shared/auxiliary'
import { improveCommands } from '../operations/improveCommands'
import { prepareReport } from '../operations/reportCommands'
import { prepareChat } from '../studio/chatCommands'
import { compose } from '../product/compose'
import { exchange, invoke, submission, evidence, type Host } from '../projects/host'
import { prepareAsset } from '../studio/assetCommands'
import { inheritedTools } from '../projects/tools'
import { Failure, request, sample } from '@/shared/api'
import type * as Wire from '@/shared/wire'
import type { Fields, Person, Work, Outcome } from './types'
import { resource } from './types'

type Headers = Record<string, string>
type Write = {
  localRevision?: boolean
  before?: Write[]
  host?: Host
  operationId?: string
  path: string
  body: unknown
  scope: string
  version?: number
  message: string
  local?: boolean
}
export type Intent = { beforeSend?: () => boolean; staging?: { operationId: string; key: string }; complete?: (createdId?: string, draft?: Outcome['draft']) => void; op: string; f: Fields; key: string; seq: number; write?: Write }
function requireText(s: string | undefined) {
  if (!s?.trim()) throw new Failure('INVALID_INPUT', '缺少输入或操作依据，请核对后再提交。')
  return s
}
export async function prepare(intent: Intent, a: Person, w: Work, headers: Headers): Promise<Write> {
  const { op, f } = intent
  if (w.identity) {
    const asset = await (await import('../studio/localAssets')).localAssetWrite(op, f, headers, intent)
    if (asset) return asset
    return (await import('./identity')).identityWrite(op, f, w, headers)
  }
  const id = f.id ?? ''
  const productId = f.productId ?? ''
  const pathId = encodeURIComponent(id)
  const write = (
    path: string,
    body: unknown,
    message: string,
    scope = 'collection.' + op,
    version?: number,
  ) => ({
    path,
    body,
    message,
    scope,
    version,
  })
  function localAction() {
    const route = auxiliaryPath(op)
    if (!route) throw new Failure('NOT_FOUND', '该操作尚未配置接口。')
    return { ...write('actions/' + route, f, '', resource(op, f), intent.seq), local: true }
  }
  const ref = async (kind: string, text: string | undefined, subject = id) => {
    const data = await sample<{ ref: string }>('references', {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind, subject, text: requireText(text) }),
    })
    return data.ref
  }
  const improvement = await improveCommands(op, f, ref)
  if (improvement) return improvement
  const report = await prepareReport(op, f, a, ref)
  if (report) return report
  const ai = await prepareChat(op, f, headers, ref)
  if (ai) return ai
  const edition = await compose(op, f, ref)
  if (edition) return edition
  const asset = await prepareAsset(op, f, a, headers, ref)
  if (asset) return asset
  if (op === 'editCapability' || op === 'confirmCapability') {
    const draft = await request<Wire.Capability>('capability-drafts/' + pathId)
    const expected = w.proposals.find((x) => x.id === id)
    if (
      draft.productId !== productId ||
      draft.seq !== expected?.seq ||
      draft.statement !== expected.statement
    )
      throw new Failure('VERSION_CHANGED', '能力定义有更新，请载入最新内容后核对。')
  }
  if (op === 'editIntake') {
    const current = await request<Wire.Intake>('intakes/' + pathId)
    if (current.id !== id || current.seq !== w.notes.find((x) => x.id === id)?.seq)
      throw new Failure('VERSION_CHANGED', '有更新，已保留输入。请载入最新内容后核对再保存。')
  }
  const basis = () => ref('basis', f.basis)
  const person = w.people.find((x) => x.id === id)
  if (f.accountSeq && Number(f.accountSeq) !== person?.seq)
    throw new Failure('VERSION_CHANGED', '账号已有更新，请重新打开后核对。')
  switch (op) {
    case 'importMaterials':
    case 'supplement': {
      if (!f.sources) return localAction()
      const sources = JSON.parse(f.sources) as { fileRef: string; name: string; rows: unknown }[]
      const materials: Wire.Source[] = []
      for (const { fileRef, ...meta } of sources) {
        const original = await request<Wire.Resource>('files/' + fileRef)
        materials.push({
          sourceId: fileRef,
          revision: original.digest,
          locationRef: await ref('excerpt', JSON.stringify({ ...meta, fileRef })),
        })
      }
      const input = {
        materials,
        purposeRef: await ref('purpose', '首版人工整理'),
        targetDraft: id,
        targetSeq: Number(f.seq),
      } satisfies Wire.ImportInput
      return op === 'importMaterials'
        ? write(
            'intakes/' + f.intake + '/imports',
            input,
            '已导入，待核对原文',
            requireText(f.intake),
            Number(f.intakeSeq),
          )
        : write(
            'imports/' + f.batchId + '/supplements',
            input,
            '已补传，待核对变更',
            requireText(f.batchId),
            Number(f.batchSeq),
          )
    }
    case 'withdrawImport': {
      if (!f.batchId) return localAction()
      return write(
        'imports/' + f.batchId + '/withdraw',
        { confirmed: true } satisfies Wire.Flag,
        '已撤回整批资料',
        f.batchId,
        Number(f.seq),
      )
    }
    case 'resolveIssue': {
      if (!f.issueId) return localAction()
      const decision: Wire.IssueAction =
        f.action === 'defer'
          ? { action: 'defer', reason: requireText(f.reason) }
          : f.action === 'transfer'
            ? { action: 'transfer', recipientRef: requireText(f.delegate) }
            : { action: 'decide', decisionRef: await ref('resolution', f.resolution, f.issueId) }
      return write('issues/' + f.issueId + '/actions', decision, '已更新争议处理', f.issueId, Number(f.seq))
    }
    case 'reviewCombination': {
      const releaseIds = requireText(f.refsInScope).split('~')
      if (f.extra) releaseIds.push(f.extra)
      return write(
        'projects/' + id + '/reviews',
        { releaseIds, borrowed: [] } satisfies Wire.Combination,
        '已核对固定组合',
        id,
      )
    }
    case 'recordIntake': {
      const rows =
        f.includePhase === 'on'
          ? Object.keys(f)
              .filter((k) => k.startsWith('phase-'))
              .map((k) => {
                const asset = k.slice(6)
                return {
                  asset,
                  action: f[k],
                  test: f['test-' + asset],
                  prior: f['prior-' + asset],
                  compatibility: f['compat-' + asset],
                }
              })
          : undefined
      if (rows && !rows.length) throw new Failure('INVALID_INPUT', '请先核实整版清单。')
      return write(
        'projects/' + id + '/intakes',
        {
          releaseId: requireText(f.releaseId),
          externalRef: await ref(
            'intake-proof',
            JSON.stringify({
              number: requireText(f.evidence),
              version: requireText(f.signedVersion),
              rows,
              approval: rows ? requireText(f.approval) : undefined,
            }),
          ),
        } satisfies Wire.IntakeProof,
        '已登记接收依据',
        id,
      )
    }
    case 'bindScope': {
      const refs = requireText(f.refsInScope).split('~')
      let scope: Wire.ScopeInput
      if (f.mode === '整版') {
        const r = await request<Wire.Release>('releases/' + requireText(f.releaseId))
        scope = {
          kind: 'package',
          releaseId: r.releaseId,
          baselineRef: r.manifestRef,
          reviewId: requireText(f.reviewId),
          intakeId: requireText(f.intakeId),
          phase: id,
        }
      } else if (f.mode === '单借')
        scope = {
          kind: 'loan',
          assetId: requireText(refs[0]),
          revision: requireText(refs[1]),
          permitRef: await ref('loan', f.materials),
          manifestRef: id,
          taskRef: requireText(f.taskRef),
          checksRef: await ref('loan-check', f.refsInScope),
        }
      else scope = { kind: 'initial', originalScopeRef: requireText(refs[0]) }
      return write('projects/' + id + '/scopes', scope, '已确认本期固定范围', id)
    }
    case 'connect':
      return write(
        'projects/' + id + '/instances',
        {
          endpointRef: await ref('endpoint', f.endpoint),
          mappingRef: await ref('mapping', f.mapping),
        } satisfies Wire.ProjectConnect,
        '已更新映射，请重新授权',
        id,
      )
    case 'analyzeImpact':
      return write(
        'impact/analysis',
        {
          origin: { sourceId: requireText(f.asset), revision: requireText(f.revision), locationRef: id },
          proposedRef: id,
          conversationId: requireText(f.draft),
        } satisfies Wire.ImpactStart,
        '已核对影响路径，按路径登记结果',
      )
    case 'registerProject': {
      if (f.mode === '单借' && !f.main) throw new Failure('INVALID_INPUT', '请指定可用的单借主件')
      if (f.mode === '整版' && f.release && f.extra) {
        const first = await request<Wire.Release>('releases/' + f.release)
        const second = await request<Wire.Release>('releases/' + f.extra)
        if (first.productId === second.productId)
          throw new Failure('DEPENDENCY_CONFLICT', '组合冲突，同一产品不能绑定两版')
      }
      const scopeRef = await ref('project-scope', JSON.stringify(f), 'new')
      return write(
        'projects',
        {
          scopeRef,
          authorityRef: await ref('project-owner', a.id, scopeRef),
        } satisfies Wire.ProjectRegistration,
        '已登记项目，等待原任务绑定',
      )
    }
    case 'createTemplate':
      return write(
        'templates',
        {
          manifestRef: id,
          conditionsRef: await ref('template-name', f.name),
          reviewRef: await ref('template-selection', f.refsInScope),
        } satisfies Wire.Template,
        '已保存固定版本组合模板',
      )
    case 'bindTask': {
      const project = await request<Wire.Project>('projects/' + id)
      const taskRef = await ref('task', f.task)
      return write(
        'projects/' + id + '/links',
        {
          scopeId: requireText(project.scopes[0]?.id),
          taskRef,
          engineeringRef: id,
          module: f.module || project.name,
          approvalRef: await ref('bind', taskRef),
        } satisfies Wire.BindingInput,
        '已固定任务范围',
        id,
      )
    }
    case 'recordLoad': {
      const linkId = requireText(f.linkId)
      const path = 'projects/' + id + '/links/' + linkId
      const link = await request<Wire.Link>(path)
      return write(
        path + '/loads',
        {
          targetId: requireText(link.targets[0]?.id),
          authorityRef: await ref(
            'load',
            JSON.stringify({ version: f.version, modules: f.modules, refs: f.refs }),
            linkId,
          ),
        } satisfies Wire.LoadProof,
        '已更新实装依据，请核对匹配状态',
        id + '~' + linkId,
      )
    }
    case 'advise': {
      const instanceId = requireText(f.instanceId),
        linkId = requireText(f.linkId)
      const source = await evidence(headers, f)
      return write(
        'instances/' + instanceId + '/links/' + linkId + '/advice',
        {
          question: requireText(f.question),
          conversationId: requireText(f.grantId),
          sources: [source],
        } satisfies Wire.AdviceInput,
        '已按原任务绑定版本读取',
        instanceId + '~' + linkId,
      )
    }
    case 'decideAdvice': {
      const adviceId = requireText(f.adviceId)
      const advice = await request<Wire.Advice>('advice/' + adviceId)
      if (advice.id !== adviceId || advice.step !== 'suggested')
        throw new Failure('BASIS_CHANGED', '这条建议已处理')
      const decision =
        f.action === 'edit'
          ? 'edit'
          : f.action === 'handoff'
            ? 'handoff'
            : f.action === 'accept'
              ? 'accept'
              : 'reject'
      const evidenceRef =
        decision === 'edit'
          ? await ref('advice-edit', f.edit, adviceId)
          : decision === 'handoff'
            ? await ref('advice-recipient', f.person, adviceId)
            : advice.evidenceRef
      return write(
        'advice/' + adviceId + '/decisions',
        {
          decision,
          originalRef: requireText(advice.citations[0]?.locationRef),
          evidenceRef,
        } satisfies Wire.AdviceDecision,
        decision === 'handoff'
          ? '已转交原件核实，不附带对话内容'
          : decision === 'reject'
            ? '已拒绝建议'
            : '已带入回传草稿，尚未发送',
        adviceId,
      )
    }
    case 'revoke_result': {
      if (f.confirm !== 'on') throw new Failure('INVALID_INPUT', '请先核对来源和撤回范围')
      const host = await exchange(headers, requireText(f.grantId))
      const body = {
        eventId: requireText(f.event),
        confirmationRef: await ref('withdraw', '确认撤回本份来源', requireText(f.receipt)),
        confirm: true,
      } satisfies import('@/shared/toolWire').revoke_result['input']
      return { ...write('', body, '已从原任务撤回本份来源', id), host }
    }
    case 'submit_confirmed_result': {
      const { host, body } = await submission(headers, f, ref)
      return { ...write('', body, '已收件', id), host }
    }
    case 'configure': {
      const config: Wire.Override =
        f.action === 'inherit'
          ? { action: 'inherit' }
          : {
              action: 'narrow',
              tools: inheritedTools.filter((k) => f[k] === 'on'),
              ...(f.instruction ? { instructionRef: await ref('instruction', f.instruction) } : {}),
            }
      return write(
        'instances/' + pathId,
        config,
        f.action === 'inherit' ? '已恢复统一配置，请重新授权' : '已保存项目配置，请重新授权',
        id,
        Number(f.seq),
      )
    }
    case 'grantMcp': {
      if (f.consent !== 'on') throw new Failure('INVALID_INPUT', '请先核对实装与本人授权')
      const instanceId = requireText(f.instanceId)
      const permission = [
        'read',
        ...(f.model === 'on' ? ['model'] : []),
        ...(f.write === 'on' ? ['write'] : []),
      ].join(',')
      return write(
        'connections/grants',
        {
          instanceId,
          method: 'limited_token',
          approvalRef: await ref('permission', permission, instanceId),
        } satisfies Wire.TokenRequest,
        '已核实个人连接',
      )
    }
    case 'endMcp':
      return write(
        'connections/grants/' + requireText(f.grantId) + '/revoke',
        { confirmed: true } satisfies Wire.Flag,
        '已撤销本人连接',
      )
    case 'pause':
      return write(
        'instances/' + requireText(f.instanceId) + '/return-setting',
        { paused: true } satisfies Wire.Pause,
        '本人此实例已暂停回传',
        requireText(f.instanceId),
        Number(f.epoch),
      )
    case 'remember':
    case 'editMemory': {
      if (f.kind === 'preference') {
        const input = {
          kind: 'preference',
          content: requireText(f.text),
          instructionRef: await ref('preference', '本人明确保存为通用偏好', a.id),
        } satisfies Wire.MemoryInput
        return op === 'remember'
          ? write('memories', input, '已保存本人通用偏好')
          : write(
              'memories/' + requireText(f.memoryId),
              input,
              '已修改本人通用偏好',
              f.memoryId,
              Number(f.memorySeq),
            )
      }
      const instanceId = requireText(f.instanceId)
      const input = {
        kind: 'project',
        instanceId,
        content: requireText(f.text),
        instructionRef: await ref('remember', '本人明确保存至此实例', instanceId),
      } satisfies Wire.MemoryInput
      return op === 'remember'
        ? write('memories', input, '已保存本人项目记忆')
        : write(
            'memories/' + requireText(f.memoryId),
            input,
            '已更新记忆',
            requireText(f.memoryId),
            Number(f.memorySeq),
          )
    }
    case 'forget':
      return write(
        'memories/' + requireText(f.memoryId) + '/delete',
        { confirmed: true } satisfies Wire.Flag,
        '已清除本人记忆',
        requireText(f.memoryId),
        Number(f.memorySeq),
      )
    case 'withdraw':
      return write(
        'projects/' + pathId + '/receipts/' + encodeURIComponent(requireText(f.event)) + '/withdraw',
        {
          confirmationRef: await ref('withdraw', '确认撤回本份来源', requireText(f.receipt)),
          confirmed: true,
        } satisfies Wire.Revoke,
        '已撤回本份来源',
        id + '~' + f.event,
      )
    case 'startIntake':
      return write(
        'intakes',
        { kind: 'note', statement: requireText(f.statement) } satisfies Wire.IntakeStart,
        '已保存个人稿',
      )
    case 'editIntake':
      return write(
        'intakes/' + pathId,
        { contentRef: await ref('content', f.statement) } satisfies Wire.IntakeEdit,
        '已更新原话',
        id,
        w.notes.find((n) => n.id === id)?.seq,
      )
    case 'createAccount':
      return write(
        'people',
        {
          loginName: id,
          displayName: requireText(f.name),
          kind: 'personal',
          ownerRef: f.alias ? await ref('account-person', f.alias) : a.id,
          initialPassword: requireText(f.password),
        } satisfies Wire.AccountCreate,
        '已创建，首次登录须改密',
      )
    case 'manageAccount': {
      const approvalRef = await basis()
      const body: Wire.AccountAction =
        f.action === 'reset'
          ? { action: 'reset', approvalRef, ownerRef: a.id, initialPassword: requireText(f.password) }
          : { action: person?.enabled ? 'disable' : 'enable', approvalRef }
      return write('people/' + pathId + '/actions', body, '已更新账号', id, person?.seq)
    }
    case 'setPolicy': {
      const presetEnabled = f.enabled === 'true'
      return write(
        'login-policy',
        {
          presetEnabled,
          decisionRef: await ref('basis', presetEnabled ? '开放预置入口' : '关闭预置入口', 'policy'),
        } satisfies Wire.PolicyChange,
        '已更新预置入口',
        'collection.setPolicy',
        w.policyVersion,
      )
    }
    case 'handover':
      return write(
        'products/' + productId + '/handover',
        {
          newOwnerRef: requireText(f.owner),
          handoverRef: await ref('basis', f.basis, productId),
        } satisfies Wire.Handover,
        '已移交维护责任',
        productId,
        Number(f.seq),
      )
    case 'startCapability':
      return write(
        'products/' + productId + '/capability-drafts',
        { statement: requireText(f.statement) } satisfies Wire.CapabilityInput,
        '已保存能力草稿',
        productId,
        Number(f.seq),
      )
    case 'editCapability':
      return write(
        'capability-drafts/' + pathId,
        { statement: requireText(f.statement) } satisfies Wire.CapabilityInput,
        '已更新能力草稿',
        id,
        w.proposals.find((x) => x.id === id)?.seq,
      )
    case 'confirmCapability': {
      const confirm = write(
        'capability-drafts/' + pathId + '/confirm',
        { approvalRef: await ref('name', f.name) } satisfies Wire.Approval,
        '已确认能力',
        id,
        w.proposals.find((x) => x.id === id)?.seq,
      )
      if (!f.edition) return confirm
      const add = await compose('editEdition', { id: f.edition, seq: f.editionSeq!, cap: id }, ref)
      if (!add) throw new Failure('INVALID_INPUT', '请核对纳入版本。')
      return { ...add, before: [confirm], operationId: 'editEdition', message: '已确认能力并纳入本版' }
    }
    case 'createEdition': {
      const version = requireText(f.version)
      const body: Wire.EditionInput = f.parent
        ? { kind: 'inherit', version, parentRelease: f.parent }
        : { kind: 'initial', version }
      return write('products/' + productId + '/editions', body, '已建立版本工作稿', productId, Number(f.seq))
    }
    case 'preview':
      return write(
        'editions/' + pathId + '/previews',
        { manifestRef: requireText(f.manifestRef) } satisfies Wire.PreviewInput,
        '已按当前稿生成预览',
        id,
        Number(f.seq),
      )
    case 'publish':
      return write(
        'editions/' + pathId + '/publication',
        {
          previewId: requireText(f.previewId),
          manifestRef: requireText(f.manifestRef),
          approvalRef: await ref('basis', '负责人确认发布'),
        } satisfies Wire.ReleaseInput,
        '已发布，原项目保持原绑定',
        id,
        Number(f.seq),
      )
    case 'support':
      return write(
        'releases/' + pathId + '/support',
        { accepting: f.accepting === 'true', decisionRef: await basis() } satisfies Wire.Support,
        '已更新采用范围',
        id,
        Number(f.seq),
      )
    default:
      return localAction()
  }
}
export async function sendPrepared(intent: Intent, headers: Headers): Promise<Outcome> {
  const { write, key } = intent
  if (!write) throw new Failure('INVALID_INPUT', '请先准备提交内容')
  if (write.host) {
    if (intent.op === 'revoke_result') {
      const r = await invoke(
        write.host,
        'revoke_result',
        write.body as import('@/shared/toolWire').revoke_result['input'],
      )
      if (r.eventId !== intent.f.event || r.receiptId !== intent.f.receipt || r.status !== 'withdrawn')
        throw new Failure('RESULT_UNKNOWN', '撤回结果待核对')
      return { key, message: write.message }
    }
    localCheck(intent.f.storageKey!, intent.f.kind!)
    const result = await invoke(
      write.host,
      'submit_confirmed_result',
      write.body as import('@/shared/toolWire').submit_confirmed_result['input'],
    )
    if (result.status === 'withdrawn')
      throw new Failure('REJECTED', '该事件已经撤回，不能重新提交，已保留输入。')
    if (['mismatch', 'unbound', 'late', 'load_pending', 'order_pending'].includes(result.status))
      throw new Failure(
        'VERSION_CHANGED',
        '服务已记录异常回执，未纳入成果。请载入最新记录并核实原任务和实装。',
      )
    if (result.status !== 'received' || result.eventId !== intent.f.event)
      throw new Failure('RESULT_UNKNOWN', '回传待核对')
    return { key, message: write.message }
  }
  for (const [i, step] of (write.before ?? []).entries()) {
    try {
      await sendPrepared({ ...intent, key: key + '-' + i, write: step }, headers)
    } catch (e) {
      if (e instanceof Failure && ['RESULT_UNKNOWN', 'TEMPORARY'].includes(e.code)) throw e
      if (i > 0) throw new Failure('VERSION_CHANGED', '已提交 ' + i + ' 项，请读取最新记录，核对剩余内容。')
      throw e
    }
  }
  const h = { ...headers }
  if (key) h['Idempotency-Key'] = key
  if (write.version !== undefined) h['If-Match'] = '"' + write.version + '"'
  const init = { method: 'POST', headers: h, body: JSON.stringify(write.body) }
  if (write.local) return sample<Outcome>(write.path, init)
  try {
    const result = await request<{ id?: string; seq?: number }>(write.path, init)
    if (intent.op === 'editAssetDraft' && result.id && result.seq) {
      const contentRef = (write.body as { contentRef?: string }).contentRef
      if (contentRef) return { key, message: write.message, draft: { id: result.id, seq: result.seq, contentRef } }
    }
    if (intent.op === 'registerAsset' && write.localRevision)
      return { key, message: write.message, id:result.id }
    if (intent.op === 'startIntake') {
      if (!result?.id) throw new Failure('RESULT_UNKNOWN', '请核对备忘保存结果。')
      return { key, message: write.message, id: result.id }
    }
  } catch (e) {
    if (
      intent.op === 'confirmCapability' &&
      write.before &&
      e instanceof Failure &&
      !['TEMPORARY', 'RESULT_UNKNOWN'].includes(e.code)
    )
      throw new Failure('VERSION_CHANGED', '能力已存入目录，本版尚未纳入。请载入最新记录后点击「纳入」。')
    // Scope duplicate feedback to the command. A duplicate only identifies a field for these operations.
    if (e instanceof Failure && e.code === 'DUPLICATE') {
      if (intent.op === 'addModel')
        throw new Failure(e.code, '模型名称或当前供应商的模型标识已存在。', e.traceId)
      if (intent.op === 'maintainProduct' && write.path.startsWith('editions/'))
        throw new Failure(e.code, '本稿已有同名功能或已带入这份个人稿，请核对现有清单。', e.traceId)
      if (intent.op === 'createEdition')
        throw new Failure(e.code, '目标版本已存在，请换一个版本号。', e.traceId)
      if (intent.op === 'registerProject')
        throw new Failure(
          e.code,
          intent.f.code
            ? '请核对项目编号是否重复。同名项目还需补全归属和接收单位。'
            : '项目名称已存在，请换一个名称。也可填写独立编号、归属和接收单位后继续。',
          e.traceId,
        )
    }
    if (e instanceof Failure && e.code === 'PREDECESSOR_PENDING')
      throw new Failure(e.code, '前序未齐或更正分叉，请核对原执行', e.traceId)
    if (e instanceof Failure && e.code === 'LOCATION_UNKNOWN' && intent.op === 'addLocation')
      throw new Failure(e.code, '同版正文不符或位置不可用', e.traceId)
    throw e
  }
  return { key, message: write.message }
}
export async function lookup(intent: Intent, headers: Headers) {
  const { op, write, key } = intent
  if (!write) return
  if (write.host) {
    const receipt = await invoke(write.host, 'get_result_receipt', { eventId: intent.f.event! })
    if (op === 'revoke_result') {
      if (
        receipt.eventId === intent.f.event &&
        receipt.receiptId === intent.f.receipt &&
        receipt.status === 'withdrawn'
      )
        return { key, message: write.message }
      return
    }
    if (receipt.status === 'withdrawn') throw new Failure('REJECTED', '该事件已经撤回，已保留输入。')
    if (receipt.eventId === intent.f.event && receipt.status === 'received') {
      try {
        localCheck(intent.f.storageKey!, intent.f.kind!)
        const verified = await invoke(
          write.host,
          'submit_confirmed_result',
          write.body as import('@/shared/toolWire').submit_confirmed_result['input'],
        )
        if (verified.status === 'withdrawn') throw new Failure('REJECTED', '该事件已经撤回，已保留输入。')
        if (
          verified.status === 'received' &&
          verified.receiptId === receipt.receiptId &&
          verified.eventId === receipt.eventId
        )
          return { key, message: write.message }
      } catch (e) {
        if (e instanceof Failure && e.code === 'EVENT_CONFLICT')
          throw new Failure('REJECTED', '同一事件号对应的内容不一致，已保留输入。')
        throw e
      }
    }
    return
  }
  if (write.local) {
    const result = await sample<Outcome | { state: string }>('actions/lookup', {
      method: 'POST',
      headers,
      body: JSON.stringify({ op, key, target: write.scope }),
    })
    if ('key' in result && result.key === key) return result
    return
  }
  const operationId = write.operationId ?? op
  const result = await request<Wire.CommandOutcome>('commands/lookup', {
    method: 'POST',
    headers,
    body: JSON.stringify({ operationId, scope: write.scope, key }),
  })
  if (result.state === 'committed' && result.operationId === operationId) {
    if (write.localRevision && !matchesAssetReceipt(write.body, result.result)) return
    if (op === 'editAssetDraft' && (result.operationId === 'newAssetDraft' || result.operationId === 'editAssetDraft')) {
      const contentRef = (write.body as { contentRef?: string }).contentRef
      const saved = result.result
      if (!contentRef || !saved?.id || !saved.seq) return
      return { key, message: write.message, draft: { id: saved.id, seq: saved.seq, contentRef, recovered: true } }
    }
    if (result.operationId === 'startIntake'||(result.operationId === 'registerAsset'&&write.localRevision)) {
      if (!result.result?.id) return
      return { key, message: write.message, id: result.result.id }
    }
    return { key, message: write.message }
  }
  if (result.state === 'rejected' && result.operationId === operationId)
    throw new Failure('REJECTED', '原命令已拒绝，请核对并重新提交。')
}
