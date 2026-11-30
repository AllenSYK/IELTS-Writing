'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import useSWR from 'swr'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { UsageIndicator } from '@/components/ui/controls'
import { AnchoredPopover } from '@/components/ui/AnchoredPopover'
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
  const getAnchor = useCallback(() => trigger.current, [])
  const dismiss = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [opening, setOpening] = useState<'hover' | 'button' | null>(null)
  const { data, error } = useSWR(userId ? ['/api/user/ai-quota', userId] : null, readQuota, {
    refreshInterval: opening ? 5_000 : 30_000, revalidateOnFocus: false
  })
  useEffect(() => () => clearTimeout(dismiss.current), [])

  const values = data?.state === 'metered' ? [
    data.windows.five.usedPercent, data.windows.daily.usedPercent, data.windows.weekly.usedPercent
  ] as const : undefined
  const depleted = data?.state === 'metered' && data.windows.period.usedPercent >= 100
  const time = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })

  function deferClose() {
    clearTimeout(dismiss.current)
    dismiss.current = setTimeout(() => setOpening(current => current === 'hover' ? null : current), 180)
  }

  return <>
    <button type="button" className={styles.trigger} ref={trigger} data-quota-trigger=""
      aria-label={depleted ? '会员额度，本周期已用尽' : '会员额度'} data-depleted={depleted || undefined}
      aria-controls={opening ? id : undefined} aria-expanded={Boolean(opening)}
      onPointerEnter={(event) => {
        clearTimeout(dismiss.current)
        if (event.pointerType === 'mouse') setOpening(current => current ?? 'hover')
      }} onPointerLeave={deferClose}
      onClick={() => setOpening(current => current === 'button' ? null : 'button')}>
      <UsageIndicator values={values} />
    </button>
    {opening && <AnchoredPopover getAnchor={getAnchor} id={id} className={styles.panel} data-quota-panel=""
      role="region" aria-label="会员额度明细" onDismiss={() => setOpening(null)}
      onPointerEnter={() => clearTimeout(dismiss.current)} onPointerLeave={deferClose}>
      {data?.state === 'metered' ? <>
        {depleted && <p className={styles.depleted}>本周期额度已用尽</p>}
        <dl>
          {quotaWindows.map(([key, label]) => {
            const { usedPercent, recoversAt } = data.windows[key]
            return <div key={key}>
              <dt>{label}</dt>
              <dd>已用 {usedPercent > 0 && usedPercent < 0.1 ? '<0.1' : Math.floor(usedPercent * 10) / 10}%
                {key !== 'period' && recoversAt && <small>
                  <time dateTime={recoversAt}>{time.format(new Date(recoversAt))}</time> 恢复
                </small>}
                {key !== 'period' && usedPercent >= 100 && !recoversAt && <small>恢复时间待确认</small>}
                {key === 'period' && <small><time dateTime={data.periodEndsAt}>{time.format(new Date(data.periodEndsAt))}</time> 到期</small>}
              </dd>
            </div>
          })}
        </dl>
      </> : data?.state === 'legacy_unlimited' ? <p>旧会员过渡期 AI 额度不限</p>
        : <span>{error ? '额度暂时无法读取' : data ? '暂无可显示的额度' : '正在读取额度…'}</span>}
    </AnchoredPopover>}
  </>
}
