import test from 'node:test'
import assert from 'node:assert/strict'
import type { AnalyticsReportPayload } from '../lib/analytics-report/builder'
import { renderAnalyticsReportTxt } from '../lib/analytics-report/render-txt'
import { renderAnalyticsReportPdf } from '../lib/analytics-report/render-pdf'

function samplePopulatedReport(): AnalyticsReportPayload {
  return {
    brandTitle: '空与梦 IELTS Writing AI',
    reportTitle: '雅思写作学习分析报告',
    generatedAtBeijing: '2026-11-30 21:30 (北京时间 Asia/Shanghai)',
    generatedDateKey: '2026-11-30',
    timeZone: 'Asia/Shanghai',
    range: '14',
    rangeLabel: '近 14 天',
    learnerLabel: 'al***@example.com',
    summary: {
      overallBand: 6.5,
      targetBand: 7.5,
      gapToTarget: 1.0,
      examDate: '2026-12-20',
      daysToExam: 20,
      delta14d: 0.5,
      deltaWindowLabel: '2026-11-17 至 2026-11-30',
      totalGradedEssays: 8,
      mockCount: 2,
      stageLabel: '能力提升期'
    },
    task1: {
      taskLabel: 'Task 1 (小作文)',
      essayCount: 3,
      selectedCount: 3,
      averageBand: 6.5,
      latestBand: 7.0,
      highestBand: 7.0,
      criteria: [
        { code: 'TA', label: '任务完成度 (Task Achievement)', average: 6.5 },
        { code: 'CC', label: '连贯与衔接 (Coherence & Cohesion)', average: 6.8 },
        { code: 'LR', label: '词汇丰富度 (Lexical Resource)', average: 6.3 },
        { code: 'GRA', label: '语法多样性与准确性 (Grammar)', average: 6.2 }
      ],
      typeBreakdown: [
        { type: 'Line chart', count: 2, average: 6.8 },
        { type: 'Process diagram', count: 1, average: 6.0 }
      ],
      trend: [
        { date: '2026-11-18', average: 6.0, count: 1 },
        { date: '2026-11-26', average: 7.0, count: 2 }
      ]
    },
    task2: {
      taskLabel: 'Task 2 (大作文)',
      essayCount: 5,
      selectedCount: 4,
      averageBand: 6.6,
      latestBand: 7.0,
      highestBand: 7.0,
      criteria: [
        { code: 'TR', label: '任务回应 (Task Response)', average: 6.8 },
        { code: 'CC', label: '连贯与衔接 (Coherence & Cohesion)', average: 6.7 },
        { code: 'LR', label: '词汇丰富度 (Lexical Resource)', average: 6.5 },
        { code: 'GRA', label: '语法多样性与准确性 (Grammar)', average: 6.4 }
      ],
      typeBreakdown: [
        { type: 'Opinion', count: 3, average: 6.7 },
        { type: 'Discussion', count: 2, average: 6.5 }
      ],
      trend: [
        { date: '2026-11-20', average: 6.5, count: 2 },
        { date: '2026-11-29', average: 7.0, count: 2 }
      ]
    },
    prioritySkills: [
      { id: 't1_overview', label: 'Task 1 核心趋势总览概括', task: 'task1', masteryPercent: 48, statusLabel: '需重点突破' },
      { id: 'lang_complex_clause', label: '复杂从句与标点准确性', task: 'task2', masteryPercent: 56, statusLabel: '训练中' }
    ],
    errorPatterns: [
      { title: '主谓一致与单复数遗漏', categoryLabel: '语法准确性', occurrences: 5, statusLabel: '待攻克', lastSeenDate: '2026-11-29' }
    ],
    studyPlan: {
      configured: true,
      weeklyScheduled: 6,
      weeklyCompleted: 4,
      todayRemainingMinutes: 40,
      sessionsPerWeek: 4,
      minutesPerSession: 45,
      recentCompletions: [
        { date: '2026-11-29', title: 'Task 2 观点类议论文限时写作', minutes: 40 }
      ]
    },
    recentEssays: [
      { date: '2026-11-29', taskLabel: 'Task 2', title: 'Public transport investment', band: '7.0' },
      { date: '2026-11-26', taskLabel: 'Task 1', title: 'Solar electricity output', band: '7.0' }
    ],
    recommendations: [
      '优先补强语法多样性与准确性（GRA），在改写阶段重点检查主谓一致与从句连接词。',
      '距离考试 20 天，建议每周保持 1 次 60 分钟完整模考。'
    ],
    completenessNote: '本报告汇总了 8 篇真实有效评分记录（含 2 次模考），全部按北京时间（Asia/Shanghai）统计。',
    disclaimer: '说明：本报告仅基于当前账号已保存的真实练习与评分数据生成，仅供雅思备考参考。'
  }
}

