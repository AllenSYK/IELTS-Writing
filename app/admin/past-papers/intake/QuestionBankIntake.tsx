'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { GlassPanel } from '@/components/app-ui'
import { Button, Input, Textarea } from '@/components/ui/controls'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import type { CanonicalQuestion } from '@/lib/question-bank/import'
import type { WritingQuestion } from '@/lib/ielts-questions'
import type { RecognizedQuestion } from '@/lib/question-bank/private-upload'
import { safeSourceUrl } from '@/lib/question-bank/source-metadata'
import styles from './intake.module.css'

const endpoint = '/api/admin/past-papers/intake'
type Batch = { id: string; filename: string; state: 'preview' | 'partial' | 'committed' | 'rolled_back' }
type Candidate = {
  id: string
  upload_id: string | null
  file_name: string | null
  source_url: string | null
  recognized: RecognizedQuestion
  confirmed_question: WritingQuestion
  state: 'pending' | 'in_review' | 'accepted' | 'rejected'
  batch_id: string | null
  duplicate_status: string
}
type Line = {
  row_no: number
  canonical: CanonicalQuestion | null
  issues: string[]
  duplicates: Array<{ id?: string; row?: number; level: 'exact' | 'structure' | 'similar'; title: string; questionText: string }>
  state: 'ready' | 'blocked' | 'created' | 'linked' | 'failed'
  question_id: string | null
  message: string | null
}
const batchLabels = { preview: '待审核', partial: '部分提交', committed: '已处理', rolled_back: '已回滚' }
const lineLabels = { ready: '可收录', blocked: '待核查', created: '已收录', linked: '已关联', failed: '提交失败' }
const candidateLabels = { pending: '待审核', in_review: '已创建预览', accepted: '已收录', rejected: '已拒绝' }
const duplicateLabels = { exact: '精确匹配', structure: '结构候选', similar: '文本相似' }

async function request<T>(url: string, body?: BodyInit) {
  const response = await fetch(url, body ? {
    method: 'POST',
    headers: typeof body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    body
  } : undefined)
  const result = await response.json() as T & { message?: string }
  if (!response.ok) throw new Error(result.message || '请求失败，请重试。')
  return result
}

function candidateTemplate(candidate: Candidate) {
  const question = candidate.confirmed_question
  const chart = question.chartSpec
  const process = question.processSpec
  const map = question.mapSpec
  const visual = chart?.kind ?? (process ? 'process' : map ? 'map' : undefined)
  return JSON.stringify({
    taskType: candidate.recognized.taskType,
    title: question.title,
    questionText: [question.promptLead, question.promptDetail].filter(Boolean).join('\n'),
    sourceUrl: candidate.source_url,
    completeness: candidate.recognized.parseStatus === 'complete' ? 'complete' : 'partial',
    ...(visual ? {
      task1VisualTypes: [visual], task1VisualData: { format: 'question-bank-v1', chart, process, map }
    } : {}),
    ...(question.taskType === 'task2' ? {
      task2QuestionType: question.questionType, topics: [], subQuestions: question.structuredData?.requirements
    } : {})
  }, null, 2)
}

