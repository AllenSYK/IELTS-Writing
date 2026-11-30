import 'server-only'
import { addDaysToDateKey, getDateKeyInTimeZone, LEARNING_TIME_ZONE } from '@/lib/date-utils'
import { allQuestions, buildPrompt, type WritingQuestion } from '@/lib/ielts-questions'
import { calculateTaskScore } from '@/lib/ielts-scoring'
import { canonicalIdentityForQuestion } from '@/lib/shared-question-pool/canonical'
import { excludesAutomaticQuestion, getUserCompletedQuestions, type UserCompletedQuestionSet } from '@/lib/shared-question-pool/completions'
import { skillApplies, SkillsById, WritingSkills, type SkillId } from '@/lib/skill-mastery/catalog'
import { argumentDrill, drillsForSkill, visualDrills, type Drill } from '@/lib/skill-mastery/drills'
import { buildSkillFeatures, QuestionFeatureVersion } from '@/lib/skill-mastery/features'
import { bankWritingQuestion, type BankQuestion } from '@/lib/skill-mastery/question-bank'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { normalizeGeneratedQuestion } from '@/lib/writing-session'
import { AdaptiveVersion, calendarDistance, validCalendarDate, currentAbility, essaysAt, learningAnalytics, weekStart,
  WritingTasks, type PlanSettings, type RatedEssay, type WritingTask } from './scoring'
import { scheduleLearning, skillFocus, type Candidate, type Exposure, type Focus, type Knowledge, type Review } from './schedule'
import { optimizeWritingTarget } from './target'

type Db = ReturnType<typeof createSupabaseServiceRoleClient>
type Kind = 'review' | 'coverage' | 'gap' | 'exploration' | 'mock'
type Source = 'public' | 'built_in' | 'ai' | 'private'
type Reference = { source: Exclude<Source, 'built_in'>; id: string; revision?: string }
type BankItem = { row: BankQuestion; vector: Record<SkillId, number>; difficulty: number; supportsDrill: boolean; revision: string }
type Library = { public: BankItem[]; ai: unknown[]; private: unknown[];
  aiFeatures?: Record<string, { vector: Record<SkillId, number>; difficulty: number; estimatedMinutes: number }> }
type QuestionEntry = { question: WritingQuestion; vector: Partial<Record<SkillId, number>>; difficulty: number;
  source: Source; topics: string[]; reference?: Reference; supportsDrill?: boolean; minutes?: number }
type StoredReasons = { kind: Kind; source: Candidate['source']; skills?: SkillId[]; keys?: string[]; types?: string[]; topics?: string[]; review?: string }
export type CalendarTask = { id: string; task: string; title: string; date: string; minutes: number; status: string;
  completedAt: string | null; recordId: string | null; attemptId: string | null; version: string | null;
  reason: StoredReasons | null; questionId: string | null; locked: boolean }
type SavedProfile = { overall_target: number; exam_date: string | null; minutes_per_session: number; sessions_per_week: number;
  preferred_days: number[]; timezone: string; updated_at: string }
type RawEssay = Omit<RatedEssay, 'criteria' | 'cohort' | 'reliability'> & {
  raw: number[] | Record<string, unknown> | null; legacy?: Record<string, unknown>; algorithm?: string;
  promptVersion?: string; model?: string; hash?: string
}
type Context = {
  profile: SavedProfile | null
  state: { applied_revision: number; calculated_day: string; version: string; snapshot: Snapshot; plan_id: string } | null
  revision: number
  taskStamp: string | null
  versioned: RawEssay[]
  legacy: RawEssay[]
  skills: Array<Knowledge & { skill_id: SkillId; status: string }>
  defaultPrior: number
  reviews: Review[]
  recentDrills: Array<{ id: string; question: string; skill: SkillId; at: string | null; type: string; finished: boolean }>
  tasks: CalendarTask[]
}
type Snapshot = {
  target: ReturnType<typeof optimizeWritingTarget>
  focus: Focus[]
  version: string
  horizon: string
  phase: Array<{ from: string; through: string; kind: 'development' | 'exam' }>
  inputRevision: number
}

