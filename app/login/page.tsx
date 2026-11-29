'use client'

import { Input } from '@/components/ui/controls'
import { FormEvent, useEffect, useState } from 'react'
import { LockKeyhole, LogIn, Mail } from 'lucide-react'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { AgreementConsent } from '@/components/auth/AgreementConsent'
import { PasswordVisibilityButton } from '@/components/auth/PasswordVisibilityButton'
import { AuthBrandHeader } from '@/components/auth/AuthBrandHeader'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
import { getAuthRouteInfo, sanitizeAuthNext } from '@/lib/auth/route-access'
import {
  CurrentAgreementVersions,
  hasRememberedAgreementConsent,
  rememberAgreementConsent
} from '@/lib/legal-agreements'

type LoginResponse = {
  success?: boolean
  message?: string
  redirectTo?: string
}

async function postWithTimeout<T>(url: string, payload: unknown, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store'
    })
    const data = (await response.json().catch(() => ({}))) as T
    return { response, data }
  } finally {
    window.clearTimeout(timer)
  }
}

export default function LoginPage() {
  const { refreshUser, status: sessionStatus } = useUserSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [agreementsAccepted, setAgreementsAccepted] = useState(false)

  useEffect(() => {
    // 仅在首次同意或协议版本更新时要求重新勾选。
    window.queueMicrotask(() => {
      if (hasRememberedAgreementConsent()) {
        setAgreementsAccepted(true)
      }
    })
  }, [])

  useEffect(() => {
    if (sessionStatus === 'authenticated') {
      const nextPath = sanitizeAuthNext(new URLSearchParams(window.location.search).get('next'))
      window.location.replace(nextPath || '/practice')
    }
  }, [sessionStatus])

  if (sessionStatus === 'authenticated') return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    if (!agreementsAccepted) {
      setError('请先阅读并同意《服务条款》和《隐私政策》')
      return
    }

    setLoading(true)
    setError('')

    try {
      const { response, data } = await postWithTimeout<LoginResponse>('/api/auth/login', {
        email,
        password,
        agreementsAccepted,
        agreementVersions: CurrentAgreementVersions
      })

      if (!response.ok || !data.success) {
        setError(data.message || '邮箱或密码错误')
        return
      }

      await refreshUser()
      rememberAgreementConsent()
      const nextPath = sanitizeAuthNext(new URLSearchParams(window.location.search).get('next'))
      if (nextPath && data.redirectTo === '/billing' && !getAuthRouteInfo(new URL(nextPath, window.location.origin).pathname).isLoginRequiredRoute) {
        window.location.replace(`/billing?next=${encodeURIComponent(nextPath)}`)
      } else {
        window.location.replace(nextPath || data.redirectTo || '/practice')
      }
    } catch (caught) {
      setError(caught instanceof DOMException && caught.name === 'AbortError' ? '请求超时，请检查网络后重试。' : '登录失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-page auth-page-modern" data-main-content tabIndex={-1}>
      <section className="auth-panel auth-panel-modern">
        <AuthBrandHeader />

        <header className="auth-copy">
          <p className="auth-kicker">邮箱登录</p>
          <h1>欢迎回来</h1>
          <p>登录后将进入对应的账号页面。</p>
        </header>

        <form className="auth-form auth-form-modern" onSubmit={handleSubmit}>
          <label>
            <span>邮箱</span>
            <div className="auth-input-shell">
              <Mail size={18} aria-hidden="true" />
              <Input
                type="email"
                id="login-email"
                name="email"
                spellCheck={false}
                value={email}
                onChange={(event) => { setEmail(event.target.value); if (error) setError('') }}
                autoComplete="username"
                enterKeyHint="next"
                placeholder="name@example.com"
                required
              />
            </div>
          </label>

          <label>
            <span>密码</span>
            <div className="auth-input-shell">
              <LockKeyhole size={18} aria-hidden="true" />
              <Input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => { setPassword(event.target.value); if (error) setError('') }}
                autoComplete="current-password"
                placeholder="输入密码"
                enterKeyHint="go"
                required
              />
              <PasswordVisibilityButton shown={showPassword} onToggle={() => setShowPassword((value) => !value)}
                controls="login-password" />
            </div>
          </label>

          <div className="auth-row">
            <a href="/forgot-password">忘记密码</a>
          </div>

          <AgreementConsent
            checked={agreementsAccepted}
            disabled={loading}
            onChange={setAgreementsAccepted}
          />

          {error ? <p className="auth-error" role="alert">{error}</p> : null}

          <AuthSubmitButton
            type="submit"
            loading={loading}
            loadingLabel="正在登录"
            disabled={!agreementsAccepted}
            icon={<LogIn size={18} aria-hidden="true" />}
          >
            登录
          </AuthSubmitButton>
        </form>

        <p className="auth-switch">
          没有账号？<a href="/register">立即注册</a>
        </p>
        <p className="auth-switch"><a href="/pricing">查看会员方案与支付说明</a></p>
      </section>
    </main>
  )
}
