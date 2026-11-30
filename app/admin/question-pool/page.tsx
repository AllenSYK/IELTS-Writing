'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { RefreshCw, Search, ShieldAlert } from 'lucide-react'
import { Button, Input, Panel } from '@/components/ui/controls'
import { fetchJson } from '@/lib/api/client'
import type { BackfillCursor, BackfillResult } from '@/lib/shared-question-pool/completions'

type PoolSnapshot = {
  windowDays: number
  poolActiveShareable: number
  hits: number
  generated: number
  hitRate: number
  invalidRejected: number
  duplicateRejected: number
  exhaustedFailed: number
  totalUserCompletions: number
  unmatchedBackfillRecords: number
  pendingDuplicateCandidates: number
}

type CanonicalItem = {
  canonical_question_id: string
  short_code: string
  task_type: string
  question_type: string
  subtype: string | null
  topic: string | null
  source_kind: string
  is_shareable: boolean
  is_valid: boolean
  status: 'active' | 'quarantined' | 'archived'
  model_id: string | null
  prompt_text: string
  created_at: string
}

type DuplicateCandidate = {
  id: string
  canonical_question_id: string
  candidate_canonical_question_id: string
  similarity_score: number
  shared_tokens: number
  review_status: string
}

type PoolResponse = {
  schemaPending: boolean
  snapshot: PoolSnapshot | null
  recentQuestions: CanonicalItem[]
  pendingDuplicates: DuplicateCandidate[]
  unmatchedBackfill: Array<{ id: string; writing_record_id: string; task_type: string; reason: string; recorded_at: string }>
  trace: {
    query: string
    canonicalQuestions: CanonicalItem[]
    aliases: Array<{ source_kind: string; source_question_id: string; canonical_question_id: string; equivalence_type: string }>
    completionEvents: Array<{ user_id: string; attempt_id: string; task_type: string; canonical_question_id: string; completed_at: string }>
  } | null
}

