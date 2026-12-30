import { fieldIssue, type FieldIssue, transportFailure } from '@/shared/problems'
import { ConfirmProvider } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { X } from 'lucide-react'
import { useId, useCallback } from 'react'
import { type Intent, prepare, lookup, sendPrepared } from './commands'
import { Login } from './login/Login'
import { assemble } from './login/Joinery'
import { sensitive } from './types'
import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { State } from '@/shared/ui'
import { request, sample, readSession, useRead, Failure } from '@/shared/api'
import type { Fields, Outcome, Person, Session, Work } from './types'

type Command = (op: string, f?: Fields, complete?: Intent['complete'], origin?: string, beforeSend?: Intent['beforeSend']) => Promise<boolean>
type Context = {
  s: Session
  a: Person
  w: Work
  run: Command
  sign: (action: string, f?: Fields, onFailure?: (failure: Failure) => void) => void
  busy: boolean
  suspended: boolean
  active?: {
    id: string
    saving: boolean
    pending: boolean
    notice: ReactNode
    serverIssue?: FieldIssue
    clear: (reason?: 'discard') => void
  }
  detach: (id: string) => void
}
const Current = createContext<Context | null>(null)
export function useWork() {
  return useContext(Current)!
}
// A modal's command belongs to the dialog, even if session verification suspends its portal.
const ActionOwner = createContext<string | undefined>(undefined)
function useActionId() {
  const id = useId()
  const { detach } = useWork()
  useEffect(() => () => detach(id), [detach, id])
  return id
}
export function DialogActionScope({ children }: { children: ReactNode }) {
  const id = useActionId()
  return <ActionOwner.Provider value={id}>{children}</ActionOwner.Provider>
}
export function useAction() {
  const { busy, run, active, detach } = useWork()
  const ownId = useActionId()
  const id = useContext(ActionOwner) ?? ownId
  const local = active?.id === id ? active : undefined
  return {
    busy,
    pending: !!local?.pending,
    notice: local?.notice,
    serverIssue: local?.serverIssue,
    clear: local?.clear,
    detach: () => detach(id),
    button: {
      loading: !!local?.saving,
      failed: !!local?.notice,
      'aria-describedby': local?.notice ? id + '-action' : undefined,
    },
    run: (op: string, f?: Fields, complete?: Intent['complete'], beforeSend?: Intent['beforeSend']) => run(op, f, complete, id, beforeSend),
  }
}
export function fields(form: HTMLFormElement) {
  return Object.fromEntries(
    [...new FormData(form)].map(([k, v]) => [
      k,
      ['body', 'password', 'newPassword'].includes(k) ? String(v) : String(v).trim(),
    ]),
  )
}
export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const auth = useRead<Session>('session')
  const s = auth.data
  const [error, setError] = useState<Failure>()
  const [busy, setBusy] = useState(false)
  const identity = useRef<BroadcastChannel | null>(null)
  const signingOut = useRef(false)
  // A read started before logout may report an expired session after the POST succeeds.
  // All paths in this tab must agree where the next account starts.
  const reopen = useCallback(() => {
    if (signingOut.current) location.replace('/work')
    else location.reload()
  }, [])
  useEffect(() => {
    const bc = new BroadcastChannel('sunmao-identity')
    identity.current = bc
    const refresh = () => {
      document.getElementById('root')?.setAttribute('hidden', '')
      void client.cancelQueries()
      client.clear()
      reopen()
    }
    // Only an originating auth failure broadcasts. A receiving tab never echoes it.
    const expired = () => {
      bc.postMessage('changed')
      refresh()
    }
    bc.onmessage = refresh
    window.addEventListener('session-ended', expired)
    return () => {
      identity.current = null
      bc.close()
      window.removeEventListener('session-ended', expired)
    }
  }, [client, reopen])
  if (!s || auth.error)
    return <State error={auth.error} retry={auth.error ? () => void auth.refetch() : undefined} />
  async function sign(action: string, f: Fields = {}, onFailure?: (failure: Failure) => void) {
    if (!s || busy) return
    signingOut.current = action === 'logout' && !!s.actor
    setBusy(true)
    setError(undefined)
    try {
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
        body: action === 'logout' ? undefined : JSON.stringify(f),
      }
      if (action === 'reset') await sample('reset', init)
      else await request('session/' + action, init)
      // Notify peers as soon as the identity write returns, before any secondary read.
      identity.current?.postMessage('changed')
      if (action === 'logout' || action === 'reset') {
        client.clear()
        reopen()
        return
      }
      const next = await readSession()
      if (action === 'login' && next.actor) await assemble()
      // Keep explicit links. Ordinary sign-in and first-time setup share a single landing page.
      if (next.actor && location.pathname === '/' && !location.search && !location.hash) {
        client.clear()
        location.replace('/work')
        return
      }
      client.clear()
      location.reload()
    } catch (e) {
      if (
        s.identity &&
        e instanceof Failure &&
        (['TEMPORARY', 'RESULT_UNKNOWN', 'ENTRY_CLOSED', 'CREDENTIAL_CHANGED'].includes(e.code) ||
          (action === 'password' && ['HOLD_REQUIRED', 'AUDIT_UNAVAILABLE'].includes(e.code)))
      ) {
        // Never replay a password or login after a response was lost.
        client.clear()
        reopen()
        return
      }
      signingOut.current = false
      const report = onFailure ?? setError
      report(e instanceof Failure ? e : transportFailure(true))
      setBusy(false)
    }
  }
  if (!s.actor)
    return (
      <Login
        clearError={() => setError(undefined)}
        identity={s.identity}
        preset={s.identity && s.presetEnabled}
        changeOnly={s.state === 'change_only'}
        error={error}
        busy={busy}
        sign={sign}
      />
    )
  return (
    <Workspace s={s} a={s.actor} sign={sign} busy={busy} reopen={reopen}>
      {children}
      {error && (
        <Feedback
          className="notice"
          actions={
            <button
              type="button"
              className="feedback-close"
              aria-label="关闭提示"
              onClick={() => setError(undefined)}
            >
              <X size={15} />
            </button>
          }
        >
          {error.message}
        </Feedback>
      )}
    </Workspace>
  )
}
function Workspace({
  s,
  a,
  sign,
  busy,
  reopen,
  children,
}: Omit<Context, 'run' | 'w' | 'suspended' | 'active' | 'detach'> & { children: ReactNode; reopen: () => void }) {
  const client = useQueryClient()
  const work = useRead<Work>('work')
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [message, show] = useState('')
  const [error, fail] = useState('')
  const [serverIssue, locate] = useState<FieldIssue>()
  const [recovery, mark] = useState<'version' | 'unknown'>()

  // undefined is a workspace action. A closed local action only surfaces unresolved results.
  const [origin, track] = useState<string | null>()
  const detach = useCallback((id: string) => track((owner) => (owner === id ? null : owner)), [])
  const pending = useRef<Intent | null>(null)
  const [receiptOnly, retainReceipt] = useState<Intent>()
  const [checkingReceipt, checkReceipt] = useState(false)
  const [receiptHint, reportReceipt] = useState('')
  // A lost self-exit or handover can only be reconciled. Discard the payload and all form callbacks.
  function releaseIntent(intent: Intent) {
    if (intent !== pending.current) return
    pending.current = null
    if (intent.write && ['handover', 'leaveProduct'].includes(intent.op)) {
      const { scope, message } = intent.write
      reportReceipt('')
      retainReceipt({ op: intent.op, key: intent.key, seq: 0, f: {}, write: { path: '', scope, message, body: {} } })
    }
    locate(undefined)
    fail('')
    mark(undefined)
  }
  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => show(''), 5000)
    return () => window.clearTimeout(timeout)
  }, [message])
  const w = work.data
  const access = useRef(a.accessStamp)
  const [suspended, hide] = useState(!navigator.onLine)
  useEffect(() => {
    let live = true,
      epoch = 0
    let paused = !navigator.onLine
    const offline = () => {
      paused = true
      epoch++
      hide(true)
      void client.cancelQueries({ queryKey: ['workspace'] })
    }
    async function verify() {
      const check = ++epoch
      try {
        const latest = await readSession()
        if (!live || check !== epoch) return
        if (
          latest.csrfToken !== s.csrfToken ||
          latest.actor?.writer !== a.writer ||
          (s.identity &&
            (latest.actor?.id !== a.id ||
              latest.actor?.seq !== a.seq ||
              latest.actor?.admin !== a.admin ||
              latest.actor?.roleHeld !== a.roleHeld ||
              latest.actor?.businessRoles?.join() !== a.businessRoles?.join()))
        ) {
          hide(true)
          client.clear()
          reopen()
          return
        }
        if (s.identity) {
          const previous = access.current ?? {}
          const next = latest.actor?.accessStamp
          if (!next) return offline()
          const changed = new Set([...Object.keys(previous), ...Object.keys(next)].filter((id) => previous[id] !== next[id]))
          if (changed.size) {
            hide(true)
            const intent = pending.current
            const id = intent?.f.productId
            if (intent && id && changed.has(id) && intent.op !== 'createProduct') {
              const allowed = next[id] === 'owner' ||
                (next[id] === 'editor' && ['editProduct', 'createEdition', 'maintainProduct'].includes(intent.op))
              if (!allowed) releaseIntent(intent)
            }
            const scoped = {
              queryKey: ['workspace'],
              predicate: (q: { queryKey: readonly unknown[]; state: { data: unknown } }) => {
                const path = String(q.queryKey[1])
                if (/^(directory|assets|external-assets)(\/|$)/.test(path)) return true
                if (path === 'navigation' || path === 'products' || path.startsWith('intakes/')) return true
                if (path.startsWith('products/')) return changed.has(path.split('/')[1]!)
                if (path.startsWith('packages/')) {
                  const data = q.state.data as { edition?: { productId: string } } | undefined
                  return !data?.edition || changed.has(data.edition.productId)
                }
                return false
              },
            }
            await client.cancelQueries(scoped)
            await client.resetQueries(scoped)
            if (!live || check !== epoch) return
            access.current = next
          }
        }
        if (paused) {
          await client.refetchQueries({
            queryKey: ['workspace'],
            type: 'active',
            predicate: (q) =>
              q.queryKey[1] !== 'session' &&
              (q.state.data === undefined ||
                q.queryKey[1] !== 'work' ||
                (!!s.identity && q.state.isInvalidated)),
          })
          if (!live || check !== epoch) return
          paused = false
        }
        hide(false)
      } catch {
        if (live && check === epoch) offline()
      }
    }
    function visibility() {
      if (document.visibilityState === 'hidden') offline()
      else void verify()
    }
    const changes = new BroadcastChannel('sunmao-scope')
    changes.onmessage = () => {
      if (!live || document.hidden) return
      void client.invalidateQueries({
        queryKey: ['workspace'],
        predicate: (q) =>
          /^(directory|navigation|intakes|products|projects|instances|assistant|packages|imports|operations|issues|agents|models|memories)(\/|$)/.test(
            String(q.queryKey[1]),
          ),
      })
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', verify)
    document.addEventListener('visibilitychange', visibility)
    const stream = s.identity ? new EventSource('/api/v1/session/events') : undefined
    if (stream)
      stream.onerror = () => {
        if (live) {
          offline()
          void verify()
        }
      }
    // A reconnect may refresh the session query and replace this listener mid-verification.
    // Complete that check immediately instead of leaving the workspace hidden until the timer.
    if (s.identity && navigator.onLine && !document.hidden) void verify()
    const timer = setInterval(() => {
      if (!document.hidden) void verify()
    }, 15000)
    return () => {
      live = false
      stream?.close()
      changes.close()
      clearInterval(timer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', verify)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [s, a, client, reopen])
  if (!w || work.error)
    return <State error={work.error} retry={work.error ? () => void work.refetch() : undefined} />
  async function refresh() {
    await client.invalidateQueries({ queryKey: ['workspace'] })
  }
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken }
  async function committed(result: Outcome, prefix = '') {
    const intent = pending.current
    if (intent?.op === 'startIntake'||intent?.op==='registerAsset') intent.complete?.(result.id)
    else if (intent?.op === 'editAssetDraft') intent.complete?.(undefined, result.draft)
    else if (intent?.op !== 'createEdition') intent?.complete?.()
    pending.current = null
    locate(undefined)
    fail('')
    show(prefix + result.message)
    await refresh()
    // Both direct success and a recovered receipt must reopen the same draft.
    // Refresh first so the lookup does not race workspace invalidation.
    if (intent?.op === 'createEdition') intent.complete?.()
    return true
  }
  async function reconcile() {
    const intent = pending.current
    if (!intent) return false
    try {
      if (intent.staging) {
        const { operationId, key } = intent.staging
        const state = await request<{ state: string }>('commands/lookup', {
          method: 'POST', headers, body: JSON.stringify({ operationId, key, scope: 'collection.' + operationId }),
        })
        if (pending.current === intent)
          fail((state.state === 'committed' ? '已核实预置步骤。' : '暂未查到预置回执。') +
            '原件尚未提交，可按原键继续。')
        return false
      }
      const result = await lookup(intent, headers)
      if (pending.current !== intent) return false
      if (result) return committed(result, '已查到原回执 · ')
    } catch (e) {
      if (pending.current !== intent) return false
      if (w?.identity && intent.f.productId && e instanceof Failure && ['NOT_FOUND', 'HOLD_REQUIRED'].includes(e.code)) {
        releaseIntent(intent)
        await refresh()
        return false
      }
      if (e instanceof Failure && e.code === 'REJECTED') {
        pending.current = null
        fail(e.message)
        return false
      }
    }
    fail('结果待核。恢复连接后查询原回执，或使用同一命令补投。')
    return false
  }
  function stateOnly(op: string) {
    return (
      sensitive(op) || (!!w?.identity && ['editAccount', 'deleteAccount', 'workspaceConfig'].includes(op))
    )
  }
  async function send(intent: Intent) {
    const { op } = intent
    const noReplay = stateOnly(op)
    if (!noReplay) pending.current = intent
    setSaving(true)
    locate(undefined)
    fail('')
    show('')
    mark(undefined)
    try {
      if (!w) return false
      intent.write ??= await prepare(intent, a, w, headers)
      if (!noReplay && pending.current !== intent) return false
      // Preparation can await a remote read. Check consent at dispatch, then keep
      // the sent command available for lookup and explicit same-key recovery.
      if (intent.beforeSend && !intent.beforeSend()) {
        pending.current = null
        fail('连接或权限有变化，未提交新版本。请返回编辑重新核对。')
        return false
      }
      delete intent.beforeSend
      const result = await sendPrepared(intent, headers)
      if (!noReplay && pending.current !== intent) return false
      if (
        [
          'endMcp',
          'configure',
          'connect',
          'pause',
          'recordLoad',
          'bindScope',
          'saveAgent',
          'withdrawImport',
          'withdraw',
          'revoke_result',
          'forget',
          'remember',
          'editMemory',
          'resolveIssue',
          'maintainProduct',
          'handover',
          'setMember',
          'leaveProduct',
        ].includes(op)
      ) {
        const changes = new BroadcastChannel('sunmao-scope')
        changes.postMessage('refresh')
        changes.close()
      }
      if (noReplay) intent.complete?.()
      return await committed(result)
    } catch (e) {
      if (!noReplay && pending.current !== intent) return false
      if ((intent.write || intent.staging) && e instanceof Failure && (e.action === 'lookup' || e.code === 'TEMPORARY' || (w?.identity && e.code === 'UNRECOGNIZED_RESPONSE'))) {
        if (!noReplay) return await reconcile()
        mark('unknown')
        fail('操作结果待核，请重新读取账号状态。')
        await refresh()
        return false
      }
      pending.current = null
      if (w?.identity && e instanceof Failure && (e.action === 'block' || e.code === 'NOT_FOUND')) await refresh()
      mark(e instanceof Failure && e.code === 'VERSION_CHANGED' ? 'version' : undefined)
      if (e instanceof Failure) locate(fieldIssue(op, e))
      fail(e instanceof Error ? e.message : '操作未完成，请核对当前状态。')
      return false
    } finally {
      setSaving(false)
    }
  }
  const run: Command = async (op, f = {}, complete, owner, beforeSend) => {
    if (suspended || busy || saving || reloading || pending.current) return false
    track(owner)
    return send({ op, f, complete, beforeSend, key: stateOnly(op) ? '' : crypto.randomUUID(), seq: w.seq })
  }
  function dismiss() {
    locate(undefined)
    fail('')
    show('')
    mark(undefined)
  }
  function recover(action: 'retry' | 'lookup') {
    const intent = pending.current
    if (!intent || saving) return
    // Once the original form is gone, the workspace owns this explicit recovery attempt.
    if (origin === null) track(undefined)
    if (action === 'retry') void send(intent)
    else {
      setSaving(true)
      void reconcile().finally(() => setSaving(false))
    }
  }
  const requiresAction = !!pending.current || !!recovery
  const notice = !suspended && !serverIssue && !!error && (
    <Feedback
      id={origin ? origin + '-action' : undefined}
      tone={requiresAction ? 'warning' : 'error'}
      className={origin ? 'action-feedback' : 'notice'}
      actions={
        <>
          {recovery === 'version' && (
            <button
              type="button"
              disabled={reloading}
              aria-busy={reloading}
              onClick={async () => {
                setReloading(true)
                try {
                  await refresh()
                  dismiss()
                } finally {
                  setReloading(false)
                }
              }}
            >
              {reloading ? '正在载入更新…' : '载入更新并保留输入'}
            </button>
          )}
          {pending.current ? (
            <>
              <button type="button" disabled={saving} onClick={() => recover('lookup')}>
                核对原回执
              </button>
              <button type="button" disabled={saving} onClick={() => recover('retry')}>
                原键补投
              </button>
            </>
          ) : (
            <button type="button" aria-label="关闭提示" className="feedback-close" onClick={dismiss}>
              <X size={15} />
            </button>
          )}
        </>
      }
    >
      {error}
    </Feedback>
  )
  const active = origin
    ? {
        id: origin,
        saving,
        pending: saving || !!pending.current,
        notice,
        serverIssue,
        clear: (reason?: 'discard') => {
          if (pending.current || saving) return
          if (error && (!recovery || (reason === 'discard' && recovery === 'version'))) dismiss()
        },
      }
    : undefined
  return (
    <Current.Provider
      value={{
        s,
        a,
        w,
        sign,
        suspended,
        busy: suspended || busy || saving || reloading || !!pending.current,
        run,
        active,
        detach,
      }}
    >
      {suspended && (
        <Feedback tone="warning" className="offline-feedback">
          连接或权限待核，恢复后重新读取。
        </Feedback>
      )}
      <ConfirmProvider disabled={suspended}>
        <div hidden={suspended}>{children}</div>
      </ConfirmProvider>
      {(origin === undefined || (origin === null && requiresAction)) && notice}
      {!suspended && receiptOnly && (
        <Feedback className="notice" tone="warning" actions={
          <>
            <button type="button" disabled={saving || checkingReceipt} aria-busy={checkingReceipt} onClick={async () => {
              checkReceipt(true)
              reportReceipt('')
              try {
                const result = await lookup(receiptOnly, headers)
                if (result) {
                  retainReceipt(undefined)
                  show('已查到原回执 · ' + result.message)
                } else reportReceipt('暂未查到原回执，请稍后再次核对。')
              } catch {
                reportReceipt('查询失败，已保留原命令键，请恢复连接后重试。')
              } finally {
                checkReceipt(false)
              }
            }}>{checkingReceipt ? '正在核对…' : '核对原回执'}</button>
            <button type="button" disabled={checkingReceipt} onClick={() => retainReceipt(undefined)}>关闭</button>
          </>
        }>{receiptHint || '权限已改变，仅可核对本人交接或退出结果。'}</Feedback>
      )}
      {!suspended && message && !error && (
        <Feedback
          className="notice"
          tone="success"
          actions={
            <button type="button" aria-label="关闭提示" className="feedback-close" onClick={dismiss}>
              <X size={15} />
            </button>
          }
        >
          {message}
        </Feedback>
      )}
    </Current.Provider>
  )
}
