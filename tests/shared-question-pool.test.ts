import test from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WritingQuestion } from '../lib/ielts-questions'
import type { WritingRecord } from '../lib/writing-record-types'
import {
  canonicalIdentityForQuestion,
  buildCanonicalPayload,
  findNearDuplicateCandidates,
  normalizeCanonicalText
} from '../lib/shared-question-pool/canonical'
import { validateQuestionForSharedPool } from '../lib/shared-question-pool/validator'
import { selectOrGenerateSharedQuestion } from '../lib/shared-question-pool/pool'
import {
  backfillHistoricalCompletions,
  extractSubmittedTasksFromRecord,
  recordWritingSubmissionCompletions
} from '../lib/shared-question-pool/completions'

function sampleTask2(overrides: Partial<WritingQuestion> = {}): WritingQuestion {
  return {
    id: 'ai-task2-temp',
    taskType: 'task2',
    questionType: 'opinion',
    title: 'Public transport investment',
    promptLead: 'Some people believe governments should spend more money on railways than on roads.',
    promptDetail: 'To what extent do you agree or disagree? Give reasons for your answer.',
    durationMinutes: 40,
    wordTarget: 250,
    topic: 'transport',
    generatedSource: 'ai',
    ...overrides
  }
}

function sampleTask1Line(overrides: Partial<WritingQuestion> = {}): WritingQuestion {
  return {
    id: 'ai-task1-temp',
    taskType: 'task1',
    questionType: 'line_chart',
    title: 'Solar electricity output 2010-2020',
    promptLead: 'The line graph shows solar electricity output in three countries between 2010 and 2020.',
    promptDetail: 'Summarise the information by selecting and reporting the main features.',
    durationMinutes: 20,
    wordTarget: 150,
    generatedSource: 'ai',
    chartSpec: {
      kind: 'line',
      title: 'Solar electricity output (GWh)',
      xAxis: { label: 'Year', categories: ['2010', '2015', '2020'] },
      yAxis: { label: 'Output', unit: 'GWh' },
      series: [
        { id: 'a', name: 'Country A', values: [120, 240, 410] },
        { id: 'b', name: 'Country B', values: [80, 150, 290] }
      ]
    },
    ...overrides
  }
}

type CanonicalRow = {
  canonical_question_id: string
  short_code: string
  fingerprint: string
  task_type: 'task1' | 'task2'
  question_type: string
  subtype: string | null
  topic: string | null
  source_kind: string
  is_shareable: boolean
  is_valid: boolean
  status: 'active' | 'quarantined' | 'archived'
  prompt_text: string
  question_payload: WritingQuestion
}

