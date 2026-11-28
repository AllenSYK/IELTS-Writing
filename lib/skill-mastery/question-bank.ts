import type { SupabaseClient } from '@supabase/supabase-js'
import { digest } from '@/lib/question-bank/fingerprints'
import { writingQuestionFromPastPaper } from '@/lib/past-paper-practice'
import { buildSkillFeatures, QuestionFeatureVersion } from './features'

export type BankQuestion = {
  id: string
  task_type: string
  title: string
  question_text: string
  task1_visual_types: string[] | null
  task1_visual_data: Record<string, unknown> | null
  task2_question_type: string | null
  topics: string[]
  source_type: string
  difficulty: string | null
  updated_at: string
}
export const SkillQuestionSelect = 'id,task_type,title,question_text,task1_visual_types,task1_visual_data,task2_question_type,topics,source_type,difficulty,updated_at'

export function bankWritingQuestion(row: BankQuestion) {
  return writingQuestionFromPastPaper({
    id: row.id, taskType: row.task_type, title: row.title, questionText: row.question_text,
    task1VisualTypes: row.task1_visual_types, task1VisualData: row.task1_visual_data, task2QuestionType: row.task2_question_type
  })
}

export function bankQuestionFeatures(row: BankQuestion) {
  if (!['task1_academic', 'task1_general', 'task2'].includes(row.task_type)) return null
  let question
  try {
    question = bankWritingQuestion(row)
  } catch {
    return null
  }
  const vector = buildSkillFeatures(question)
  return {
    question_id: row.id, version: QuestionFeatureVersion,
    source_hash: digest([row.updated_at, question, row.topics, row.difficulty, row.source_type]),
    source_updated_at: row.updated_at,
    task_type: question.taskType, question_type: question.questionType, topics: row.topics,
    difficulty: row.difficulty === 'easy' ? .25 : row.difficulty === 'hard' ? .75 : .5,
    estimated_minutes: question.durationMinutes, supports_drill: question.questionType !== 'letter',
    source: row.source_type + ':structured_rules', reliability: question.taskType === 'task1' || row.task2_question_type ? .9 : .65,
    vector
  }
}

export async function saveBankFeatures(service: SupabaseClient, rows: BankQuestion[]) {
  const features = rows.flatMap((row) => {
    const feature = bankQuestionFeatures(row)
    return feature ? [feature] : []
  })
  if (features.length) {
    const { error } = await service.from('question_features').upsert(features, {
      onConflict: 'question_id,version,source_hash', ignoreDuplicates: true
    })
    if (error) throw new Error('Feature cache write failed')
  }
  return features.length
}

export async function cacheIntakeFeatures(
  service: SupabaseClient, batchId: string, rowNumbers?: number[]
) {
  let query = service.from('question_bank_lines').select('question_id')
    .eq('batch_id', batchId).in('state', ['created', 'linked']).not('question_id', 'is', null)
  if (rowNumbers?.length) query = query.in('row_no', rowNumbers)
  const { data, error } = await query
  if (error) throw new Error('Intake feature read failed')
  const ids = [...new Set(data.map(({ question_id }) => question_id as string))]
  for (let index = 0; index < ids.length; index += 50) {
    const { data: papers, error: lookupError } = await service.from('past_paper_questions')
      .select(SkillQuestionSelect).in('id', ids.slice(index, index + 50)).overrideTypes<BankQuestion[], { merge: false }>()
    if (lookupError) throw new Error('Question feature source read failed')
    await saveBankFeatures(service, papers)
  }
}
