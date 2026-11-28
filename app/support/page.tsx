'use client'

import Link from 'next/link'
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { AsyncButton, useToast } from '@/components/interaction-system'
import { FaqDialog } from '@/components/support/FaqDialog'
import { MyFeedbackList } from '@/components/support/MyFeedbackList'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { SupportFeedbackLimits, SupportFeedbackSchema, supportFeedbackFieldErrors, type SupportFeedbackFieldErrors } from '@/lib/support-feedback-schema'
import { GlassPanel, MaterialIcon } from '@/components/app-ui'
import {
  SupportFaqs,
  SupportFeedbackCategories,
  normalizeSupportFeedbackCategory,
  type SupportFaq,
  type SupportFeedbackCategory
} from '@/lib/support-feedback'
import { readRecentErrorCodes, recordRecentErrorCode, RecentErrorCodesChangedEvent, type RecentErrorCodeEntry } from '@/lib/recent-error-code'

type DeviceInfo = {
  platform: string
  arch: string
}

type FeedbackResult = {
  feedbackId: string
  displayId: string
  createdAt: string
}

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'qgyxzq@gmail.com'
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.ieltswriting.online'

export default function SupportPage() {
  const { pushToast } = useToast()
  const { userId } = useUserSession()
  const feedbackRef = useRef<HTMLFormElement>(null)
  const version = process.env.NEXT_PUBLIC_APP_VERSION || '未标注'
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>({ platform: '浏览器', arch: '未知' })
  const [issueType, setIssueType] = useState<SupportFeedbackCategory>(SupportFeedbackCategories[2])
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<SupportFeedbackFieldErrors>({})
  const [result, setResult] = useState<FeedbackResult | null>(null)
  const [selectedFaq, setSelectedFaq] = useState<SupportFaq | null>(null)
  const [feedbackListToken, setFeedbackListToken] = useState(0)
  const [recentErrors, setRecentErrors] = useState<RecentErrorCodeEntry[]>([])

  useEffect(() => {
    const refreshRecentErrors = () => setRecentErrors(readRecentErrorCodes())
    window.addEventListener(RecentErrorCodesChangedEvent, refreshRecentErrors)
    window.queueMicrotask(() => {
      setDeviceInfo({
        platform: navigator.platform || '浏览器',
        arch: 'Web'
      })
      setRecentErrors(readRecentErrorCodes())
    })
    return () => window.removeEventListener(RecentErrorCodesChangedEvent, refreshRecentErrors)
  }, [])

  const recentErrorCodeLabel = recentErrors.length > 0
    ? `${recentErrors[0].code}（${new Date(recentErrors[0].at).toLocaleString('zh-CN')} · ${recentErrors[0].context}）`
    : '无'

  const diagnostics = useMemo(
    () => ({
      appVersion: version,
      platform: `${deviceInfo.platform} ${deviceInfo.arch}`,
      osVersion: typeof navigator === 'undefined' ? '未提供' : navigator.userAgent || '未提供',
      recentErrorCode: recentErrorCodeLabel
    }),
    [deviceInfo.arch, deviceInfo.platform, recentErrorCodeLabel, version]
  )

  const diagnosticsText = useMemo(
    () => [
      `应用版本: ${diagnostics.appVersion}`,
      `系统平台: ${diagnostics.platform}`,
      `系统版本: ${diagnostics.osVersion}`,
      `最近错误码: ${diagnostics.recentErrorCode}`,
      ...recentErrors.slice(1).map((entry) =>
        `历史错误码: ${entry.code}（${new Date(entry.at).toLocaleString('zh-CN')} · ${entry.context}）`
      )
    ].join('\n'),
    [diagnostics, recentErrors]
  )

  function clearSubmitState() {
    setFieldErrors({})
    setSubmitError('')
    setResult(null)
  }

  function useFaqForFeedback(faq: SupportFaq) {
    clearSubmitState()
    setIssueType(faq.category)
    setSubject(faq.title)
    setSelectedFaq(null)
    window.requestAnimationFrame(() => feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  async function copyText(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      pushToast({ kind: 'success', title: `${label}已复制` })
    } catch {
      pushToast({ kind: 'error', title: '复制失败', message: '请手动选中文本复制。' })
    }
  }

  async function submitFeedback(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    const parsed = SupportFeedbackSchema.safeParse({
      category: normalizeSupportFeedbackCategory(issueType), subject, message: description,
      contactEmail, includeDiagnostics, diagnostics
    })
    if (!parsed.success) {
      setFieldErrors(supportFeedbackFieldErrors(parsed.error))
      setSubmitError('请修改下方标出的内容后重新提交。')
      setResult(null)
      window.requestAnimationFrame(() => feedbackRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setFieldErrors({})
    setSubmitting(true)
    setSubmitError('')
    setResult(null)
    try {
      const response = await fetch('/api/support/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
        signal: AbortSignal.timeout(20000)
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data.ok !== true || !data.feedbackId || !data.displayId) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors)
        throw new Error(data.message || (data.error === 'invalid_input' ? '请检查标题、描述和邮箱格式。' : '反馈提交失败，请稍后重试。'))
      }
      setResult(data as FeedbackResult)
      setSubject('')
      setDescription('')
      setFeedbackListToken((value) => value + 1)
      pushToast({ kind: 'success', title: '反馈已提交', message: `反馈编号 ${data.displayId}` })
    } catch (error) {
      recordRecentErrorCode('提交用户反馈', error instanceof Error ? error.name : 'unknown')
      setSubmitError(error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? '提交等待超时，内容已保留。请先刷新“我的反馈”确认是否已提交，再重试。'
        : error instanceof TypeError ? '网络连接失败，内容已保留，请检查网络后重试。'
        : error instanceof Error ? error.message : '反馈提交失败，请稍后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="support-main">
        <header className="page-section-header">
          <div>
            <p className="ui-body-md">先查看常见问题，或提交反馈让管理员在后台处理。</p>
          </div>
          <a className="ui-primary-button" href={`mailto:${supportEmail}?subject=${encodeURIComponent('空与梦的雅思写作 使用反馈')}`}>
            <MaterialIcon name="mail" size={18} />
            联系开发者
          </a>
        </header>

        <GlassPanel className="settings-section">
          <div className="settings-section-header">
            <h2 className="ui-title-md">常见问题</h2>
          </div>
          <ul className="faq-list">
            {SupportFaqs.map((item) => (
              <li key={item.title}>
                <button type="button" onClick={() => setSelectedFaq(item)}>
                  <MaterialIcon name="help" size={18} />
                  <span>{item.title}</span>
                  <MaterialIcon name="chevron_right" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </GlassPanel>

        <GlassPanel className="settings-section">
          <form ref={feedbackRef} className="feedback-form" onSubmit={submitFeedback} noValidate>
            <div className="settings-section-header">
              <h2 className="ui-title-md">提交反馈</h2>
              {result ? <span className="feedback-ticket">反馈编号：{result.displayId}</span> : null}
            </div>
            <div className="profile-form-grid">
              <label className="field">
                <span>问题类型</span>
                <select disabled={submitting} value={issueType} onChange={(event) => { setIssueType(normalizeSupportFeedbackCategory(event.target.value)); clearSubmitState() }}>
                  {SupportFeedbackCategories.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label className="field">
                <span>联系邮箱（可选）</span>
                <input type="email" autoComplete="email" name="contactEmail" aria-label="联系邮箱（可选）" disabled={submitting} value={contactEmail} onChange={(event) => { setContactEmail(event.target.value); clearSubmitState() }} placeholder="name@example.com" inputMode="email" aria-invalid={Boolean(fieldErrors.contactEmail)} aria-describedby={fieldErrors.contactEmail ? 'feedback-email-error' : undefined} />
                {fieldErrors.contactEmail ? <small id="feedback-email-error" className="field-error">{fieldErrors.contactEmail}</small> : null}
              </label>
              <label className="field profile-field-wide">
                <span>问题标题</span>
                <input name="subject" aria-label="问题标题" disabled={submitting} required minLength={2} value={subject} onChange={(event) => { setSubject(event.target.value); clearSubmitState() }} placeholder="用一句话说明问题（至少 2 个字）" maxLength={SupportFeedbackLimits.subject} aria-invalid={Boolean(fieldErrors.subject)} aria-describedby={fieldErrors.subject ? 'feedback-subject-error' : 'feedback-subject-hint'} />
                <small id="feedback-subject-hint" className="field-hint">至少 2 个字 · {subject.trim().length}/{SupportFeedbackLimits.subject}</small>
                {fieldErrors.subject ? <small id="feedback-subject-error" className="field-error">{fieldErrors.subject}</small> : null}
              </label>
              <label className="field profile-field-wide">
                <span>问题描述</span>
                <textarea name="message" aria-label="问题描述" disabled={submitting} required minLength={10} maxLength={SupportFeedbackLimits.message} value={description} rows={5} onChange={(event) => { setDescription(event.target.value); clearSubmitState() }} placeholder="请描述发生了什么、你正在使用哪个页面、是否有错误提示（至少 10 个字）。" aria-invalid={Boolean(fieldErrors.message)} aria-describedby={fieldErrors.message ? 'feedback-message-error' : 'feedback-message-hint'} />
                <small id="feedback-message-hint" className="field-hint">至少 10 个字 · {description.trim().length}/{SupportFeedbackLimits.message}</small>
                {fieldErrors.message ? <small id="feedback-message-error" className="field-error">{fieldErrors.message}</small> : null}
              </label>
              <label className="preference-option profile-field-wide">
                <input type="checkbox" disabled={submitting} checked={includeDiagnostics} onChange={(event) => setIncludeDiagnostics(event.target.checked)} />
                <span>附带脱敏诊断信息</span>
              </label>
            </div>
            <div className="settings-save-bar">
              <p className={`settings-message ${submitError ? 'is-error' : result ? 'is-success' : ''}`} role={submitError ? 'alert' : 'status'}>
                {submitError || (result ? userId ? '反馈已进入后台处理队列，可在下方“我的反馈”查看处理进度。' : '反馈已提交，请保留反馈编号。登录后提交的反馈可在“我的反馈”查看进度。' : '诊断信息只包含应用版本、系统平台、系统版本和最近错误码。')}
              </p>
              <AsyncButton
                icon="send"
                type="submit"
                loading={submitting}
                success={Boolean(result)}
              >
                提交反馈
              </AsyncButton>
            </div>
          </form>
        </GlassPanel>

        <MyFeedbackList refreshToken={feedbackListToken} />

        <nav className="support-legal-links" aria-label="隐私与条款">
          <Link href="/privacy">隐私政策</Link>
          <Link href="/terms">服务条款</Link>
        </nav>

        <div className="support-grid">
          <GlassPanel className="settings-section">
            <div className="settings-section-header">
              <h2 className="ui-title-md">联系开发者</h2>
            </div>
            <dl className="diagnostic-list">
              <div><dt>联系邮箱</dt><dd><a href={`mailto:${supportEmail}`}>{supportEmail}</a></dd></div>
              <div><dt>官方网站</dt><dd><a href={siteUrl}>{siteUrl}</a></dd></div>
            </dl>
          </GlassPanel>

          <GlassPanel className="settings-section">
            <div className="settings-section-header">
              <h2 className="ui-title-md">应用信息</h2>
            </div>
            <dl className="diagnostic-list">
              <div><dt>应用版本</dt><dd>{diagnostics.appVersion}</dd></div>
              <div><dt>系统平台</dt><dd>{diagnostics.platform}</dd></div>
              <div><dt>最近错误码</dt><dd>{diagnostics.recentErrorCode}</dd></div>
            </dl>
            <button className="ui-secondary-button" type="button" onClick={() => copyText('诊断信息', diagnosticsText)}>
              <MaterialIcon name="content_copy" size={18} />
              复制脱敏诊断信息
            </button>
          </GlassPanel>
        </div>
      </section>

      <FaqDialog
        faq={selectedFaq}
        open={Boolean(selectedFaq)}
        onClose={() => setSelectedFaq(null)}
        onUseFeedback={useFaqForFeedback}
      />
    </main>
  )
}
