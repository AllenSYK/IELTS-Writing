'use client'

import type { KeyboardEvent, ReactNode } from 'react'

const arrowOffsets = new Map([
  ['ArrowLeft', [-48, 0]],
  ['ArrowRight', [48, 0]],
  ['ArrowUp', [0, -48]],
  ['ArrowDown', [0, 48]],
])

function scrollTable(event: KeyboardEvent<HTMLDivElement>) {
  const region = event.currentTarget
  if (event.target !== region || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const offset = arrowOffsets.get(event.key)
  if (!offset) return

  const [left, top] = offset
  const canScroll = left !== 0 ? region.scrollWidth > region.clientWidth : region.scrollHeight > region.clientHeight
  if (!canScroll) return
  event.preventDefault()
  region.scrollBy(left, top)
}

export function EssayReviewTableRegion({ children }: { children: ReactNode }) {
  return (
    <div className="admin-table-wrap admin-essay-review-table-wrap" tabIndex={0} role="region"
      aria-labelledby="essay-review-table-caption" onKeyDown={scrollTable}>
      {children}
    </div>
  )
}
