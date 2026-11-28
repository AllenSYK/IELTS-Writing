'use client'

import type { ErrorDistributionItem } from '@/lib/learning-analytics'

export function ErrorDistributionBars({ items }: { items: ErrorDistributionItem[] }) {
  return (
    <div className="error-bars" role="list" aria-label="错误分布">
      {items.map((item) => (
        <div className="error-bar" key={item.key} role="listitem">
          <span className="ui-label">{item.label}</span>
          <span className="bar-track" aria-hidden="true">
            <span className="bar-fill" style={{ width: `${item.percent}%` }} />
          </span>
          <span className="ui-label error-bar-count">
            {item.count} 次 / {item.percent}%
          </span>
        </div>
      ))}
    </div>
  )
}
