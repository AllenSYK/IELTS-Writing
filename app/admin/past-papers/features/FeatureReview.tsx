'use client'

import { useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Input, Select, Button } from '@/components/ui/controls'
import { fetchJson } from '@/lib/api/client'
import { SkillsById } from '@/lib/skill-mastery/catalog'

const endpoint = '/api/admin/past-papers/features'
const fields = [
  { name: 'p0', label: '中性先验', min: .01, max: .99 },
  { name: 'guess', label: '自由作答猜对率', min: .01, max: .49 },
  { name: 'slip', label: '已掌握失误率', min: .01, max: .49 },
  { name: 'learn', label: '习得率', min: 0, max: 1 },
  { name: 'half_life_days', label: '遗忘半衰期（天）', min: 1, max: 3650 }
] as const

type Response = {
  parameters: Record<(typeof fields)[number]['name'], number> & { version: number }
  total: number
  items: {
    question_id: string; source_hash: string; question_type: string; difficulty: number; review_status: string;
    reliability: number; vector: Record<string, number>; topics: string[]; source_updated_at: string;
    past_paper_questions: { title: string; updated_at: string } | null
  }[]
}
type MutationResult = { processed?: number; eligible?: number; nextCursor?: string; version?: number }

export function FeatureReview() {
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('pending')
  const [cursor, setCursor] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const inFlight = useRef(false)
  const { data, mutate, error } = useSWR<Response>(endpoint + '?' + new URLSearchParams({ page: String(page), status }),
    (url: string) => fetchJson<Response>(url), { shouldRetryOnError: false })

  async function change(payload: Record<string, unknown>, describe: (result: MutationResult) => string) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setNotice('')
    setFailure('')
    try {
      const result = await fetchJson<MutationResult>(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      })
      setNotice(describe(result))
      await mutate()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '保存失败。')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(fields.map(({ name }) => [name, Number(form.get(name))]))
    void change({ action: 'parameters', ...values }, ({ version }) => '已发布能力参数版本 ' + version + '。')
  }

  return <>
    <p role="status">{notice}</p>
    <p role="alert">{failure || (error && '暂时无法读取题目特征。')}</p>
    <section className="admin-panel">
      <h2>题目特征审核</h2>
      <Button busy={busy} onClick={() => void change({ action: 'backfill', cursor }, (result) => {
        setCursor(result.nextCursor ?? undefined)
        return `已扫描 ${result.processed} 题，${result.eligible} 题具备计算条件。${result.nextCursor ? '可继续扫描。' : '已到最后一页。'}`
      })}>{cursor ? '扫描下一批' : '批量计算特征'}</Button>
      <label>审核状态 <Select value={status} onChange={(event) => { setPage(1); setStatus(event.target.value) }}>
        <option value="pending">待审核</option><option value="approved">已通过</option><option value="rejected">已拒绝</option>
      </Select></label>
      {data?.items.length === 0 && <p>当前没有记录。</p>}
      <ul>
        {data?.items.map((item) => {
          const current = item.past_paper_questions
          const stale = current?.updated_at !== item.source_updated_at
          return <li key={item.question_id + ':' + item.source_hash}>
            <details>
              <summary>{current?.title || item.question_id} · {item.question_type}{stale && ' · 原题已更新'}</summary>
              <p>难度 {item.difficulty} · 来源可信度 {item.reliability}{item.topics.length ? ' · ' + item.topics.join('、') : ''}</p>
              <dl>
                {Object.entries(item.vector).filter(([, value]) => value > 0).map(([skill, weight]) =>
                  <div key={skill}><dt>{SkillsById.get(skill)?.label}</dt><dd>{weight}</dd></div>)}
              </dl>
              {status === 'pending' && !stale && <>
                <Button disabled={busy} aria-label={`通过 ${current?.title || item.question_id}`}
                  onClick={() => void change({ action: 'review', questionId: item.question_id, sourceHash: item.source_hash, status: 'approved' }, () => '已通过特征审核。')}>通过</Button>
                <Button variant="secondary" disabled={busy} aria-label={`拒绝 ${current?.title || item.question_id}`}
                  onClick={() => void change({ action: 'review', questionId: item.question_id, sourceHash: item.source_hash, status: 'rejected' }, () => '已拒绝特征。')}>拒绝</Button>
              </>}
            </details>
          </li>
        })}
      </ul>
      {(data?.total ?? 0) > 20 && <nav aria-label="题目特征分页">
        <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
        <span>第 {page} 页</span>
        <Button variant="secondary" disabled={page * 20 >= (data?.total ?? 0)} onClick={() => setPage(page + 1)}>下一页</Button>
      </nav>}
    </section>
    {data?.parameters && <section className="admin-panel">
      <h2 id="skill-parameters">能力参数 · 版本 {data.parameters.version}</h2>
      <p>新证据使用新版本。历史证据保留入账时的参数版本。</p>
      <form key={data.parameters.version} aria-labelledby="skill-parameters" method="post" action={endpoint} onSubmit={publish}>
        {fields.map(({ name, label, min, max }) => <p key={name}>
          <label>{label} <Input name={name} type="number" min={min} max={max} step="any" defaultValue={data.parameters[name]} required /></label>
        </p>)}
        <Button type="submit" busy={busy}>发布新参数版本</Button>
      </form>
    </section>}
  </>
}