function createInMemorySharedPoolService() {
  const canonicals = new Map<string, CanonicalRow>()
  const byFingerprint = new Map<string, string>()
  const aliases = new Map<string, { source_kind: string; source_question_id: string; canonical_question_id: string }>()
  const completions = new Map<string, { user_id: string; canonical_question_id: string; completion_count: number; latest_attempt_id: string }>()
  const completionEvents = new Map<string, { user_id: string; attempt_id: string; task_type: string; canonical_question_id: string }>()
  const unmatched = new Map<string, { writing_record_id: string; task_type: string; reason: string }>()
  const poolEvents: Array<Record<string, unknown>> = []
  const duplicateCandidates: Array<Record<string, unknown>> = []
  const writingRecords: Array<Record<string, unknown>> = []

  const service = {
    _state: { canonicals, aliases, completions, completionEvents, unmatched, poolEvents, duplicateCandidates, writingRecords },
    async rpc(name: string, params: Record<string, unknown>) {
      if (name === 'load_automatic_question_exclusions') {
        const canonicalIds = [...completions.values()].filter((r) => r.user_id === params.p_user_id)
          .map((r) => r.canonical_question_id)
        const sourceQuestionIds = [...aliases.values()].filter((r) => canonicalIds.includes(r.canonical_question_id))
          .map((r) => r.source_question_id)
        return { data: { canonicalIds, sourceQuestionIds, reservedCanonicalIds: [], task2Prompts: canonicalIds.map(id => canonicals.get(id)?.prompt_text).filter(Boolean) }, error: null }
      }
      if (name === 'claim_shared_question_generation' || name === 'reserve_shared_pool_question') {
        return { data: true, error: null }
      }
      if (name === 'release_shared_question_generation' || name === 'release_shared_question_reservation') {
        return { data: null, error: null }
      }
      if (name === 'register_task1_question_identity' || name === 'register_task2_question_identity') {
        const question = params.p_question as WritingQuestion
        const identity = canonicalIdentityForQuestion(question)
        const existing = question.taskType === 'task2' ? [...canonicals.values()].find(row => row.task_type === 'task2' &&
          normalizeCanonicalText(row.prompt_text) === normalizeCanonicalText(String(params.p_prompt))) : undefined
        params = { ...params, p_fingerprint: existing?.fingerprint ?? identity.fingerprint,
          p_canonical_question_id: identity.canonicalQuestionId, p_short_code: identity.shortCode,
          p_task_type: question.taskType, p_question_type: question.questionType,
          p_prompt_text: params.p_prompt, p_question_payload: question,
          p_source_record_id: params.p_source_id, p_is_shareable: params.p_shareable }

        const fp = String(params.p_fingerprint)
        const existingId = byFingerprint.get(fp)
        if (existingId) {
          const existing = canonicals.get(existingId)!
          if (params.p_source_record_id) {
            const key = `${params.p_source_kind}:${params.p_source_record_id}`
            if (!aliases.has(key)) {
              aliases.set(key, {
                source_kind: String(params.p_source_kind),
                source_question_id: String(params.p_source_record_id),
                canonical_question_id: existingId
              })
            }
          }
          return { data: [{ canonical_question_id: existing.canonical_question_id, short_code: existing.short_code, was_created: false }], error: null }
        }
        const id = String(params.p_canonical_question_id)
        const code = String(params.p_short_code)
        const shareable = params.p_source_kind === 'private_upload' ? false : Boolean(params.p_is_shareable)
        const row: CanonicalRow = {
          canonical_question_id: id,
          short_code: code,
          fingerprint: fp,
          task_type: params.p_task_type as 'task1' | 'task2',
          question_type: String(params.p_question_type),
          subtype: params.p_subtype ? String(params.p_subtype) : null,
          topic: params.p_topic ? String(params.p_topic) : null,
          source_kind: String(params.p_source_kind),
          is_shareable: shareable,
          is_valid: Boolean(params.p_is_valid ?? true),
          status: 'active',
          prompt_text: String(params.p_prompt_text ?? ''),
          question_payload: params.p_question_payload as WritingQuestion
        }
        canonicals.set(id, row)
        byFingerprint.set(fp, id)
        if (params.p_source_record_id) {
          aliases.set(`${params.p_source_kind}:${params.p_source_record_id}`, {
            source_kind: String(params.p_source_kind),
            source_question_id: String(params.p_source_record_id),
            canonical_question_id: id
          })
        }
        return { data: [{ canonical_question_id: id, short_code: code, was_created: true }], error: null }
      }

      if (name === 'draw_shared_pool_question') {
        const userId = String(params.p_user_id)
        const excludeIds = new Set((params.p_exclude_canonical_ids as string[] | undefined) ?? [])
        const userCompletedIds = new Set<string>()
        for (const comp of completions.values()) {
          if (comp.user_id === userId) userCompletedIds.add(comp.canonical_question_id)
        }
        // Cross-source alias propagation
        for (const alias of aliases.values()) {
          if (userCompletedIds.has(alias.canonical_question_id)) {
            for (const other of aliases.values()) {
              if (other.source_question_id === alias.source_question_id) {
                userCompletedIds.add(other.canonical_question_id)
              }
            }
          }
        }
        const match = [...canonicals.values()].find((row) =>
          row.task_type === params.p_task_type &&
          row.source_kind === (params.p_source_kind ?? 'ai_generated') &&
          row.is_shareable &&
          row.is_valid &&
          row.status === 'active' &&
          (!params.p_question_type || row.question_type === params.p_question_type) &&
          (!params.p_subtype || row.subtype === params.p_subtype) &&
          (!params.p_topic || row.topic === params.p_topic) &&
          !excludeIds.has(row.canonical_question_id) &&
          !userCompletedIds.has(row.canonical_question_id)
        )
        return { data: match ? [match] : [], error: null }
      }

      if (name === 'record_user_question_completion') {
        const eventKey = `${params.p_user_id}:${params.p_attempt_id}:${params.p_task_type}`
        const compKey = `${params.p_user_id}:${params.p_canonical_question_id}`
        if (completionEvents.has(eventKey)) {
          const existing = completions.get(compKey)
          return { data: [{ completion_count: existing?.completion_count ?? 1, inserted_event: false }], error: null }
        }
        completionEvents.set(eventKey, {
          user_id: String(params.p_user_id),
          attempt_id: String(params.p_attempt_id),
          task_type: String(params.p_task_type),
          canonical_question_id: String(params.p_canonical_question_id)
        })
        const prev = completions.get(compKey)
        const nextCount = (prev?.completion_count ?? 0) + 1
        completions.set(compKey, {
          user_id: String(params.p_user_id),
          canonical_question_id: String(params.p_canonical_question_id),
          completion_count: nextCount,
          latest_attempt_id: String(params.p_attempt_id)
        })
        return { data: [{ completion_count: nextCount, inserted_event: true }], error: null }
      }

      throw new Error(`Unexpected RPC ${name}`)
    },
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = []
      const sortColumns: string[] = []
      let rowLimit: number | undefined
      const builder: Record<string, unknown> = {
        select() { return builder },
        eq(col: string, val: unknown) { filters.push((row) => row[col] === val); return builder },
        neq(col: string, val: unknown) { filters.push((row) => row[col] !== val); return builder },
        in(col: string, vals: unknown[]) { filters.push((row) => vals.includes(row[col])); return builder },
        not(col: string, _op: string, val: unknown) { filters.push((row) => row[col] !== val); return builder },
        order(column: string) { sortColumns.push(column); return builder },
        overrideTypes() { return builder },
        limit(count: number) { rowLimit = count; return builder },
        or(expression: string) {
          const match = /^submitted_at\.gt\.([^,]+),and\(submitted_at\.eq\.\1,id\.gt\.([^)]+)\)$/.exec(expression)
          assert.ok(match, expression)
          const [, date, id] = match
          filters.push((row) => String(row.submitted_at) > date
            || (row.submitted_at === date && String(row.id) > id))
          return builder
        },
        async maybeSingle() {
          const rows = resolveTable(table).filter((r) => filters.every((f) => f(r)))
          return { data: rows[0] ?? null, error: null }
        },
        async insert(payload: Record<string, unknown>) {
          if (table === 'shared_question_pool_events') poolEvents.push(payload)
          return { data: payload, error: null }
        },
        async upsert(payload: Record<string, unknown>) {
          if (table === 'question_duplicate_candidates') duplicateCandidates.push(payload)
          if (table === 'question_completion_backfill_unmatched') {
            unmatched.set(`${payload.writing_record_id}:${payload.task_type}`, {
              writing_record_id: String(payload.writing_record_id),
              task_type: String(payload.task_type),
              reason: String(payload.reason)
            })
          }
          return { data: payload, error: null }
        },
        then(resolve: (val: { data: unknown[]; error: null }) => void) {
          const rows = resolveTable(table).filter((r) => filters.every((f) => f(r)))
          rows.sort((a, b) => sortColumns.reduce(
            (order, column) => order || String(a[column]).localeCompare(String(b[column])), 0))
          resolve({ data: rows.slice(0, rowLimit), error: null })
        }
      }
      function resolveTable(name: string): Array<Record<string, unknown>> {
        if (name === 'user_question_completions') return [...completions.values()] as unknown as Array<Record<string, unknown>>
        if (name === 'question_identity_aliases') return [...aliases.values()] as unknown as Array<Record<string, unknown>>
        if (name === 'canonical_questions') return [...canonicals.values()] as unknown as Array<Record<string, unknown>>
        if (name === 'writing_records') return writingRecords
        return []
      }
      return builder
    }
  }

  return service as unknown as SupabaseClient & { _state: typeof service._state }
}