const WeekdayOrder = [1, 3, 5, 6, 2, 4, 0]
const LegacyKeys = [
  ['ta', 'taskAchievement', 'task_achievement'], ['cc','coherenceCohesion','coherence_cohesion'],
  ['lr','lexicalResource','lexical_resource'], ['gra','grammaticalRangeAccuracy','grammatical_range_accuracy'],
  ['tr','taskResponse','task_response']
]
const defaultSettings = (timezone: string): PlanSettings => ({ target: 6.5, examDate: null, minutes: 45,
  days: WeekdayOrder.slice(0, 4), timezone })
const topicWords = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean)
const textKey = (question: WritingQuestion) => 'text:' + topicWords(buildPrompt(question)).join(' ')
const sourceName: Record<Source, Candidate['source']> = { public: 'past_paper', built_in: 'built_in', ai: 'ai', private: 'private' }

function settingsFor(profile: SavedProfile | null) {
  // All learning natural-day calculations use Beijing Time (Asia/Shanghai) uniformly.
  const fallback = defaultSettings(LEARNING_TIME_ZONE)
  return profile ? {
    target: profile.overall_target, examDate: profile.exam_date, minutes: profile.minutes_per_session,
    days: profile.preferred_days.length ? profile.preferred_days : WeekdayOrder.slice(0, profile.sessions_per_week),
    timezone: LEARNING_TIME_ZONE
  } : fallback
}

function extractEssays(context: Context) {
  const seen = new Set<string>()
  const seenContent = new Set<string>()
  const records: RatedEssay[] = []
  for (const row of [...context.versioned, ...context.legacy]) {
    const key = row.id + ':' + row.task
    const content = row.hash ? row.task + ':' + row.hash : undefined
    if (seen.has(key) || content && seenContent.has(content)) continue
    seen.add(key)
    if (content) seenContent.add(content)
    const criteria = Array.isArray(row.raw) && !row.legacy ? row.raw : LegacyKeys
      .filter(([key]) => key !== (row.task === 'task1' ? 'tr' : 'ta'))
      .sort(([a], [b]) => Number(b === 'tr') - Number(a === 'tr'))
      .map(([short, camel, snake]) => {
        const raw = row.raw as Record<string, { score?: unknown }> | null
        const value = raw?.[camel]?.score ?? raw?.[snake]?.score ?? row.legacy?.[short]
        return typeof value === 'string' || typeof value === 'number' ? value : null
      })
    const scoring = calculateTaskScore(criteria)
    if (!scoring) continue
    records.push({ id: row.id, task: row.task, at: row.at, availableAt: row.availableAt, mock: row.mock, type: row.type,
      questionId: row.questionId, criteria: scoring.rawCriteria, reliability: row.legacy ? .65 : .9,
      cohort: row.algorithm && row.promptVersion && row.model ? [row.algorithm, row.promptVersion, row.model].join(':') : null })
  }
  return records
}

function safeQuestion(input: unknown) {
  try {
    const question = normalizeGeneratedQuestion(input)
    if (question.taskType === 'task1' && question.questionType !== 'letter' &&
      !(question.chartSpec || question.processSpec || question.mapSpec || question.generatedSource === 'user_upload' && question.image)) return null
    return question
  } catch { return null }
}

function collectEntries(library: Library) {
  const entries: QuestionEntry[] = []
  for (const item of library.public) {
    let prepared
    try { prepared = bankWritingQuestion(item.row) } catch { continue }
    const question = safeQuestion(prepared)
    if (question) entries.push({ question, source: 'public', vector: item.vector, difficulty: Number(item.difficulty),
      topics: item.row.topics ?? [], supportsDrill: item.supportsDrill,
      reference: { source: 'public', id: item.row.id, revision: item.revision } })
  }
  for (const source of ['built_in', 'ai', 'private'] as const) {
    for (const input of source === 'built_in' ? allQuestions : library[source]) {
      const question = safeQuestion(input)
      if (!question) continue
      const features = source === 'ai' ? library.aiFeatures?.[question.id] : undefined
      entries.push({ question, source, vector: features?.vector ?? buildSkillFeatures(question),
        difficulty: features?.difficulty ?? .5, minutes: features?.estimatedMinutes,
        topics: question.topic ? [question.topic] : [], reference: source === 'built_in' ? undefined : { source, id: question.id } })
    }
  }
  return entries
}

