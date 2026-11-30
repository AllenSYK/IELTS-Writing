'use client'

import Link from 'next/link'
import { ChevronDown, Copy, Mail } from 'lucide-react'
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { WorkspaceFrame, FormFields } from '@/components/ui/WorkspaceControls'
import { Button, Input, Select, Textarea, Panel, Checkbox } from '@/components/ui/controls'
import { AsyncButton, useToast } from '@/components/interaction-system'
import { MyFeedbackList } from '@/components/support/MyFeedbackList'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { SupportFeedbackLimits, SupportFeedbackSchema, supportFeedbackFieldErrors, type SupportFeedbackFieldErrors } from '@/lib/support-feedback-schema'
import {
  SupportFaqs,
  SupportFeedbackCategories,
  normalizeSupportFeedbackCategory,
  type SupportFaq,
  type SupportFeedbackCategory
} from '@/lib/support-feedback'
import { readRecentErrorCodes, recordRecentErrorCode, RecentErrorCodesChangedEvent, type RecentErrorCodeEntry } from '@/lib/recent-error-code'
import styles from './support.module.css'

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
  const version = process.env.NEXT_PUBLIC_APP_VERSION || 'v1.1.0'
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>({ platform: 'Web 浏览器', arch: '' })
  const [issueType, setIssueType] = useState<SupportFeedbackCategory>(SupportFeedbackCategories[2])
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<SupportFeedbackFieldErrors>({})
  const [result, setResult] = useState<FeedbackResult | null>(null)
  const [feedbackListToken, setFeedbackListToken] = useState(0)
  const [recentErrors, setRecentErrors] = useState<RecentErrorCodeEntry[]>([])

  useEffect(() => {
    const refreshRecentErrors = () => setRecentErrors(readRecentErrorCodes())
    window.addEventListener(RecentErrorCodesChangedEvent, refreshRecentErrors)
    window.queueMicrotask(() => {
      setDeviceInfo({
        platform: navigator.platform || 'Web',
        arch: 'Browser'
      })
      setRecentErrors(readRecentErrorCodes())
    })
    return () => window.removeEventListener(RecentErrorCodesChangedEvent, refreshRecentErrors)
  }, [])

  const recentErrorCodeLabel = recentErrors.length > 0
    ? `${recentErrors[0].code}（${new Date(recentErrors[0].at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · ${recentErrors[0].context}）`
    : '无'

  const diagnostics = useMemo(
    () => ({
      appVersion: version,
      platform: `${deviceInfo.platform}${deviceInfo.arch ? ` ${deviceInfo.arch}` : ''}`,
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
        `历史错误码: ${entry.code}（${new Date(entry.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · ${entry.context}）`
      )
    ].join('\n'),
    [diagnostics, recentErrors]
  )

  function clearSubmitState() {
    setFieldErrors({})
    setSubmitError('')
    setResult(null)
  }

  function applyFaqToFeedback(faq: SupportFaq) {
    clearSubmitState()
    setIssueType(faq.category)
    setSubject(faq.title)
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
      category: normalizeSupportFeedbackCategory(issueType),
      subject,
      message: description,
      contactEmail,
      includeDiagnostics,
      diagnostics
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
    <WorkspaceFrame width="reading" aria-label="帮助与反馈">
      <div className={styles.pageStack}>
        <div className={styles.introBar}>
          <p className={styles.introCopy}>查看使用说明、提交问题反馈或追踪处理进度。</p>
          <a
            className="ds-button ds-button--secondary"
            href={`mailto:${supportEmail}?subject=${encodeURIComponent('空与梦的雅思写作 使用反馈')}`}
          >
            <Mail size={15} aria-hidden="true" />
            邮件联系开发者
          </a>
        </div>

        <Panel className={styles.sectionPanel}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>常见问题</h2>
          </div>
          <div className={styles.faqList}>
            {SupportFaqs.map((item) => (
              <details key={item.title} className={styles.faqItem}>
                <summary>
                  <span>{item.title}</span>
                  <ChevronDown size={16} className={styles.faqChevron} aria-hidden="true" />
                </summary>
                <div className={styles.faqBody}>
                  <ol className={styles.faqAnswer} style={{ paddingLeft: 18, display: 'grid', gap: 6 }}>
                    {item.steps.map((step, idx) => <li key={idx}>{step}</li>)}
                  </ol>
                  <Button
                    variant="quiet"
                    type="button"
                    className={styles.faqInlineAction}
                    onClick={() => applyFaqToFeedback(item)}
                  >
                    仍未解决？就该问题提交反馈
                  </Button>
                </div>
              </details>
            ))}
          </div>
        </Panel>

        <Panel className={styles.sectionPanel}>
          <form ref={feedbackRef} className={styles.feedbackForm} onSubmit={submitFeedback} noValidate>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>提交反馈</h2>
              {result ? <span className={styles.ticketBadge}>反馈编号：{result.displayId}</span> : null}
            </div>

            <FormFields>
              <div className={styles.formGrid}>
                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>问题类型</span>
                  <Select
                    disabled={submitting}
                    value={issueType}
                    onChange={(event) => { setIssueType(normalizeSupportFeedbackCategory(event.target.value)); clearSubmitState() }}
                  >
                    {SupportFeedbackCategories.map((item) => <option key={item}>{item}</option>)}
                  </Select>
                </label>

                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>联系邮箱（可选）</span>
                  <Input
                    type="email"
                    autoComplete="email"
                    name="contactEmail"
                    aria-label="联系邮箱（可选）"
                    disabled={submitting}
                    value={contactEmail}
                    onChange={(event) => { setContactEmail(event.target.value); clearSubmitState() }}
                    placeholder="name@example.com"
                    inputMode="email"
                    aria-invalid={Boolean(fieldErrors.contactEmail)}
                    aria-describedby={fieldErrors.contactEmail ? 'feedback-email-error' : undefined}
                  />
                  {fieldErrors.contactEmail ? <small id="feedback-email-error" className={styles.fieldError}>{fieldErrors.contactEmail}</small> : null}
                </label>

                <label className={`${styles.fieldGroup} ${styles.fieldWide}`}>
                  <span className={styles.fieldLabel}>问题标题</span>
                  <Input
                    name="subject"
                    aria-label="问题标题"
                    disabled={submitting}
                    required
                    minLength={2}
                    value={subject}
                    onChange={(event) => { setSubject(event.target.value); clearSubmitState() }}
                    placeholder="用一句话说明问题（至少 2 个字）"
                    maxLength={SupportFeedbackLimits.subject}
                    aria-invalid={Boolean(fieldErrors.subject)}
                    aria-describedby={fieldErrors.subject ? 'feedback-subject-error' : 'feedback-subject-hint'}
                  />
                  <small id="feedback-subject-hint" className={styles.fieldHint}>
                    至少 2 个字 · {subject.trim().length}/{SupportFeedbackLimits.subject}
                  </small>
                  {fieldErrors.subject ? <small id="feedback-subject-error" className={styles.fieldError}>{fieldErrors.subject}</small> : null}
                </label>

                <label className={`${styles.fieldGroup} ${styles.fieldWide}`}>
                  <span className={styles.fieldLabel}>问题描述</span>
                  <Textarea
                    name="message"
                    aria-label="问题描述"
                    disabled={submitting}
                    required
                    minLength={10}
                    maxLength={SupportFeedbackLimits.message}
                    value={description}
                    rows={5}
                    onChange={(event) => { setDescription(event.target.value); clearSubmitState() }}
                    placeholder="请描述发生了什么、你正在使用哪个页面、是否有错误提示（至少 10 个字）。"
                    aria-invalid={Boolean(fieldErrors.message)}
                    aria-describedby={fieldErrors.message ? 'feedback-message-error' : 'feedback-message-hint'}
                  />
                  <small id="feedback-message-hint" className={styles.fieldHint}>
                    至少 10 个字 · {description.trim().length}/{SupportFeedbackLimits.message}
                  </small>
                  {fieldErrors.message ? <small id="feedback-message-error" className={styles.fieldError}>{fieldErrors.message}</small> : null}
                </label>
              </div>
            </FormFields>

            <Checkbox
              disabled={submitting}
              checked={includeDiagnostics}
              onChange={(event) => setIncludeDiagnostics(event.target.checked)}
            >
              附带脱敏诊断信息（应用版本、平台与最近错误码）
            </Checkbox>

            <div className={styles.submitBar}>
              <p
                className={styles.submitMessage}
                data-tone={submitError ? 'error' : result ? 'success' : undefined}
                role={submitError ? 'alert' : 'status'}
              >
                {submitError || (result
                  ? userId
                    ? '反馈已进入处理队列，可在下方“我的反馈”查看处理进度。'
                    : '反馈已提交，请保留反馈编号。登录后可在“我的反馈”查看进度。'
                  : '诊断信息不包含你的作文内容或隐私凭证。')}
              </p>
              <AsyncButton icon="send" type="submit" loading={submitting} success={Boolean(result)}>
                提交反馈
              </AsyncButton>
            </div>
          </form>
        </Panel>

        <MyFeedbackList refreshToken={feedbackListToken} />

        <footer className={styles.footerStrip}>
          <div className={styles.footerMeta}>
            <span>版本 {diagnostics.appVersion}</span>
            <span>平台 {diagnostics.platform}</span>
            <span>联系 <a href={`mailto:${supportEmail}`}>{supportEmail}</a></span>
            <span><a href={siteUrl} target="_blank" rel="noreferrer">官网</a></span>
          </div>
          <div className={styles.footerActions}>
            <Button variant="quiet" type="button" onClick={() => copyText('诊断信息', diagnosticsText)}>
              <Copy size={14} aria-hidden="true" />
              复制诊断信息
            </Button>
            <Link href="/privacy">隐私政策</Link>
            <Link href="/terms">服务条款</Link>
          </div>
        </footer>
      </div>
    </WorkspaceFrame>
  )
}
