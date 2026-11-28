'use client'

import { type KeyboardEvent, type ReactNode } from 'react'

export function TabList<T extends string>({ id, label, value, options, onChange, className = '' }: {
  id: string
  label: string
  value: T
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[]
  onChange: (value: T) => void
  className?: string
}) {
  const selectedIndex = options.findIndex((option) => option.value === value)
  const focusIndex = options[selectedIndex]?.disabled ? options.findIndex((option) => !option.disabled) : selectedIndex
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const enabled = options.filter((option) => !option.disabled)
    if (!enabled.length) return
    const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
    const index = enabled.findIndex((option) => option.value === value)
    const step = event.key === 'ArrowRight' ? direction : -direction
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : (index + step + enabled.length) % enabled.length
    const next = enabled[nextIndex].value
    event.preventDefault()
    onChange(next)
    document.getElementById(`${id}-tab-${next}`)?.focus()
  }
  return (
    <div className={`ds-tabs ${className}`} role="tablist" aria-label={label} onKeyDown={navigate}>
      {selectedIndex >= 0 && <span className="ds-tabs-indicator" aria-hidden="true" style={{
        width: `${100 / options.length}%`, transform: `translateX(${selectedIndex * 100}%)`
      }} />}
      {options.map((option, index) => (
        <button key={option.value} id={`${id}-tab-${option.value}`} type="button" role="tab"
          className={`ds-tab${option.value === value ? ' is-active' : ''}`}
          tabIndex={index === focusIndex ? 0 : -1} aria-selected={option.value === value} aria-controls={`${id}-panel`}
          onClick={() => onChange(option.value)} disabled={option.disabled}>
          {option.label}
        </button>
      ))}
    </div>
  )
}
