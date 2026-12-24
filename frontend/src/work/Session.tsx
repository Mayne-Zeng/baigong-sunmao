import { type Intent, prepare, lookup, sendPrepared } from './commands'
import { currentVersion, type Navigation } from '@/shared/navigation'
import { Copy, Check, ArrowRight, Activity, ShieldCheck } from 'lucide-react'
import { sensitive } from './types'
import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { State } from '@/shared/ui'
import { request, sample, readSession, useRead, Failure } from '@/shared/api'
import type { Fields, Outcome, Person, Session, Work } from './types'

type Command = (op: string, f?: Fields, complete?: () => void) => Promise<boolean>
type Context = {
  s: Session
  a: Person
  w: Work
  run: Command
  sign: (action: string, f?: Fields) => void
  busy: boolean
  suspended: boolean
}
const Current = createContext<Context | null>(null)
export function useWork() {
  return useContext(Current)!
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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [method, selectMethod] = useState('personal')
  const [account, setAccount] = useState('')
  const [copied, markCopy] = useState('')
  const identity = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    const bc = new BroadcastChannel('sunmao-identity')
    identity.current = bc
    const refresh = () => {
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
  async function sign(action: string, f: Fields = {}) {
    if (!s || busy) return
    setBusy(true)
    setError('')
    try {
      const payload =
        action === 'login'
          ? { ...f, method: s.samples.find((x) => x.loginName === f.loginName)?.kind ?? method }
          : f
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': s.csrfToken },
        body: action === 'logout' ? undefined : JSON.stringify(payload),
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
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const reset = (
    <button
      className="link"
      onClick={() => {
        if (confirm('清除本浏览器的合成工作区并重新生成账号？')) void sign('reset')
      }}
    >
      复位本机样本
    </button>
  )
  if (!s.actor)
    return (
      <div className="login">
        <div className="entry">
          <div className="welcome">
            <img src="/sunmao-lockup.svg" width="160" alt="百工·榫卯" />
            <h1>产品标准与资产工作台</h1>
            <p>按版本组织产品标准和工程资产，让项目沿用核实过的依据。</p>
            <div className="joinery">
              <img alt="" src="/joinery.svg" />
            </div>
            <div className="sample-list">
              <div className="line">
                <b>本机体验账号</b>
                {reset}
              </div>
              {s.samples.map((x) => (
                <div className="line" key={x.loginName}>
                  <button
                    className="sample"
                    aria-label={'选择账号 ' + x.loginName}
                    type="button"
                    onClick={() => {
                      setAccount(x.loginName)
                      selectMethod(x.kind)
                      document.querySelector<HTMLInputElement>('input[name="password"]')?.focus()
                    }}
                  >
                    {x.displayName} <b>{x.loginName}</b>
                  </button>
                  <code aria-label={x.loginName + ' 临时示例'}>{x.password}</code>
                  <button
                    type="button"
                    className="tool"
                    title="复制临时密码"
                    aria-label={'复制 ' + x.loginName + ' 的临时密码'}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(x.password)
                        markCopy(x.loginName)
                      } catch {
                        markCopy('failed')
                      }
                    }}
                  >
                    {copied === x.loginName ? <Check /> : <Copy />}
                  </button>
                </div>
              ))}
              {copied === 'failed' && <small>请选中密码手动复制。</small>}
            </div>
          </div>
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault()
              void sign(s.state === 'change_only' ? 'password' : 'login', fields(e.currentTarget))
            }}
          >
            <h2>{s.state === 'change_only' ? '首次使用，请修改密码' : '登录工作台'}</h2>
            {s.state === 'change_only' ? (
              <label>
                新密码
                <input
                  required
                  type="password"
                  minLength={8}
                  name="newPassword"
                  autoComplete="new-password"
                  placeholder="至少 8 位"
                />
              </label>
            ) : (
              <>
                {s.presetEnabled && (
                  <div className="switch">
                    <button
                      type="button"
                      aria-pressed={method === 'personal'}
                      onClick={() => selectMethod('personal')}
                    >
                      个人账号
                    </button>
                    <button
                      type="button"
                      aria-pressed={method === 'preset'}
                      onClick={() => selectMethod('preset')}
                    >
                      预置账号
                    </button>
                  </div>
                )}
                <label>
                  账号
                  <input
                    required
                    name="loginName"
                    autoComplete="username"
                    value={account}
                    placeholder="输入账号或从左侧选择"
                    onChange={(e) => setAccount(e.target.value)}
                  />
                </label>
                <label>
                  密码
                  <input
                    required
                    type="password"
                    name="password"
                    placeholder="请输入密码"
                    autoComplete="current-password"
                  />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy}>
              {s.state === 'change_only' ? '改密并进入' : '登录'}
              <ArrowRight />
            </Button>
            {s.state === 'change_only' && (
              <button type="button" onClick={() => void sign('logout')}>
                退出
              </button>
            )}
            <div className="entry-note">
              <ShieldCheck size={18} />
              <p>当前使用本机合成数据。请勿输入真实密码或业务资料。服务重启后样本会重置。</p>
            </div>
            <a className="link" href="/services">
              <Activity size={15} /> 服务状态
            </a>
          </form>
        </div>
      </div>
    )
  return (
    <Workspace s={s} a={s.actor} sign={sign} busy={busy}>
      {children}
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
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
}: Omit<Context, 'run' | 'w' | 'suspended'> & { children: ReactNode }) {
  const client = useQueryClient()
  const work = useRead<Work>('work')
  const [saving, setSaving] = useState(false)
  const [message, show] = useState('')
  const [error, fail] = useState('')
  const [conflict, mark] = useState(false)

  const pending = useRef<Intent | null>(null)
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
        if (latest.csrfToken !== s.csrfToken || latest.actor?.writer !== a.writer) {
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
              q.queryKey[1] !== 'session' && (q.state.data === undefined || q.queryKey[1] !== 'work'),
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
          /^(projects|instances|assistant|packages|imports|operations|issues|agents|models|memories)(\/|$)/.test(
            String(q.queryKey[1]),
          ),
      })
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', verify)
    document.addEventListener('visibilitychange', visibility)
    const timer = setInterval(() => {
      if (!document.hidden) void verify()
    }, 15000)
    return () => {
      live = false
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
      if (result) return committed(result, '已查到原回执 · ')
    } catch (e) {
      if (e instanceof Failure && e.code === 'REJECTED') {
        pending.current = null
        fail(e.message)
        return false
      }
    }
    fail('结果待核。恢复连接后查询原回执，或使用同一命令补投。')
    return false
  }
  async function send(intent: Intent) {
    const { op } = intent
    if (!sensitive(op)) pending.current = intent
    setSaving(true)
    fail('')
    show('')
    mark(false)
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
          'assignReview',
        ].includes(op)
      ) {
        const changes = new BroadcastChannel('sunmao-scope')
        changes.postMessage('refresh')
        changes.close()
      }
      if (sensitive(op)) intent.complete?.()
      return await committed(result)
    } catch (e) {
      if (intent.write && e instanceof Failure && ['RESULT_UNKNOWN', 'TEMPORARY'].includes(e.code)) {
        if (!sensitive(op)) return await reconcile()
        fail('操作结果待核，请重新读取账号状态。')
        await refresh()
        return false
      }
      pending.current = null
      mark(e instanceof Failure && e.code === 'VERSION_CHANGED')
      fail((e as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }
  const run: Command = async (op, f = {}, complete) => {
    if (suspended || busy || saving || pending.current) return false
    return send({ op, f, complete, key: sensitive(op) ? '' : crypto.randomUUID(), seq: w.seq })
  }
  return (
    <Current.Provider
      value={{ s, a, w, sign, suspended, busy: suspended || busy || saving || !!pending.current, run }}
    >
      {suspended && <State>连接或权限待核，恢复后重新读取。</State>}
      <div hidden={suspended}>{children}</div>
      {!suspended && (message || error) && (
        <div className="notice actions" role={error ? 'alert' : 'status'}>
          {message || error}
          {conflict && (
            <button
              className="link"
              onClick={() => {
                void refresh()
                mark(false)
                fail('')
              }}
            >
              载入更新并保留输入
            </button>
          )}
          {pending.current ? (
            <>
              <button className="link" onClick={() => void reconcile()}>
                核对原回执
              </button>
              <button className="link" onClick={() => pending.current && void send(pending.current)}>
                原键补投
              </button>
            </>
          ) : (
            <button
              aria-label="关闭提示"
              onClick={() => {
                fail('')
                show('')
              }}
            >
              ×
            </button>
          )}
        </div>
      )}
    </Current.Provider>
  )
}
