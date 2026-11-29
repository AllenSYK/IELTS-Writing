import { setAiTestTransport } from '@/lib/ai-endpoint'
import assert from 'node:assert/strict'
import test from 'node:test'
import { getAiWritingQuestion, numberAiWritingQuestion } from '../lib/ai-writing-question-bank'
import { generateWritingPromptWithAi } from '../lib/writing-prompt-generation'
import { DefaultPromptSelection } from '../lib/writing-options'
import type { WritingQuestion } from '../lib/ielts-questions'

const config = { provider: 'test', apiKey: 'test-key', baseUrl: 'https://example.test/v1', model: 'test-model' }
const input = {
  taskType: 'task1' as const,
  selection: { ...DefaultPromptSelection, task1ChartType: 'map' as const, task1Subtype: 'campus_plan' as const }
}
const features = [
  { type: 'housing', x: 20, y: 20, width: 100, height: 60, label: 'Library' },
  { type: 'housing', x: 200, y: 20, width: 100, height: 60, label: 'Canteen' },
  { type: 'housing', x: 120, y: 180, width: 160, height: 90, label: 'Garden' }
]
const mapSpec = {
  title: 'University Campus', dataVersion: 'map-v2' as const, beforeLabel: '2010', afterLabel: '2025',
  panels: [
    { id: 'before', title: '2010', features },
    { id: 'after', title: '2025', features: features.map((site, i) => i === 1 ? { ...site, label: 'Sports hall' } : site) }
  ]
}
const prompt = {
  title: 'University Campus',
  promptLead: 'The maps show how a university campus changed between 2010 and 2025.',
  promptDetail: 'Summarise the information by selecting and reporting the main features.',
  questionType: 'map' as const
}

function aiResponse(data: unknown) {
  const content = JSON.stringify(data)
  return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n')
}

test('map generation retries malformed panels and returns the model’s labeled map', async (t) => {
  const requests: Array<{ messages: Array<{ content: string }> }> = []
  t.after(setAiTestTransport(async (_url, options) => {
    requests.push(JSON.parse(String(options?.body)))
    return aiResponse({
      ...prompt, 
      mapSpec: requests.length === 1 ? { ...mapSpec, panels: [] } : mapSpec
    })
  }))
  const question = await generateWritingPromptWithAi(input, { config })
  assert.equal(requests.length, 2)
  assert.match(requests[1].messages.at(-1)?.content ?? '', /failed server validation/)
  assert.equal(question.generatedSource, 'ai')
  assert.equal(question.mapSpec?.panels?.[1].features[1].label, 'Sports hall')
  assert.equal(question.chartSpec, undefined)
})

test('explicit map generation falls back to a valid map when neither response can render', async (t) => {
  const transport = t.mock.fn(async () => aiResponse({ ...prompt, mapSpec: null }))
  t.after(setAiTestTransport(transport))
  const question = await generateWritingPromptWithAi(input, { config })
  assert.equal(question.generatedSource, 'local-template')
  assert.equal(question.mapSpec?.dataVersion, 'map-v2')
  assert.ok(question.mapSpec?.panels?.length)
  assert.equal(transport.mock.callCount(), 2)
})

const generatedQuestion: WritingQuestion = {
  ...prompt, id: 'temporary', taskType: 'task1', durationMinutes: 20, wordTarget: 150, generatedSource: 'ai',
  mapSpec: { ...mapSpec, panels: mapSpec.panels.map((panel) => ({
    ...panel, features: panel.features.map((feature) => ({ ...feature, type: 'housing' as const }))
  })) }
}

test('a bank hit skips the model and does not archive again', async () => {
  const question = numberAiWritingQuestion(generatedQuestion)
  const service = {
    rpc: async (name: string) => {
      assert.equal(name, 'draw_ai_writing_question')
      return { data: question, error: null }
    }
  } as unknown as Parameters<typeof getAiWritingQuestion>[0]['service']

  const result = await getAiWritingQuestion({
    service, input, userId: 'test-user',
    generate: async () => assert.fail('Bank hit must skip the model')
  })
  assert.deepEqual(result, { question, reused: true })
})

test('an already issued question is retried and only the newly numbered question is archived', async () => {
  const second = { ...generatedQuestion, promptLead: 'The maps show the proposed changes to the main library and its grounds.' }
  const reservations: Array<{ p_question_id: string; p_question: WritingQuestion; p_selection_tag: string }> = []
  let calls = 0
  const service = {
    rpc: async (name: string, args: typeof reservations[number]) => {
      if (name === 'draw_ai_writing_question') return { data: null, error: null }
      assert.equal(name, 'archive_and_reserve_ai_writing_question')
      reservations.push(args)
      return { data: reservations.length === 2, error: null }
    }
  } as unknown as Parameters<typeof getAiWritingQuestion>[0]['service']

  const result = await getAiWritingQuestion({
    service, input, userId: 'test-user',
    generate: async (request) => {
      if (++calls === 1) return generatedQuestion
      assert.match(request.excludePromptSummaries?.[0].questionText ?? '', /university campus/)
      return second
    }
  })
  assert.equal(result.reused, false)
  assert.deepEqual(reservations.map((row) => row.p_question_id), [numberAiWritingQuestion(generatedQuestion).id, result.question.id])
  assert.deepEqual(reservations[1].p_question, result.question)
  assert.equal(reservations[1].p_selection_tag, 'campus_plan')
  assert.match(result.question.id, /^AI-T1-[a-f0-9]{64}$/)
})

test('an explicit double-pie request never returns or archives a mismatched composition', async () => {
  const wrong: WritingQuestion = { ...generatedQuestion, questionType: 'mixed_charts', generatedSource: 'local-template' }
  const service = {
    rpc: async (name: string) => {
      assert.equal(name, 'draw_ai_writing_question')
      return { data: wrong, error: null }
    }
  } as unknown as Parameters<typeof getAiWritingQuestion>[0]['service']
  await assert.rejects(getAiWritingQuestion({
    service, userId: 'test-user',
    input: { ...input, selection: { ...input.selection, task1ChartType: 'mixed_charts', task1Subtype: 'two_pies' } },
    generate: async () => wrong
  }), { code: 'ai_prompt_subtype_unavailable' })
})
