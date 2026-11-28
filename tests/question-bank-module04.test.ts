import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { parseQuestionImport, registerQuestionAdapter } from '@/lib/question-bank/import'
import { duplicateLevel, questionFeatures } from '@/lib/question-bank/fingerprints'
import { recognizeTextQuestion, confirmedPrivateQuestion, readRecognizedQuestion } from '@/lib/question-bank/private-upload'
import { adaptPastPaperVisuals, validateImportedVisuals } from '@/lib/question-bank/visuals'
import { writingQuestionFromPastPaper } from '@/lib/past-paper-practice'
import { normalizePromptSelection, resolvePromptRandomness } from '@/lib/prompt-request-selection'
import { DefaultPromptSelection, Task1ChartTypes, Task2EssayTypes, Task2Topics, selectedTask1SubtypeOptions } from '@/lib/writing-options'
import { validateChartSpec } from '@/lib/task1-chart-schema'

const questionText = 'Cities are growing quickly. What problems does this cause? How could governments respond?'
const source = {
  taskType: 'task2', title: 'Cities', questionText, task2QuestionType: 'two_part', topics: ['urban_development'],
  subQuestions: ['What problems does this cause?', 'How could governments respond?'],
  sourceType: 'exam_recall', sourceUrl: 'https://example.invalid/report', sourceDate: '2025-02-28',
  examDate: '2025-02-27', rights: 'license', rightsEvidence: 'Written redistribution license', reliability: 'confirmed'
}

test('server random choices cover all task types, subtypes and topics independently', () => {
  const random = DefaultPromptSelection
  for (const [index, type] of Task1ChartTypes.slice(1).entries()) {
    const picked = resolvePromptRandomness('task1', random, () => index)
    assert.equal(picked.task1ChartType, type)
    for (const [subIndex, subtype] of selectedTask1SubtypeOptions(type).slice(1).entries()) {
      assert.equal(resolvePromptRandomness('task1', { ...random, task1ChartType: type }, () => subIndex).task1Subtype, subtype)
    }
  }
  Task2EssayTypes.slice(1).forEach((type, i) => assert.equal(resolvePromptRandomness('task2', random, (length) => length === 9 ? i : 0).task2EssayType, type))
  Task2Topics.slice(1).forEach((topic, i) => assert.equal(resolvePromptRandomness('task2', random, (length) => length === 15 ? i : 0).task2Topic, topic))
  assert.equal(normalizePromptSelection({ task1ChartType: 'floor_plan', task1Subtype: 'campus_plan' }).task1Subtype, 'campus_plan')
  assert.deepEqual(normalizePromptSelection({ task1ChartType: 'process', task1Subtype: 'campus_plan', task2Topic: 'government' }),
    { ...random, task1ChartType: 'process', task2Topic: 'government' })
})

test('JSON, CSV and Excel normalize dates and source without conflation', async () => {
  const json = await parseQuestionImport('json', Buffer.from(JSON.stringify([source, { ...source, examDate: '2025-02-31' }])))
  assert.deepEqual(json[0].issues, [])
  assert.equal(json[0].question?.reliability, 'multiple_reports')
  assert.equal(json[0].question?.examDate, '2025-02-27')
  assert.equal(json[0].question?.sourceDate, '2025-02-28')
  assert.equal(json[0].question?.examYear, 2025)
  assert.equal(json[1].question, null)
  const csv = [Object.keys(source).join(','), Object.values(source).map((item) =>
    '"' + (typeof item === 'string' ? item : JSON.stringify(item)).replaceAll('"', '""') + '"').join(',')].join('\r\n')
  assert.deepEqual((await parseQuestionImport('csv', Buffer.from(csv)))[0].question, json[0].question)
  const excel = await parseQuestionImport('xlsx', await readFile(new URL('./fixtures/question-bank.xlsx', import.meta.url)))
  assert.deepEqual(excel[0].question, json[0].question)
  await assert.rejects(() => parseQuestionImport('csv', Buffer.from('questionText\n"unclosed')), /引号/)
})

test('external registry runs all five steps and keeps missing source records in review', async () => {
  const steps: string[] = []
  const [normalized] = await parseQuestionImport('json', Buffer.from(JSON.stringify([source])))
  registerQuestionAdapter('example', {
    async parse() { steps.push('parse'); return [{ row: 4, raw: source }] },
    normalize(record) { steps.push('normalize'); return record },
    validate() { steps.push('validate'); return { question: normalized.question, issues: [] } },
    mapToCanonicalQuestion(record) { steps.push('map'); return record },
    deduplicate(record) { steps.push('deduplicate'); return questionFeatures(record) }
  })
  assert.equal((await parseQuestionImport('example', Buffer.from('fixture')))[0].row, 4)
  assert.deepEqual(steps, ['parse', 'normalize', 'validate', 'map', 'deduplicate'])
  const [record] = await parseQuestionImport('json', Buffer.from(JSON.stringify([{ ...source, sourceUrl: undefined, rightsEvidence: undefined,
    subQuestions: ['What problems does this cause?', 'Invented question?'] }])))
  assert.deepEqual(record.issues, ['缺少可核查的来源链接。', '需要收录许可及书面依据。', '子问题须逐项对应原始题干。'])
})

