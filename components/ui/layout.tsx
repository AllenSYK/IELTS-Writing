import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type FrameWidth = 'form' | 'reading' | 'standard' | 'wide'

export function PageFrame({ width = 'standard', className = '', ...props }: ComponentPropsWithoutRef<'main'> & {
  width?: FrameWidth
}) {
  return <main {...props} className={`ds-page ds-page--${width} ${className}`} data-main-content tabIndex={-1} />
}

export function PageHeading({ title, description, actions, titleId, className = '' }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  titleId?: string
  className?: string
}) {
  return <header className={`ds-page-heading ${className}`}>
    <div className="ds-page-heading-copy">
      <h1 id={titleId}>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="ds-actions">{actions}</div>}
  </header>
}