function prepareLibrary(
  library: Library,
  focusFor: (skill: SkillId, task: WritingTask) => Focus,
  context: Context,
  completed?: UserCompletedQuestionSet
) {
  const candidates: Candidate[] = []
  const entries = new Map<string, QuestionEntry[]>()
  const drills = new Map<string, Drill>()
  const finished = new Set(context.recentDrills.filter((item) => item.finished).map((item) => item.id))
  const unavailable = new Set(context.tasks.flatMap((item) => item.attemptId && item.reason?.keys ? item.reason.keys : []))
  const lastTask1 = [...context.versioned, ...context.legacy].filter((essay) => essay.task === 'task1' && essay.type)
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  const generalTraining = lastTask1?.type === 'letter'
  const catalog = collectEntries(library).filter(({ question }) =>
    question.taskType !== 'task1' || (question.questionType === 'letter') === generalTraining)
  const pushDrill = (drill: Drill, entry?: QuestionEntry) => {
    if (finished.has(drill.id) || unavailable.has(drill.id) || drills.has(drill.id)) return
    // Bind a re-exposure to its skill and source, leaving related skills available on new prompts.
    const keys = [drill.id, 'drill:' + drill.skill + ':' + drill.questionKey]
    const focus = { ...focusFor(drill.skill, drill.task), value: entry?.vector[drill.skill] ?? 1 }
    drills.set(drill.id, drill)
    if (entry) entries.set(drill.id, [entry])
    candidates.push({ id: drill.id, keys, task: drill.task, form: 'drill', title: SkillsById.get(drill.skill)!.label,
      minutes: { choice: 5, gap: 5, correction: 5, rewrite: 8, paragraph: 10 }[drill.format],
      difficulty: drill.difficulty, source: 'drill', types: [drill.questionType], topics: entry?.topics ?? [],
      focus: [focus], drill: { id: drill.id, skill: drill.skill, pattern: drill.pattern }, pattern: drill.pattern })
  }
  for (const skill of WritingSkills) {
    for (const draft of drillsForSkill(skill.id)) {
      pushDrill(draft)
      if (skill.group === 'language') {
        const task = draft.task === 'task1' ? 'task2' : 'task1'
        pushDrill({ ...draft, task, id: draft.id + ':' + task })
      }
    }
  }
  const writing: Candidate[] = []
  for (const entry of catalog) {
    const { question } = entry
    entries.set(question.id, [entry])
    const focus = WritingSkills.flatMap((skill) => entry.vector[skill.id] && skillApplies(skill.id, question.taskType)
      ? [{ ...focusFor(skill.id, question.taskType), value: entry.vector[skill.id]! }] : [])
    // Permanently exclude questions already completed by this user from auto-recommended writing essays & mocks,
    // while still allowing skill drills derived from the question bank.
    const canonicalId = canonicalIdentityForQuestion(question).canonicalQuestionId
    if (!completed || !excludesAutomaticQuestion(question, completed)) {
      const essay: Candidate = { id: question.id, keys: [question.id, canonicalId, textKey(question)], task: question.taskType,
        form: 'essay', title: question.title, minutes: entry.minutes ?? (question.taskType === 'task1' ? 20 : 40), difficulty: entry.difficulty,
        source: sourceName[entry.source], types: [question.questionType], topics: entry.topics, focus }
      writing.push(essay)
    }
    if (entry.supportsDrill) {
      for (const skill of focus) {
        if (skill.id.startsWith('lang_')) continue
        const revision = entry.reference?.revision
        if (question.taskType === 'task1') {
          for (const exercise of visualDrills(question, skill.id, question.id, entry.difficulty, revision)) {
            if (exercise.sequence !== 'judge' || finished.has(exercise.id.replace(/:judge$/, ':identify'))) pushDrill(exercise, entry)
          }
        } else {
          const exercise = argumentDrill(skill.id, question.id, question.questionType, buildPrompt(question), entry.difficulty, revision)
          if (exercise) pushDrill(exercise, entry)
        }
      }
    }
  }
  candidates.push(...writing)
  const best = (task: WritingTask) => writing.filter((candidate) => candidate.task === task)
    .sort((a, b) => Number(b.source === 'past_paper') - Number(a.source === 'past_paper') ||
      b.focus.reduce((sum, skill) => sum + skill.value * skill.contribution, 0) -
      a.focus.reduce((sum, skill) => sum + skill.value * skill.contribution, 0) || a.id.localeCompare(b.id)).slice(0, 12)
  const task2 = best('task2')
  for (const [index, first] of best('task1').entries()) {
    for (const second of [task2[index % task2.length], task2[(index + 1) % task2.length]]) {
      if (!second) continue
      const id = first.id + '+' + second.id
      if (entries.has(id)) continue
      entries.set(id, [...entries.get(first.id)!, ...entries.get(second.id)!])
      candidates.push({ id, keys: [...first.keys, ...second.keys], task: 'mock', form: 'mock', title: '完整写作模考', minutes: 60,
        difficulty: (first.difficulty + 2 * second.difficulty) / 3, source: 'past_paper', types: [...first.types, ...second.types],
        topics: [...first.topics, ...second.topics], focus: [...first.focus, ...second.focus] })
    }
  }
  return { candidates, entries, drills }
}

