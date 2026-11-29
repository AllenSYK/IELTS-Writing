import {
  Task1ChartTypes,
  Task2EssayTypes,
  Task2Topics,
  normalizeTask1ChartType,
  normalizeTask1Subtype,
  normalizeTask2EssayType,
  normalizeTask2Topic,
  selectedTask1SubtypeOptions,
  type PromptSelection
} from '@/lib/writing-options'

export function normalizePromptSelection(input: Partial<Record<keyof PromptSelection, unknown>>): PromptSelection {
  const task1ChartType = normalizeTask1ChartType(input.task1ChartType === 'line_graph' ? 'line_chart' : input.task1ChartType)
  const task1Subtype = normalizeTask1Subtype(input.task1Subtype)
  return {
    task1ChartType,
    task1Subtype: (selectedTask1SubtypeOptions(task1ChartType) as readonly string[]).includes(task1Subtype)
      ? task1Subtype : 'random',
    task2EssayType: normalizeTask2EssayType(input.task2EssayType),
    task2Topic: normalizeTask2Topic(input.task2Topic)
  }
}

export function resolvePromptRandomness(
  taskType: 'task1' | 'task2',
  selection: PromptSelection,
  pickIndex: (length: number) => number
): PromptSelection {
  function pick<T extends string>(values: readonly T[], current: T): T {
    return current === 'random' && values.length > 1 ? values[1 + pickIndex(values.length - 1)] : current
  }

  if (taskType === 'task1') {
    const task1ChartType = pick(Task1ChartTypes, selection.task1ChartType)
    return {
      ...selection,
      task1ChartType,
      task1Subtype: pick(selectedTask1SubtypeOptions(task1ChartType), selection.task1Subtype)
    }
  }
  return {
    ...selection,
    task2EssayType: pick(Task2EssayTypes, selection.task2EssayType),
    task2Topic: pick(Task2Topics, selection.task2Topic)
  }
}
