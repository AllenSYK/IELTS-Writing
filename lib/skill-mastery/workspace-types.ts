import type { SkillId, SkillTask } from './catalog'

export type SkillStatus = 'weak' | 'consolidating' | 'mastered'
export type SkillState = {
  skill_id: SkillId
  status: SkillStatus
  due_at: string | null
  coverage: { questionTypes: number; independentDates: number; transfer: number; correctQuestions: number }
}
export type ErrorGroup = {
  pattern_id: string
  skill_id: SkillId
  label: string
  task_type: SkillTask | null
  occurrences: number
  last_seen: string
  due_at: string | null
}
export type ErrorOccurrence = {
  id: number
  essay_id: string | null
  attempt_id: string | null
  task_type: string | null
  source_prompt: string | null
  question_id: string | null
  occurred_at: string
  source_start: number | null
  source_end: number | null
  paragraph: number | null
  original: string
  correction: string | null
  explanation: string
  delete_suggestion: boolean
}
export type SkillWorkspaceData = { states: SkillState[]; groups: ErrorGroup[]; asOf: number }