async function loadContext(db: Db, userId: string, now: Date, timezone: string, calendar: boolean) {
  const { data, error } = await db.rpc('adaptive_learning_context', {
    p_user: userId, p_day: getDateKeyInTimeZone(now, timezone), p_calendar: calendar
  })
  if (error || !data) throw new Error(error?.code || 'ADAPTIVE_CONTEXT_UNAVAILABLE')
  if (Array.isArray(data)) throw new Error('PGRST202')
  return data as Context
}

function diagnosis(context: Context, settings: PlanSettings, now: Date, essays: RatedEssay[]) {
  const today = getDateKeyInTimeZone(now, settings.timezone)
  const remaining = settings.examDate ? Math.max(0, calendarDistance(settings.examDate, today)) : null
  const opportunities = Array.from({ length: Math.min(remaining ?? 28, 28) }, (_, index) => addDaysToDateKey(today, index))
    .filter((day) => settings.days.includes(new Date(day).getUTCDay())).length
  const target = optimizeWritingTarget(currentAbility(essays, now, settings.timezone), settings, remaining, opportunities)
  const known = new Map(context.skills.map((skill) => [skill.skill_id, skill]))
  const focusFor = (id: SkillId, task: WritingTask) => skillFocus(id, task, target.gaps,
    known.get(id) ?? { p: context.defaultPrior, prior: context.defaultPrior, confidence: 0, coverage: {} })
  const focus = WritingSkills.flatMap(({ id }) => WritingTasks.filter((task) => skillApplies(id, task)).map((task) => focusFor(id, task)))
    .sort((a, b) => b.contribution * (1 - b.mastery) - a.contribution * (1 - a.mastery) ||
      a.mastery - b.mastery || a.id.localeCompare(b.id) || a.task.localeCompare(b.task))
  const end = settings.examDate ? addDaysToDateKey(settings.examDate, -1) : null
  const horizon = end && end < addDaysToDateKey(today, 13) ? (end < today ? today : end) : addDaysToDateKey(today, 13)
  const phase: Snapshot['phase'] = []
  if (end && end > horizon) {
    const examStart = addDaysToDateKey(settings.examDate!, -7)
    const from = addDaysToDateKey(horizon, 1)
    if (examStart > from) phase.push({ from, through: addDaysToDateKey(examStart, -1), kind: 'development' })
    phase.push({ from: examStart > from ? examStart : from, through: end, kind: 'exam' })
  }
  const snapshot: Snapshot = { target, focus, horizon, phase, version: AdaptiveVersion, inputRevision: context.revision }
  return { snapshot, today, focusFor }
}

function planProgress(tasks: CalendarTask[], today: string, timezone: string) {
  const monday = weekStart(today)
  const sunday = addDaysToDateKey(monday, 6)
  const week = tasks.filter((task) => task.date >= monday && task.date <= sunday)
  const completions = tasks.filter((task) => task.status === 'completed' && task.completedAt).map((task) => {
    const day = getDateKeyInTimeZone(task.completedAt!, timezone)
    return { day, id: task.id, title: task.title, minutes: task.minutes }
  }).sort((a, b) => b.day.localeCompare(a.day))
  const todayRemaining = tasks.filter((task) => task.date === today && ['pending','in_progress'].includes(task.status))
    .reduce((minutes, task) => minutes + task.minutes, 0)
  return { todayRemaining, scheduled: week.length, completed: week.filter((task) => task.status === 'completed').length,
    weekStart: monday, weekEnd: sunday, completions }
}