test('Canonicalization produces identical fingerprint across whitespace/key-order changes but distinguishes numeric/chart changes', () => {
  const q1 = sampleTask1Line()
  const q2 = sampleTask1Line({
    promptLead: '  The line graph shows   solar electricity output in three countries between 2010 and 2020. ',
    chartSpec: {
      series: [
        { values: [120, 240, 410], name: 'Country A', id: 'a' },
        { values: [80, 150, 290], name: 'Country B', id: 'b' }
      ],
      yAxis: { unit: 'GWh', label: 'Output' },
      xAxis: { categories: ['2010', '2015', '2020'], label: 'Year' },
      title: 'Solar electricity output (GWh)',
      kind: 'line'
    }
  })
  const q3ChangedData = sampleTask1Line({
    chartSpec: {
      ...q1.chartSpec!,
      series: [
        { id: 'a', name: 'Country A', values: [120, 245, 410] },
        { id: 'b', name: 'Country B', values: [80, 150, 290] }
      ]
    }
  })

  const id1 = canonicalIdentityForQuestion(q1)
  const id2 = canonicalIdentityForQuestion(q2)
  const id3 = canonicalIdentityForQuestion(q3ChangedData)

  assert.equal(id1.fingerprint, id2.fingerprint)
  assert.equal(id1.canonicalQuestionId, id2.canonicalQuestionId)
  assert.match(id1.canonicalQuestionId, /^Q-T1-[0-9a-f]{64}$/)
  assert.match(id1.shortCode, /^T1-[0-9A-F]{8}$/)
  assert.notEqual(id1.fingerprint, id3.fingerprint, 'Changing chart data must produce a distinct fingerprint')
  assert.equal(normalizeCanonicalText('  Hello\u00A0World  2025! '), 'hello world 2025!')
  assert.ok(JSON.stringify(buildCanonicalPayload(q1)).includes('solar electricity output'))
})

