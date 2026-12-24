import type { Registry } from '@/settings/model'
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
  if (op === 'addModel') {
    if (!f.name || !f.provider || !f.modelKey)
      throw new Failure('INVALID_INPUT', '请选择供应商，填写模型名称和模型标识。')
    return write(
      'models',
      {
        name: f.name,
        protocol: 'chat-completions',
        connectionRef: await ref(
          'connection',
          JSON.stringify({
            providerId: f.provider,
            modelKey: f.modelKey,
            contextWindow: f.contextWindow,
            maxOutput: f.maxOutput,
            tools: f.tools,
            images: f.images,
            reasoning: f.reasoning,
          }),
          'workbench',
        ),
        policyRef: await ref('model-policy', 'local', 'workbench'),
      } satisfies W.ModelConfig,
      '已添加模型',
      'collection.addModel',
    )
  }
  if (op === 'saveAgent') {
    const primary = f.primary ?? ''
    if (f.backup && (f.backup === primary || f.backup === f.override))
      throw new Failure('INVALID_INPUT', '备用模型不能与默认或指定的主模型相同。')
    if (primary && primary === f.previousBackup && primary !== f.previousPrimary)
      throw new Failure('INVALID_INPUT', '要把当前备用模型改为默认，请先移除备用并保存。')
    const reference = (kind: string, text: string) => ref(kind, text, 'workbench')
    const { models, providers } = await sample<Registry>('registry')
    const selected = (name: string) => {
      const model = models.find((entry) => entry.name === name && entry.enabled)
      if (!model || !providers.some((p) => p.id === model.providerId && p.enabled))
        throw new Failure('INVALID_INPUT', '模型或供应商已停用，请重新选择。')
      return model.id
    }
    const config = {
      profileRev: '1',
      toolPolicyRef: await reference('tools', 'product-read'),
      instructionsRef: await reference(
        'instructions',
        JSON.stringify({ denied: f.denied ?? '', disable: !primary }),
      ),
      backupModelRef: f.backup ? selected(f.backup) : undefined,
    }
    const body: W.AgentConfig = f.override
      ? { ...config, selection: 'explicit', mainModelRef: selected(f.override) }
      : { ...config, selection: 'inherit' }
    const before = []
    if (primary && primary !== f.previousPrimary) {
      const mainModelRef = selected(primary)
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
