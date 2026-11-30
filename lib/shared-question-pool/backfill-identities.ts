import type { SupabaseClient } from '@supabase/supabase-js'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { bankWritingQuestion, SkillQuestionSelect, type BankQuestion } from '@/lib/skill-mastery/question-bank'
import { hasTask1IdentityData } from './canonical'
import { registerQuestionIdentity } from './identity'
import { builtInQuestionsFor, bankSourceKind } from './sources'

export async function backfillSourceIdentities(
  service: SupabaseClient, source: 'paper' | 'ai' | 'built_in', limit: number, after?: string
) {
  const registered: string[] = []
  const unmatched: string[] = []
  let scannedIds: string[]
  const record = async (question: WritingQuestion, table: string, kind: Parameters<typeof registerQuestionIdentity>[1]['sourceKind']) => {
    if (!['task1', 'task2'].includes(question.taskType) || !question.questionType ||
      (question.taskType === 'task1' && !hasTask1IdentityData(question))) {
      unmatched.push(question.id)
      return
    }
    const identity = await registerQuestionIdentity(service, { question, sourceId: question.id, sourceKind: kind, sourceTable: table })
    registered.push(identity.canonicalQuestionId)
  }

  if (source === 'paper') {
    let query = service.from('past_paper_questions').select(SkillQuestionSelect).order('id').limit(limit)
    if (after) query = query.gt('id', after)
    const { data, error } = await query.overrideTypes<BankQuestion[], { merge: false }>()
    if (error) throw error
    scannedIds = data.map(row => row.id)
    for (const row of data) {
      let question: WritingQuestion
      try { question = bankWritingQuestion(row) } catch {
        unmatched.push(row.id)
        continue
      }
      await record(question, 'past_paper_questions', bankSourceKind(row.source_type))
    }
  } else if (source === 'ai') {
    let query = service.from('ai_writing_questions').select('id,question').order('id').limit(limit)
    if (after) query = query.gt('id', after)
    const { data, error } = await query
    if (error) throw error
    scannedIds = data.map(row => String(row.id))
    for (const row of data) {
      if (!row.question || typeof row.question !== 'object') {
        unmatched.push(row.id)
        continue
      }
      await record({ ...row.question, id: row.id } as WritingQuestion, 'ai_writing_questions', 'ai_generated')
    }
  } else {
    const questions = [...builtInQuestionsFor('task1'), ...builtInQuestionsFor('task2')]
      .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      .filter(question => !after || question.id > after).slice(0, limit)
    scannedIds = questions.map(question => question.id)
    for (const question of questions) await record(question, 'built_in_questions', 'authorized_public')
  }
  return { scanned: scannedIds.length, registered: registered.length, unmatched, nextCursor: scannedIds.length === limit ? scannedIds.at(-1) : undefined }
}
