import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from 'react'
import { Feedback } from './feedback'
import { CircleAlert } from 'lucide-react'
import { checkField, type Issue, type Checks, type Control } from './validation'

type Issues = Map<string, Issue>
type Context = { issues: Issues; edit: (control?: Control) => void }
const Validation = createContext<Context | undefined>(undefined)
type Props = Omit<ComponentProps<'form'>, 'onSubmit' | 'noValidate' | 'onChange' | 'onReset' | 'ref'> & {
  onSubmit: (form: HTMLFormElement) => void
  checks?: Checks
  serverIssue?: { field: string; message: string }
  onEdit?: () => void
  onFields?: (form: HTMLFormElement, initial: boolean) => void
}

// Submit is the first validation boundary. Recheck only fields that already have an error.
export function Form({ checks, serverIssue, children, onSubmit, onEdit, onFields, ...props }: Props) {
  const [issues, setIssues] = useState<Issues>(new Map())
  const focus = useRef<Control | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Keep a server rejection separate from the synchronous recheck of edited fields.
  const [serverKey, setServerKey] = useState<string | null>()
  useLayoutEffect(() => {
    const target = serverIssue && formRef.current?.elements.namedItem(serverIssue.field)
    const field = target instanceof HTMLElement && target.hasAttribute('data-check') ? target : undefined
    setServerKey(serverIssue ? (field?.dataset.check ?? null) : undefined)
  }, [serverIssue?.field])
  useLayoutEffect(() => {
    if (!serverKey || !serverIssue) return
    const target = formRef.current?.elements.namedItem(serverIssue.field)
    if (target instanceof HTMLElement && target.dataset.check === serverKey) target.focus()
  }, [serverKey, serverIssue?.field, serverIssue?.message])
  const displayed =
    serverKey && serverIssue ? new Map(issues).set(serverKey, { message: serverIssue.message }) : issues
  useLayoutEffect(() => {
    if (formRef.current) onFields?.(formRef.current, true)
  }, [onFields])
  // A conditional field can disappear or be populated by a suggestion, without a DOM input event.
  useLayoutEffect(() => {
    if (!issues.size || !formRef.current) return
    const next: Issues = new Map()
    for (const control of formRef.current.querySelectorAll<Control>('[data-check]')) {
      const key = control.dataset.check!
      if (!issues.has(key)) continue
      const issue = checkField(control, checks)
      if (issue) next.set(key, issue)
    }
    if (
      next.size !== issues.size ||
      [...next].some(
        ([key, item]) => item.message !== issues.get(key)?.message || item.inside !== issues.get(key)?.inside,
      )
    )
      setIssues(next)
  })

  useLayoutEffect(() => {
    const field = focus.current
    if (!field) return
    focus.current = null
    for (let node = field.parentElement; node && node !== field.form; node = node.parentElement) {
      if (node instanceof HTMLDetailsElement) node.open = true
    }
    field.focus({ preventScroll: true })
    field.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [issues])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const next: Issues = new Map()
    for (const control of form.querySelectorAll<Control>('[data-check]')) {
      const issue = checkField(control, checks)
      if (!issue) continue
      next.set(control.dataset.check!, issue)
      if (!control.matches(':disabled')) focus.current ??= control
    }
    setIssues(next)
    if (next.size) {
      if (!serverIssue) onEdit?.()
      return
    }
    onSubmit(form)
  }
  function edit(control?: Control) {
    if (formRef.current) onFields?.(formRef.current, false)
    if (!serverIssue || control?.name === serverIssue.field) onEdit?.()
    const key = control?.dataset.check
    if (!key || !issues.has(key)) return
    const issue = checkField(control, checks)
    setIssues((prev) => {
      const next = new Map(prev)
      if (issue) next.set(key, issue)
      else next.delete(key)
      return next
    })
  }
  return (
    <Validation.Provider value={{ issues: displayed, edit }}>
      <form
        {...props}
        ref={formRef}
        noValidate
        onSubmit={submit}
        onReset={() => {
          setIssues(new Map())
          onEdit?.()
        }}
        onChange={(event) => {
          const source = event.target
          edit(
            source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement ? source : undefined,
          )
        }}
      >
        {children}
        {serverIssue && serverKey === null && <Feedback>{serverIssue.message}</Feedback>}
        {issues.size > 0 && (
          <span role="alert" className="validation-summary">
            {issues.size > 1 ? '有 ' + issues.size + ' 项需要修正。' : ''}
            {issues.values().next().value?.message}
          </span>
        )}
      </form>
    </Validation.Provider>
  )
}
export function useFieldIssue() {
  const key = useId()
  const context = useContext(Validation)
  const issue = context?.issues.get(key)
  const hintId = key + '-hint'
  return {
    issue,
    check: {
      'data-check': key,
      'data-missing': issue?.inside || undefined,
      'aria-invalid': issue ? true : undefined,
      'aria-describedby': issue ? hintId : undefined,
    },
    edit: context?.edit,
    hint: issue ? <FieldHint issue={issue} id={hintId} /> : null,
  }
}
export function FieldHint({ issue, id }: { issue: Issue; id: string }) {
  return (
    <span className={issue.inside ? 'field-hint visually-hidden' : 'field-hint'} id={id}>
      {!issue.inside && <CircleAlert size={14} aria-hidden />}
      {issue.message}
    </span>
  )
}
export function FormInput(props: ComponentProps<'input'>) {
  const { check, issue, hint } = useFieldIssue()
  return (
    <>
      <input
        {...props}
        {...check}
        aria-describedby={check['aria-describedby'] ?? props['aria-describedby']}
        placeholder={issue?.inside ? issue.message : props.placeholder}
      />
      {hint}
    </>
  )
}
export function FormArea(props: ComponentProps<'textarea'>) {
  const { check, issue, hint } = useFieldIssue()
  return (
    <>
      <textarea
        {...props}
        {...check}
        aria-describedby={check['aria-describedby'] ?? props['aria-describedby']}
        placeholder={issue?.inside ? issue.message : props.placeholder}
      />
      {hint}
    </>
  )
}
