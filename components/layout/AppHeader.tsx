'use client'

import type { RefObject } from 'react'
import Link from 'next/link'
import { CircleUserRound, PanelLeft } from 'lucide-react'
import { ShareActions } from '@/components/sharing/ShareActions'
import { AnnouncementReader } from '@/components/announcements/AnnouncementReader'
import { IconButton } from '@/components/ui/controls'

export function AppHeader({ title, expanded, controls, onToggle, toggleRef, hasPageHeading }: {
  title: string
  hasPageHeading: boolean
  expanded: boolean
  controls: string
  onToggle: () => void
  toggleRef: RefObject<HTMLButtonElement | null>
}) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="app-header-leading">
          <IconButton ref={toggleRef} label={expanded ? '收起主导航' : '展开主导航'} aria-expanded={expanded}
            aria-controls={controls} onClick={onToggle}><PanelLeft size={20} aria-hidden="true" /></IconButton>
          {hasPageHeading ? <span className="app-header-title">{title}</span> : <h1 className="app-header-title">{title}</h1>}
        </div>
        <div className="app-header-actions">
          <ShareActions />
          <Link className="ds-button ds-button--quiet ds-icon-button" href="/billing" prefetch={false} aria-label="会员中心" title="会员中心">
            <CircleUserRound size={19} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <AnnouncementReader />
    </header>
  )
}
