import type { SupabaseClient } from '@supabase/supabase-js'
import { adaptiveOverview } from '@/lib/adaptive-learning/server'
import { calendarDistance } from '@/lib/adaptive-learning/scoring'
import { formatBeijingDate, formatBeijingDateTime, getBeijingDateKey, LEARNING_TIME_ZONE } from '@/lib/date-utils'
import { QuestionTypeLabels } from '@/lib/ielts-questions'
import { ErrorCategoryLabels } from '@/lib/error-notebook-types'

export type AnalyticsRange = '7' | '14' | '30' | 'all'

export type TaskSummaryReport = {
  taskLabel: string
  essayCount: number
  selectedCount: number
  averageBand: number | null
  latestBand: number | null
  highestBand: number | null
  criteria: Array<{ code: string; label: string; average: number | null }>
  typeBreakdown: Array<{ type: string; count: number; average: number }>
  trend: Array<{ date: string; average: number; count: number }>
}

export type AnalyticsReportPayload = {
  brandTitle: string
  reportTitle: string
  generatedAtBeijing: string
  generatedDateKey: string
  timeZone: string
  range: AnalyticsRange
  rangeLabel: string
  learnerLabel: string
  summary: {
    overallBand: number | null
    targetBand: number
    gapToTarget: number | null
    examDate: string | null
    daysToExam: number | null
    delta14d: number | null
    deltaWindowLabel: string
    totalGradedEssays: number
    mockCount: number
    stageLabel: string
  }
  task1: TaskSummaryReport
  task2: TaskSummaryReport
  prioritySkills: Array<{
    id: string
    label: string
    task: 'task1' | 'task2'
    masteryPercent: number
    statusLabel: string
  }>
  errorPatterns: Array<{
    title: string
    categoryLabel: string
    occurrences: number
    statusLabel: string
    lastSeenDate: string
  }>
  studyPlan: {
    configured: boolean
    weeklyScheduled: number
    weeklyCompleted: number
    todayRemainingMinutes: number
    sessionsPerWeek: number
    minutesPerSession: number
    recentCompletions: Array<{ date: string; title: string; minutes: number }>
  }
  recentEssays: Array<{
    date: string
    taskLabel: string
    title: string
    band: string
  }>
  recommendations: string[]
  completenessNote: string
  disclaimer: string
}

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  '7': '近 7 天',
  '14': '近 14 天',
  '30': '近 30 天',
  all: '全部记录'
}

const STAGE_LABELS: Record<string, string> = {
  foundation: '基础夯实期',
  development: '能力提升期',
  sprint: '考前冲刺期',
  exam: '考前模考期',
  maintenance: '稳定保持期'
}

const SKILL_STATUS_LABELS: Record<string, string> = {
  mastered: '已掌握',
  practicing: '训练中',
  review_due: '待复习',
  needs_attention: '需重点突破'
}

const ERROR_STATUS_LABELS: Record<string, string> = {
  active: '待攻克',
  improving: '改善中',
  mastered: '已掌握',
  archived: '已归档'
}

function round1(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 10) / 10
}

function labelQuestionType(raw: string): string {
  return (QuestionTypeLabels as Record<string, string>)[raw] ?? raw
}

