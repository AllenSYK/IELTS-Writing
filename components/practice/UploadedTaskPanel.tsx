'use client'

import Image from 'next/image'
import { useRef, useState, type FormEvent } from 'react'
import { Task1Visual } from '@/components/task1/Task1Visual'
import { Input, Select, Textarea, Button, Radio, Checkbox } from '@/components/ui/controls'
import type { RecognizedQuestion } from '@/lib/question-bank/private-upload'
import { buildUploadedWritingQuestion, UploadMaxBytes } from '@/lib/uploaded-writing-task'
import styles from './practice.module.css'

type Entry = 'file' | 'text'
type ParseResponse = {
  success?: boolean
  customTaskId?: string
  preview?: RecognizedQuestion
  error?: { message?: string }
}

const taskLabels = {
  task1_academic: 'Academic Task 1',
  task1_general_letter: 'General Training Task 1',
  task2: 'Task 2'
}
const typesOfVisual = { line: '折线图', bar: '柱状图', pie: '饼图', table: '表格', process: '流程图', map: '地图' }

export function UploadedTaskPanel() {
  const [entry, setEntry] = useState<Entry>('file')
  const [allowReview, setAllowReview] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<{ id: string; question: RecognizedQuestion }>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const requestId = useRef<string>(undefined)
  const inputRef = useRef<HTMLInputElement>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const textFile = file?.name.toLowerCase().endsWith('.txt') ?? false
  const useText = entry === 'text' || textFile
  const visual = preview?.question.taskType === 'task1_academic'
    ? buildUploadedWritingQuestion({ uploadId: preview.id, result: preview.question }) : null

  async function recognize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setMessage('')
    const form = new FormData(event.currentTarget)
    if (entry === 'file' && (!file || file.size > (textFile ? 64_000 : UploadMaxBytes))) {
      setMessage(textFile ? '请选择不超过 64 KB 的 UTF-8 TXT 文件。' : '请选择不超过 10 MB 的题目图片。')
      return
    }
    setBusy(true)
    try {
      requestId.current ??= typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID() : `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`
      form.set('requestId', requestId.current)
      const response = await fetch('/api/ai/parse-uploaded-writing-task', { method: 'POST', body: form })
      const data = await response.json() as ParseResponse
      if (!response.ok || !data.success || !data.customTaskId || !data.preview) throw new Error(data.error?.message || '题目识别失败，请重试。')
      setPreview({ id: data.customTaskId, question: data.preview })
      requestAnimationFrame(() => previewHeading.current?.focus())
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '题目读取失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preview || busy) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(`/api/user/uploaded-writing-tasks/${preview.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionText: fields.get('questionText'),
          allowReview: fields.has('allowReview'),
          sourceUrl: fields.get('sourceUrl') || undefined
        })
      })
      const data = await response.json() as { redirectUrl?: string; message?: string }
      if (!response.ok || !data.redirectUrl) throw new Error(data.message || '练习创建失败，请重试。')
      window.location.assign(data.redirectUrl)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '练习创建失败，请重试。')
      setBusy(false)
    }
  }

  return (
    <section className="ds-panel ds-inset ds-stack" aria-label="上传题目">
      {preview ? (
        <form className={styles.form} aria-labelledby="upload-preview" method="POST"
          action={`/api/user/uploaded-writing-tasks/${preview.id}`} onSubmit={confirm}>
          <h2 id="upload-preview" ref={previewHeading} tabIndex={-1}>核对题目 · {taskLabels[preview.question.taskType]}</h2>
          {entry === 'file' && !textFile && (
            <div className="custom-task-preview">
              <Image unoptimized src={`/api/user/uploaded-writing-tasks/${preview.id}/image`}
                width={600} height={300} alt="你上传的原题图片" />
            </div>
          )}
          <label className="custom-task-editor">
            <span>题目正文</span>
            <Textarea name="questionText" required minLength={20} maxLength={16_000} rows={8} defaultValue={preview.question.questionText} />
          </label>
          {preview.question.taskType !== 'task2' && preview.question.visuals.length > 0 && (
            <details>
              <summary>核对已识别图表 · {preview.question.visuals.map((item) => typesOfVisual[item.kind]).join('、')}</summary>
              {visual && <Task1Visual chartType={visual.questionType} chartSpec={visual.chartSpec}
                processSpec={visual.processSpec} mapSpec={visual.mapSpec} />}
            </details>
          )}
          {preview.question.parseStatus === 'partial' && <p>识别结果包含待核对内容，请参照原题。</p>}
          {preview.question.uncertainties.length > 0 && (
            <ul>{preview.question.uncertainties.map((item, i) => <li key={i}>
              {typeof item === 'string' ? item : `${item.location} · ${item.message}`}
            </li>)}</ul>
          )}
          <details>
            <summary>申请公开收录（可选）</summary>
            <fieldset className={styles.group}>
              <legend>公开收录授权</legend>
              <Checkbox name="allowReview" checked={allowReview} onChange={(event) => setAllowReview(event.target.checked)}>
                我有权授权平台审核这份题目及附件，并在通过版权检查后公开收录。
              </Checkbox>
              <label className="custom-task-editor">
                <span>来源网址</span>
                <Input type="url" name="sourceUrl" maxLength={2048} disabled={!allowReview || busy} />
              </label>
            </fieldset>
          </details>
          <div className={`ds-actions ${styles.actions}`}>
            <Button variant="secondary" disabled={busy} onClick={() => {
              requestId.current = undefined
              setMessage('')
              setPreview(undefined)
              setAllowReview(false)
              setFile(null)
            }}>返回重新选择</Button>
            <Button type="submit" busy={busy}>确认并开始写作</Button>
          </div>
        </form>
      ) : (
        <form className={styles.form} aria-label="选择或输入题目" method="POST"
          action="/api/ai/parse-uploaded-writing-task" encType="multipart/form-data" onSubmit={recognize}
          onChange={() => { requestId.current = undefined }}>
          <fieldset className={styles.group} disabled={busy}>
            <legend>题目来源</legend>
            <div className="ds-actions">
              <label className="ds-choice"><Radio name="entry" checked={entry === 'file'} onChange={() => setEntry('file')} /> 图片或文件</label>
              <label className="ds-choice"><Radio name="entry" checked={entry === 'text'} onChange={() => { setEntry('text'); setFile(null) }} /> 粘贴文字</label>
            </div>
          </fieldset>
          {entry === 'file' ? (
            <label className={`custom-task-editor ${styles.dropzone}`}
              onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
                event.preventDefault()
                if (!busy && inputRef.current && event.dataTransfer.files.length === 1) {
                  inputRef.current.files = event.dataTransfer.files
                  setFile(inputRef.current.files[0])
                  requestId.current = undefined
                }
              }}>
              <span>题目文件（PNG、JPEG、WebP 或 UTF-8 TXT，可拖放）</span>
              <Input ref={inputRef} type="file" name="file" required disabled={busy} accept="image/png,image/jpeg,image/webp,.txt,text/plain"
                onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)} />
            </label>
          ) : (
            <label className="custom-task-editor">
              <span>题目正文</span>
              <Textarea name="text" required disabled={busy} minLength={20} maxLength={16_000} rows={8} />
            </label>
          )}
          {useText && <label className="custom-task-editor">
            <span>题目类型（Academic Task 1 请上传含图表的图片）</span>
            <Select name="taskType" disabled={busy}>
              <option value="task2">{taskLabels.task2}</option>
              <option value="task1_general_letter">{taskLabels.task1_general_letter}</option>
            </Select>
          </label>}
          <div><Button type="submit" busy={busy}>{useText ? '校验题目' : '识别题目'}</Button></div>
        </form>
      )}
      <div role="status">{message}</div>
    </section>
  )
}