test('dedup separates question text, visual structure, appearances and optional similarity', () => {
  const base = questionFeatures(source)
  assert.equal(duplicateLevel(base, questionFeatures({ ...source, questionText: '  ' + questionText.toUpperCase() }), false), 'exact')
  assert.equal(duplicateLevel(base, questionFeatures({ ...source, questionText: questionText.replace('quickly', 'rapidly') }), false), 'structure')
  const revised = questionFeatures({ ...source, task2QuestionType: 'direct_question', questionText: questionText.replace('quickly', 'rapidly') })
  assert.equal(duplicateLevel(base, revised, false), null)
  assert.equal(duplicateLevel(base, revised, true), 'similar')
  assert.equal(duplicateLevel(base, questionFeatures({ ...source, taskType: 'task1_general' }), true), null)
})

test('unit-aware pie adapts to the locked renderer, while data defects stay in review', () => {
  const pie = { format: 'question-bank-v1', chart: { kind: 'pie', title: 'Cargo', pieData: [{ label: 'Coal', value: 12 }, { label: 'Iron', value: 8 }] },
    pieUnits: { main: 'tonnes' } }
  assert.deepEqual(validateImportedVisuals(pie, ['pie']), [])
  assert.match(validateImportedVisuals({ ...pie, pieUnits: { main: '%' } }, ['pie']).join(), /舍入/)
  assert.match(validateImportedVisuals(pie, ['table']).join(), /不一致/)
  const question = writingQuestionFromPastPaper({ id: 'example', taskType: 'task1_academic', title: 'Cargo',
    questionText: 'The pie chart shows cargo handled by the port.', task1VisualTypes: ['pie'], task1VisualData: pie })
  assert.deepEqual(question.chartSpec?.pieData?.map((point) => point.value), [60, 40])
  assert.match(question.chartSpec?.subtitle || '', /tonnes.*Coal 12; Iron 8/)
  assert.equal(validateChartSpec(question.chartSpec).valid, true)
  assert.deepEqual(pie.chart.pieData.map((point) => point.value), [12, 8])
})

test('line, bar, table, map and process defects are flagged at the source boundary', () => {
  const axis = {
    title: 'Employment', kind: 'line', xAxis: { categories: ['2020', '2019'] }, yAxis: { unit: '%' },
    series: [{ id: 'x', name: 'Workers', values: [120, null] }]
  }
  const visual = { format: 'question-bank-v1', chart: axis }
  const line = validateImportedVisuals(visual, ['line']).join()
  assert.match(line, /递增/)
  assert.match(line, /缺失/)
  assert.match(line, /范围/)
  assert.match(validateImportedVisuals({ ...visual, chart: { ...axis, kind: 'bar' } }, ['bar']).join(), /范围/)
  const table = { format: 'question-bank-v1', chart: { kind: 'table', title: 'Growth', tableData: {
    columns: ['City', '2020 (thousands)', '2021 (thousands)', 'Growth (%)'], rows: [['Bath', 10, 12, 2]]
  } }, growthRates: [{ row: 0, baseColumn: 1, finalColumn: 2, rateColumn: 3, scale: 'percent', decimals: 1 }] }
  assert.match(validateImportedVisuals(table, ['table']).join(), /增长率/)
  table.chart.tableData.rows[0][3] = 20
  assert.deepEqual(validateImportedVisuals(table, ['table']), [])
  const map = { format: 'question-bank-v1', map: { title: 'Town', dataVersion: 'map-v2', panels: [
    { id: 'before', title: '1960', features: [{ id: 'hall', type: 'building_row', x: 15, y: 16 }] },
    { id: 'after', title: '2000', features: [{ id: 'hall', type: 'building_row', x: 15, y: 16 }] }
  ] } }
  assert.deepEqual(validateImportedVisuals(map, ['map']), [])
  map.map.panels[0].features[0].x = 1500
  assert.match(validateImportedVisuals(map, ['map']).join(), /坐标/)
  const process = { format: 'question-bank-v1', process: { dataVersion: 'process-v2', steps: [
    { id: 'a', title: 'Heat water' }, { id: 'b', title: 'Collect steam' }
  ], connections: [{ from: 'a', to: 'missing' }] } }
  assert.ok(validateImportedVisuals(process, ['process']).length > 0)
  assert.equal(adaptPastPaperVisuals(['table'], { columns: ['Place'], rows: [['Bristol']] }, 'Legacy').chartSpec?.kind, 'table')
})

test('pasted text is checked locally, and personal letter snapshots avoid an image lookup', () => {
  const text = 'You moved to a new city. Write a letter to your friend about your new home.'
  const recognized = readRecognizedQuestion(recognizeTextQuestion('task1_general_letter', text))
  assert.ok(recognized)
  const letter = confirmedPrivateQuestion('letter', recognized, text, false)
  assert.equal(letter.taskType, 'task1')
  assert.equal(letter.questionType, 'letter')
  assert.equal(letter.image, undefined)
  assert.throws(() => recognizeTextQuestion('task2', 'A topic without any instructions.'))
})