export function QuestionBankIntake() {
  const [batchId, setBatchId] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const [candidate, setCandidate] = useState<Candidate>()
  const [confirm, setConfirm] = useState<'apply' | 'rollback' | 'restore'>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const list = useSWR(`${endpoint}?page=${page}`, request<{ batches: Batch[]; candidates: Candidate[]; total: number }>)
  const active = useSWR(batchId ? `${endpoint}?batch=${batchId}` : null, request<{ batch: Batch; lines: Line[] }>)
  const batch = active.data?.batch
  const available = active.data?.lines.filter((line) => line.state === 'ready') ?? []

  function openBatch(id: string) {
    setBatchId(id)
    setSelected([])
    setCandidate(undefined)
  }

  async function update(body: BodyInit) {
    setMessage('')
    setBusy(true)
    try {
      const result = await request<{ batchId?: string }>(endpoint, body)
      if (result.batchId) openBatch(result.batchId)
      if (candidate) setCandidate(undefined)
      setConfirm(undefined)
      await Promise.all([active.mutate(), list.mutate()])
      setMessage('已保存。')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '请求失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function submitFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void update(new FormData(event.currentTarget))
  }

  function reviewCandidate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    if (!candidate) return
    if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'reject') {
      void update(JSON.stringify({ action: 'reject', candidateId: candidate.id, note: fields.get('note') }))
      return
    }
    let record: unknown
    try { record = JSON.parse(String(fields.get('record'))) } catch {
      setMessage('请检查题目 JSON 格式。')
      return
    }
    void update(JSON.stringify({ action: 'review', candidateId: candidate.id, record, copyrightEvidence: fields.get('copyright') }))
  }

  return <div className={styles.layout}>
    <div role="status">{message || list.error?.message || active.error?.message}</div>
    <GlassPanel className={styles.panel}>
      <h2 id="intake-heading">导入文件</h2>
      <form className={styles.form} aria-labelledby="intake-heading" method="POST" action={endpoint} encType="multipart/form-data" onSubmit={submitFile}>
        <label>
          <span>题库文件（JSON、CSV、XLSX，最多 2 MB、500 题）</span>
          <Input name="file" type="file" accept=".json,.csv,.xlsx" required />
        </label>
        <label className={styles.actions}><span><input name="similarity" type="checkbox" /> 查找文本相似题</span></label>
        <div><Button type="submit" busy={busy}>生成导入预览</Button></div>
      </form>
    </GlassPanel>
    <GlassPanel className={styles.panel}>
      <h2>导入批次</h2>
      <ul className={styles.rows} role="list">
        {list.data?.batches.map((item) => <li className={styles.actions} key={item.id}>
          <Button variant="quiet" onClick={() => openBatch(item.id)}>{item.filename}</Button>
          <span>{batchLabels[item.state]}</span>
        </li>)}
      </ul>
      {list.data?.batches.length === 0 && <p>暂无导入批次。</p>}
    </GlassPanel>
    {batch && <GlassPanel className={styles.panel}>
      <h2>批次预览 · {batch.filename}</h2>
      <p>{batch.id} · {batchLabels[batch.state]}</p>
      <div className={styles.actions}>
        {batch.state !== 'rolled_back' ? <>
          <Button variant="secondary" disabled={!available.length || busy}
            onClick={() => setSelected(available.filter((line) => line.duplicates.length === 0).slice(0, 100).map((line) => line.row_no))}>选中前 100 条无重复提示的题</Button>
          <Button disabled={!selected.length || busy} onClick={() => setConfirm('apply')}>审核通过并收录 {selected.length} 条</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setConfirm('rollback')}>回滚批次</Button>
        </> : <Button variant="secondary" disabled={busy} onClick={() => setConfirm('restore')}>恢复批次</Button>}
      </div>
      <ul className={styles.rows} role="list">
        {active.data?.lines.map((line) => <li className={styles.line} key={line.row_no}>
          {line.state === 'ready' && batch.state !== 'rolled_back' && (
            <label><input type="checkbox" checked={selected.includes(line.row_no)}
              disabled={busy || (selected.length >= 100 && !selected.includes(line.row_no))}
              onChange={(event) => setSelected(event.target.checked ? [...selected, line.row_no] : selected.filter((row) => row !== line.row_no))} />
              批准第 {line.row_no} 行
            </label>
          )}
          <details>
            <summary>第 {line.row_no} 行 · {line.canonical?.title || '资料格式有误'} · {lineLabels[line.state]}
              {line.duplicates.length > 0 && ` · ${line.duplicates.length} 个重复候选`}</summary>
            {line.canonical && <>
              <pre>{line.canonical.questionText}</pre>
              <p>考试日期 {line.canonical.examDate || line.canonical.examYear || '待核查'} · 分享日期 {line.canonical.sourceDate || '待核查'}</p>
              {line.canonical.sourceUrl && <p><a href={safeSourceUrl(line.canonical.sourceUrl)} target="_blank" rel="noreferrer">核对来源资料</a></p>}
              <p>{line.canonical.rightsEvidence}</p>
              {line.canonical.task1VisualData && <details><summary>核对视觉原始数据</summary><pre>{JSON.stringify(line.canonical.task1VisualData, null, 2)}</pre></details>}
            </>}
            {!!line.issues.length && <ul>{line.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
            {line.duplicates.map((item, index) => <details key={index}>
              <summary>{duplicateLabels[item.level]} · {item.row ? `第 ${item.row} 行` : item.title}</summary>
              <pre>{item.questionText}</pre>
              {item.id && <Link href={`/admin/past-papers/${item.id}/edit`}>打开既有题目</Link>}
            </details>)}
            {line.message && <p>{line.message}</p>}
            {line.question_id && <Link href={`/admin/past-papers/${line.question_id}/edit`}>打开收录题目</Link>}
          </details>
        </li>)}
      </ul>
    </GlassPanel>}
    <GlassPanel className={styles.panel}>
      <h2>用户授权投稿</h2>
      <ul className={styles.rows} role="list">
        {list.data?.candidates.map((item) => <li className={styles.actions} key={item.id}>
          <span>{item.file_name || item.confirmed_question.title} · {candidateLabels[item.state]}</span>
          {item.state === 'pending' && <Button variant="quiet" onClick={() => { setCandidate(item); setMessage('') }}>审核</Button>}
          {item.batch_id && <Button variant="quiet" onClick={() => openBatch(item.batch_id!)}>打开关联批次</Button>}
        </li>)}
      </ul>
      {list.data?.candidates.length === 0 && <p>暂无授权投稿。</p>}
      {candidate && <form className={styles.form} key={candidate.id} aria-labelledby="candidate-heading" method="POST" action={endpoint} onSubmit={reviewCandidate}>
        <h3 id="candidate-heading">核查授权、来源与版权</h3>
        <div className={styles.actions}>
          {candidate.file_name && candidate.upload_id && <a href={`${endpoint}?attachment=${candidate.id}`}>下载授权原始附件</a>}
          {safeSourceUrl(candidate.source_url) && <a href={safeSourceUrl(candidate.source_url)} target="_blank" rel="noreferrer">查看投稿来源</a>}
        </div>
        <label><span>题目资料 JSON</span><Textarea name="record" rows={12} required defaultValue={candidateTemplate(candidate)} /></label>
        <label><span>版权检查与收录许可依据</span><Input name="copyright" required minLength={5} maxLength={2000} /></label>
        <label><span>拒绝原因</span><Input name="note" minLength={3} maxLength={1_000} /></label>
        <div className={styles.actions}>
          <Button type="submit" busy={busy}>保存审核预览</Button>
          <Button type="submit" value="reject" variant="secondary" formNoValidate disabled={busy}>拒绝公共收录</Button>
        </div>
      </form>}
    </GlassPanel>
    <div className={styles.actions}>
      <Button variant="secondary" disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>上一页</Button>
      <span>第 {page} 页</span>
      <Button variant="secondary" disabled={page * 20 >= (list.data?.total ?? 0) || busy} onClick={() => setPage(page + 1)}>下一页</Button>
    </div>
    <CenteredDialog open={Boolean(confirm)} title={confirm === 'rollback' ? '回滚本批次？'
      : confirm === 'restore' ? '恢复本批次？' : `批准收录 ${selected.length} 条题目？`}
      onClose={() => setConfirm(undefined)} footer={<>
        <Button variant="secondary" onClick={() => setConfirm(undefined)}>取消</Button>
        <Button busy={busy} onClick={() => {
          if (confirm && batch) void update(JSON.stringify({ action: confirm, batchId: batch.id, rows: selected }))
        }}>确认</Button>
      </>}>
      <p>{confirm === 'rollback' ? '撤回本批次的考试出现记录。有效的其他批次及已有作文继续保留。'
        : confirm === 'restore' ? '恢复本批次已审批的题目和考试出现记录。'
          : '请确认已核对来源、收录许可、题干、图表及重复候选。'}</p>
      {message && <p role="status">{message}</p>}
    </CenteredDialog>
  </div>
}
