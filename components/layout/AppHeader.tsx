'use client'

import type { RefObject } from 'react'
import Link from 'next/link'
import { Crown, PanelLeft, Share2 } from 'lucide-react'
import { IconButton } from '@/components/ui/controls'

export function AppHeader({ title, expanded, controls, onToggle, toggleRef }: {
  title: string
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
          <h1 className="app-header-title">{title}</h1>
        </div>
        <div className="app-header-actions">
          <a className="ds-button ds-button--quiet ds-icon-button" href="https://xhslink.com/m/3TO45Vd0bey"
            target="_blank" rel="noreferrer" title="分享" aria-label="分享">
            <Share2 size={18} aria-hidden="true" />
          </a>
          <Link className="ds-button ds-button--quiet ds-icon-button" href="/billing" prefetch={false} aria-label="会员中心" title="会员中心">
            <Crown size={19} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  )
}
