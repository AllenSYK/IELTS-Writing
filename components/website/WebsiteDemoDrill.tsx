'use client'

import { useId, useState, type FormEvent } from 'react'
import { ArrowRight, Check, Lightbulb, RotateCcw, X } from 'lucide-react'
import styles from '@/app/website.module.css'

export type DemoDrillItem = {
  id: string
  skill: string
  skillLabel: string
  criterionTag: string
  format: 'choice' | 'gap' | 'correction'
  instructions: string
  stem: string
  hint: string
  rubric: string
  options?: string[]
  accepted: string[]
}

// Exact deterministic rule-based items sourced from lib/skill-mastery/drills.ts
// (loaded lazily with this tab so initial SSR Flight & bundle remain minimal).
const DEFAULT_DEMO_DRILLS: readonly DemoDrillItem[] = [
  {
    id: 'writing-drills-v1:lang_agreement:choice',
    skill: 'lang_agreement',
    skillLabel: '主谓一致',
    criterionTag: 'GRA',
    format: 'choice',
    instructions: '从以下选项中选出最符合语境的一项。',
    stem: 'One of the new bus routes ___ the university.',
    hint: '先判断整句要表达的意思，再检查目标形式。',
    rubric: '主语中心词是单数 one，谓语用 serves。',
    options: ['serve', 'are serving', 'serves'],
    accepted: ['serves']
  },
  {
    id: 'writing-drills-v1:lang_article_number:sentence:2',
    skill: 'lang_article_number',
    skillLabel: '冠词与单复数',
    criterionTag: 'GRA',
    format: 'correction',
    instructions: '只填写引号内短语的修正。',
    stem: 'Correct the quoted phrase: City planners proposed “a new routes”.',
    hint: '先观察冠词与后面名词的数或可数性。',
    rubric: '让冠词与名词的数一致。',
    accepted: ['new routes', 'a new route']
  },
  {
    id: 'writing-drills-v1:lang_verb_form:sentence:2',
    skill: 'lang_verb_form',
    skillLabel: '时态与动词形式',
    criterionTag: 'GRA',
    format: 'gap',
    instructions: '填写目标词或短语。',
    stem: 'The new timetable has ___ (give) passengers more flexibility.',
    hint: '根据句子的主语、时态和上下文确定目标形式。',
    rubric: 'give 的过去分词是 given。',
    accepted: ['given']
  }
]

