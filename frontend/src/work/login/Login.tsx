import { fieldIssue, type Failure } from '@/shared/problems'
import { Form, useFieldIssue } from '@/components/ui/form'
import { Feedback } from '@/components/ui/feedback'
import type { ComponentProps, ReactNode, RefObject } from 'react'
import { Fragment, useState, useRef } from 'react'
import { ArrowLeft, CircleAlert, Building2, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { identityPassword, type Fields } from '../types'
import { Joinery } from './Joinery'
import { ServicePopover } from './ServicePopover'
import './login.css'

type Props = {
  identity?: boolean
  preset?: boolean
  changeOnly: boolean
  busy: boolean
  error?: Failure
  clearError: () => void
  sign: (action: string, values?: Fields) => void
}
export function Login({ identity, preset, changeOnly, busy, error: failure, clearError, sign }: Props) {
  const [personal, choose] = useState(true)
  const [visible, reveal] = useState('')
  const [returning, setReturning] = useState(false)
  const passwordInput = useRef<HTMLInputElement>(null)
  const confirmation = useRef<HTMLInputElement>(null)
  const [account, set] = useState('admin')
  const accountInput = useRef<HTMLInputElement>(null)
  function switchMode(next: boolean) {
    choose(next)
    reveal('')
  }
  const issue = changeOnly && !returning ? fieldIssue('changePassword', failure) : undefined
  const error = issue ? undefined : failure?.message
  const controls = changeOnly ? 'newPassword' : 'password'
  const submitLabel = changeOnly ? '修改密码并进入工作台' : '登录工作台'
  const busyLabel = changeOnly ? '正在保存…' : '正在登录…'
  const passwordFields = changeOnly
    ? [
        { name: 'newPassword', label: '新密码', placeholder: '至少 8 位，且不能与临时密码相同' },
        { name: 'confirmPassword', label: '确认新密码', placeholder: '请再次输入新密码' },
      ]
    : [{ name: 'password', label: '密码', placeholder: '请输入密码' }]
  return (
    <main className="login-page">
      <Joinery />
      <section className="login-box" aria-label="登录工作台" aria-busy={busy}>
        <h1>
          <img src="/sunmao-lockup.svg" width="470" height="100" alt="百工·榫卯" />
        </h1>
        <p className="login-description">产品标准与资产工作台</p>
        {changeOnly ? (
          <h2>首次使用，请修改密码</h2>
        ) : (
          <div
            className="login-modes"
            role="tablist"
            aria-label="登录方式"
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key) || busy) return
              event.preventDefault()
              const first = event.key === 'Home' ? true : event.key === 'End' ? false : !personal
              switchMode(first)
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[first ? 0 : 1]?.focus()
            }}
          >
            <button
              role="tab"
              id="personal"
              disabled={busy}
              aria-controls="personal-form"
              aria-selected={personal}
              tabIndex={personal ? 0 : -1}
              onClick={() => switchMode(true)}
            >
              个人账号
            </button>
            <button
              role="tab"
              id="enterprise"
              disabled={busy}
              aria-controls="enterprise-panel"
              aria-selected={!personal}
              tabIndex={personal ? -1 : 0}
              onClick={() => switchMode(false)}
            >
              企业登录
            </button>
          </div>
        )}
        <Form
          checks={{
            [controls]: identity ? identityPassword : undefined,
            confirmPassword: (value) =>
              value === passwordInput.current?.value ? undefined : '两次输入的密码不一致',
          }}
          serverIssue={issue}
          onEdit={clearError}
          id="personal-form"
          hidden={!personal}
          role={changeOnly ? undefined : 'tabpanel'}
          aria-labelledby={changeOnly ? undefined : 'personal'}
          onSubmit={(form) => {
            if (!personal || busy) return
            const data = new FormData(form)
            const password = String(data.get(controls) ?? '')
            reveal('')
            setReturning(false)
            if (changeOnly) sign('password', { newPassword: password })
            else
              sign('login', {
                loginName: account.trim(),
                password,
                method: data.has('preset') ? 'preset' : 'personal',
              })
          }}
        >
          {!changeOnly && (
            <>
              <label htmlFor="login-name">账号</label>
              <LoginField
                icon={UserRound}
                aria-label="账号"
                id="login-name"
                ref={accountInput}
                name="loginName"
                autoComplete="username"
                spellCheck={false}
                required
                pattern=".*\S.*"
                placeholder="请输入账号"
                disabled={busy}
                value={account}
                onChange={(e) => set(e.target.value)}
              >
                {account.trim() === 'admin' && <small>工作台管理员</small>}
              </LoginField>
            </>
          )}
          {passwordFields.map(({ name, label, placeholder }) => {
            const confirm = name === 'confirmPassword'
            const id = confirm ? 'login-confirm-password' : 'login-password'
            const shown = visible === name
            const EyeIcon = shown ? Eye : EyeOff
            return (
              <Fragment key={name}>
                <label htmlFor={id}>{label}</label>
                <LoginField
                  icon={LockKeyhole}
                  ref={confirm ? confirmation : passwordInput}
                  recheck={name === 'newPassword' ? confirmation : undefined}
                  aria-label={label}
                  id={id}
                  name={name}
                  required
                  minLength={name === 'newPassword' ? 8 : undefined}
                  autoComplete={changeOnly ? 'new-password' : 'current-password'}
                  type={shown ? 'text' : 'password'}
                  disabled={busy}
                  placeholder={placeholder}
                >
                  <button
                    type="button"
                    aria-label={(shown ? '隐藏' : '显示') + label}
                    aria-pressed={shown}
                    onClick={() => reveal(shown ? '' : name)}
                    disabled={busy}
                  >
                    <EyeIcon aria-hidden />
                  </button>
                </LoginField>
              </Fragment>
            )
          })}
          {preset && !changeOnly && (
            <label className="actions">
              <input name="preset" type="checkbox" disabled={busy} /> 使用预置账号
            </label>
          )}
          <Button
            failed={!returning && !!error}
            loading={!returning && busy}
            aria-describedby={!returning && error ? 'login-error' : undefined}
            className="login-submit"
            size="large"
            type="submit"
            disabled={busy}
          >
            {busy && !returning ? busyLabel : submitLabel}
          </Button>
          {error && <Feedback id="login-error">{error}</Feedback>}
          {changeOnly && (
            <Button
              type="button"
              variant="subtle"
              className="login-return"
              aria-describedby={returning && error ? 'login-error' : undefined}
              loading={returning && busy}
              disabled={busy}
              onClick={() => {
                reveal('')
                setReturning(true)
                sign('logout')
              }}
            >
              {returning && busy ? (
                '正在返回…'
              ) : (
                <>
                  <ArrowLeft aria-hidden />
                  返回登录页
                </>
              )}
            </Button>
          )}
        </Form>
        {!changeOnly && (
          <section id="enterprise-panel" role="tabpanel" aria-labelledby="enterprise" hidden={personal}>
            <Building2 aria-hidden />
            <h2>企业登录暂未开放</h2>
            <p>当前工作台仅支持个人账号登录。</p>
            <Button
              type="button"
              size="large"
              className="login-submit"
              onClick={() => {
                switchMode(true)
                requestAnimationFrame(() => accountInput.current?.focus())
              }}
            >
              使用个人账号
            </Button>
          </section>
        )}
      </section>
      <footer>
        <span>{identity ? '本地账号服务' : '本机模拟 · 请勿输入真实密码'}</span>
        <ServicePopover identity={!!identity} />
      </footer>
    </main>
  )
}

function LoginField({
  icon: Icon,
  children,
  recheck,
  ...props
}: ComponentProps<'input'> & {
  icon: typeof UserRound
  children?: ReactNode
  recheck?: RefObject<HTMLInputElement | null>
}) {
  const { issue, check, hint, edit } = useFieldIssue()
  const Leading = issue ? CircleAlert : Icon
  return (
    <>
      <div className="login-field">
        <Leading aria-hidden />
        <input
          {...props}
          {...check}
          onInput={() => {
            if (recheck?.current?.hasAttribute('aria-invalid')) edit?.(recheck.current)
          }}
          placeholder={issue?.inside ? issue.message : props.placeholder}
        />
        {children}
      </div>
      {hint}
    </>
  )
}
