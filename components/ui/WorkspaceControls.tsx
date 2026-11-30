'use client'

import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ComponentPropsWithRef } from 'react'
import { Calendar, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { addDaysToDateKey, getBeijingDateKey } from '@/lib/date-utils'
import { Button, Input } from './controls'
import { PageFrame } from './layout'
import styles from './workspace-controls.module.css'

const navigationKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape', 'Enter', ' '])

export function WorkspaceFrame({ className = '', ...props }: ComponentProps<typeof PageFrame>) {
  const pointerFrame = useRef<HTMLElement | null>(null)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      const editable = event.target instanceof HTMLElement && (
        event.target.isContentEditable ||
        event.target.matches('textarea, input:not([type="radio"], [type="checkbox"]), select')
      )
      if (event.key === 'Tab' || (!editable && navigationKeys.has(event.key))) {
        const frame = pointerFrame.current
        if (frame) delete frame.dataset.focusInput
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return <PageFrame {...props} data-workspace-controls className={`${styles.frame} ${className}`}
    onPointerDownCapture={(event) => {
      pointerFrame.current = event.currentTarget
      event.currentTarget.dataset.focusInput = 'pointer'
    }} />
}

export function Toolbar({ label, className = '', ...props }: ComponentPropsWithRef<'div'> & { label: string }) {
  return <div {...props} className={`${styles.toolbar} ${className}`} role="group" aria-label={label} />
}

export function FormFields({ className = '', ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={`${styles.formFields} ${className}`} />
}

export function SearchInput({ className = '', submitLabel, ...props }: Omit<ComponentProps<typeof Input>, 'type'> & {
  submitLabel?: string
}) {
  return <div className={styles.search}>
    <Input {...props} type="search" className={className} />
    {submitLabel
      ? <Button className={styles.searchAction} variant="quiet" type="submit" aria-label={submitLabel}>
          <Search size={16} aria-hidden="true" />
        </Button>
      : <Search className={styles.searchIcon} size={16} aria-hidden="true" />}
  </div>
}

export type DateRange = { start: string; end: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function isValidDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

function buildMonthCells(monthKey: string): Array<{ key: string; day: number; inMonth: boolean }> {
  const first = `${monthKey}-01`
  const firstDow = new Date(`${first}T00:00:00Z`).getUTCDay()
  const mondayOffset = (firstDow + 6) % 7
  const gridStart = addDaysToDateKey(first, -mondayOffset)
  return Array.from({ length: 42 }, (_, idx) => {
    const key = addDaysToDateKey(gridStart, idx)
    return {
      key,
      day: Number(key.slice(8, 10)),
      inMonth: key.slice(0, 7) === monthKey
    }
  })
}

export function DateRangePicker({ label, value, onChange, className = '' }: {
  label: string
  value: DateRange
  onChange: (value: DateRange) => void
  className?: string
}) {
  const [draftStart, setDraftStart] = useState<string | null>(null)
  const [draftEnd, setDraftEnd] = useState<string | null>(null)
  const startValue = draftStart ?? value.start
  const endValue = draftEnd ?? value.end
  const [activeField, setActiveField] = useState<'start' | 'end' | null>(null)
  const todayBeijing = useMemo(() => getBeijingDateKey(), [])
  const [displayMonth, setDisplayMonth] = useState(() => (value.start || value.end || todayBeijing).slice(0, 7))
  const containerRef = useRef<HTMLFieldSetElement>(null)
  const popoverId = useId()

  useEffect(() => {
    if (!activeField) return
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setActiveField(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveField(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [activeField])

  function openFor(field: 'start' | 'end') {
    const seed = field === 'start' ? (value.start || value.end || todayBeijing) : (value.end || value.start || todayBeijing)
    setDisplayMonth(seed.slice(0, 7))
    setActiveField(field)
  }

  function commitTyped(field: 'start' | 'end', raw: string) {
    const trimmed = raw.trim()
    if (field === 'start') setDraftStart(trimmed)
    else setDraftEnd(trimmed)

    if (!trimmed) {
      if (field === 'start') setDraftStart(null)
      else setDraftEnd(null)
      onChange(field === 'start' ? { ...value, start: '' } : { ...value, end: '' })
      return
    }
    if (isValidDateKey(trimmed)) {
      if (field === 'start') {
        setDraftStart(null)
        const nextEnd = value.end && trimmed > value.end ? trimmed : value.end
        onChange({ start: trimmed, end: nextEnd })
      } else {
        setDraftEnd(null)
        const nextStart = value.start && trimmed < value.start ? trimmed : value.start
        onChange({ start: nextStart, end: trimmed })
      }
    }
  }

  function handleBlur(field: 'start' | 'end') {
    const current = (field === 'start' ? startValue : endValue).trim()
    if (current && !isValidDateKey(current)) {
      if (field === 'start') setDraftStart(null)
      else setDraftEnd(null)
    }
  }

  function pickDay(dateKey: string) {
    setDraftStart(null)
    setDraftEnd(null)
    if (activeField === 'start') {
      const nextEnd = value.end && dateKey > value.end ? dateKey : value.end
      onChange({ start: dateKey, end: nextEnd })
      setActiveField(nextEnd ? null : 'end')
      return
    }
    const nextStart = value.start && dateKey < value.start ? dateKey : value.start
    onChange({ start: nextStart, end: dateKey })
    setActiveField(null)
  }

  const cells = useMemo(() => buildMonthCells(displayMonth), [displayMonth])
  const [yearNum, monthNum] = displayMonth.split('-').map(Number)

  return <fieldset ref={containerRef} className={`${styles.range} ${className}`}>
    <legend>{label}</legend>
    <div className={styles.rangeFields}>
      <div className={styles.date}>
        <label className="sr-only" htmlFor={`${popoverId}-start`}>开始日期</label>
        <Input
          id={`${popoverId}-start`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="开始日期"
          aria-label="开始日期"
          aria-expanded={activeField === 'start'}
          aria-controls={popoverId}
          value={startValue}
          data-empty={!startValue ? '' : undefined}
          onFocus={() => openFor('start')}
          onClick={() => openFor('start')}
          onChange={(event) => commitTyped('start', event.target.value)}
          onBlur={() => handleBlur('start')}
        />
        {startValue ? (
          <button
            type="button"
            className={styles.dateIconBtn}
            aria-label="清除起始时间"
            onClick={() => {
              setDraftStart(null)
              onChange({ ...value, start: '' })
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className={styles.dateIconBtn}
            aria-label="打开起始日历"
            tabIndex={-1}
            onClick={() => openFor('start')}
          >
            <Calendar size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <span className={styles.rangeSep} aria-hidden="true">至</span>

      <div className={styles.date}>
        <label className="sr-only" htmlFor={`${popoverId}-end`}>结束日期</label>
        <Input
          id={`${popoverId}-end`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="结束日期"
          aria-label="结束日期"
          aria-expanded={activeField === 'end'}
          aria-controls={popoverId}
          value={endValue}
          data-empty={!endValue ? '' : undefined}
          onFocus={() => openFor('end')}
          onClick={() => openFor('end')}
          onChange={(event) => commitTyped('end', event.target.value)}
          onBlur={() => handleBlur('end')}
        />
        {endValue ? (
          <button
            type="button"
            className={styles.dateIconBtn}
            aria-label="清除截止时间"
            onClick={() => {
              setDraftEnd(null)
              onChange({ ...value, end: '' })
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className={styles.dateIconBtn}
            aria-label="打开截止日历"
            tabIndex={-1}
            onClick={() => openFor('end')}
          >
            <Calendar size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>

    {activeField ? (
      <div id={popoverId} className={styles.calendarPopover} role="dialog" aria-label={activeField === 'start' ? '选择开始日期' : '选择结束日期'}>
        <div className={styles.calendarHeader}>
          <button
            type="button"
            className={styles.calendarNavBtn}
            aria-label="上个月"
            onClick={() => setDisplayMonth((m) => shiftMonthKey(m, -1))}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <span className={styles.calendarTitle}>{yearNum} 年 {monthNum} 月</span>
          <button
            type="button"
            className={styles.calendarNavBtn}
            aria-label="下个月"
            onClick={() => setDisplayMonth((m) => shiftMonthKey(m, 1))}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.calendarWeekdays} aria-hidden="true">
          {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div className={styles.calendarGrid}>
          {cells.map((cell) => {
            const isStart = value.start === cell.key
            const isEnd = value.end === cell.key
            const inRange = Boolean(value.start && value.end && cell.key > value.start && cell.key < value.end)
            const isToday = cell.key === todayBeijing
            return (
              <button
                key={cell.key}
                type="button"
                className={styles.calendarDay}
                data-outside={!cell.inMonth ? 'true' : undefined}
                data-selected={isStart || isEnd ? 'true' : undefined}
                data-in-range={inRange ? 'true' : undefined}
                data-today={isToday ? 'true' : undefined}
                aria-label={cell.key}
                aria-pressed={isStart || isEnd}
                onClick={() => pickDay(cell.key)}
              >
                {cell.day}
              </button>
            )
          })}
        </div>
        <div className={styles.calendarFooter}>
          <button
            type="button"
            className={styles.calendarFooterBtn}
            onClick={() => {
              setDisplayMonth(todayBeijing.slice(0, 7))
              pickDay(todayBeijing)
            }}
          >
            今天
          </button>
          {(value.start || value.end) ? (
            <button
              type="button"
              className={styles.calendarFooterBtn}
              onClick={() => {
                setDraftStart(null)
                setDraftEnd(null)
                onChange({ start: '', end: '' })
                setActiveField(null)
              }}
            >
              清除区间
            </button>
          ) : null}
        </div>
      </div>
    ) : null}
  </fieldset>
}