function buildRecommendations(input: {
  overallBand: number | null
  targetBand: number
  daysToExam: number | null
  task1Avg: number | null
  task2Avg: number | null
  task1Criteria: Array<{ code: string; label: string; average: number | null }>
  task2Criteria: Array<{ code: string; label: string; average: number | null }>
  prioritySkills: Array<{ label: string; task: 'task1' | 'task2'; masteryPercent: number }>
  errorPatterns: Array<{ title: string; occurrences: number }>
}): string[] {
  const recs: string[] = []

  if (input.overallBand === null) {
    recs.push('先完成 1 篇 Task 1 与 1 篇 Task 2 正式写作批改，建立初始 IELTS 四项维度基线，系统即可生成针对性提分路径。')
    recs.push('在学习规划中设定目标分数与每周固定学习日（建议每周 3–4 次，每次 45 分钟），形成稳定输出节奏。')
    return recs
  }

  if (input.task2Avg !== null && input.task1Avg !== null) {
    if (input.task2Avg < input.task1Avg - 0.3) {
      recs.push(`Task 2 占写作总分 2/3 权重，当前均分（${input.task2Avg.toFixed(1)}）低于 Task 1（${input.task1Avg.toFixed(1)}），下阶段应将 65% 以上练习时间集中在大作文论证展开与结构连贯。`)
    } else if (input.task1Avg < input.task2Avg - 0.3) {
      recs.push(`Task 1 当前均分（${input.task1Avg.toFixed(1)}）明显滞后于 Task 2（${input.task2Avg.toFixed(1)}），建议优先补齐 Overview 概括与关键极值/趋势对比表达。`)
    }
  }

  const allCriteria = [
    ...input.task1Criteria.filter((c) => c.average !== null).map((c) => ({ ...c, scope: 'Task 1' })),
    ...input.task2Criteria.filter((c) => c.average !== null).map((c) => ({ ...c, scope: 'Task 2' }))
  ].sort((a, b) => (a.average ?? 9) - (b.average ?? 9))

  if (allCriteria[0] && allCriteria[0].average !== null) {
    recs.push(`四项评分中 ${allCriteria[0].scope} 的 ${allCriteria[0].label}（${allCriteria[0].code}，均分 ${allCriteria[0].average.toFixed(1)}）为当前首要短板，建议每次写完后先对照原文批注逐句改写该维度失分句。`)
  }

  if (input.prioritySkills.length > 0) {
    const topNames = input.prioritySkills.slice(0, 3).map((s) => `${s.label}（掌握度 ${s.masteryPercent}%）`).join('、')
    recs.push(`优先完成专项训练中的核心薄弱技能：${topNames}，待独立正确率连续达标后再进入综合模考。`)
  }

  if (input.errorPatterns.length > 0) {
    const topErr = input.errorPatterns[0]
    recs.push(`高频错题模式「${topErr.title}」已累计出现 ${topErr.occurrences} 次，建议在错题本中完成间隔复习，避免同类扣分反复出现。`)
  }

  if (input.daysToExam !== null && input.daysToExam <= 14) {
    recs.push(`距离目标考试仅剩 ${input.daysToExam} 天，建议每周安排 1–2 次 60 分钟完整双篇限时模考，重点稳定时间分配（Task 1 20 分钟 / Task 2 40 分钟）。`)
  } else if (input.overallBand < input.targetBand) {
    recs.push(`当前距目标分（${input.targetBand.toFixed(1)}）尚有 ${(input.targetBand - input.overallBand).toFixed(1)} 分差距，建议保持「专项训练 + 单篇精写 + 原文批注复盘」的闭环节奏。`)
  }

  return recs.slice(0, 5)
}

