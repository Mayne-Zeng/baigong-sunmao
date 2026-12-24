import { useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/ui/confirm'
import { useAction } from '@/work/Session'
import { credentialIssue, endpointIssue, type Provider, type Registry } from './model'
import { presets, protocol, providerCodeIssue, referenceFor, type ProviderKind } from './modelOptions'
import { DraftCard, Text } from './ModelFields'
import { checksForModels, draftOf, modelFields, type Draft } from './modelDraft'
import { ModelCatalog } from './ModelCatalog'

type Props = { data: Registry; provider?: Provider; close: () => void; saved: (code: string) => void }
const empty = { kind: 'custom' as ProviderKind, code: '', name: '', endpoint: '', credentialRef: '' }
const presetValues = (item: (typeof presets)[number]) => ({
  kind: item.key,
  code: item.key,
  name: item.name,
  endpoint: item.endpoint,
  credentialRef: referenceFor(item.key),
})
export function ProviderEditor({ provider, data, close, saved }: Props) {
  const action = useAction()
  const ask = useConfirm()
  const [info, set] = useState<typeof empty>(() => provider ?? empty)
  const [rows, update] = useState<Draft[]>([])
  const [dirty, mark] = useState(false)
  const custom = info.kind === 'custom'
  const discard = () =>
    ask({
      title: '放弃未保存的配置？',
      detail: '连接信息与尚未保存的模型改动将丢失。',
      action: '放弃修改',
      cancel: '继续编辑',
    })
  useBlocker({ shouldBlockFn: async () => dirty && !(await discard()), enableBeforeUnload: dirty })
  function change(values: Partial<typeof empty>) {
    mark(true)
    action.clear?.()
    set((old) => ({ ...old, ...values }))
  }
  function modify(next: Draft[]) {
    mark(true)
    action.clear?.()
    update(next)
  }
  async function switchKind(key: ProviderKind) {
    if (info.kind === key) return
    if (dirty && !(await discard())) return
    const preset = presets.find((item) => item.key === key)
    set(preset ? presetValues(preset) : empty)
    update([])
    mark(false)
    action.clear?.()
  }
  const original = provider?.id
  const checks = {
    providerCode: (code: string) =>
      providerCodeIssue(code) ??
      (data.providers.some((p) => p.id !== original && p.code === code) ? 'Provider ID 已被使用。' : undefined),
    name: (name: string) =>
      data.providers.some((p) => p.id !== original && p.name === name) ? '供应商名称已存在。' : undefined,
    endpoint: endpointIssue,
    credentialRef: credentialIssue,
    ...checksForModels(rows, data),
  }
  return (
    <Form
      key={info.kind}
      className="connection-editor"
      checks={checks}
      onEdit={action.clear}
      onSubmit={() => {
        if (action.busy) return
        const providerCode = info.code.trim()
        void action.run(
          'saveProvider',
          {
            id: original ?? '',
            providerCode,
            kind: info.kind,
            name: info.name.trim(),
            endpoint: info.endpoint.trim(),
            credentialRef: info.credentialRef.trim(),
            models: JSON.stringify(rows.map(modelFields)),
          },
          () => {
            mark(false)
            saved(providerCode)
          },
        )
      }}
    >
      <fieldset disabled={action.busy}>
        {provider ? (
          <h3>编辑供应商</h3>
        ) : (
          <>
            <div className="connection-switch" role="group" aria-label="接入方式">
              <button type="button" aria-pressed={!custom} onClick={() => void switchKind(presets[0].key)}>
                第三方模型提供商
              </button>
              <button type="button" aria-pressed={custom} onClick={() => void switchKind('custom')}>
                自定义模型 API
              </button>
            </div>
            <p>
              {custom
                ? '连接中转网关或自部署服务，使用兼容 OpenAI Chat Completions 的地址。'
                : '选择供应商预设，自动填写服务地址与凭据引用。'}
            </p>
            {!custom && (
              <div className="preset-row">
                {presets.map((p) => (
                  <button
                    type="button"
                    key={p.key}
                    onClick={() => void switchKind(p.key)}
                    aria-pressed={info.kind === p.key}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="model-grid connection-fields">
          <Text
            label="Provider ID"
            name="providerCode"
            max={48}
            readOnly={!!provider}
            value={info.code}
            change={(code) =>
              change({
                code,
                ...(info.credentialRef === referenceFor(info.code) ? { credentialRef: referenceFor(code) } : {}),
              })
            }
            example="acme-gateway"
            hint={provider ? '保存后标识固定。' : '小写字母开头，可用数字和短横线。'}
          />
          <Text
            label="供应商名称"
            name="name"
            value={info.name}
            change={(name) => change({ name })}
            max={48}
            example="显示名称"
          />
          <Select field disabled aria-label="API 协议">
            <option>{protocol}</option>
          </Select>
          <Text
            label="服务地址"
            name="endpoint"
            value={info.endpoint}
            change={(endpoint) => change({ endpoint })}
            example="https://gateway.example/v1"
          />
          <Text
            label="凭据环境变量名"
            name="credentialRef"
            value={info.credentialRef}
            optional
            example={referenceFor(info.code) || 'MODEL_API_KEY'}
            change={(credentialRef) => change({ credentialRef })}
            hint="作为 API 密钥引用，只填环境变量名。请勿粘贴真实密钥。"
          />
        </div>
        {!provider && (
          <section className="connection-models">
            <ModelCatalog
              count={rows.length}
              kind={info.kind}
              unavailable={
                !info.name.trim() || !!providerCodeIssue(info.code.trim()) || !!endpointIssue(info.endpoint.trim())
              }
              existing={rows.map((row) => row.modelKey.trim())}
              add={(item) => modify([...rows, draftOf(item)])}
            />
            {!rows.length && <p>可从模拟目录选择，也可手动添加多个模型，随供应商一起保存。</p>}
            {rows.map((row, i) => (
              <DraftCard
                key={row.uid}
                value={row}
                index={i + 1}
                expanded={!row.name}
                change={(value) => modify(rows.map((x) => (x.uid === value.uid ? value : x)))}
                remove={() => modify(rows.filter((x) => x.uid !== row.uid))}
              />
            ))}
          </section>
        )}
      </fieldset>
      {action.notice}
      <div className="editor-actions">
        <Button
          type="button"
          disabled={action.busy}
          variant="outline"
          onClick={async () => {
            if (!dirty || (await discard())) close()
          }}
        >
          取消
        </Button>
        <Button type="submit" disabled={action.busy} {...action.button}>
          保存供应商
        </Button>
      </div>
    </Form>
  )
}