export default function AdminQuestionPoolPage() {
  const [traceQuery, setTraceQuery] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [notice, setNotice] = useState('')
  const [backfillCursor, setBackfillCursor] = useState<BackfillCursor>()

  const endpoint = activeQuery
    ? `/api/admin/question-pool?q=${encodeURIComponent(activeQuery)}`
    : '/api/admin/question-pool'

  const { data, error, isLoading, mutate } = useSWR<PoolResponse>(endpoint, (url: string) => fetchJson<PoolResponse>(url, { timeoutMs: 20_000 }))

  async function runAction(payload: Record<string, unknown>, successText: string) {
    setBusyAction(String(payload.action))
    setNotice('')
    try {
      const res = await fetchJson<{ ok?: boolean; backfill?: BackfillResult }>(
        '/api/admin/question-pool',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      )
      if (res.backfill) {
        if (res.backfill.schemaPending) {
          setNotice('题库迁移尚未就绪，可在迁移完成后重试。')
        } else {
          setBackfillCursor(res.backfill.nextCursor)
          const { scannedRecords, recordedCompletions, unmatchedRecords } = res.backfill
          const result = `本批扫描 ${scannedRecords} 条，处理 ${recordedCompletions} 条完成记录，未匹配 ${unmatchedRecords} 条。`
          setNotice(`${result}${res.backfill.nextCursor ? '可继续下一批。' : '已扫描至末尾。'}`)
        }
      } else {
        setNotice(successText)
      }
      await mutate()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '操作失败，请重试。')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20, maxWidth: 1120 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-editorial)', fontSize: 22, fontWeight: 500 }}>共享题库与完成去重</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13.5, color: 'var(--ds-muted)' }}>
            监控规范化共享题池复用率、跨来源永久去重记录、近重复审核与 ID 追溯。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            variant="secondary"
            type="button"
            disabled={busyAction === 'backfill_completions'}
            onClick={() => void runAction({ action: 'backfill_completions', limit: 200, cursor: backfillCursor }, '历史完成记录已回填')}
          >
            {busyAction === 'backfill_completions' ? '正在回填…'
              : backfillCursor ? '继续回填下一批' : '安全回填历史完成记录'}
          </Button>
          <Button variant="secondary" type="button" onClick={() => void mutate()}>
            <RefreshCw size={15} aria-hidden="true" />
            刷新
          </Button>
        </div>
      </div>

      <p role="status" className={notice ? undefined : 'sr-only'} style={{ margin: 0, fontSize: 13.5, color: 'var(--ds-ink)' }}>{notice}</p>
      {error ? <p role="alert" style={{ margin: 0, color: 'var(--ds-danger)' }}>{error instanceof Error ? error.message : '加载失败'}</p> : null}

      {data?.schemaPending ? (
        <Panel className="ds-inset">
          <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={16} aria-hidden="true" />
            当前数据库尚未应用 `20261130060000_shared_question_pool_and_completions.sql` 迁移，系统已自动降级为向后兼容模式。
          </p>
        </Panel>
      ) : null}

      {data?.snapshot ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
          {[
            { label: '可用共享题池', value: String(data.snapshot.poolActiveShareable) },
            { label: '近 30 天复用命中率', value: `${Math.round(data.snapshot.hitRate * 100)}%` },
            { label: '复用命中 / AI 新生成', value: `${data.snapshot.hits} / ${data.snapshot.generated}` },
            { label: '永久完成去重记录', value: String(data.snapshot.totalUserCompletions) },
            { label: '待审近重复对', value: String(data.snapshot.pendingDuplicateCandidates) },
            { label: '未匹配回填记录', value: String(data.snapshot.unmatchedBackfillRecords) }
          ].map((stat) => (
            <Panel key={stat.label} className="ds-inset" style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 12.5, color: 'var(--ds-muted)' }}>{stat.label}</span>
              <strong style={{ fontFamily: 'var(--font-editorial)', fontSize: 24, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                {stat.value}
              </strong>
            </Panel>
          ))}
        </div>
      ) : null}

      <Panel className="ds-inset" style={{ display: 'grid', gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>题目与记录追溯查询</h3>
        <form
          style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault()
            setActiveQuery(traceQuery.trim())
          }}
        >
          <Input
            style={{ flex: '1 1 280px' }}
            placeholder="输入 canonical_question_id / short_code (如 T2-A1B2C3D4) / source_id / attempt_id"
            value={traceQuery}
            onChange={(e) => setTraceQuery(e.target.value)}
          />
          <Button type="submit">
            <Search size={15} aria-hidden="true" />
            追溯查询
          </Button>
          {activeQuery ? (
            <Button variant="quiet" type="button" onClick={() => { setTraceQuery(''); setActiveQuery('') }}>
              清除
            </Button>
          ) : null}
        </form>

        {data?.trace ? (
          <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            <p style={{ margin: 0, color: 'var(--ds-muted)' }}>
              查询「{data.trace.query}」命中：{data.trace.canonicalQuestions.length} 条规范题、{data.trace.aliases.length} 条别名、{data.trace.completionEvents.length} 条完成事件。
            </p>
            {data.trace.canonicalQuestions.map((q) => (
              <div key={q.canonical_question_id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--ds-border)' }}>
                <strong>{q.short_code}</strong> · {q.task_type} · {q.question_type} · {q.source_kind} · 状态 {q.status}
                <div style={{ fontSize: 12, color: 'var(--ds-muted)', marginTop: 4 }}>{q.canonical_question_id}</div>
                <p style={{ margin: '6px 0 0' }}>{q.prompt_text.slice(0, 220)}</p>
              </div>
            ))}
          </div>
        ) : null}
      </Panel>

      {data?.pendingDuplicates?.length ? (
        <Panel className="ds-inset" style={{ display: 'grid', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>待审核近重复题目对</h3>
          {data.pendingDuplicates.map((pair) => (
            <div key={pair.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 10, borderTop: '1px solid var(--ds-border)', fontSize: 13 }}>
              <div>
                <div><code>{pair.canonical_question_id.slice(0, 20)}…</code> ↔ <code>{pair.candidate_canonical_question_id.slice(0, 20)}…</code></div>
                <span style={{ color: 'var(--ds-muted)' }}>相似度 {Math.round(Number(pair.similarity_score) * 100)}% · 共享词 {pair.shared_tokens}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" type="button" onClick={() => void runAction({ action: 'review_duplicate', candidateId: pair.id, decision: 'confirmed_equivalent' }, '已确认为等价题目并合并去重')}>
                  确认等价合并
                </Button>
                <Button variant="quiet" type="button" onClick={() => void runAction({ action: 'review_duplicate', candidateId: pair.id, decision: 'rejected_distinct' }, '已标记为不同题目')}>
                  标记为不同题
                </Button>
              </div>
            </div>
          ))}
        </Panel>
      ) : null}

      <Panel className="ds-inset" style={{ display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>最近入库规范题目</h3>
        {isLoading ? <p style={{ margin: 0, color: 'var(--ds-muted)' }}>正在读取…</p>
          : !data?.recentQuestions?.length ? <p style={{ margin: 0, color: 'var(--ds-muted)' }}>暂无入库记录。</p>
            : (
              <div style={{ display: 'grid', gap: 8 }}>
                {data.recentQuestions.map((q) => (
                  <div key={q.canonical_question_id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 10, borderTop: '1px solid var(--ds-border)' }}>
                    <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {q.short_code} · {q.task_type.toUpperCase()} · {q.question_type}
                        <span style={{ marginLeft: 8, fontWeight: 400, color: 'var(--ds-muted)' }}>
                          {q.source_kind} · {q.is_shareable ? '可共享' : '不共享'} · {q.status}
                        </span>
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ds-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {q.prompt_text}
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {q.status === 'active' ? (
                        <Button variant="quiet" type="button" onClick={() => void runAction({ action: 'update_status', canonicalQuestionId: q.canonical_question_id, status: 'quarantined' }, '已隔离该题目')}>
                          隔离
                        </Button>
                      ) : (
                        <Button variant="secondary" type="button" onClick={() => void runAction({ action: 'update_status', canonicalQuestionId: q.canonical_question_id, status: 'active' }, '已恢复题目进入共享池')}>
                          恢复
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
      </Panel>
    </div>
  )
}