test('Validator enforces private upload isolation, rejects local-template fallback, and enforces Task 1 visual specs', () => {
  const privateCheck = validateQuestionForSharedPool(sampleTask2(), {
    expectedTaskType: 'task2',
    sourceKind: 'private_upload'
  })
  assert.equal(privateCheck.ok, false)

  const localTemplate = validateQuestionForSharedPool(sampleTask2({ generatedSource: 'local-template' }), {
    expectedTaskType: 'task2',
    sourceKind: 'ai_generated'
  })
  assert.equal(localTemplate.ok, false)

  const task1NoVisual = validateQuestionForSharedPool(sampleTask1Line({ chartSpec: undefined }), {
    expectedTaskType: 'task1',
    sourceKind: 'ai_generated'
  })
  assert.equal(task1NoVisual.ok, false)

  const task1Valid = validateQuestionForSharedPool(sampleTask1Line(), {
    expectedTaskType: 'task1',
    sourceKind: 'ai_generated'
  })
  assert.equal(task1Valid.ok, true)
})

test('Shared pool lifecycle: User A generates & archives immediately -> User B reuses with 0 AI calls -> Permanent exclusion after completion', async () => {
  const service = createInMemorySharedPoolService()
  let aiCallCount = 0
  const selection = { task1ChartType: 'random' as const, task1Subtype: 'random' as const, task2EssayType: 'agree_disagree' as const, task2Topic: 'transport' as const }

  // 1. User A misses empty pool -> 1 AI call -> immediately archived in shared pool.
  const userAResult = await selectOrGenerateSharedQuestion({
    service,
    userId: '11111111-1111-4111-8111-111111111111',
    input: { taskType: 'task2', selection },
    generate: async () => {
      aiCallCount += 1
      return sampleTask2({ questionType: 'agree_disagree' })
    }
  })
  assert.equal(userAResult.reused, false)
  assert.equal(userAResult.aiCalls, 1)
  assert.equal(aiCallCount, 1)
  assert.equal(service._state.canonicals.size, 1)

  // 2. User B requests same criteria -> shared pool HIT with 0 AI calls, BEFORE User A submits!
  const userBResult = await selectOrGenerateSharedQuestion({
    service,
    userId: '22222222-2222-4222-8222-222222222222',
    input: { taskType: 'task2', selection },
    generate: async () => {
      aiCallCount += 1
      return sampleTask2({ questionType: 'agree_disagree', promptLead: 'Should never be called on pool hit.' })
    }
  })
  assert.equal(userBResult.reused, true)
  assert.equal(userBResult.aiCalls, 0)
  assert.equal(aiCallCount, 1, 'User B must reuse archived question with ZERO AI calls')
  assert.equal(userBResult.canonicalQuestionId, userAResult.canonicalQuestionId)

  // 3. User A submits essay -> permanently excluded from future draws for User A, while still not affecting User C.
  const recordA: WritingRecord = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    deviceId: 'web',
    taskType: 'task2',
    title: userAResult.question.title,
    prompt: `${userAResult.question.promptLead}\n${userAResult.question.promptDetail}`,
    promptLead: userAResult.question.promptLead,
    promptDetail: userAResult.question.promptDetail,
    questionId: userAResult.question.id,
    questionType: userAResult.question.questionType,
    essay: 'Railways offer sustainable long-term urban mobility...',
    originalEssay: 'Railways offer sustainable long-term urban mobility...',
    submittedAt: '2026-11-30T10:00:00.000Z',
    durationSeconds: 1800,
    wordCount: 270,
    evaluation: {
      overallBand: '7.0',
      bandEstimate: '7.0',
      feedback: ['Solid response.'],
      criteria: {
        taskResponse: { score: '7.0', feedback: 'Clear.' },
        coherenceCohesion: { score: '7.0', feedback: 'Cohesive.' },
        lexicalResource: { score: '7.0', feedback: 'Precise.' },
        grammaticalRangeAccuracy: { score: '7.0', feedback: 'Accurate.' }
      },
      overallFeedback: 'Solid response.',
      strengths: [],
      annotations: []
    }
  }
  const comp1 = await recordWritingSubmissionCompletions(service, '11111111-1111-4111-8111-111111111111', recordA)
  assert.deepEqual(comp1.recorded, [userAResult.canonicalQuestionId])

  // Idempotent duplicate submission with same attempt_id must not double increment completion_count.
  await recordWritingSubmissionCompletions(service, '11111111-1111-4111-8111-111111111111', recordA)
  const storedComp = service._state.completions.get(`11111111-1111-4111-8111-111111111111:${userAResult.canonicalQuestionId}`)
  assert.equal(storedComp?.completion_count, 1)

  // 4. User A requests again -> pool has no remaining uncompleted question for User A -> invokes AI for a genuinely new question!
  const userANext = await selectOrGenerateSharedQuestion({
    service,
    userId: '11111111-1111-4111-8111-111111111111',
    input: { taskType: 'task2', selection },
    generate: async () => {
      aiCallCount += 1
      return sampleTask2({
        questionType: 'agree_disagree',
        title: 'Urban congestion pricing',
        promptLead: 'Many major cities are introducing congestion charges for private vehicles during peak hours.',
        promptDetail: 'Do the advantages of this policy outweigh the disadvantages?'
      })
    }
  })
  assert.equal(userANext.reused, false)
  assert.equal(aiCallCount, 2)
  assert.notEqual(userANext.canonicalQuestionId, userAResult.canonicalQuestionId)

  // 5. If model keeps repeating User A's already completed question -> fails clearly instead of returning completed question!
  await assert.rejects(
    selectOrGenerateSharedQuestion({
      service,
      userId: '11111111-1111-4111-8111-111111111111',
      input: {
        taskType: 'task2',
        selection: { ...selection, task2Topic: 'education' }
      },
      generate: async () => sampleTask2({ questionType: 'agree_disagree' }) // exact duplicate of completed question
    }),
    /模型未生成新的未完成题目/
  )
})

