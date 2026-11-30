'use client'

import { useEffect, useRef, type ComponentProps, type ComponentPropsWithRef } from 'react'
import { Search } from 'lucide-react'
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

export function DateRangePicker({ label, value, onChange, className = '' }: {
  label: string
  value: DateRange
  onChange: (value: DateRange) => void
  className?: string
}) {
  return <fieldset className={`${styles.range} ${className}`}>
    <legend>{label}</legend>
    <div className={styles.rangeFields}>
      <label className={styles.date}>
        <span className="sr-only">开始日期</span>
        <Input type="date" value={value.start} max={value.end || undefined} data-empty={!value.start ? '' : undefined}
          onChange={(event) => onChange({ ...value, start: event.target.value })} />
        {!value.start && <span className={styles.datePlaceholder} aria-hidden="true">开始日期</span>}
      </label>
      <span aria-hidden="true">至</span>
      <label className={styles.date}>
        <span className="sr-only">结束日期</span>
        <Input type="date" value={value.end} min={value.start || undefined} data-empty={!value.end ? '' : undefined}
          onChange={(event) => onChange({ ...value, end: event.target.value })} />
        {!value.end && <span className={styles.datePlaceholder} aria-hidden="true">结束日期</span>}
      </label>
    </div>
  </fieldset>
}
