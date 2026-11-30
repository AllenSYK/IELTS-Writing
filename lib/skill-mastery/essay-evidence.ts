import { z } from 'zod'
import type { EssayAnnotation } from '@/lib/writing-record-types'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { ErrorPatterns, SkillsById, skillApplies, type SkillId, type SkillTask } from './catalog'
import { buildSkillFeatures } from './features'

export const EssayObservationSchema = z.object({
  skill: z.custom<SkillId>((id) => typeof id === 'string' && SkillsById.has(id)),
  quote: z.string().min(2).max(300),
  occurrence: z.number().int().min(1).max(100).default(1),
  result: z.enum(['correct', 'partial', 'incorrect']),
  reason: z.string().trim().min(5).max(350),
  certainty: z.enum(['clear', 'uncertain']),
  pattern: z.string().max(64).nullish(),
  correction: z.string().trim().max(500).nullish(),
  action: z.literal('delete').nullish()
})
export type EssayObservation = z.infer<typeof EssayObservationSchema>

type Evidence = {
  skill: SkillId
  start: number
  end: number
  codePointStart: number
  quote: string
  e: number
  r: number
  reason: string
  pattern?: string
  correction?: string
  action?: 'delete'
}

const AnnotationPatterns: Record<string, keyof typeof ErrorPatterns> = {
  spelling: 'spelling', punctuation: 'punctuation', vocabulary: 'word_choice',
  collocation: 'collocation', 'sentence-structure': 'run_on_sentence'
}

function annotationPattern(annotation: EssayAnnotation): keyof typeof ErrorPatterns | undefined {
  if (annotation.category !== 'grammar') return AnnotationPatterns[annotation.category]
  const from = annotation.originalText.toLowerCase()
  const to = annotation.replacement?.toLowerCase() ?? ''
  if (/\b(?:has|have|had)\s+(?:bring|go|take|do|write|eat|see|give)\b/.test(from)
    && /\b(?:has|have|had)\s+(?:brought|gone|taken|done|written|eaten|seen|given)\b/.test(to)) {
    return 'present_perfect_past_participle'
  }
  if (/\b(?:a|an)\s+(?:[a-z]+\s+){0,2}[a-z]{3,}s\b/.test(from)
    && !/\b(?:a|an)\b/.test(to) && to && from.replace(/\b(?:a|an)\s+/, '') === to) {
    return 'article_plural_conflict'
  }
}

function occurrenceStart(essay: string, quote: string, occurrence: number) {
  let start = -quote.length
  for (let index = 0; index < occurrence; index++) {
    start = essay.indexOf(quote, start + quote.length)
    if (start === -1) return -1
  }
  return start
}

export function buildEssayEvidence(input: {
  essay: string
  task: SkillTask
  questionType?: string
  annotations: readonly EssayAnnotation[]
  observations: readonly EssayObservation[]
}) {
  const { essay, task, annotations, observations } = input
  const vector = buildSkillFeatures({ taskType: task, questionType: (input.questionType ?? '') as WritingQuestion['questionType'] })
  const evidence = new Map<string, Evidence>()
  function add(item: Omit<Evidence, 'end' | 'codePointStart'>) {
    const { skill, start, quote } = item
    if (!skillApplies(skill, task) || !vector[skill] ||
      start < 0 || essay.slice(start, start + quote.length) !== quote || !quote.trim()) return
    const key = JSON.stringify([skill, start, quote.length])
    const previous = evidence.get(key)
    if (!previous || item.r > previous.r || (item.r === previous.r && item.e < previous.e)) {
      evidence.set(key, { ...item, end: start + quote.length, codePointStart: [...essay.slice(0, start)].length })
    }
  }

  for (const observation of observations) {
    if (observation.certainty !== 'clear') continue
    const e = observation.result === 'correct' ? 1 : observation.result === 'partial' ? .5 : 0
    const knownPattern = Object.hasOwn(ErrorPatterns, observation.pattern ?? '')
      ? ErrorPatterns[observation.pattern as keyof typeof ErrorPatterns] : undefined
    const pattern = e < 1 ? (knownPattern?.[0] === observation.skill ? observation.pattern! : observation.skill) : undefined
    add({
      skill: observation.skill, quote: observation.quote,
      start: occurrenceStart(essay, observation.quote, observation.occurrence),
      e, r: .9, reason: observation.reason, pattern,
      correction: observation.correction && observation.correction !== observation.quote.trim() && !observation.action
        ? observation.correction : undefined,
      action: e < 1 ? observation.action ?? undefined : undefined
    })
  }
  for (const annotation of annotations) {
    if (annotation.uncertainty || annotation.unresolved || annotation.severity === 'low'
      || annotation.end !== annotation.start + annotation.originalText.length) continue
    const compound = /\b(has|have|had) (bring|go|take|do|write|eat|see|give)\s+(a|an) ((?:[a-z]+\s+){0,2}[a-z]{3,}s)\b/i
      .exec(annotation.originalText)
    if (annotation.category === 'grammar' && compound && annotation.replacement) {
      const participles: Record<string, string> = { bring: 'brought', go: 'gone', take: 'taken', do: 'done', write: 'written', eat: 'eaten', see: 'seen', give: 'given' }
      const [, auxiliary, base, article, nounPhrase] = compound
      const correctedVerb = auxiliary + ' ' + participles[base.toLowerCase()]
      if (annotation.replacement.toLowerCase().includes((correctedVerb + ' ' + nounPhrase).toLowerCase())) {
        const verb = auxiliary + ' ' + base
        add({ skill: 'lang_verb_form', start: annotation.start + compound.index, quote: verb,
          e: 0, r: .9, reason: '完成时的助动词后使用过去分词。', pattern: 'present_perfect_past_participle', correction: correctedVerb })
        const noun = article + ' ' + nounPhrase
        add({ skill: 'lang_article_number', start: annotation.start + compound.index + compound[0].indexOf(noun), quote: noun,
          e: 0, r: .9, reason: '不定冠词用于单数可数名词。', pattern: 'article_plural_conflict', correction: nounPhrase })
        continue
      }
    }
    const pattern = annotationPattern(annotation)
    if (!pattern || (!annotation.action && (!annotation.replacement?.trim()
      || annotation.replacement.trim() === annotation.originalText.trim()))) continue
    if ([...evidence.values()].some((item) => item.skill === ErrorPatterns[pattern][0] &&
      item.pattern && item.start <= annotation.start && item.end >= annotation.end)) continue
    add({
      skill: ErrorPatterns[pattern][0], start: annotation.start, quote: annotation.originalText,
      e: 0, r: .9, reason: annotation.explanationZh, pattern,
      correction: annotation.action ? undefined : annotation.replacement, action: annotation.action
    })
  }
  return [...evidence.values()].slice(0, 200)
}
