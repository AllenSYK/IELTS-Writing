'use client'

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import useSWR from 'swr'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { UsageRing } from '@/components/ui/controls'
import { quotaWindows, type MemberQuota } from '@/lib/ai-quota-public'
import styles from './sidebar-quota.module.css'

async function readQuota([url]: [string, string]): Promise<MemberQuota> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('额度暂时无法读取')
  return response.json()
}

export function SidebarQuota() {
  const { userId } = useAuth()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [expanded, setExpanded] = useState(false)
  const { data, error, mutate } = useSWR(userId ? ['/api/user/ai-quota', userId] : null, readQuota, {
    refreshInterval: expanded ? 5_000 : 30_000, revalidateOnFocus: false
  })

  function show() {
    const popup = panel.current
    const button = trigger.current
    if (!popup || !button) return
    clearTimeout(dismiss.current)
    const anchor = button.getBoundingClientRect()
    popup.style.setProperty('--quota-inline', `${Math.max(8, Math.min(anchor.left, document.documentElement.clientWidth - 260))}px`)
    popup.style.setProperty('--quota-bottom', `${window.innerHeight - anchor.top + 5}px`)
    if (typeof popup.showPopover === 'function') {
      if (!popup.matches(':popover-open')) popup.showPopover()
    } else setExpanded(true)
  }

  function hide() {
    const popup = panel.current
    if (popup?.hidePopover && popup.matches(':popover-open')) popup.hidePopover()
    else setExpanded(false)
  }

  function maybeHide() {
    clearTimeout(dismiss.current)
    dismiss.current = setTimeout(() => {
      if (!panel.current?.matches(':hover') && !trigger.current?.matches(':hover, :focus-visible')) hide()
    }, 180)
  }

  useEffect(() => {
    if (!expanded) return
    void mutate()
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) hide()
    }
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') hide()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', keydown)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', keydown)
      window.removeEventListener('resize', hide)
    }
  }, [expanded, mutate])

  useEffect(() => () => clearTimeout(dismiss.current), [])

  const remaining = data?.state === 'metered'
    ? Math.max(0, 100 - Math.max(...quotaWindows.map(([key]) => data.windows[key].usedPercent)))
    : undefined
  const depleted = data?.state === 'metered' && data.windows.period.usedPercent >= 100
  const status = depleted ? '本周期已用尽' : remaining === undefined ? '' : `余 ${Math.floor(remaining)}%`
  const time = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })

  return <div className={styles.container} style={{ '--quota-anchor': `--quota-${id.replace(/[^a-zA-Z0-9_-]/g, '')}` } as CSSProperties}>
    <button type="button" className={`sidebar-link sidebar-usage ${styles.trigger}`} ref={trigger}
      {...({ interestfor: id } as Record<string, string>)} popoverTarget={id} popoverTargetAction="show"
      aria-controls={id} aria-expanded={expanded}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && !('interestForElement' in HTMLButtonElement.prototype)) show()
        else {
          const anchor = event.currentTarget.getBoundingClientRect()
          panel.current?.style.setProperty('--quota-inline', `${anchor.left}px`)
          panel.current?.style.setProperty('--quota-bottom', `${window.innerHeight - anchor.top + 5}px`)
        }
      }}
      onPointerLeave={maybeHide}
      onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) show() }}
      onBlur={maybeHide}
      onClick={show}>
      <UsageRing label="会员额度剩余百分比" value={remaining} max={100} />
      <span>会员额度{status && <small>{status}</small>}</span>
    </button>
    <div ref={panel} id={id} popover="hint" role="tooltip" className={styles.panel}
      data-open={expanded} onToggle={(event) => setExpanded(event.newState === 'open')}
      onPointerEnter={() => clearTimeout(dismiss.current)} onPointerLeave={maybeHide}>
      {data?.state === 'metered' ? (
        <dl>
          {quotaWindows.map(([key, label]) => {
            const { usedPercent, recoversAt } = data.windows[key]
            return <div key={key}>
              <dt>{label}</dt>
              <dd>已用 {usedPercent > 0 && usedPercent < 0.1 ? '<0.1' : Math.floor(usedPercent * 10) / 10}%
                {key !== 'period' && usedPercent >= 100 && <small>
                  {recoversAt ? <>预计 <time dateTime={recoversAt}>{time.format(new Date(recoversAt))}</time> 可继续</> : '恢复时间待确认'}
                </small>}
                {key === 'period' && <small><time dateTime={data.periodEndsAt}>{time.format(new Date(data.periodEndsAt))}</time> 到期</small>}
              </dd>
            </div>
          })}
        </dl>
      ) : <span>{error ? '额度暂时无法读取' : data ? '暂无可显示的额度' : '正在读取额度…'}</span>}
    </div>
  </div>
}
