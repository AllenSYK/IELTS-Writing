'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowRight, CalendarDays, Clock, Layers } from 'lucide-react'
import styles from '@/app/website.module.css'

type DemoScheduleDay = {
  id: string
  dayLabel: string
  weekday: string
  taskType: string
  title: string
  duration: string
  reason: string
  focusSkill: string
  description: string
  cadenceStage: string
}

const DEMO_SCHEDULE: readonly DemoScheduleDay[] = [
  {
    id: 'day-1',
    dayLabel: '第 1 天',
    weekday: '周一',
    taskType: '错题专项',
    title: '句子结构与比较句专项巩固',
    duration: '15 分钟',
    reason: '目标分薄弱项',
    focusSkill: 'GRA · 句子结构（lang_sentence_structure）',
    description: '针对演示作文中暴露的比较句连接失误，完成 3 组结构改写与从句控制练习，进入 1 天复习节点。',
    cadenceStage: '1 天初检'
  },
  {
    id: 'day-3',
    dayLabel: '第 3 天',
    weekday: '周三',
    taskType: 'Task 2 整篇写作',
    title: '双边讨论类议论文限时作答',
    duration: '40 分钟',
    reason: '到期复习与迁移',
    focusSkill: 'TR 论证发展 · GRA 比较句迁移',
    description: '在全新话题的 250 词写作中独立复用复杂比较句结构，检验第 1 天纠错是否能在整篇作答中稳定复现。',
    cadenceStage: '3 天复现'
  },
  {
    id: 'day-5',
    dayLabel: '第 5 天',
    weekday: '周五',
    taskType: 'Task 1 图表写作',
    title: '折线图与数据比较描述练习',
    duration: '20 分钟',
    reason: '补充练习覆盖',
    focusSkill: 'TA Overview 表达 · 数据比较',
    description: '按 1:2 备考权重穿插 Task 1 图表训练，兼顾学术类图表概述与数据对比准确性。',
    cadenceStage: '均衡覆盖'
  },
  {
    id: 'day-7',
    dayLabel: '第 7 天',
    weekday: '周日',
    taskType: '错题复习',
    title: '高频语法错误间隔回测',
    duration: '15 分钟',
    reason: '间隔到期回测',
    focusSkill: '主谓一致 · 冠词与单复数 · 句子结构',
    description: '按间隔记忆阶梯在第 7 天安排跨语境回测；累计独立正确应用并覆盖不同日期后，技能状态才会升至稳定掌握。',
    cadenceStage: '7 天巩固'
  },
  {
    id: 'day-11',
    dayLabel: '第 11 天',
    weekday: '周四',
    taskType: 'Task 2 精改复盘',
    title: '观点论证与段落衔接强化',
    duration: '40 分钟',
    reason: '整篇写作',
    focusSkill: 'CC 段落衔接 · LR 精准搭配',
    description: '结合此前历史报告中的「进一步提分要求」，强化段落尾句对主旨的回扣与词汇精准度。',
    cadenceStage: '深度推进'
  },
  {
    id: 'day-14',
    dayLabel: '第 14 天',
    weekday: '周日',
    taskType: '完整机考模拟',
    title: '60 分钟双任务完整考场演练',
    duration: '60 分钟',
    reason: '限时练习',
    focusSkill: 'Task 1 + Task 2 · 1:2 官方权重模拟总分',
    description: '在 60 分钟统一倒计时下连续完成两篇任务，并在同口径学习分析中与前两周可比作答对照观察变化。',
    cadenceStage: '14 天整测'
  }
] as const

const REVIEW_LADDER = ['1 天', '3 天', '7 天', '14 天', '30 天'] as const

export function WebsiteDemoPlan() {
  const [selectedId, setSelectedId] = useState<string>(DEMO_SCHEDULE[0].id)
  const selected = DEMO_SCHEDULE.find((item) => item.id === selectedId) ?? DEMO_SCHEDULE[0]

  return (
    <div className={styles.planWorkspace}>
      <div className={styles.planListColumn}>
        <div className={styles.planListHeader}>
          <div>
            <p className={styles.eyebrowMeta}>14 天滚动自适应排程 · 示意排程结构</p>
            <h3 className={styles.panelTitle}>从单篇薄弱点生成未来两周节奏</h3>
          </div>
          <span className={styles.planDemoBadge}>演示状态 · 非真实用户记录</span>
        </div>

        <div className={styles.planTimeline} role="group" aria-label="选择规划日程查看任务详情">
          {DEMO_SCHEDULE.map((item) => {
            const active = item.id === selected.id
            return (
              <button
                key={item.id}
                type="button"
                className={styles.planDayRow}
                data-active={active ? 'true' : 'false'}
                aria-pressed={active}
                onClick={() => setSelectedId(item.id)}
              >
                <span className={styles.planDayIndex}>
                  <strong>{item.dayLabel}</strong>
                  <span>{item.weekday}</span>
                </span>
                <span className={styles.planDayContent}>
                  <span className={styles.planDayTitle}>{item.title}</span>
                  <span className={styles.planDaySub}>
                    {item.taskType} · {item.reason}
                  </span>
                </span>
                <span className={styles.planDayDuration}>{item.duration}</span>
              </button>
            )
          })}
        </div>
      </div>

      <aside className={styles.planInspector} aria-live="polite">
        <div className={styles.planInspectorCard}>
          <div className={styles.planInspectorMetaRow}>
            <span className={styles.planInspectorChip}>
              <CalendarDays size={14} aria-hidden="true" />
              <span>
                {selected.dayLabel} · {selected.weekday}
              </span>
            </span>
            <span className={styles.planInspectorChip}>
              <Clock size={14} aria-hidden="true" />
              <span>{selected.duration}</span>
            </span>
          </div>

          <h4 className={styles.planInspectorTitle}>{selected.title}</h4>
          <p className={styles.planInspectorDesc}>{selected.description}</p>

          <dl className={styles.planInspectorSpecs}>
            <div>
              <dt>排程依据</dt>
              <dd>{selected.reason}</dd>
            </div>
            <div>
              <dt>核心训练维度</dt>
              <dd>{selected.focusSkill}</dd>
            </div>
            <div>
              <dt>复习节点</dt>
              <dd>{selected.cadenceStage}</dd>
            </div>
          </dl>

          <div className={styles.planLadder}>
            <p className={styles.planLadderLabel}>
              <Layers size={14} aria-hidden="true" />
              <span>错题与技能复习阶梯</span>
            </p>
            <ol className={styles.planLadderTrack}>
              {REVIEW_LADDER.map((step) => {
                const active = selected.cadenceStage
                  .replace(/\s+/g, '')
                  .startsWith(step.replace(/\s+/g, ''))
                return (
                  <li key={step} className={styles.planLadderStep} data-active={active ? 'true' : 'false'}>
                    {step}
                  </li>
                )
              })}
            </ol>
          </div>

          <div className={styles.planInspectorFooter}>
            <p className={styles.planDisclaimer}>
              登录并设置目标分、考试日期与每日可用时长后，系统将依据你的真实批改证据与 BKT 掌握状态动态排程。
            </p>
            <Link href="/practice" prefetch={false} className={styles.workbenchLinkBtn}>
              <span>登录开启个人规划</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </aside>
    </div>
  )
}
