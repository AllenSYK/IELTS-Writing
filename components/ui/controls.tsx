'use client'

import { useId, type ComponentPropsWithRef, type ReactNode } from 'react'
import { AlertCircle, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'

export function Panel({ className = '', ...props }: ComponentPropsWithRef<'section'>) {
  return <section {...props} className={`ds-panel ${className}`} />
}

export function Badge({ className = '', ...props }: ComponentPropsWithRef<'span'>) {
  return <span {...props} className={`ds-badge ${className}`} />
}

export function Radio({ className = '', ...props }: Omit<ComponentPropsWithRef<'input'>, 'type'>) {
  return <input {...props} type="radio" className={`ds-radio ${className}`} />
}

export function Button({
  variant = 'primary', busy, className = '', children, type = 'button', disabled, ...props
}: ComponentPropsWithRef<'button'> & { variant?: 'primary' | 'secondary' | 'quiet' | 'danger'; busy?: boolean }) {
  return (
    <button {...props} type={type} className={`ds-button ds-button--${variant} ${className}`}
      disabled={disabled || busy} aria-busy={busy || props['aria-busy']}>
      {busy ? <LoaderCircle size={16} className="ds-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function IconButton({ label, className = '', ...props }: Parameters<typeof Button>[0] & { label: string }) {
  return <Button {...props} variant="quiet" aria-label={label} title={label} className={`ds-icon-button ${className}`} />
}

export function Input({ className = '', ...props }: ComponentPropsWithRef<'input'>) {
  return <input {...props} className={`ds-field ${className}`} />
}

export function Textarea({ className = '', ...props }: ComponentPropsWithRef<'textarea'>) {
  return <textarea {...props} className={`ds-field ${className}`} />
}

export function Select({ className = '', ...props }: ComponentPropsWithRef<'select'>) {
  return <select {...props} className={`ds-field ${className}`} />
}

type CheckProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'children'> & { children: ReactNode }

export function Checkbox({ children, className = '', ...props }: CheckProps) {
  return <label className={`ds-check ${className}`}><input {...props} type="checkbox" /><span>{children}</span></label>
}

export function Switch({ children, className = '', ...props }: CheckProps) {
  return <label className={`ds-switch ${className}`}><input {...props} type="checkbox" role="switch" /><span>{children}</span></label>
}

export function SegmentedControl<T extends string>({ label, options, value, onChange }: {
  label: string
  options: readonly { value: T; label: string; disabled?: boolean }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  const index = options.findIndex((option) => option.value === value)
  return (
    <fieldset className="ds-segments">
      <legend className="sr-only">{label}</legend>
      <div className="ds-segments-track">
        {index >= 0 && <span className="ds-segments-selection" aria-hidden="true" style={{
          width: `${100 / options.length}%`, transform: `translateX(${index * 100}%)`
        }} />}
        {options.map((option) => (
          <label key={option.value}>
            <input type="radio" name={name} value={option.value} checked={value === option.value}
              disabled={option.disabled} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Calendar({ label, onPrevious, onNext, actions, value, onChange, className = '', children }: {
  label: string
  onPrevious: () => void
  onNext: () => void
  className?: string
  actions?: ReactNode
  value?: string
  onChange?: (date: string) => void
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section className={`ds-calendar ${className}`} aria-labelledby={headingId}>
      <header className="ds-calendar-header">
        <IconButton label="上个月" onClick={onPrevious}><ChevronLeft size={18} aria-hidden="true" /></IconButton>
        <h2 id={headingId} aria-live="polite">{label}</h2>
        <IconButton label="下个月" onClick={onNext}><ChevronRight size={18} aria-hidden="true" /></IconButton>
        {onChange && <Input type="date" aria-label="选择日期" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />}
        {actions}
      </header>
      {children}
    </section>
  )
}

export function Skeleton({ className = '', ...props }: ComponentPropsWithRef<'span'>) {
  return <span {...props} aria-hidden="true" className={`ds-skeleton ${className}`} />
}

export function Progress({ label, className = '', ...props }: ComponentPropsWithRef<'progress'> & { label: string }) {
  return <progress {...props} aria-label={label} className={`ds-progress ${className}`} />
}

export function UsageIndicator({ values }: { values?: readonly [number, number, number] }) {
  return <svg className="ds-usage-indicator" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
    {[5, 10, 15].map((x, index) => {
      const value = values?.[index]
      const valid = typeof value === 'number' && Number.isFinite(value)
      const fill = valid ? Math.max(0, Math.min(100, value)) * 0.12 : 0
      return <g key={x}>
        <path className="ds-usage-track" d={`M${x} 4v12`} />
        {fill > 0 && <path className="ds-usage-value" d={`M${x} 16v-${fill}`} />}
      </g>
    })}
  </svg>
}

export function ListRow({ className = '', ...props }: ComponentPropsWithRef<'li'>) {
  return <li {...props} className={`ds-list-row ${className}`} />
}

export function EmptyState({ title, message, href, action }: { title: string; message?: string; href?: string; action?: string }) {
  return (
    <section className="empty-state refined-empty ds-state" aria-live="polite">
      <h2 className="ui-title-md">{title}</h2>
      {message && <p className="ui-body-md">{message}</p>}
      {href && action && <a className="ds-button ds-button--primary" href={href}>{action}</a>}
    </section>
  )
}

export function ErrorState({ title, children, onRetry }: { title: string; children?: ReactNode; onRetry?: () => void }) {
  return (
    <section className="ds-state" role="alert">
      <AlertCircle size={20} aria-hidden="true" />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {onRetry && <Button variant="secondary" onClick={onRetry}>重试</Button>}
    </section>
  )
}
