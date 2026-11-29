import {
  convertVisualDataToSpecs, Task1ChartSpecSchema, Task1MapSpecSchema, MapPanelSchema, MapFeatureV2Schema, ProcessSchemaV2, validateProcessSchemaV2,
  type Task1ChartSpec, type Task1StandaloneChartSpec
} from '@/lib/task1-chart-schema'
import { validateMapSchemaStrict } from '@/lib/validators/mapSchema'
import { z } from 'zod'

const Visuals = z.object({
  format: z.literal('question-bank-v1'),
  chart: Task1ChartSpecSchema.optional(),
  process: ProcessSchemaV2.optional(),
  map: Task1MapSpecSchema.extend({ panels: z.array(MapPanelSchema.extend({
    features: z.array(MapFeatureV2Schema.extend({ id: z.string().min(1).optional() }))
  })).min(1) }).optional(),
  pieUnits: z.record(z.string(), z.string().min(1).max(80)).optional(),
  growthRates: z.array(z.object({
    chartIndex: z.number().int().nonnegative().optional(),
    row: z.number().int().nonnegative(),
    baseColumn: z.number().int().nonnegative(),
    finalColumn: z.number().int().nonnegative(),
    rateColumn: z.number().int().nonnegative(),
    scale: z.enum(['percent', 'ratio']),
    decimals: z.number().int().min(0).max(6)
  })).max(500).optional()
})

export const readCanonicalVisualSource = (value: unknown) => Visuals.safeParse(value)

export type VisualSource = z.infer<typeof Visuals>
type Chart = Omit<Task1ChartSpec, 'kind'> | Task1StandaloneChartSpec
const chartQuestionTypes = { line: 'line_chart', bar: 'bar_chart', pie: 'pie_chart', table: 'table', mixed: 'mixed_charts' }
const percent = /^(?:%|percent(?:age)?|per cent)$/i
const containsPercent = /%|\bpercent(?:age)?\b|\bper cent\b/i

function distinct(values: string[]) {
  return values.every((value) => value.trim()) && new Set(values.map((value) => value.trim().toLowerCase())).size === values.length
}

function monthOrYear(value: string): string | null {
  if (/^\d{4}$/.test(value)) return value + '-01-01'
  if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(value)) return value.length === 7 ? value + '-01' : value
  return null
}

function numberCell(value: string | number | null | undefined) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string' || !/^[-+]?\d+(?:\.\d+)?\s*%?$/.test(value.trim())) return NaN
  return Number(value.trim().replace(/\s*%$/, ''))
}

function chartChecks(chart: Chart, kind: string, pieUnit?: string, rateLinks: NonNullable<VisualSource['growthRates']> = []) {
  const issues: string[] = []
  if (kind === 'line' || kind === 'bar') {
    const categories = chart.xAxis?.categories ?? []
    const series = chart.series ?? []
    if (!categories.length || !distinct(categories) || !series.length || !distinct(series.map((s) => s.name))
      || !distinct(series.map((s) => s.id))) issues.push('类别、系列及编号须完整且唯一。')
    if (series.some((s) => s.values.length !== categories.length || s.values.some((value) => value === null))) {
      issues.push('系列长度必须与类别一致，缺失数值待核查。')
    }
    const { min, max, unit, label } = chart.yAxis ?? {}
    const units = unit || ('units' in chart ? chart.units : '')
    if (!units && !label && !chart.subtitle) issues.push('请提供数值单位或刻度含义。')
    const values = series.flatMap((s) => s.values.filter((value): value is number => value !== null))
    if ((min !== undefined && max !== undefined && min > max) || values.some((value) =>
      (min !== undefined && value < min) || (max !== undefined && value > max)
      || (containsPercent.test(units || label || '') && (value < 0 || value > 100)))) issues.push('数值超出声明的刻度或百分比范围。')
    const dates = categories.map(monthOrYear)
    if (kind === 'line' && dates.every((date) => date !== null)
      && dates.some((date, i) => i > 0 && date! <= dates[i - 1]!)) issues.push('时间序列必须按时间递增。')
  }

  if (kind === 'pie') {
    const slices = chart.pieData ?? []
    if (!slices.length || !distinct(slices.map((slice) => slice.label)) || slices.some((slice) => slice.value === null || slice.value < 0)) {
      issues.push('饼图分类、图例和非负数值必须一一对应。')
    }
    const values = slices.flatMap((slice) => slice.value === null ? [] : [slice.value])
    const total = values.reduce((sum, value) => sum + value, 0)
    if (!Number.isFinite(total) || total <= 0) issues.push('饼图数值总和必须为有限正数。')
    if (!pieUnit?.trim()) issues.push('饼图须注明百分比或原始单位。')
    else if (percent.test(pieUnit)) {
      const precision = values.map((value) => (String(value).split('.')[1] || '').length)
      const rounding = precision.reduce((sum, digits) => sum + 0.5 * 10 ** -digits, 0)
      if (values.some((value) => value > 100) || Math.abs(total - 100) > Math.min(rounding, 5) + 1e-9) {
        issues.push('百分比饼图合计超出公布数据的舍入容差。')
      }
    }
  }

  if (kind === 'table') {
    const columns = chart.tableData?.columns ?? []
    const rows = chart.tableData?.rows ?? []
    if (!columns.length || !distinct(columns) || !rows.length || rows.some((row) => row.length !== columns.length || row.some((cell) => cell === null))) {
      issues.push('表格的列名、行列长度和数据必须完整。')
    }
    if (!chart.subtitle && !columns.some((column) => /[()%]/.test(column))) issues.push('表格须在列名或副标题注明度量单位。')
    if (columns.some((column) => /growth|增长率/i.test(column)) && !rateLinks.length) {
      issues.push('请为派生增长率提供原值列、结果列和显示精度。')
    }
    for (const link of rateLinks) {
      const row = rows[link.row] ?? []
      const start = numberCell(row[link.baseColumn])
      const end = numberCell(row[link.finalColumn])
      const rate = numberCell(row[link.rateColumn])
      const expected = (end - start) / start * (link.scale === 'percent' ? 100 : 1)
      if (!Number.isFinite(expected) || !Number.isFinite(rate) || Math.abs(expected - rate) > 0.5 * 10 ** -link.decimals + 1e-9) {
        issues.push(`第 ${link.row + 1} 行的增长率与原始数值不符或无法核对。`)
      }
    }
  }
  return issues
}

