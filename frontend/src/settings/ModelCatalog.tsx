import { useState } from 'react'
import { Check, Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/shared/api'
import { State } from '@/shared/ui'
import type { ProviderKind, Suggestion } from './modelOptions'

type CatalogProps = {
  kind: ProviderKind
  existing: string[]
  add: (item?: Suggestion) => void
  disabled?: boolean
  unavailable?: boolean
  count: number
}

export function ModelCatalog({ count, disabled, unavailable, ...props }: CatalogProps) {
  const [open, toggle] = useState(false)
  return (
    <>
      <div className="model-toolbar catalog-bar" data-fn>
        <h3>
          模型 <span>{count}</span>
        </h3>
        <div className="actions">
          <Button
            type="button"
            variant="subtle"
            disabled={disabled || unavailable}
            title={unavailable ? '请先填写供应商标识、名称和有效地址' : '查看模拟目录'}
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <Download />
            {open ? '收起可用模型' : '获取可用模型'}
          </Button>
          <Button type="button" disabled={disabled} variant="outline" onClick={() => props.add()}>
            <Plus />
            添加模型
          </Button>
        </div>
      </div>
      {open && !disabled && !unavailable && <Catalog key={props.kind} {...props} />}
    </>
  )
}
function Catalog({ kind, existing, add }: Omit<CatalogProps, 'count' | 'disabled'>) {
  const { data, error, refetch } = useRead<Suggestion[]>('model-catalog/' + kind)
  if (!data || error)
    return (
      <State error={error} retry={error ? () => void refetch() : undefined}>
        正在获取可用模型…
      </State>
    )
  return (
    <div className="catalog-results">
      <small>模拟目录 · 仅列出演示数据，不访问供应商地址。选择后可继续修改。</small>
      <div>
        {data.map((item) => {
          const added = existing.includes(item.modelKey)
          const Icon = added ? Check : Plus
          return (
            <button key={item.modelKey} type="button" disabled={added} onClick={() => add(item)}>
              <Icon size={14} aria-hidden />
              {item.modelKey}
            </button>
          )
        })}
      </div>
    </div>
  )
}