function canonicalAnswer(answer: string) {
  return answer
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

export function WebsiteDemoDrill({
  drills = DEFAULT_DEMO_DRILLS,
  onNavigatePlan
}: {
  drills?: readonly DemoDrillItem[]
  onNavigatePlan: () => void
}) {
  const inputId = useId()
  const [activeIndex, setActiveIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState<Record<string, boolean>>({})
  const [showHint, setShowHint] = useState<Record<string, boolean>>({})

  const drill = drills[activeIndex] ?? drills[0]
  if (!drill) return null

  const currentAnswer = answers[drill.id] ?? ''
  const isSubmitted = Boolean(submitted[drill.id])
  const isHintVisible = Boolean(showHint[drill.id])
  const isCorrect =
    isSubmitted &&
    drill.accepted.some((candidate) => canonicalAnswer(candidate) === canonicalAnswer(currentAnswer))

  function updateAnswer(value: string) {
    setAnswers((prev) => ({ ...prev, [drill.id]: value }))
    if (isSubmitted) {
      setSubmitted((prev) => ({ ...prev, [drill.id]: false }))
    }
  }

  function handleSubmit(event?: FormEvent) {
    event?.preventDefault()
    if (!currentAnswer.trim()) return
    setSubmitted((prev) => ({ ...prev, [drill.id]: true }))
  }

  function handleReset() {
    setAnswers((prev) => ({ ...prev, [drill.id]: '' }))
    setSubmitted((prev) => ({ ...prev, [drill.id]: false }))
    setShowHint((prev) => ({ ...prev, [drill.id]: false }))
  }

  const completedCount = drills.filter((item) => {
    if (!submitted[item.id]) return false
    const value = answers[item.id] ?? ''
    return item.accepted.some((candidate) => canonicalAnswer(candidate) === canonicalAnswer(value))
  }).length

  return (
    <div className={styles.drillWorkspace}>
      <aside className={styles.drillSidebar}>
        <div className={styles.drillContext}>
          <p className={styles.eyebrowMeta}>由批改报告自动关联 · 错题专项</p>
          <h3 className={styles.panelTitle}>针对性语法准确性训练</h3>
          <p className={styles.panelSubcopy}>
            演示作文在语法范围与准确性（GRA 6）暴露了分句连接与结构控制问题。正式产品会将作文证据映射至 31 项技能，自动推送专项练习。
          </p>
        </div>

        <div className={styles.drillQueue} role="group" aria-label="选择专项练习题">
          {drills.map((item, idx) => {
            const active = idx === activeIndex
            const itemSubmitted = Boolean(submitted[item.id])
            const itemCorrect =
              itemSubmitted &&
              item.accepted.some(
                (candidate) => canonicalAnswer(candidate) === canonicalAnswer(answers[item.id] ?? '')
              )

            return (
              <button
                key={item.id}
                type="button"
                className={styles.drillQueueItem}
                data-active={active ? 'true' : 'false'}
                aria-pressed={active}
                onClick={() => setActiveIndex(idx)}
              >
                <span className={styles.drillQueueIndex}>{`0${idx + 1}`}</span>
                <span className={styles.drillQueueMeta}>
                  <span className={styles.drillQueueTitle}>{item.skillLabel}</span>
                  <span className={styles.drillQueueTag}>
                    {item.criterionTag} · {item.format === 'choice' ? '语境选择' : item.format === 'correction' ? '短语改错' : '句法填空'}
                  </span>
                </span>
                <span
                  className={styles.drillQueueStatus}
                  data-state={itemCorrect ? 'correct' : itemSubmitted ? 'retry' : 'idle'}
                  aria-label={itemCorrect ? '已答对' : itemSubmitted ? '待修正' : '未作答'}
                >
                  {itemCorrect ? <Check size={14} aria-hidden="true" /> : itemSubmitted ? <X size={14} aria-hidden="true" /> : null}
                </span>
              </button>
            )
          })}
        </div>

        <p className={styles.drillProvenance}>
          本地确定性规则判题演示（已完成 {completedCount}/{drills.length}）· 题目来自平台真实技能题库，不消耗 AI 额度，不保存个人记录。
        </p>
      </aside>

      <div className={styles.drillStage}>
        <form className={styles.drillCard} onSubmit={handleSubmit}>
          <header className={styles.drillCardHeader}>
            <div>
              <p className={styles.eyebrowMeta}>
                {drill.criterionTag} · {drill.skillLabel}
              </p>
              <p className={styles.drillInstructions}>{drill.instructions}</p>
            </div>
            <span className={styles.drillCounter}>
              第 {activeIndex + 1} / {drills.length} 题
            </span>
          </header>

          <p className={styles.drillStem} lang="en">
            {drill.stem}
          </p>

          {drill.format === 'choice' && drill.options ? (
            <div className={styles.drillOptions} role="radiogroup" aria-label="选择答案">
              {drill.options.map((option) => {
                const selected = currentAnswer === option
                const optionIsAnswer = drill.accepted.some(
                  (candidate) => canonicalAnswer(candidate) === canonicalAnswer(option)
                )
                const state = isSubmitted
                  ? optionIsAnswer
                    ? 'correct'
                    : selected
                      ? 'wrong'
                      : 'neutral'
                  : selected
                    ? 'selected'
                    : 'neutral'

                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={styles.drillOption}
                    data-state={state}
                    lang="en"
                    onClick={() => updateAnswer(option)}
                  >
                    <span className={styles.drillOptionDot} aria-hidden="true" />
                    <span>{option}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className={styles.drillInputBlock}>
              <label htmlFor={inputId} className={styles.drillInputLabel}>
                输入英文答案
              </label>
              <input
                id={inputId}
                type="text"
                lang="en"
                autoComplete="off"
                spellCheck={false}
                className={styles.drillInput}
                placeholder={drill.format === 'correction' ? '输入修正后的短语…' : '输入正确词形…'}
                value={currentAnswer}
                onChange={(event) => updateAnswer(event.target.value)}
              />
            </div>
          )}

          {isHintVisible && (
            <p className={styles.drillHintBox}>
              <Lightbulb size={15} aria-hidden="true" />
              <span>提示：{drill.hint}</span>
            </p>
          )}

          <div className={styles.drillActionBar}>
            <div className={styles.drillActionLeft}>
              <button
                type="submit"
                className={styles.workbenchPrimaryBtn}
                disabled={!currentAnswer.trim()}
              >
                核对答案
              </button>
              <button
                type="button"
                className={styles.workbenchQuietBtn}
                onClick={() => setShowHint((prev) => ({ ...prev, [drill.id]: !prev[drill.id] }))}
              >
                <Lightbulb size={15} aria-hidden="true" />
                <span>{isHintVisible ? '收起提示' : '查看提示'}</span>
              </button>
              {(currentAnswer || isSubmitted) && (
                <button
                  type="button"
                  className={styles.workbenchQuietBtn}
                  onClick={handleReset}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>重置</span>
                </button>
              )}
            </div>

            {activeIndex < drills.length - 1 ? (
              <button
                type="button"
                className={styles.workbenchLinkBtn}
                onClick={() => setActiveIndex((prev) => Math.min(drills.length - 1, prev + 1))}
              >
                <span>下一题</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className={styles.workbenchLinkBtn}
                onClick={onNavigatePlan}
              >
                <span>查看 14 天规划排程</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          {isSubmitted && (
            <div
              className={styles.drillResult}
              data-outcome={isCorrect ? 'correct' : 'incorrect'}
              role="status"
              aria-live="polite"
            >
              <p className={styles.drillResultTitle}>
                {isCorrect ? '回答正确' : '还差一点，可对照解析修改后再试'}
              </p>
              <p className={styles.drillResultFeedback}>{drill.rubric}</p>
              <p className={styles.drillResultExample}>
                参考答案：<strong lang="en">{drill.accepted[0]}</strong>
              </p>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
