import type { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { duplicateLevel, questionFeatures, type QuestionFeatures } from './fingerprints'
import { type ImportLine } from './import'

type Service = ReturnType<typeof createSupabaseServiceRoleClient>
type Duplicate = {
  level: 'exact' | 'structure' | 'similar'
  id?: string
  row?: number
  title: string
  questionText: string
}

export async function buildImportPreview(service: Service, lines: ImportLine[], similarity: boolean) {
  const corpus: Array<{ id: string; title: string; questionText: string; features: QuestionFeatures }> = []
  let cursor: string | undefined
  const taskTypes = [...new Set(lines.flatMap((line) => line.question ? [line.question.taskType] : []))]
  if (taskTypes.length) {
    for (;;) {
      let query = service.from('past_paper_questions')
        .select('id, title, task_type, question_text, task1_visual_types, task1_visual_data, task2_question_type, topics')
        .in('task_type', taskTypes).eq('status', 'published').eq('is_visible', true)
        .order('id').limit(250)
      if (cursor) query = query.gt('id', cursor)
      const { data, error } = await query
      if (error) throw error
      if (!data?.length) break
      for (const row of data) {
        corpus.push({
          id: row.id, title: row.title, questionText: row.question_text,
          features: questionFeatures({
            taskType: row.task_type, questionText: row.question_text, task1VisualTypes: row.task1_visual_types,
            task1VisualData: row.task1_visual_data, task2QuestionType: row.task2_question_type, topics: row.topics
          })
        })
      }
      cursor = data.at(-1)?.id
      if (data.length < 250) break
    }
  }

  const previous: Array<{ row: number; title: string; questionText: string; features: QuestionFeatures }> = []
  return lines.map((line) => {
    const duplicates: Duplicate[] = []
    if (line.features && line.question) {
      const order = { exact: 0, structure: 1, similar: 2 }
      for (const candidate of [...corpus, ...previous]) {
        const level = duplicateLevel(line.features, candidate.features, similarity)
        if (!level) continue
        duplicates.push({
          level, ...('id' in candidate ? { id: candidate.id } : { row: candidate.row }),
          title: candidate.title, questionText: candidate.questionText
        })
      }
      duplicates.sort((a, b) => order[a.level] - order[b.level])
      previous.push({ row: line.row, title: line.question.title, questionText: line.question.questionText, features: line.features })
    }
    return { ...line, duplicates: duplicates.slice(0, 10) }
  })
}