export async function refreshAdaptivePlan(db: Db, userId: string, timeZone: string = LEARNING_TIME_ZONE, input?: PlanSettings) {
  void timeZone
  const now = new Date()
  for (let attempt = 0; attempt < 3; attempt++) {
    const context = await loadContext(db, userId, now, LEARNING_TIME_ZONE, false)
    const settings = input ? { ...input, timezone: LEARNING_TIME_ZONE } : settingsFor(context.profile)
    const day = getDateKeyInTimeZone(now, settings.timezone)
    if (!input && (!context.profile || context.state?.calculated_day === day && context.state.applied_revision === context.revision
      && context.state.version === AdaptiveVersion)) return true

    const [current, library, completed] = await Promise.all([
      loadContext(db, userId, now, settings.timezone, true),
      db.rpc('adaptive_learning_library', { p_user: userId, p_features: QuestionFeatureVersion }),
      getUserCompletedQuestions(db, userId)
    ])
    if (context.profile?.updated_at !== current.profile?.updated_at) continue
    if (library.error || !library.data) throw new Error('ADAPTIVE_LIBRARY_UNAVAILABLE')
    const essays = essaysAt(extractEssays(current), now)
    const { snapshot, today, focusFor } = diagnosis(current, settings, now, essays)
    const from = current.tasks.some((task) => task.date === today && task.status !== 'rescheduled') || current.state?.calculated_day === today
      ? addDaysToDateKey(today, 1) : today
    const { candidates, entries, drills } = prepareLibrary(library.data as Library, focusFor, current, completed)
    const carried = current.tasks.filter((task) => task.date < from || task.locked || task.status !== 'pending')
    const history: Exposure[] = carried.filter((task) => task.status !== 'skipped' && task.status !== 'rescheduled').map((task) =>
      ({ date: task.date, keys: task.reason?.keys ?? (task.questionId?.split('+') ?? []), types: task.reason?.types ?? [],
        topics: task.reason?.topics ?? [], skills: task.reason?.skills ?? [] }))
    for (const essay of essays) {
      const entry = essay.questionId ? entries.get(essay.questionId)?.[0] : undefined
      history.push({ date: getDateKeyInTimeZone(essay.at, settings.timezone), keys: essay.questionId ? [essay.questionId] : [],
        types: essay.type ? [essay.type] : [], topics: entry?.topics ?? [], skills: [] })
    }
    for (const drill of current.recentDrills) {
      if (!drill.at || !drill.finished) continue
      history.push({ date: getDateKeyInTimeZone(drill.at, settings.timezone),
        keys: [drill.id, 'drill:' + drill.skill + ':' + drill.question], types: [drill.type], topics: [], skills: [drill.skill] })
    }
    const scheduled = scheduleLearning({ settings, from, through: snapshot.horizon, candidates, reviews: current.reviews,
      history: history.filter((entry) => entry.date >= addDaysToDateKey(today, -28)),
      today, reserved: carried.map((task) => ({ ...task, skills: task.reason?.skills, review: task.reason?.review })) })
    const tasks = scheduled.map((task) => {
      const refs = entries.get(task.id)?.flatMap((entry) => entry.reference ? [entry.reference] : []) ?? []
      const assignments = task.form === 'drill' ? {} : Object.fromEntries((entries.get(task.id) ?? []).map(({ question, source }) => [
        question.taskType, { question, expected: source === 'ai' ? 'ai_generated' : 'question_bank', actual: source === 'ai' ? 'ai_generated' : 'question_bank' }
      ]))
      const primary = [...task.focus].sort((a, b) => b.value * b.contribution * (1 - b.mastery) - a.value * a.contribution * (1 - a.mastery)).slice(0, 3)
      return { date: task.date, task: task.form === 'drill' ? task.reason === 'review' ? 'review' : 'grammar_drill' : task.task === 'mock' ? 'full_test' : task.task,
        questionId: task.id, source: task.form === 'drill' ? task.reason === 'review' ? 'review' : 'weakness_drill'
          : task.source === 'past_paper' ? 'past_paper' : 'built_in',
        title: task.title, minutes: task.minutes, writingMode: task.form === 'drill' || task.task === 'mock' ? null : task.task,
        reason: { kind: task.reason, rank: task.rank, source: task.source, keys: task.keys, types: task.types, topics: task.topics,
          skills: primary.map(({ id }) => id), focus: primary, refs, review: task.review, version: AdaptiveVersion },
        ...(task.drill ? { drill: drills.get(task.id) } : { assignments })
      }
    })
    const { data, error } = await db.rpc('commit_adaptive_learning', {
      p_user: userId, p_version: AdaptiveVersion, p_expected: current.revision, p_task_stamp: current.taskStamp,
      p_profile_stamp: current.profile?.updated_at ?? null, p_day: today, p_from: from, p_through: snapshot.horizon,
      p_settings: settings, p_snapshot: snapshot, p_tasks: tasks
    })
    if (error && (error.code !== '23514' || error.message !== 'Previously submitted question cannot be assigned')) {
      throw new Error(error.code)
    }
    if (data === true) return true
  }
  return false
}