test('Concurrent identical requests deduplicate via single-flight without double AI calls', async () => {
  const service = createInMemorySharedPoolService()
  let aiCalls = 0
  const selection = { task1ChartType: 'random' as const, task1Subtype: 'random' as const, task2EssayType: 'agree_disagree' as const, task2Topic: 'technology' as const }
  const run = () => selectOrGenerateSharedQuestion({
    service,
    userId: '55555555-5555-4555-8555-555555555555',
    input: { taskType: 'task2', selection },
    generate: async () => {
      aiCalls += 1
      await new Promise((r) => setTimeout(r, 25))
      return sampleTask2({ questionType: 'agree_disagree', topic: 'technology' })
    }
  })
  const [first, second] = await Promise.all([run(), run()])
  assert.equal(aiCalls, 1)
  assert.equal(first.canonicalQuestionId, second.canonicalQuestionId)
})

test('Full mock submission records BOTH Task 1 and Task 2 completions independently & preserves Task 1 chart payload', async () => {
  const service = createInMemorySharedPoolService()
  const t1 = sampleTask1Line()
  const t2 = sampleTask2()
  const mockRecord: WritingRecord = {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    deviceId: 'web',
    taskType: 'mock',
    title: 'Full IELTS Academic Writing Mock',
    prompt: 'Mock test',
    essay: 'Mock combined',
    originalEssay: 'Mock combined',
    submittedAt: '2026-11-30T11:00:00.000Z',
    durationSeconds: 3600,
    wordCount: 460,
    evaluation: {
      overallBand: '7.0',
      bandEstimate: '7.0',
      feedback: ['Solid response.'],
      criteria: {
        taskResponse: { score: '7.0', feedback: 'Good.' },
        coherenceCohesion: { score: '7.0', feedback: 'Good.' },
        lexicalResource: { score: '7.0', feedback: 'Good.' },
        grammaticalRangeAccuracy: { score: '7.0', feedback: 'Good.' }
      },
      overallFeedback: 'Well balanced.',
      strengths: [],
      annotations: []
    },
    components: {
      task1: {
        taskType: 'task1',
        title: t1.title,
        prompt: `${t1.promptLead}\n${t1.promptDetail}`,
        promptLead: t1.promptLead,
        promptDetail: t1.promptDetail,
        questionId: t1.id,
        questionType: t1.questionType,
        chartSpec: t1.chartSpec,
        essay: 'The line graph illustrates a substantial upward trend in solar output...',
        wordCount: 180,
        durationSeconds: 1200,
        evaluation: {
          overallBand: '6.5',
          bandEstimate: '6.5',
          feedback: ['Clear Task 1.'],
          criteria: {
            taskAchievement: { score: '6.5', feedback: 'Clear overview.' },
            coherenceCohesion: { score: '6.5', feedback: 'Logical.' },
            lexicalResource: { score: '6.5', feedback: 'Adequate.' },
            grammaticalRangeAccuracy: { score: '6.5', feedback: 'Mostly accurate.' }
          },
          overallFeedback: 'Clear Task 1.',
          strengths: [],
          annotations: []
        }
      },
      task2: {
        taskType: 'task2',
        title: t2.title,
        prompt: `${t2.promptLead}\n${t2.promptDetail}`,
        promptLead: t2.promptLead,
        promptDetail: t2.promptDetail,
        questionId: t2.id,
        questionType: t2.questionType,
        essay: 'Investing in rail networks provides cleaner mass transit...',
        wordCount: 280,
        durationSeconds: 2400,
        evaluation: {
          overallBand: '7.0',
      bandEstimate: '7.0',
      feedback: ['Solid response.'],
          criteria: {
            taskResponse: { score: '7.0', feedback: 'Developed.' },
            coherenceCohesion: { score: '7.0', feedback: 'Clear.' },
            lexicalResource: { score: '7.0', feedback: 'Strong.' },
            grammaticalRangeAccuracy: { score: '7.0', feedback: 'Controlled.' }
          },
          overallFeedback: 'Strong Task 2.',
          strengths: [],
          annotations: []
        }
      }
    }
  }

  const extracted = extractSubmittedTasksFromRecord(mockRecord)
  assert.equal(extracted.length, 2)
  assert.deepEqual(extracted[0].chartSpec, t1.chartSpec, 'Task 1 chartSpec must remain untouched')

  const result = await recordWritingSubmissionCompletions(service, '33333333-3333-4333-8333-333333333333', mockRecord)
  assert.equal(result.recorded.length, 2)
  assert.ok(result.recorded[0].startsWith('Q-T1-'))
  assert.ok(result.recorded[1].startsWith('Q-T2-'))
})

