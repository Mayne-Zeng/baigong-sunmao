import type * as W from '@/shared/wire'
import type { Fields } from '@/work/types'
import { request, sample, Failure } from '@/shared/api'

export async function prepareChat(
  op: string,
  f: Fields,
  headers: Fields,
  ref: (kind: string, text: string, subject: string) => Promise<string>,
) {
  const write = (
    path: string,
    body: unknown,
    message: string,
    scope: string,
    version?: number,
    operationId = op,
  ) => ({ path, body, message, scope, version, operationId })
  const start = <T>(path: string, body: unknown) =>
    request<T>(path, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify(body),
    })
  if (op === 'ask' || op === 'followUp') {
    if (!f.question || f.permission !== 'on') throw new Failure('MODEL_DENIED', '未允许使用模型，请改用人工核对')
    let id = f.id,
      seq = Number(f.change)
    if (!id) {
      const initial = await start<W.ChatSnapshot>('conversations', {
        kind: 'product',
        productId: f.productId!,
      } satisfies W.ChatStart)
      id = initial.conversationId
      seq = initial.seq
      if (f.fail || f.manual)
        await sample('simulation', {
          method: 'POST',
          headers,
          body: JSON.stringify({ id, fail: f.fail, manual: f.manual }),
        })
    }
    return write(
      'conversations/' + id + '/messages',
      { question: f.question, sourceRefs: [] } satisfies W.ChatMessage,
      '已受理，可离开后续查',
      id,
      seq,
      'ask',
    )
  }
  if (op === 'rerun' || op === 'stop') {
    const id = f.requestId!
    return op === 'stop'
      ? write(
          'requests/' + id + '/stop',
          { runId: f.runId, reason: '本人请求停止' } satisfies W.Stop,
          '已提交停止请求',
          id,
        )
      : write(
          'requests/' + id + '/rerun',
          { confirmed: true } satisfies W.Flag,
          '已重新受理',
          id,
          Number(f.version),
        )
  }
  if (op === 'saveAgent') {
    const primary = f.primary ?? ''
    if ((!primary && f.disable !== 'on') || (f.backup && (f.backup === primary || f.backup === f.override)))
      throw new Failure('INVALID_INPUT', '请填写主模型，备用模型需与使用中的主模型不同。')
    const reference = (kind: string, text: string) => ref(kind, text, 'workbench')
    const add = async (name: string) =>
      (
        await start<W.ConfigRef>('models', {
          name,
          protocol: 'chat-completions',
          connectionRef: await reference('connection', name),
          policyRef: await reference('model-policy', 'local'),
        } satisfies W.ModelConfig)
      ).id
    const config = {
      profileRev: '1',
      toolPolicyRef: await reference('tools', 'product-read'),
      instructionsRef: await reference(
        'instructions',
        JSON.stringify({ denied: f.denied ?? '', disable: f.disable === 'on' }),
      ),
      backupModelRef: f.backup ? await add(f.backup) : undefined,
    }
    const body: W.AgentConfig = f.override
      ? { ...config, selection: 'explicit', mainModelRef: await add(f.override) }
      : { ...config, selection: 'inherit' }
    const before = []
    if (f.disable !== 'on' && primary !== f.previousPrimary) {
      const mainModelRef = await add(primary)
      before.push(
        write(
          'models/default',
          {
            mainModelRef,
            decisionRef: await reference('default-model', mainModelRef),
          } satisfies W.DefaultSelection,
          '已更新默认模型',
          'collection.setDefaultModel',
          Number(f.defaultSeq),
          'setDefaultModel',
        ),
      )
    }
    if (
      before[0] &&
      f.previousOverride === f.override &&
      f.previousBackup === f.backup &&
      f.previousDenied === f.denied
    )
      return before[0]
    const configSeq = Number(f.configSeq) + (before.length && !f.previousOverride ? 1 : 0)
    return {
      ...write('agents/workbench', body, '已更新配置，新任务按当前设置执行', 'workbench', configSeq),
      before,
    }
  }
}
