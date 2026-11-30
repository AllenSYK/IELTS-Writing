'use client'

import Link from 'next/link'
import { Upload } from 'lucide-react'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Panel, Button, SegmentedControl } from '@/components/ui/controls'
import { DraftManager } from '@/components/practice/DraftManager'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { userScopedStorageKey } from '@/lib/user-storage'
import { normalizePromptSelection } from '@/lib/prompt-request-selection'
import {
  DefaultPromptSelection,
  Task1ChartLabels,
  Task1ChartTypes,
  Task1SubtypeLabels,
  Task2EssayLabels,
  Task2EssayTypes,
  Task2TopicLabels,
  Task2Topics,
  searchParamsForSelection,
  selectedTask1SubtypeOptions,
  type PromptSelection
} from '@/lib/writing-options'
import type { WritingTaskType } from '@/lib/writing-records'
import styles from './practice.module.css'

type Mode = { mode: WritingTaskType; title: string; minutes: string; words: string; recommended?: boolean }

function Options<T extends string>({ name, values, labels, value, onChange }: {
  name: string
  values: readonly T[]
  labels: Record<T, string>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className={styles.optionList}>
      {values.map((option) => {
        const selected = option === value
        return (
          <label className={styles.optionTile} data-selected={selected ? 'true' : undefined} key={option}>
            <input
              className="sr-only"
              type="radio"
              name={name}
              value={option}
              checked={selected}
              onChange={() => onChange(option)}
            />
            <span>{labels[option]}</span>
          </label>
        )
      })}
    </div>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <fieldset className={styles.group}><legend>{label}</legend>{children}</fieldset>
}

const task2EssayAdvanced = ['outweigh', 'cause_solution', 'two_part', 'positive_negative', 'direct_question'] as const
const task2TopicAdvanced = ['government', 'globalization', 'media_advertising', 'transport', 'urban_development', 'crime', 'family', 'teenagers'] as const
const task2Essays = Task2EssayTypes.filter((type) => !(task2EssayAdvanced as readonly string[]).includes(type))
const task2Topics = Task2Topics.filter((topic) => !(task2TopicAdvanced as readonly string[]).includes(topic))

function subscribeSelection() {
  return () => {}
}

function readSelection(key: string | null) {
  try { return key ? window.sessionStorage.getItem(key) ?? '' : '' } catch { return '' }
}

function fromStorage(value: string) {
  try { return value ? normalizePromptSelection(JSON.parse(value)) : DefaultPromptSelection } catch { return DefaultPromptSelection }
}

export function WritingModeSelector({
  modes, initialDraftsOpen = false, initialDraftTab
}: {
  modes: readonly Mode[]
  initialDraftsOpen?: boolean
  initialDraftTab?: WritingTaskType
}) {
  const { userId } = useUserSession()
  const storageKey = userId ? userScopedStorageKey('ielts-writing-prompt-selection-v1', userId) : null
  const persisted = useSyncExternalStore(subscribeSelection, () => readSelection(storageKey), () => '')
  const [local, setLocal] = useState<{ key: string | null; value: PromptSelection }>()
  const selection = local && local.key === storageKey ? local.value : fromStorage(persisted)
  const [activeMode, setActiveMode] = useState<WritingTaskType>(
    () => modes.find((mode) => mode.recommended)?.mode ?? 'task2'
  )
  const [confirmOpen, setConfirmOpen] = useState(false)
  const submitRef = useRef<HTMLButtonElement>(null)
  const mode = modes.find((item) => item.mode === activeMode)
  const task1Subtypes = selectedTask1SubtypeOptions(selection.task1ChartType)
  const modeLabels = Object.fromEntries(modes.map((item) => [item.mode, item.title])) as Record<WritingTaskType, string>
  const params = searchParamsForSelection(activeMode, selection).toString()
  const href = `/write/${activeMode}${params ? `?${params}` : ''}`

  function update(patch: Partial<PromptSelection>) {
    const next = normalizePromptSelection({ ...selection, ...patch })
    setLocal({ key: storageKey, value: next })
    try {
      if (storageKey) window.sessionStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // In-memory configuration remains available.
    }
  }

  return (
    <div className={styles.pageStack}>
      <div className={styles.introBar}>
        <p className={styles.introCopy}>选择练习模式，再按题型与主题生成或复用共享题库题目。</p>
        <div className={styles.introActions}>
          <Link className="ds-button ds-button--secondary" href="/practice/upload">
            <Upload size={15} aria-hidden="true" />
            上传题目
          </Link>
          <DraftManager initialOpen={initialDraftsOpen} initialTab={initialDraftTab} />
        </div>
      </div>

      <Panel className={styles.configPanel}>
        <div className={styles.configHeader}>
          <h2 className={styles.configTitle} id="ai-practice-heading">AI 出题配置</h2>
          <span className={styles.configMeta}>{mode?.minutes} · {mode?.words}</span>
        </div>

        <form
          className={styles.form}
          aria-labelledby="ai-practice-heading"
          action={`/write/${activeMode}`}
          onSubmit={(event) => {
            event.preventDefault()
            setConfirmOpen(true)
          }}
        >
          <SegmentedControl
            label="练习模式"
            options={modes.map(({ mode }) => ({ value: mode, label: modeLabels[mode] }))}
            value={activeMode}
            onChange={setActiveMode}
          />

          <div className={activeMode === 'mock' ? styles.twoCols : styles.singleCol}>
            {activeMode !== 'task2' && (
              <section className={styles.task} aria-labelledby="practice-task1">
                <h3 id="practice-task1">Task 1 小作文</h3>
                <Group label="图表类型">
                  <Options
                    name="task1Chart"
                    values={Task1ChartTypes}
                    labels={Task1ChartLabels}
                    value={selection.task1ChartType}
                    onChange={(task1ChartType) => update({ task1ChartType })}
                  />
                </Group>
                {task1Subtypes.length > 1 && (
                  <Group label="图表子类">
                    <Options
                      name="task1Subtype"
                      values={task1Subtypes}
                      labels={Task1SubtypeLabels}
                      value={selection.task1Subtype}
                      onChange={(task1Subtype) => update({ task1Subtype })}
                    />
                  </Group>
                )}
              </section>
            )}

            {activeMode !== 'task1' && (
              <section className={styles.task} aria-labelledby="practice-task2">
                <h3 id="practice-task2">Task 2 大作文</h3>
                <Group label="议论文题型">
                  <Options
                    name="task2Essay"
                    values={task2Essays}
                    labels={Task2EssayLabels}
                    value={selection.task2EssayType}
                    onChange={(task2EssayType) => update({ task2EssayType })}
                  />
                  <details open={(task2EssayAdvanced as readonly string[]).includes(selection.task2EssayType) || undefined}>
                    <summary>更多题型</summary>
                    <Options
                      name="task2Essay"
                      values={task2EssayAdvanced}
                      labels={Task2EssayLabels}
                      value={selection.task2EssayType}
                      onChange={(task2EssayType) => update({ task2EssayType })}
                    />
                  </details>
                </Group>
                <Group label="议论文主题">
                  <Options
                    name="task2Topic"
                    values={task2Topics}
                    labels={Task2TopicLabels}
                    value={selection.task2Topic}
                    onChange={(task2Topic) => update({ task2Topic })}
                  />
                  <details open={(task2TopicAdvanced as readonly string[]).includes(selection.task2Topic) || undefined}>
                    <summary>更多主题</summary>
                    <Options
                      name="task2Topic"
                      values={task2TopicAdvanced}
                      labels={Task2TopicLabels}
                      value={selection.task2Topic}
                      onChange={(task2Topic) => update({ task2Topic })}
                    />
                  </details>
                </Group>
              </section>
            )}
          </div>

          <div className={styles.actions}>
            <span className={styles.actionsMeta}>{mode?.minutes} · {mode?.words}</span>
            <div className={styles.actionButtons}>
              <Button type="button" variant="secondary" onClick={() => update(DefaultPromptSelection)}>
                全部随机
              </Button>
              <Button ref={submitRef} type="submit">开始练习</Button>
            </div>
          </div>
        </form>
      </Panel>

      <CenteredDialog
        variant="confirmation"
        showClose={false}
        triggerRef={submitRef}
        open={confirmOpen}
        title={`开始${mode?.title ?? ''}练习？`}
        onClose={() => setConfirmOpen(false)}
        footer={
          <>
            <Button variant="secondary" autoFocus onClick={() => setConfirmOpen(false)}>取消</Button>
            <Link className="ds-button ds-button--primary" href={href} prefetch={false}>确认开始</Link>
          </>
        }
      >
        <p>{mode?.minutes} · {mode?.words}</p>
        {activeMode !== 'task2' && (
          <p>
            Task 1 · {Task1ChartLabels[selection.task1ChartType]}
            {task1Subtypes.length > 1 && ` · ${Task1SubtypeLabels[selection.task1Subtype]}`}
          </p>
        )}
        {activeMode !== 'task1' && (
          <p>Task 2 · {Task2EssayLabels[selection.task2EssayType]} · {Task2TopicLabels[selection.task2Topic]}</p>
        )}
      </CenteredDialog>
    </div>
  )
}