export async function adaptiveOverview(db: Db, userId: string, timeZone: string = LEARNING_TIME_ZONE, range: '7' | '14' | '30' | 'all' = '14') {
  void timeZone
  const now = new Date()
  const context = await loadContext(db, userId, now, LEARNING_TIME_ZONE, false)
  const settings = settingsFor(context.profile)
  const essays = essaysAt(extractEssays(context), now)
  const { snapshot, today } = diagnosis(context, settings, now, essays)
  const saved = context.state?.snapshot
  const selected = new Map<SkillId, Focus>()
  if (context.skills.length || essays.length) {
    for (const skill of snapshot.focus) {
      if (!selected.has(skill.id) && (skill.contribution > 0 || skill.uncertainty < 1)) selected.set(skill.id, skill)
    }
  }
  const focus = [...selected.values()].map(({ id, uncertainty, mastery, task }) => ({
    id, label: SkillsById.get(id)!.label, uncertainty, mastery, task,
    status: context.skills.find(({ skill_id }) => skill_id === id)?.status ?? null
  }))
  const analytics = learningAnalytics(essays, now, settings.timezone, range)
  return {
    settings, configured: !!context.profile, today, range, analytics, focus,
    plan: { horizon: saved?.horizon ?? null, stage: (saved ?? snapshot).target.stage, status: (saved ?? snapshot).target.status,
      phase: saved?.phase ?? [], needsRefresh: !!context.profile &&
        (context.state?.applied_revision !== context.revision || context.state.calculated_day !== today || context.state.version !== AdaptiveVersion) },
    progress: planProgress(context.tasks, today, settings.timezone)
  }
}

export async function adaptiveCalendar(db: Db, userId: string, month: string) {
  const monthStart = month + '-01'
  if (!validCalendarDate(monthStart)) return []
  const next = new Date(monthStart)
  next.setUTCMonth(next.getUTCMonth() + 1)
  const end = addDaysToDateKey(next.toISOString().slice(0, 10), 6)
  const fields = 'id, scheduled_date, task_type, title, estimated_minutes, status, completed_at, writing_record_id, adaptive_attempt_id, adaptive_version, training_reason, question_id, is_locked, study_plans!inner(status)'
  const [monthTasks, ongoing] = await Promise.all([
    db.from('study_plan_tasks').select(fields).eq('user_id', userId)
      .gte('scheduled_date', addDaysToDateKey(monthStart, -6)).lte('scheduled_date', end).order('scheduled_date').order('created_at').order('id'),
    db.from('study_plan_tasks').select(fields).eq('user_id', userId).eq('status', 'in_progress').order('scheduled_date').order('id')
  ])
  if (monthTasks.error || ongoing.error) throw new Error(monthTasks.error?.code ?? ongoing.error?.code)
  const tasks = [...new Map([...(monthTasks.data ?? []), ...(ongoing.data ?? [])].map((task) => [task.id, task])).values()]
  return tasks.filter((task) => ['completed','in_progress','skipped','rescheduled'].includes(task.status) ||
    (task.study_plans as unknown as { status: string }).status === 'active').map((task): CalendarTask => ({
      id: task.id, date: task.scheduled_date, task: task.task_type, title: task.title, minutes: task.estimated_minutes,
      status: task.status, completedAt: task.completed_at, recordId: task.writing_record_id, attemptId: task.adaptive_attempt_id,
      version: task.adaptive_version, reason: task.training_reason, questionId: task.question_id, locked: task.is_locked
    }))
}

export async function drainAdaptiveLearning(userId: string) {
  try { await refreshAdaptivePlan(createSupabaseServiceRoleClient(), userId, LEARNING_TIME_ZONE) }
  catch { /* The durable revision is available to the next event or calendar request. */ }
}