export async function buildAnalyticsReportPayload(
  db: SupabaseClient,
  userId: string,
  options: { range?: AnalyticsRange; learnerLabel?: string } = {}
): Promise<AnalyticsReportPayload> {
  const range: AnalyticsRange = options.range ?? '14'
  const now = new Date()

  const [overview, errorRes, recentRes] = await Promise.all([
    adaptiveOverview(db as never, userId, LEARNING_TIME_ZONE, range),
    db
      .from('error_notebook_patterns')
      .select('title, category, occurrence_count, status, last_seen_at')
      .eq('user_id', userId)
      .neq('status', 'archived')
      .order('occurrence_count', { ascending: false })
      .limit(8),
    db
      .from('writing_records')
      .select('id, task_type, title, overall_band, submitted_at, processing_status')
      .eq('user_id', userId)
      .order('submitted_at', { ascending: false })
      .limit(12)
  ])

  const task1Data = overview.analytics.tasks[0]
  const task2Data = overview.analytics.tasks[1]
  const totalGraded = (task1Data?.history?.count ?? 0) + (task2Data?.history?.count ?? 0)

  const overallBand = round1(overview.analytics.ability.overall?.raw ?? overview.analytics.overallHistory ?? null)
  const targetBand = overview.settings.target
  const gapToTarget = overallBand !== null ? Math.round((targetBand - overallBand) * 10) / 10 : null
  const daysToExam = overview.settings.examDate
    ? Math.max(0, calendarDistance(overview.settings.examDate, overview.today))
    : null

  const task1CriteriaCodes = [
    { code: 'TA', label: '任务完成度 (Task Achievement)' },
    { code: 'CC', label: '连贯与衔接 (Coherence & Cohesion)' },
    { code: 'LR', label: '词汇丰富度 (Lexical Resource)' },
    { code: 'GRA', label: '语法多样性与准确性 (Grammar)' }
  ]
  const task2CriteriaCodes = [
    { code: 'TR', label: '任务回应 (Task Response)' },
    { code: 'CC', label: '连贯与衔接 (Coherence & Cohesion)' },
    { code: 'LR', label: '词汇丰富度 (Lexical Resource)' },
    { code: 'GRA', label: '语法多样性与准确性 (Grammar)' }
  ]

  const task1: TaskSummaryReport = {
    taskLabel: 'Task 1 (小作文)',
    essayCount: task1Data?.history?.count ?? 0,
    selectedCount: task1Data?.selected?.count ?? 0,
    averageBand: round1(task1Data?.selected?.average.raw ?? task1Data?.history?.average.raw ?? null),
    latestBand: round1(task1Data?.history?.latest.raw ?? null),
    highestBand: round1(task1Data?.history?.highest.raw ?? null),
    criteria: task1CriteriaCodes.map((meta, idx) => ({
      ...meta,
      average: round1(task1Data?.selected?.criteria[idx] ?? task1Data?.history?.criteria[idx] ?? null)
    })),
    typeBreakdown: (task1Data?.types ?? []).map((item) => ({
      type: labelQuestionType(item.label),
      count: item.count,
      average: Math.round(item.raw * 10) / 10
    })),
    trend: (task1Data?.trend ?? []).map((pt) => ({
      date: pt.label,
      average: Math.round(pt.raw * 10) / 10,
      count: pt.count
    }))
  }

  const task2: TaskSummaryReport = {
    taskLabel: 'Task 2 (大作文)',
    essayCount: task2Data?.history?.count ?? 0,
    selectedCount: task2Data?.selected?.count ?? 0,
    averageBand: round1(task2Data?.selected?.average.raw ?? task2Data?.history?.average.raw ?? null),
    latestBand: round1(task2Data?.history?.latest.raw ?? null),
    highestBand: round1(task2Data?.history?.highest.raw ?? null),
    criteria: task2CriteriaCodes.map((meta, idx) => ({
      ...meta,
      average: round1(task2Data?.selected?.criteria[idx] ?? task2Data?.history?.criteria[idx] ?? null)
    })),
    typeBreakdown: (task2Data?.types ?? []).map((item) => ({
      type: labelQuestionType(item.label),
      count: item.count,
      average: Math.round(item.raw * 10) / 10
    })),
    trend: (task2Data?.trend ?? []).map((pt) => ({
      date: pt.label,
      average: Math.round(pt.raw * 10) / 10,
      count: pt.count
    }))
  }

  const prioritySkills = overview.focus.slice(0, 6).map((skill) => ({
    id: skill.id,
    label: skill.label,
    task: skill.task,
    masteryPercent: Math.max(0, Math.min(100, Math.round(skill.mastery * 100))),
    statusLabel: SKILL_STATUS_LABELS[skill.status ?? ''] ?? (skill.mastery >= 0.8 ? '接近掌握' : '重点提升')
  }))

  const errorPatterns = (!errorRes.error && Array.isArray(errorRes.data) ? errorRes.data : []).map((row) => ({
    title: String(row.title || '未命名错题模式'),
    categoryLabel: (ErrorCategoryLabels as Record<string, string>)[String(row.category || '')] ?? '语言表达',
    occurrences: Number(row.occurrence_count || 1),
    statusLabel: ERROR_STATUS_LABELS[String(row.status || 'active')] ?? '待攻克',
    lastSeenDate: row.last_seen_at ? formatBeijingDate(String(row.last_seen_at)) : overview.today
  }))

  const recentEssays = (!recentRes.error && Array.isArray(recentRes.data) ? recentRes.data : [])
    .filter((row) => row.processing_status !== 'failed')
    .slice(0, 10)
    .map((row) => {
      const bandNum = Number(row.overall_band)
      const bandStr = Number.isFinite(bandNum) && bandNum > 0 && bandNum <= 9 ? bandNum.toFixed(1) : '—'
      const taskLabel = row.task_type === 'mock' ? '完整模考' : row.task_type === 'task1' ? 'Task 1' : 'Task 2'
      return {
        date: row.submitted_at ? formatBeijingDate(String(row.submitted_at)) : overview.today,
        taskLabel,
        title: String(row.title || '未命名练习'),
        band: bandStr
      }
    })

  const delta14d = overview.analytics.overallDelta !== null && overview.analytics.overallDelta !== undefined
    ? Math.round(overview.analytics.overallDelta * 10) / 10
    : null

  const recommendations = buildRecommendations({
    overallBand,
    targetBand,
    daysToExam,
    task1Avg: task1.averageBand,
    task2Avg: task2.averageBand,
    task1Criteria: task1.criteria,
    task2Criteria: task2.criteria,
    prioritySkills,
    errorPatterns
  })

  const completenessNote = totalGraded === 0
    ? '当前账号尚无已完成评分的正式作文记录。所有分数项均如实标注为“未评估（—）”，不作任何估算或补全。'
    : totalGraded < 4
      ? `当前累计有效评分作文 ${totalGraded} 篇（样本量较小），部分题型分布与近 14 天变化幅度将在积累更多批改记录后自动完善。`
      : `本报告汇总了 ${totalGraded} 篇真实有效评分记录（含 ${overview.analytics.mocks.length} 次模考）及实时技能掌握与错题本数据，全部按北京时间（Asia/Shanghai）统计。`

  return {
    brandTitle: '空与梦 IELTS Writing AI',
    reportTitle: '雅思写作学习分析报告',
    generatedAtBeijing: `${formatBeijingDateTime(now)} (北京时间 Asia/Shanghai)`,
    generatedDateKey: getBeijingDateKey(now),
    timeZone: LEARNING_TIME_ZONE,
    range,
    rangeLabel: RANGE_LABELS[range],
    learnerLabel: options.learnerLabel || '当前学习者',
    summary: {
      overallBand,
      targetBand,
      gapToTarget,
      examDate: overview.settings.examDate,
      daysToExam,
      delta14d,
      deltaWindowLabel: `${overview.analytics.periods.current[0]} 至 ${overview.analytics.periods.current[1]}`,
      totalGradedEssays: totalGraded,
      mockCount: overview.analytics.mocks.length,
      stageLabel: STAGE_LABELS[overview.plan.stage ?? ''] ?? '稳步提升期'
    },
    task1,
    task2,
    prioritySkills,
    errorPatterns,
    studyPlan: {
      configured: overview.configured,
      weeklyScheduled: overview.progress.scheduled,
      weeklyCompleted: overview.progress.completed,
      todayRemainingMinutes: overview.progress.todayRemaining,
      sessionsPerWeek: overview.settings.days.length,
      minutesPerSession: overview.settings.minutes,
      recentCompletions: overview.progress.completions.slice(0, 6).map((item) => ({
        date: item.day,
        title: item.title,
        minutes: item.minutes
      }))
    },
    recentEssays,
    recommendations,
    completenessNote,
    disclaimer: '说明：本报告仅基于当前账号已保存的真实练习、AI 评分、专项训练及错题复习数据生成，未额外调用 AI 编造数据，仅供雅思写作备考参考，不代表官方考场成绩证明。'
  }
}
