import { useState } from 'react'
import { VersionField } from '@/work/Forms'
import '@/components/ui/workspace.css'
import { Select } from '@/components/ui/select'
import { nextVersion, type Level } from '@/shared/version'
import type { Product } from './model'

export function NextVersion({
  product,
  current,
  busy,
  onEdit,
}: {
  product: Product
  current: string
  busy: boolean
  onEdit?: () => void
}) {
  const [level, choose] = useState<Level>('feature')
  const [manual, change] = useState<string>()
  const used = [...product.drafts, ...product.releases].map((item) => item.label)
  const suggestion = nextVersion(current, level, used)
  return (
    <div className="form-grid next-version">
      <Select
        field
        aria-label="变更范围"
        value={level}
        disabled={busy}
        onValueChange={(v) => {
          choose(v as Level)
          change(undefined)
          onEdit?.()
        }}
      >
        <option value="patch">修正现有内容</option>
        <option value="feature">新增功能</option>
        <option value="major">主版本升级</option>
      </Select>
      <VersionField value={manual ?? suggestion} change={change} disabled={busy} />
      {!suggestion && (
        <small className="form-field-wide">下一版超过长度限制，请调整变更范围或填写可用版号。</small>
      )}
    </div>
  )
}
