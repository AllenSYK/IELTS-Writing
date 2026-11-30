import type { WritingQuestion } from '@/lib/ielts-questions'
import { normalizeTask2EssayType, type PromptSelection } from '@/lib/writing-options'
import { validateMapSchemaStrict } from '@/lib/validators/mapSchema'
import { Task1ChartSpecSchema, Task1ProcessSpecSchema } from '@/lib/task1-chart-schema'
import type { QuestionSourceKind } from './canonical'

export type PoolValidationResult =
  | { ok: true; sourceKind: QuestionSourceKind; isShareable: boolean }
  | { ok: false; reason: string }

export function matchesSelectionRequirements(
  question: WritingQuestion,
  taskType: 'task1' | 'task2',
  selection: PromptSelection
): boolean {
  if (question.taskType !== taskType) return false

  if (taskType === 'task2') {
    const type = question.questionType === 'opinion' ? 'agree_disagree'
      : question.questionType === 'discussion' ? 'discussion_opinion' : normalizeTask2EssayType(question.questionType)
    return type !== 'random' && (selection.task2EssayType === 'random' || type === selection.task2EssayType)
  }

  if (taskType === 'task1') {
    if (selection.task1ChartType !== 'random' && question.questionType !== selection.task1ChartType) return false
    if (selection.task1ChartType === 'mixed_charts' && selection.task1Subtype === 'two_pies') {
      const charts = question.chartSpec?.charts
      return question.chartSpec?.kind === 'mixed'
        && Array.isArray(charts)
        && charts.length === 2
        && charts.every((chart) => chart.chartType === 'pie')
    }
  }

  return true
}

export function validateQuestionForSharedPool(
  question: WritingQuestion,
  options: {
    expectedTaskType?: 'task1' | 'task2'
    selection?: PromptSelection
    sourceKind?: QuestionSourceKind
  } = {}
): PoolValidationResult {
  const sourceKind: QuestionSourceKind = options.sourceKind
    ?? (question.generatedSource === 'user_upload'
      ? 'private_upload'
      : question.generatedSource === 'ai'
        ? 'ai_generated'
        : 'authorized_public')

  if (sourceKind === 'private_upload' || question.generatedSource === 'user_upload' || question.structuredData?.uploadedTaskId) {
    return { ok: false, reason: 'private_upload_not_shareable' }
  }

  if (question.taskType !== 'task1' && question.taskType !== 'task2') {
    return { ok: false, reason: 'invalid_task_type' }
  }
  if (options.expectedTaskType && question.taskType !== options.expectedTaskType) {
    return { ok: false, reason: 'task_type_mismatch' }
  }

  const promptText = [question.promptLead, question.promptDetail].filter(Boolean).join('\n').trim()
  if (promptText.length < 20) {
    return { ok: false, reason: 'prompt_too_short' }
  }

  // Local fallback templates must never be archived as AI-generated shared pool questions.
  if (question.generatedSource === 'local-template' && sourceKind === 'ai_generated') {
    return { ok: false, reason: 'local_template_not_ai' }
  }

  if (question.taskType === 'task1' && question.questionType !== 'letter') {
    const hasVisual = Boolean(question.chartSpec || question.mapSpec || question.processSpec)
    if (!hasVisual) {
      return { ok: false, reason: 'task1_visual_missing' }
    }

    if (question.mapSpec) {
      try {
        validateMapSchemaStrict(question.mapSpec)
      } catch {
        return { ok: false, reason: 'task1_map_spec_invalid' }
      }
    }

    if (question.processSpec) {
      const parsedProcess = Task1ProcessSpecSchema.safeParse(question.processSpec)
      if (!parsedProcess.success) {
        return { ok: false, reason: 'task1_process_spec_invalid' }
      }
    }

    if (question.chartSpec) {
      const parsedChart = Task1ChartSpecSchema.safeParse(question.chartSpec)
      if (!parsedChart.success) {
        return { ok: false, reason: 'task1_chart_spec_invalid' }
      }
      const chart = parsedChart.data
      if ((chart.kind === 'line' || chart.kind === 'bar') && (!chart.xAxis?.categories?.length || !chart.series?.length)) {
        return { ok: false, reason: 'task1_cartesian_chart_empty' }
      }
      if (chart.kind === 'pie' && (!chart.pieData || chart.pieData.length < 2)) {
        return { ok: false, reason: 'task1_pie_chart_empty' }
      }
      if (chart.kind === 'table' && (!chart.tableData?.columns?.length || !chart.tableData?.rows?.length)) {
        return { ok: false, reason: 'task1_table_empty' }
      }
      if (chart.kind === 'mixed' && (!chart.charts || chart.charts.length < 2)) {
        return { ok: false, reason: 'task1_mixed_chart_incomplete' }
      }
    }
  }

  if (options.selection && !matchesSelectionRequirements(question, question.taskType, options.selection)) {
    return { ok: false, reason: 'selection_composition_mismatch' }
  }

  return { ok: true, sourceKind, isShareable: true }
}
