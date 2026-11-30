import { z } from 'zod'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'
import { backfillHistoricalCompletions } from '@/lib/shared-question-pool/completions'

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_status'),
    canonicalQuestionId: z.string().min(10).max(120),
    status: z.enum(['active', 'quarantined', 'archived'])
  }),
  z.object({
    action: z.literal('review_duplicate'),
    candidateId: z.string().uuid(),
    decision: z.enum(['confirmed_equivalent', 'rejected_distinct'])
  }),
  z.object({
    action: z.literal('backfill_completions'),
    limit: z.number().int().min(1).max(1000).optional(),
    userId: z.string().uuid().optional(),
    cursor: z.object({
      submittedAt: z.string().datetime({ offset: true }),
      id: z.string().uuid()
    }).optional()
  })
])

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const url = new URL(request.url)
    const days = Math.max(1, Math.min(Number(url.searchParams.get('days') || '30') || 30, 365))
    const query = url.searchParams.get('q')?.trim() || ''

    const [snapshotRes, recentRes, dupesRes, unmatchedRes] = await Promise.all([
      service.rpc('shared_question_pool_admin_snapshot', { p_days: days }),
      service
        .from('canonical_questions')
        .select('canonical_question_id, short_code, task_type, question_type, subtype, topic, source_kind, is_shareable, is_valid, status, model_id, prompt_text, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
      service
        .from('question_duplicate_candidates')
        .select('id, canonical_question_id, candidate_canonical_question_id, similarity_score, shared_tokens, review_status, created_at')
        .eq('review_status', 'pending')
        .order('similarity_score', { ascending: false })
        .limit(25),
      service
        .from('question_completion_backfill_unmatched')
        .select('id, writing_record_id, user_id, task_type, source_question_id, reason, recorded_at')
        .order('recorded_at', { ascending: false })
        .limit(25)
    ])

    const schemaPending = snapshotRes.error && ['PGRST202', '42883', '42P01'].includes(String(snapshotRes.error.code))
    if (schemaPending) {
      return json({
        schemaPending: true,
        snapshot: null,
        recentQuestions: [],
        pendingDuplicates: [],
        unmatchedBackfill: [],
        trace: null
      })
    }

    let trace: Record<string, unknown> | null = null
    if (query) {
      const [byCode, byAlias, byAttempt] = await Promise.all([
        service
          .from('canonical_questions')
          .select('canonical_question_id, short_code, fingerprint, task_type, question_type, subtype, topic, source_kind, is_shareable, is_valid, status, source_table, source_record_id, model_id, prompt_text, created_at')
          .or(`canonical_question_id.eq.${query},short_code.eq.${query.toUpperCase()}`)
          .limit(5),
        service
          .from('question_identity_aliases')
          .select('source_kind, source_question_id, canonical_question_id, equivalence_type, created_at')
          .eq('source_question_id', query)
          .limit(10),
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query)
          ? service
              .from('user_question_completion_events')
              .select('user_id, attempt_id, task_type, canonical_question_id, assessment_id, source_kind, completed_at')
              .or(`attempt_id.eq.${query},assessment_id.eq.${query}`)
              .limit(10)
          : Promise.resolve({ data: [], error: null })
      ])
      trace = {
        query,
        canonicalQuestions: byCode.data ?? [],
        aliases: byAlias.data ?? [],
        completionEvents: byAttempt.data ?? []
      }
    }

    return json({
      schemaPending: false,
      snapshot: snapshotRes.data ?? null,
      recentQuestions: recentRes.data ?? [],
      pendingDuplicates: dupesRes.data ?? [],
      unmatchedBackfill: unmatchedRes.data ?? [],
      trace
    })
  } catch (error) {
    return adminApiError(error, '暂时无法读取共享题库与追踪数据。')
  }
}

export async function POST(request: Request) {
  try {
    const { service, user: adminUser } = await requireAdminService()
    const body = ActionSchema.parse(await request.json())

    if (body.action === 'update_status') {
      const { error } = await service
        .from('canonical_questions')
        .update({ status: body.status, updated_at: new Date().toISOString() })
        .eq('canonical_question_id', body.canonicalQuestionId)
      if (error) return json({ message: '更新题目状态失败。' }, { status: 500 })
      return json({ ok: true })
    }

    if (body.action === 'review_duplicate') {
      const { data: candidate, error: readErr } = await service
        .from('question_duplicate_candidates')
        .select('id, canonical_question_id, candidate_canonical_question_id')
        .eq('id', body.candidateId)
        .maybeSingle()
      if (readErr || !candidate) return json({ message: '未找到近重复候选记录。' }, { status: 404 })

      const { error: updateErr } = await service
        .from('question_duplicate_candidates')
        .update({
          review_status: body.decision,
          reviewed_by: adminUser.id,
          reviewed_at: new Date().toISOString()
        })
        .eq('id', body.candidateId)
      if (updateErr) return json({ message: '审核状态更新失败。' }, { status: 500 })

      if (body.decision === 'confirmed_equivalent') {
        await service.from('question_identity_aliases').upsert({
          source_kind: 'ai_generated',
          source_question_id: candidate.candidate_canonical_question_id,
          canonical_question_id: candidate.canonical_question_id,
          equivalence_type: 'confirmed_equivalent',
          confirmed_by: adminUser.id,
          notes: 'Confirmed equivalent via admin review'
        }, { onConflict: 'source_kind,source_question_id' })
        await service
          .from('canonical_questions')
          .update({ status: 'archived', is_shareable: false, updated_at: new Date().toISOString() })
          .eq('canonical_question_id', candidate.candidate_canonical_question_id)
      }

      return json({ ok: true })
    }

    const backfill = await backfillHistoricalCompletions(service, {
      limit: body.limit ?? 200,
      userId: body.userId,
      cursor: body.cursor
    })
    return json({ ok: true, backfill })
  } catch (error) {
    return adminApiError(error, '共享题库操作失败。')
  }
}
