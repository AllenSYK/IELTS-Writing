import type { AnalyticsReportPayload, TaskSummaryReport } from './builder'

function fmtBand(value: number | null): string {
  return value === null ? '—（暂无评估）' : value.toFixed(1)
}

function fmtDelta(value: number | null): string {
  if (value === null) return '—（近 14 天可对比样本不足）'
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`
}

function renderTaskSection(task: TaskSummaryReport): string[] {
  const lines: string[] = []
  lines.push(`【${task.taskLabel}】`)
  lines.push(`- 历史有效批改：${task.essayCount} 篇 | 所选周期批改：${task.selectedCount} 篇`)
  lines.push(`- 周期/综合均分：${fmtBand(task.averageBand)} | 最近一次：${fmtBand(task.latestBand)} | 历史最高：${fmtBand(task.highestBand)}`)
  lines.push('- 四项评分细目：')
  for (const c of task.criteria) {
    lines.push(`  · ${c.code} ${c.label}：${c.average === null ? '—' : c.average.toFixed(1)}`)
  }
  if (task.typeBreakdown.length > 0) {
    lines.push('- 题型 / 图表表现：')
    for (const item of task.typeBreakdown) {
      lines.push(`  · ${item.type}：${item.count} 篇，均分 ${item.average.toFixed(1)}`)
    }
  } else {
    lines.push('- 题型 / 图表表现：所选时间范围内暂无已评分题型记录')
  }
  if (task.trend.length > 0) {
    lines.push('- 周期分数走势（按北京时间自然日）：')
    for (const pt of task.trend) {
      lines.push(`  · ${pt.date}：均分 ${pt.average.toFixed(1)}（${pt.count} 篇）`)
    }
  }
  return lines
}

export function renderAnalyticsReportTxt(report: AnalyticsReportPayload): string {
  const hr = '========================================================================'
  const subHr = '------------------------------------------------------------------------'
  const lines: string[] = [
    hr,
    `${report.brandTitle} · ${report.reportTitle}`,
    hr,
    `学习者：${report.learnerLabel}`,
    `生成时间：${report.generatedAtBeijing}`,
    `统计周期：${report.rangeLabel}（近 14 天对比窗口：${report.summary.deltaWindowLabel}）`,
    '',
    '1. 总体进度概览',
    subHr,
    `当前 Writing 综合水平：${fmtBand(report.summary.overallBand)}`,
    `Writing 目标分数：${report.summary.targetBand.toFixed(1)}${report.summary.gapToTarget !== null ? `（距目标 ${report.summary.gapToTarget > 0 ? `还差 ${report.summary.gapToTarget.toFixed(1)} 分` : '已达成目标'}）` : ''}`,
    `目标考试日期：${report.summary.examDate ? `${report.summary.examDate}${report.summary.daysToExam !== null ? `（剩余 ${report.summary.daysToExam} 天）` : ''}` : '暂未设置'}`,
    `近 14 天变化幅度：${fmtDelta(report.summary.delta14d)}`,
    `备考阶段判断：${report.summary.stageLabel}`,
    `累计有效批改：${report.summary.totalGradedEssays} 篇（其中完整模考 ${report.summary.mockCount} 次）`,
    '',
    '2. Task 1 与 Task 2 详细分析',
    subHr,
    ...renderTaskSection(report.task1),
    '',
    ...renderTaskSection(report.task2),
    '',
    '3. 当前优先提升技能',
    subHr
  ]

  if (report.prioritySkills.length > 0) {
    for (const [idx, skill] of report.prioritySkills.entries()) {
      lines.push(`${idx + 1}. [${skill.task === 'task1' ? 'Task 1' : 'Task 2'}] ${skill.label} — 掌握度 ${skill.masteryPercent}%（${skill.statusLabel}）`)
    }
  } else {
    lines.push('暂无待攻克技能评估记录，完成写作批改或专项训练后将自动更新。')
  }

  lines.push('', '4. 高频错题与复习状态', subHr)
  if (report.errorPatterns.length > 0) {
    for (const [idx, err] of report.errorPatterns.entries()) {
      lines.push(`${idx + 1}. [${err.categoryLabel}] ${err.title} — 出现 ${err.occurrences} 次 | 状态：${err.statusLabel} | 最近出现：${err.lastSeenDate}`)
    }
  } else {
    lines.push('当前错题本暂无活跃高频错题模式。')
  }

  lines.push('', '5. 学习规划执行情况', subHr)
  if (report.studyPlan.configured) {
    lines.push(`每周节奏：每周 ${report.studyPlan.sessionsPerWeek} 次，每次约 ${report.studyPlan.minutesPerSession} 分钟`)
    lines.push(`本周计划进度：已完成 ${report.studyPlan.weeklyCompleted} / ${report.studyPlan.weeklyScheduled} 项 | 今日剩余约 ${report.studyPlan.todayRemainingMinutes} 分钟`)
    if (report.studyPlan.recentCompletions.length > 0) {
      lines.push('近期已完成任务：')
      for (const item of report.studyPlan.recentCompletions) {
        lines.push(`  · ${item.date}  ${item.title}（${item.minutes} 分钟）`)
      }
    }
  } else {
    lines.push('尚未配置学习规划目标，可在“学习规划”页面设置目标分与每周学习日。')
  }

  lines.push('', '6. 近期评分作文记录', subHr)
  if (report.recentEssays.length > 0) {
    for (const essay of report.recentEssays) {
      lines.push(`· ${essay.date} | ${essay.taskLabel.padEnd(6, ' ')} | Band ${essay.band} | ${essay.title}`)
    }
  } else {
    lines.push('暂无已评分作文记录。')
  }

  lines.push('', '7. 下一阶段行动建议', subHr)
  for (const [idx, rec] of report.recommendations.entries()) {
    lines.push(`${idx + 1}. ${rec}`)
  }

  lines.push(
    '',
    '8. 数据完整性与免责声明',
    subHr,
    report.completenessNote,
    report.disclaimer,
    hr,
    ''
  )

  return lines.join('\n')
}
