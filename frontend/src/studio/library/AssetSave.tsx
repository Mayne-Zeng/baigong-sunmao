import { useId, type ComponentProps, type ReactNode } from 'react'
import { Check, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TaskDialog } from '@/components/ui/workspace'
import { Field } from '@/components/ui/field'
import { Form, FormInput } from '@/components/ui/form'
import { VersionSuggestion } from './Versions'

type Action = Pick<
  ComponentProps<typeof Button>,
  'onClick' | 'disabled' | 'loading' | 'failed' | 'aria-describedby'
>

/** Whole-asset actions always terminate the sticky object header. */
export function AssetSaveActions({
  draft,
  version,
  hint,
}: {
  draft: Action
  version: Action
  hint?: string
}) {
  return (
    <>
      <Button type="button" variant="outline" data-fn-tip={hint} {...draft}>
        <Save /> 保存草稿
      </Button>
      <Button type="button" data-fn-tip={hint || '核对改动并保存完整版本'} {...version}>
        保存新版本
      </Button>
    </>
  )
}

type ReviewProps = Omit<ComponentProps<typeof VersionSuggestion>, 'disabled' | 'explain'> & {
  description: string
  children: ReactNode
  reason: string
  onReason: (reason: string) => void
  onClose: () => void
  onConfirm: () => void
  changed: boolean
  disabled?: boolean
  verified?: boolean
  loading: boolean
  pending?: boolean
  notice?: ReactNode
  blocked?: ReactNode
  // The isolated demonstration service assigns its own historical revision labels.
  demoRevision?: string
}

export function VersionReview({
  description,
  children,
  reason,
  onReason,
  onClose,
  onConfirm,
  current,
  suggested,
  override,
  change,
  changed,
  disabled,
  verified = true,
  loading,
  pending,
  notice,
  blocked,
  demoRevision,
}: ReviewProps) {
  const id = useId()
  const busy = loading || !!pending
  const canSave = !blocked && !disabled && !busy && verified && changed
  return (
    <TaskDialog
      wide
      title="核对新版本"
      description={description}
      onClose={onClose}
      blocked={blocked}
      busy={busy}
      actions={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            返回编辑
          </Button>
          <Button
            form={id}
            type="submit"
            disabled={!canSave}
            loading={loading}
            data-fn-tip={
              !verified ? '请先核对当前正式版本' : !changed ? '没有改动，无需另存版本' : '保存为完整版本'
            }
          >
            <Check /> 确认保存新版本
          </Button>
        </>
      }
    >
      <div className="library lib-stack">
        {demoRevision ? (
          <div className="version-suggestion inline-actions">
            <span className="version-result">
              新版本 <strong>{demoRevision}</strong>
            </span>
          </div>
        ) : (
          <VersionSuggestion
            current={current}
            suggested={suggested}
            override={override}
            change={change}
            disabled={busy}
          />
        )}
        <section className="review-changes">
          <h3>{current ? '相对 ' + current + ' 的变化' : '首版内容'}</h3>
          {children}
        </section>
        {changed && (
          <Form
            id={id}
            onSubmit={() => {
              if (canSave) onConfirm()
            }}
          >
            <Field caption="变更说明" optional>
              {(field) => (
                <FormInput
                  id={field}
                  name="reason"
                  data-initial-focus
                  aria-label="变更说明"
                  disabled={busy}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => onReason(e.target.value)}
                  placeholder={'留空自动记录「' + (suggested?.message ?? '首次发布') + '」'}
                />
              )}
            </Field>
          </Form>
        )}
        {notice}
      </div>
    </TaskDialog>
  )
}
