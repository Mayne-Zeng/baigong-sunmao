import { Form, useFieldIssue } from '@/components/ui/form'
import { Feedback } from '@/components/ui/feedback'
import type { ComponentProps, ReactNode } from 'react'
import { useState, useRef } from 'react'
import { Activity, CircleAlert, Building2, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { identityPassword, type Fields } from '../types'
import { Joinery } from './Joinery'
import './login.css'

type Props = {
  identity?: boolean
  preset?: boolean
  changeOnly: boolean
  busy: boolean
  error: string
  clearError: () => void
  sign: (action: string, values?: Fields) => void
}
export function Login({ identity, preset, changeOnly, busy, error, clearError, sign }: Props) {
  const [personal, choose] = useState(true)
  const [visible, reveal] = useState(false)
  const [account, set] = useState('admin')
  const accountInput = useRef<HTMLInputElement>(null)
  function switchMode(next: boolean) {
    choose(next)
    reveal(false)
  }
  const controls = changeOnly ? 'newPassword' : 'password'
  const EyeIcon = visible ? Eye : EyeOff
  return (
    <main className="login-page">
      <Joinery />
      <section className="login-box" aria-label="登录工作台" aria-busy={busy}>
        <h1>
          <img src="/sunmao-lockup.svg" width="220" height="47" alt="百工·榫卯" />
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
          checks={identity ? { [controls]: identityPassword } : undefined}
          onEdit={clearError}
          id="personal-form"
          hidden={!personal}
          role={changeOnly ? undefined : 'tabpanel'}
          aria-labelledby={changeOnly ? undefined : 'personal'}
          onSubmit={(form) => {
            if (!personal || busy) return
            const data = new FormData(form)
            const password = String(data.get(controls) ?? '')
            reveal(false)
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
          <label htmlFor="login-password">{changeOnly ? '新密码' : '密码'}</label>
          <LoginField
            icon={LockKeyhole}
            aria-label={changeOnly ? '新密码' : '密码'}
            id="login-password"
            name={controls}
            required
            minLength={changeOnly ? 8 : undefined}
            autoComplete={changeOnly ? 'new-password' : 'current-password'}
            type={visible ? 'text' : 'password'}
            disabled={busy}
            placeholder={changeOnly ? '至少 8 位' : '请输入密码'}
          >
            <button
              type="button"
              aria-label={visible ? '隐藏密码' : '显示密码'}
              aria-pressed={visible}
              onClick={() => reveal(!visible)}
              disabled={busy}
            >
              <EyeIcon aria-hidden />
            </button>
          </LoginField>
          {preset && !changeOnly && (
            <label className="actions">
              <input name="preset" type="checkbox" disabled={busy} /> 使用预置账号
            </label>
          )}
          <Button
            failed={!!error}
            loading={busy}
            aria-describedby={error ? 'login-error' : undefined}
            className="login-submit"
            size="large"
            type="submit"
            disabled={busy}
          >
            {busy ? (changeOnly ? '正在保存…' : '正在登录…') : changeOnly ? '改密并进入' : '登录工作台'}
          </Button>
          {error && <Feedback id="login-error">{error}</Feedback>}
          {changeOnly && (
            <button type="button" className="link" disabled={busy} onClick={() => sign('logout')}>
              退出
            </button>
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
        <a href="/services">
          <Activity aria-hidden size={16} />
          服务状态
        </a>
      </footer>
    </main>
  )
}

function LoginField({
  icon: Icon,
  children,
  ...props
}: ComponentProps<'input'> & { icon: typeof UserRound; children?: ReactNode }) {
  const { issue, check, hint } = useFieldIssue()
  const Leading = issue ? CircleAlert : Icon
  return (
    <>
      <div className="login-field">
        <Leading aria-hidden />
        <input {...props} {...check} placeholder={issue?.inside ? issue.message : props.placeholder} />
        {children}
      </div>
      {hint}
    </>
  )
}
