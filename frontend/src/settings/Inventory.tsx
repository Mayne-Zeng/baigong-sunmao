import { useState } from 'react'
import { Link, useBlocker } from '@tanstack/react-router'
import { ChevronRight, Plus, Server, SlidersHorizontal, Trash2, PencilLine } from 'lucide-react'
import { useView } from '@/shared/HistoryView'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { State } from '@/shared/ui'
import { Act, CommandForm } from '@/work/Forms'
import { useWork } from '@/work/Session'
import type { Assistant } from '@/studio/model'
import type { Provider, Registry, ModelEntry } from './model'
import { protocol } from './modelOptions'
import { draftOf, type Draft } from './modelDraft'
import { ModelCatalog } from './ModelCatalog'
import { ModelCard } from './ModelCard'
import { ProviderEditor } from './ProviderEditor'
import { Modal } from './Modal'
import './registry.css'

type Props = { data: Registry; ai: Assistant }

export function Inventory({ data, ai }: Props) {
  const [selected, select] = useView('settings-provider-code', 'local')
  const [mode, set] = useState<'add' | 'edit' | 'remove'>()
  const [newRows, add] = useState<Draft[]>([])
  const [edited, setEdits] = useState<Record<string, Draft>>({})
  const { busy } = useWork()
  const ask = useConfirm()
  const provider = data.providers.find((p) => p.code === selected) ?? data.providers[0]
  const dirty = newRows.length > 0 || Object.keys(edited).length > 0
  const discard = () =>
    ask({
      title: '放弃未保存的模型改动？',
      detail: '离开后，本次新增和编辑中尚未保存的内容将丢失。',
      action: '放弃修改',
      cancel: '继续编辑',
    })
  useBlocker({ shouldBlockFn: async () => dirty && !(await discard()), enableBeforeUnload: dirty })
  if (!provider) return <State>暂无供应商</State>
  const models = data.models.filter((m) => m.providerId === provider.id)
  const editing = mode === 'edit' || mode === 'add'
  async function move(to: string, mode?: 'edit' | 'add' | 'remove') {
    if (busy || editing) return
    if (!mode && to === provider!.code) return
    if (dirty && !(await discard())) return
    setEdits({})
    add([])
    select(to)
    set(mode)
  }
  function card(value: Draft, m?: ModelEntry) {
    return (
      <ModelCard
        key={m?.id ?? value.uid}
        registry={data}
        ai={ai}
        model={m}
        provider={provider!}
        draft={value}
        change={(draft) =>
          m
            ? setEdits((prev) => ({ ...prev, [m.id]: draft }))
            : add((prev) => prev.map((row) => (row.uid === draft.uid ? draft : row)))
        }
        reset={() => {
          if (m)
            setEdits((prev) => {
              const next = { ...prev }
              delete next[m.id]
              return next
            })
          else add((prev) => prev.filter((row) => row.uid !== value.uid))
        }}
      />
    )
  }
  return (
    <>
      <div className="settings-heading">
        <div>
          <h2>供应商与模型</h2>
          <small>本机模拟，不连接外部服务。</small>
        </div>
        {!editing && (
          <Button onClick={() => void move(provider.code, 'add')}>
            <Plus />
            添加供应商
          </Button>
        )}
      </div>
      <div className="panel registry">
        <aside aria-label="已配置供应商">
          <div className="provider-directory">
            <div className="registry-title">
              供应商 <span>{data.providers.length}</span>
            </div>
            {mode === 'add' && (
              <div className="new-provider-tag">
                <Plus size={16} />
                新增供应商
              </div>
            )}
            {data.providers.map((p) => (
              <button
                key={p.id}
                disabled={editing}
                aria-pressed={mode !== 'add' && provider.id === p.id}
                onClick={() => void move(p.code)}
              >
                <Server size={17} />
                <span>
                  {p.name}
                  <small>
                    {p.enabled ? data.models.filter((m) => m.providerId === p.id).length + ' 个模型' : '已停用'}
                  </small>
                </span>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        </aside>
        <section key={provider.id}>
          {editing ? (
            <ProviderEditor
              data={data}
              provider={mode === 'edit' ? provider : undefined}
              close={() => set(undefined)}
              saved={(code) => {
                select(code)
                set(undefined)
              }}
            />
          ) : (
            <>
              <div className="supplier-head">
                <h3>{provider.name}</h3>
                <span className={'account-state ' + (provider.enabled ? '' : 'off')}>
                  {provider.enabled ? '已启用' : '已停用'}
                </span>
                {provider.id !== 'local' && (
                  <div className="actions ml-auto">
                    <button className="link" onClick={() => void move(provider.code, 'edit')}>
                      <PencilLine size={14} />
                      编辑供应商
                    </button>
                    <Act op="providerStatus" data={{ id: provider.id }}>
                      {provider.enabled ? '停用供应商' : '启用供应商'}
                    </Act>
                    {!models.length && (
                      <button
                        className="tool remove"
                        aria-label="移除供应商"
                        onClick={() => void move(provider.code, 'remove')}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <Connection provider={provider} />
              <ModelCatalog
                kind={provider.kind}
                count={models.length}
                disabled={!provider.enabled}
                existing={[...models, ...newRows].map((m) => m.modelKey.trim())}
                add={(item) => add((prev) => [draftOf(item), ...prev])}
              />
              {!models.length && !newRows.length && <State>还没有模型，可手动添加或从模拟目录选择。</State>}
              {newRows.map((row) => card(row))}
              {models.map((m) => card(edited[m.id] ?? draftOf(m), m))}
              <div className="registry-foot">
                <Link to="/settings/$area" params={{ area: 'policy' }} className="link">
                  <SlidersHorizontal size={16} />
                  配置主备模型
                </Link>
              </div>
            </>
          )}
        </section>
      </div>
      {mode === 'remove' && (
        <Modal
          close={() => set(undefined)}
          title="移除供应商"
          detail={'将从工作台移除「' + provider.name + '」。'}
        >
          <CommandForm
            op="removeProvider"
            label="确认移除"
            danger
            cancel={() => set(undefined)}
            onSaved={() => {
              select('local')
              set(undefined)
            }}
            data={{ id: provider.id }}
          />
        </Modal>
      )}
    </>
  )
}
function Connection({ provider: p }: { provider: Provider }) {
  return (
    <dl className="provider-spec">
      <div>
        <dt>Provider ID</dt>
        <dd>{p.code}</dd>
      </div>
      <div>
        <dt>API 协议</dt>
        <dd>{protocol}</dd>
      </div>
      <div>
        <dt>服务地址</dt>
        <dd>{p.endpoint || '本机模拟，无外部请求'}</dd>
      </div>
      <div>
        <dt>凭据环境变量名</dt>
        <dd>{p.credentialRef || '未指定'}</dd>
      </div>
    </dl>
  )
}
