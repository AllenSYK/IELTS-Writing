import type { SupabaseClient } from '@supabase/supabase-js'
import { allQuestions, getQuestionById, type WritingQuestion } from '@/lib/ielts-questions'
import { fallbackTask1Questions } from '@/lib/task1-fallback-questions'
import { writingQuestionFromPastPaper } from '@/lib/past-paper-practice'
import { SkillQuestionSelect, type BankQuestion } from '@/lib/skill-mastery/question-bank'
import type { QuestionSourceKind } from './canonical'

export type QuestionSource = {
  question: WritingQuestion
  kind: QuestionSourceKind
  table: string
}

export const BuiltInTask1Questions: WritingQuestion[] = fallbackTask1Questions.map(question => ({
  id: question.id, taskType: 'task1', title: question.title, promptLead: question.prompt, promptDetail: question.instructions,
  questionType: (question.chartType === 'line_graph' ? 'line_chart' : question.chartType) as WritingQuestion['questionType'], trainingType: 'academic',
  durationMinutes: 20, wordTarget: 150, generatedSource: 'local-template',
  chartSpec: question.chartSpec, processSpec: question.processSpec, mapSpec: question.mapSpec
}))

export function builtInQuestion(id: string) {
  return getQuestionById(id) ?? BuiltInTask1Questions.find(q => q.id === id)
}

export function builtInQuestionsFor(taskType: WritingQuestion['taskType']) {
  return [...BuiltInTask1Questions, ...allQuestions].filter(q => q.taskType === taskType)
}

export function bankSourceKind(type: string): QuestionSourceKind {
  return ['curated', 'platform_curated', 'user_submitted', 'other'].includes(type) ? 'authorized_public' : 'real_exam'
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function lookupQuestionSource(service: SupabaseClient, userId: string, id: string, historical = false): Promise<QuestionSource | null> {
  const builtIn = builtInQuestion(id)
  if (builtIn) return { question: builtIn, kind: 'authorized_public', table: 'built_in_questions' }

  if (uuid.test(id) || id.startsWith('upload-')) {
    const realId = id.replace(/^upload-/, '')
    if (!uuid.test(realId)) return null
    const [paper, upload] = await Promise.all([
      service.from('past_paper_questions').select(SkillQuestionSelect + ',status,is_visible')
        .eq('id', realId).maybeSingle().overrideTypes<BankQuestion & { status: string; is_visible: boolean }, { merge: false }>(),
      service.from('writing_task_uploads').select('confirmed_question')
        .eq('id', realId).eq('user_id', userId).eq('status', 'confirmed').maybeSingle()
    ])
    if (paper.error || upload.error) throw paper.error ?? upload.error
    if (upload.data?.confirmed_question) return {
      question: upload.data.confirmed_question as WritingQuestion, kind: 'private_upload', table: 'writing_task_uploads'
    }
    const row = paper.data
    if (row && (historical || (row.status === 'published' && row.is_visible))) {
      try {
        return {
          question: writingQuestionFromPastPaper({
            id: row.id, taskType: row.task_type, title: row.title, questionText: row.question_text,
            task1VisualTypes: row.task1_visual_types, task1VisualData: row.task1_visual_data, task2QuestionType: row.task2_question_type
          }),
          kind: bankSourceKind(row.source_type),
          table: 'past_paper_questions'
        }
      } catch { return null }
    }
  }

  if (/^AI-T[12]-[0-9a-f]{64}$/.test(id)) {
    const { data, error } = await service.from('ai_writing_questions').select('question').eq('id', id).maybeSingle()
    if (error) throw error
    if (data?.question) return { question: data.question as WritingQuestion, kind: 'ai_generated', table: 'ai_writing_questions' }
  }

  const { data, error } = await service.from('canonical_questions')
    .select('question_payload,source_kind,source_table').eq('source_record_id', id)
    .neq('source_kind', 'private_upload').limit(8)
  if (error) throw error
  const matches = (data ?? []).filter(row => row.question_payload?.id === id &&
    (row.source_table === 'built_in_questions' || row.source_table === 'ai_writing_questions'))
  if (matches.length !== 1) return null
  return { question: matches[0].question_payload as WritingQuestion,
    kind: matches[0].source_kind as QuestionSourceKind, table: String(matches[0].source_table) }
}