export function validateImportedVisuals(data: unknown, visualTypes: string[]) {
  const checked = Visuals.safeParse(data)
  if (!checked.success) return checked.error.issues.map((issue) => `${issue.path.join('.')} · ${issue.message}`)
  const { chart, map, process, pieUnits, growthRates } = checked.data
  if ([chart, map, process].filter(Boolean).length !== 1) return ['Academic Task 1 要求一组真实视觉材料。']
  const expected = chart?.kind ?? (map ? 'map' : 'process')
  const issues = visualTypes.length === 1 && visualTypes[0] === expected ? [] : ['题目标注的图型与视觉材料不一致。']
  if (chart?.kind === 'mixed') {
    if (!chart.charts || chart.charts.length < 2) issues.push('组合图须包含至少两张完整子图。')
    chart.charts?.forEach((child, index) => {
      issues.push(...chartChecks(child, child.chartType, pieUnits?.[String(index)] ?? child.units, growthRates?.filter((link) => link.chartIndex === index))
        .map((issue) => `子图 ${index + 1} · ${issue}`))
    })
  } else if (chart) {
    issues.push(...chartChecks(chart, chart.kind, pieUnits?.main, growthRates?.filter((link) => link.chartIndex === undefined)))
  }
  if (map) {
    try {
      validateMapSchemaStrict(map)
      if (!distinct(map.panels?.map((panel) => panel.id) ?? [])
        || !distinct(map.panels?.map((panel) => panel.title) ?? [])) issues.push('地图阶段的编号和标题须唯一。')
      for (const panel of map.panels ?? []) {
        const ids = panel.features.map((feature) => feature.id ?? '')
        if (!distinct(ids)) issues.push(`地图阶段 ${panel.title} 的元素编号缺失或重复。`)
        if (panel.features.some((feature) => !Number.isFinite(feature.x) || !Number.isFinite(feature.y)
          || feature.x < 0 || feature.y < 0 || feature.x > 520 || feature.y > 480)) issues.push(`地图阶段 ${panel.title} 存在超出绘制范围的坐标。`)
      }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : '地图数据格式无效。')
    }
  }
  if (process) {
    const check = validateProcessSchemaV2(process)
    if (!check.valid) issues.push(...check.errors.map((error) => error.message))
    if (!process.steps.every((step) => Boolean(step.title.trim()))) issues.push('流程步骤缺少原始说明。')
  }
  return issues
}

// The existing pie renderer consumes percentages. Keep the original values in the
// persisted source and display them with their actual units beside the derived shares.
function adaptPie<T extends Chart>(chart: T, unit?: string): T {
  if (!unit || percent.test(unit) || !chart.pieData) return chart
  const values = chart.pieData
  const total = values.reduce((sum, point) => sum + (point.value ?? 0), 0)
  const original = `Recorded values (${unit}): ${values.map((point) => `${point.label} ${point.value}`).join('; ')}`
  return {
    ...chart, subtitle: [chart.subtitle, original].filter(Boolean).join(' · '),
    pieData: values.map((point) => ({ ...point, value: point.value === null ? null : point.value / total * 100 }))
  }
}

export function adaptPastPaperVisuals(visualTypes: string[], data: Record<string, unknown> | null, title: string) {
  if (data?.format !== 'question-bank-v1') return convertVisualDataToSpecs(visualTypes, data, title)
  const parsed = Visuals.safeParse(data)
  if (!parsed.success) return { questionType: 'unknown' }
  const { chart, map, process, pieUnits } = parsed.data
  if (map) return { questionType: 'map', mapSpec: map }
  if (process) return { questionType: 'process', processSpec: process }
  if (!chart) return { questionType: 'unknown' }
  const chartSpec = chart.kind === 'mixed'
    ? { ...chart, charts: chart.charts?.map((child, index) => child.chartType === 'pie' ? adaptPie(child, pieUnits?.[String(index)] ?? child.units) : child) }
    : chart.kind === 'pie' ? adaptPie(chart, pieUnits?.main) : chart
  return { questionType: chartQuestionTypes[chart.kind], chartSpec }
}