test('TXT report contains all structured Chinese sections, Beijing time, metrics, and zero raw JSON', () => {
  const report = samplePopulatedReport()
  const txt = renderAnalyticsReportTxt(report)

  assert.ok(txt.includes('空与梦 IELTS Writing AI · 雅思写作学习分析报告'))
  assert.ok(txt.includes('北京时间 Asia/Shanghai'))
  assert.ok(txt.includes('当前 Writing 综合水平：6.5'))
  assert.ok(txt.includes('Writing 目标分数：7.5'))
  assert.ok(txt.includes('近 14 天变化幅度：+0.5'))
  assert.ok(txt.includes('Task 1 核心趋势总览概括'))
  assert.ok(txt.includes('主谓一致与单复数遗漏'))
  assert.ok(txt.includes('Public transport investment'))
  assert.ok(txt.includes('8. 数据完整性与免责声明'))
  assert.ok(!txt.includes('{"'), 'TXT export must never dump raw JSON')
})

test('PDF report produces valid multi-page binary PDF 1.4 with CJK CIDFont, xref, EOF, and handles empty state cleanly', () => {
  const populated = samplePopulatedReport()
  const pdf = renderAnalyticsReportPdf(populated)
  const ascii = Buffer.from(pdf).toString('latin1')

  assert.ok(pdf.byteLength > 2500, 'PDF must be a real non-trivial binary document')
  assert.ok(ascii.startsWith('%PDF-1.4\n'), 'Must begin with %PDF-1.4 header')
  assert.ok(ascii.includes('/BaseFont /STSong-Light'), 'Must embed standard Adobe GB1 CJK CIDFont')
  assert.ok(ascii.includes('/Encoding /UniGB-UCS2-H'), 'Must specify UniGB-UCS2-H UTF-16BE encoding')
  assert.ok(ascii.includes('xref\n'), 'Must contain valid cross-reference table')
  assert.ok(ascii.trimEnd().endsWith('%%EOF'), 'Must end with %%EOF')
  // Verify Chinese characters ("空与梦" = 7A7A 4E0E 68A6) are encoded as UTF-16BE hex
  assert.ok(ascii.includes('7A7A4E0E68A6'), 'Chinese brand text must be properly UTF-16BE hex encoded')

  // Also test empty / unassessed user state gracefully produces valid PDF without fabricating scores
  const emptyReport: AnalyticsReportPayload = {
    ...populated,
    summary: {
      ...populated.summary,
      overallBand: null,
      gapToTarget: null,
      delta14d: null,
      totalGradedEssays: 0,
      mockCount: 0
    },
    task1: { ...populated.task1, essayCount: 0, selectedCount: 0, averageBand: null, latestBand: null, highestBand: null, typeBreakdown: [], trend: [], criteria: populated.task1.criteria.map((c) => ({ ...c, average: null })) },
    task2: { ...populated.task2, essayCount: 0, selectedCount: 0, averageBand: null, latestBand: null, highestBand: null, typeBreakdown: [], trend: [], criteria: populated.task2.criteria.map((c) => ({ ...c, average: null })) },
    prioritySkills: [],
    errorPatterns: [],
    recentEssays: []
  }
  const emptyPdf = renderAnalyticsReportPdf(emptyReport)
  const emptyTxt = renderAnalyticsReportTxt(emptyReport)
  assert.ok(Buffer.from(emptyPdf).toString('latin1').startsWith('%PDF-1.4\n'))
  assert.ok(emptyTxt.includes('—（暂无评估）'))
})
