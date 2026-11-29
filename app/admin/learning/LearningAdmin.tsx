'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Button, Input, Select, Textarea } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/overlays'
import { AdminError, formatAdminDate } from '@/components/admin/AdminUI'
import { adminApiRequest, adminJsonFetcher } from '@/lib/admin/fetch-json'
import styles from '@/app/admin/announcements/announcements.module.css'

type Occupancy = {
  diagnosis: { version: string; applied_revision: number; calculated_at: string; snapshot: unknown } | null
  skills: { skill_id: string; p: number; confidence: number; n_eff: number; parameter_version: number }[]
  reviews: { pattern_id: string; stage: number; due_at: string; lapse_count: number }[]
  drills: { id: string; drill_id: string; submitted_at: string | null; parameter_version: number; pattern_id: string | null }[]
  evidence: { id: string; skill_id: string; observed: number; reliability: number; performed_at: string; parameter_version: number }[]
  parameters: { version: number; p0: number; guess: number; slip: number; learn: number; half_life_days: number; created_at: string }[]
  tasks: { id: string; scheduled_date: string; status: string; task_type: string; focus_criteria: string[]; estimated_minutes: number }[]
}
type Quality = {
  item: { id: string; version: string; stem: string; instructions: string; rubric: string; options?: string[]; accepted?: string[] }
  reviews: { id: string; created_at: string; changed_fields: { verdict: 'approved' | 'needs_revision'; reason: string } }[]
}
const qualityApi = '/api/admin/drill-quality'
const verdicts = { approved: '通过', needs_revision: '需修订' }

function QualityReview({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, mutate } = useSWR<Quality>(qualityApi + '?id=' + encodeURIComponent(id), adminJsonFetcher)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>()

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFeedback(undefined)
    const fields = new FormData(event.currentTarget)
    try {
      await adminApiRequest(qualityApi, 'POST', { id, verdict: fields.get('verdict'), reason: fields.get('reason') })
      setFeedback({ error: false, text: '审核记录已保存。' })
      void mutate()
    } catch {
      setFeedback({ error: true, text: '无法保存审核记录。' })
    } finally { setBusy(false) }
  }

  return <Dialog open title="专项题质量审核" closeDisabled={busy} onClose={onClose}>
    {error && <AdminError message="无法读取专项题。" onRetry={() => void mutate()} />}
    {!data && !error && <p role="status">正在读取专项题…</p>}
    {data && <>
      <p>{data.item.instructions} · {data.item.version}</p>
      <p lang="en">{data.item.stem}</p>
      {data.item.options && <ul>{data.item.options.map((option) => <li key={option}>{option}</li>)}</ul>}
      {data.item.accepted && <p>参考作答 {data.item.accepted.join(' / ')}</p>}
      <p>{data.item.rubric}</p>
      <form className={styles.form} onSubmit={review}>
        <label>审核结论<Select name="verdict" disabled={busy}><option value="approved">通过</option><option value="needs_revision">需修订</option></Select></label>
        <label>理由<Textarea name="reason" required rows={3} maxLength={1000} disabled={busy} /></label>
        <div><Button type="submit" variant="primary" disabled={busy}>保存质量审核</Button></div>
      </form>
      {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      {data.reviews.length > 0 && <ul>{data.reviews.map((item) => <li key={item.id}>
        {formatAdminDate(item.created_at)} · {verdicts[item.changed_fields.verdict]} · {item.changed_fields.reason}
      </li>)}</ul>}
    </>}
  </Dialog>
}

export function LearningAdmin() {
  const [userId, setUserId] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('userId') ?? '')
  const [drill, setDrill] = useState<string>()
  const { data, error, mutate } = useSWR<Occupancy>(userId
    ? '/api/admin/adaptive-learning?details=1&userId=' + encodeURIComponent(userId) : null, adminJsonFetcher)
  return <section className={styles.page}>
    <header className={styles.header}><h1>学习与专项诊断</h1><Link href="/admin/past-papers/features">题目特征与参数配置</Link></header>
    <form className={styles.form} onSubmit={(event) => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      setUserId(String(fields.get('account') ?? '').trim())
    }}>
      <label>用户 UUID<Input name="account" required maxLength={36} defaultValue={userId} spellCheck={false} /></label>
      <div><Button type="submit" variant="primary">读取用户诊断</Button></div>
    </form>
    {error && <AdminError message="无法读取学习诊断，请核对账号和隔离数据库迁移。" onRetry={() => void mutate()} />}
    {userId && !data && !error && <p role="status">正在读取学习诊断…</p>}
    {data && <>
      <section aria-label="目标与推荐">
        <h2>目标组合与推荐原因</h2>
        {data.diagnosis ? <>
          <p>{data.diagnosis.version} · 修订 {data.diagnosis.applied_revision} · {formatAdminDate(data.diagnosis.calculated_at)}</p>
          <details><summary>查看原始诊断</summary><pre className={styles.scroll}>{JSON.stringify(data.diagnosis.snapshot, null, 2)}</pre></details>
        </> : <p>暂无学习计划诊断。</p>}
      </section>
      <details open><summary>能力画像与证据</summary>
        {data.skills.length ? <ul>{data.skills.map((skill) => <li key={skill.skill_id}>
          {skill.skill_id} · 掌握概率 {skill.p.toFixed(3)} · 置信度 {skill.confidence.toFixed(3)} · 有效权重 {skill.n_eff.toFixed(2)} · 参数 v{skill.parameter_version}
        </li>)}</ul> : <p>暂无能力证据。</p>}
        <details><summary>查看最近观察与参数版本</summary>
          <ul>{data.evidence.map((item) => <li key={item.id}>{item.skill_id} · 观察 {item.observed} · 可靠性 {item.reliability} · {formatAdminDate(item.performed_at)} · v{item.parameter_version}</li>)}</ul>
          <ul>{data.parameters.map((params) => <li key={params.version}>v{params.version} · p0 {params.p0} · g {params.guess} · s {params.slip} · l {params.learn} · 半衰期 {params.half_life_days} 天</li>)}</ul>
        </details>
      </details>
      <details open><summary>复习与专项题</summary>
        {data.reviews.length ? <ul>{data.reviews.map((item) => <li key={item.pattern_id}>{item.pattern_id} · 阶段 {item.stage} · 失误 {item.lapse_count} 次 · {formatAdminDate(item.due_at)} 到期</li>)}</ul> : <p>暂无复习状态。</p>}
        {data.drills.length ? <ul>{data.drills.map((item) => <li key={item.id}>
          {item.pattern_id || '专项作答'} · {item.submitted_at ? formatAdminDate(item.submitted_at) : '未提交'} · v{item.parameter_version}
          <Button variant="quiet" onClick={() => setDrill(item.drill_id)}>审核题目</Button>
        </li>)}</ul> : <p>暂无专项作答。</p>}
      </details>
      <details><summary>最近调度</summary>
        {data.tasks.length ? <ul>{data.tasks.map((task) => <li key={task.id}>{task.scheduled_date} · {task.task_type} · {task.status} · {task.estimated_minutes} 分钟 · {task.focus_criteria.join(' / ')}</li>)}</ul> : <p>暂无日程。</p>}
      </details>
    </>}
    {drill && <QualityReview key={drill} id={drill} onClose={() => setDrill(undefined)} />}
  </section>
}
