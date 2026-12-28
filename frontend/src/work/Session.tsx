import { fieldIssue, type FieldIssue, transportFailure } from '@/shared/problems'
import { ConfirmProvider } from '@/components/ui/confirm'
import { Feedback } from '@/components/ui/feedback'
import { X } from 'lucide-react'
import { useId, useCallback } from 'react'
import { type Intent, prepare, lookup, sendPrepared } from './commands'
import { currentVersion, type Navigation } from '@/shared/navigation'
import { Login } from './login/Login'
import { assemble } from './login/Joinery'
import { sensitive } from './types'
import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { State } from '@/shared/ui'
import { request, sample, readSession, useRead, Failure } from '@/shared/api'
import type { Fields, Outcome, Person, Session, Work } from './types'

type Command = (op: string, f?: Fields, complete?: () => void, origin?: string) => Promise<boolean>
type Context = {
  s: Session
  a: Person
  w: Work
  run: Command
  sign: (action: string, f?: Fields, onFailure?: (failure: Failure) => void) => void
  busy: boolean
  suspended: boolean
  active?: { id: string; saving: boolean; notice: ReactNode; serverIssue?: FieldIssue; clear: () => void }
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
    notice: local?.notice,
    serverIssue: local?.serverIssue,
    clear: local?.clear,
    detach: () => detach(id),
    button: {
      loading: !!local?.saving,
      failed: !!local?.notice,
      'aria-describedby': local?.notice ? id + '-action' : undefined,
    },
    run: (op: string, f?: Fields, complete?: () => void) => run(op, f, complete, id),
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
  useEffect(() => {
    const bc = new BroadcastChannel('sunmao-identity')
    identity.current = bc
    const refresh = () => {
      document.getElementById('root')?.setAttribute('hidden', '')
      void client.cancelQueries()
      client.clear()
      location.reload()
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
  }, [client])
  if (!s || auth.error)
    return <State error={auth.error} retry={auth.error ? () => void auth.refetch() : undefined} />
  async function sign(action: string, f: Fields = {}, onFailure?: (failure: Failure) => void) {
    if (!s || busy) return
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
        location.reload()
        return
      }
      const next = await readSession()
      if (action === 'login' && next.actor) {
        await assemble()
        if (
          next.actor.admin &&
          !next.actor.writer &&
          location.pathname === '/' &&
          !location.search &&
          !location.hash
        ) {
          client.clear()
          location.replace('/accounts')
          return
        }
      }
      if (
        action === 'login' &&
        next.actor?.writer &&
        location.pathname === '/' &&
        !location.search &&
        !location.hash
      ) {
        const nav = await sample<Navigation>('navigation').catch(() => undefined)
        const product = nav?.products.find((p) => currentVersion(p))
        const release = product && currentVersion(product)
        if (product && release) {
          client.clear()
          location.replace(
            '/products/' + encodeURIComponent(product.id) + '/releases/' + encodeURIComponent(release.id),
          )
          return
        }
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
        location.reload()
        return
      }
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
    <Workspace s={s} a={s.actor} sign={sign} busy={busy}>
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
  children,
}: Omit<Context, 'run' | 'w' | 'suspended' | 'active' | 'detach'> & { children: ReactNode }) {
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
  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => show(''), 5000)
    return () => window.clearTimeout(timeout)
  }, [message])
  const w = work.data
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
          location.reload()
          return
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
          /^(directory|products|projects|instances|assistant|packages|imports|operations|issues|agents|models|memories)(\/|$)/.test(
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
  }, [s, a, client])
  if (!w || work.error)
    return <State error={work.error} retry={work.error ? () => void work.refetch() : undefined} />
  async function refresh() {
    await client.invalidateQueries({ queryKey: ['workspace'] })
  }
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken }
  async function committed(result: Outcome, prefix = '') {
    pending.current?.complete?.()
    pending.current = null
    locate(undefined)
    fail('')
    show(prefix + result.message)
    await refresh()
    return true
  }
  async function reconcile() {
    const intent = pending.current
    if (!intent) return false
    try {
      const result = await lookup(intent, headers)
      if (pending.current !== intent) return false
      if (result) return committed(result, '已查到原回执 · ')
    } catch (e) {
      if (pending.current !== intent) return false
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
      const result = await sendPrepared(intent, headers)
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
        ].includes(op)
      ) {
        const changes = new BroadcastChannel('sunmao-scope')
        changes.postMessage('refresh')
        changes.close()
      }
      if (noReplay) intent.complete?.()
      return await committed(result)
    } catch (e) {
      if (intent.write && e instanceof Failure && (e.action === 'lookup' || e.code === 'TEMPORARY')) {
        if (!noReplay) return await reconcile()
        mark('unknown')
        fail('操作结果待核，请重新读取账号状态。')
        await refresh()
        return false
      }
      pending.current = null
      if (w?.identity && e instanceof Failure && e.action === 'block') await refresh()
      mark(e instanceof Failure && e.code === 'VERSION_CHANGED' ? 'version' : undefined)
      if (e instanceof Failure) locate(fieldIssue(op, e))
      fail(e instanceof Error ? e.message : '操作未完成，请核对当前状态。')
      return false
    } finally {
      setSaving(false)
    }
  }
  const run: Command = async (op, f = {}, complete, owner) => {
    if (suspended || busy || saving || reloading || pending.current) return false
    track(owner)
    return send({ op, f, complete, key: stateOnly(op) ? '' : crypto.randomUUID(), seq: w.seq })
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
        notice,
        serverIssue,
        clear: () => {
          if (!requiresAction && error) dismiss()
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