test('Historical backfill matches valid records and logs unmatchable rows without guessing', async () => {
  const service = createInMemorySharedPoolService()
  service._state.writingRecords.push(
    {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      user_id: '44444444-4444-4444-8444-444444444444',
      task_type: 'task2',
      processing_status: 'complete',
      title: 'Valid historical essay',
      prompt: 'Some people think remote work improves productivity while others disagree. Discuss both views.',
      original_essay: 'Remote work has transformed modern employment patterns...',
      record_data: { questionType: 'discussion' },
      submitted_at: '2026-10-12T08:00:00.000Z'
    },
    {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      user_id: '44444444-4444-4444-8444-444444444444',
      task_type: 'task2',
      processing_status: 'partial',
      title: 'Corrupted legacy row',
      prompt: '',
      original_essay: '',
      record_data: {},
      submitted_at: '2026-10-12T08:00:00.000Z'
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      user_id: '44444444-4444-4444-8444-444444444444',
      task_type: 'task2',
      processing_status: 'failed',
      title: 'Failed historical essay',
      prompt: 'Should local governments invest more in public transport infrastructure?',
      original_essay: 'An essay submitted for scoring that failed.',
      record_data: { questionType: 'opinion' },
      submitted_at: '2026-10-12T08:00:00.000Z'
    }
  )

  const summary = await backfillHistoricalCompletions(service, { limit: 1 })
  assert.equal(summary.scannedRecords, 1)
  assert.equal(summary.recordedCompletions, 1)
  assert.equal(summary.unmatchedRecords, 0)
  assert.equal(summary.nextCursor?.id, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
  const next = await backfillHistoricalCompletions(service, { limit: 2, cursor: summary.nextCursor })
  assert.equal(next.scannedRecords, 1)
  assert.equal(next.recordedCompletions, 0)
  assert.equal(next.unmatchedRecords, 1)
  assert.equal(next.nextCursor, undefined)
  assert.equal(service._state.unmatched.size, 1)
})

test('Near-duplicate detector flags highly overlapping prompts for review without auto-merging', () => {
  const candidates = findNearDuplicateCandidates(
    'Some people believe governments should spend more money on railways than on roads. To what extent do you agree or disagree?',
    'Q-T2-aaa',
    [
      {
        canonicalQuestionId: 'Q-T2-bbb',
        promptText: 'Some people think governments should spend more money on railways than on roads. To what extent do you agree or disagree?'
      },
      {
        canonicalQuestionId: 'Q-T2-ccc',
        promptText: 'Public museums and art galleries should be free for all visitors regardless of age or nationality.'
      }
    ]
  )
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].canonicalQuestionId, 'Q-T2-bbb')
  assert.ok(candidates[0].similarity >= 0.78)
})

test('Task 1 v2 preserves meaningful case, units, Unicode symbols, and typed chart data', () => {
  const source = sampleTask1Line()
  const changed = (unit: string, caseChanged = false) => sampleTask1Line({
    promptLead: caseChanged ? source.promptLead.replace('solar', 'Solar') : source.promptLead,
    chartSpec: { ...source.chartSpec!, yAxis: { label: 'Output', unit } }
  })
  const fingerprint = (question: WritingQuestion) => canonicalIdentityForQuestion(question).fingerprint
  assert.notEqual(fingerprint(source), fingerprint(changed('gwh')))
  assert.notEqual(fingerprint(source), fingerprint(changed('ＧＷｈ')))
  assert.notEqual(fingerprint(source), fingerprint(changed('GWh', true)))
  assert.equal(canonicalIdentityForQuestion(source).canonicalizationVersion, 'canonical-v2')
  const chart = source.chartSpec!
  assert.notEqual(fingerprint(source), fingerprint(sampleTask1Line({
    chartSpec: { ...chart, xAxis: { ...chart.xAxis!, categories: [...chart.xAxis!.categories!].reverse() } }
  })))
})
