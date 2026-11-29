import type { ReactNode } from 'react'
import { Badge, Button, Skeleton } from '@/components/ui/controls'
import { Inbox, RefreshCw } from 'lucide-react'
import { formatAdminDateWithPreferences } from '@/lib/admin/admin-display-config'

const labels: Record<string, string> = {
  trialing: '试用中',
  past_due: '续费逾期',
  unpaid: '未付款',
  incomplete: '待完成付款',
  incomplete_expired: '付款已失效',
  canceled: '已取消订阅',
  paused: '已暂停',
  claimed: '已领取',
  reserved: '已预留',
  unused: '未使用',
  active: '有效',
  expiring: '即将到期',
  partial: '部分使用',
  exhausted: '已用完',
  expired: '已过期',
  revoked: '已撤销',
  disabled: '已禁用',
  suspended: '已暂停',
  unbound: '已解绑',
  inactive: '未激活',
  admin: '管理员',
  user: '普通用户'
}

export function AdminBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase()
  const tone =
    ['active', 'admin', 'trialing', 'claimed'].includes(normalized)
      ? 'good'
      : ['expired', 'revoked', 'disabled', 'suspended', 'unbound', 'unpaid', 'canceled', 'paused', 'incomplete_expired'].includes(normalized)
        ? 'bad'
        : ['partial', 'exhausted', 'expiring', 'past_due', 'incomplete', 'reserved'].includes(normalized)
          ? 'warning'
          : 'neutral'
  return <Badge className={`admin-status ${tone}`}>{labels[normalized] || value}</Badge>
}

export function AdminEmpty({
  title,
  message,
  action
}: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="admin-empty">
      <span><Inbox size={24} aria-hidden="true" /></span>
      <strong>{title}</strong>
      <p>{message}</p>
      {action}
    </div>
  )
}

export function AdminError({
  message,
  onRetry
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div className="admin-error-card" role="alert">
      <div>
        <strong>加载失败</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          <RefreshCw size={15} aria-hidden="true" />
          重试
        </Button>
      ) : null}
    </div>
  )
}

export function AdminTableSkeleton({ columns = 8, rows = 5 }: { columns?: number; rows?: number }) {
  return (
    <div className="admin-table-skeleton" aria-label="正在加载">
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} style={{ gridTemplateColumns: `repeat(${columns}, minmax(80px, 1fr))` }}>
          {Array.from({ length: columns }).map((__, column) => <Skeleton key={column} />)}
        </div>
      ))}
    </div>
  )
}

export function AdminMetricCard({
  icon,
  label,
  value,
  helper,
  tone = 'blue'
}: {
  icon: ReactNode
  label: string
  value: number | string
  helper: string
  tone?: 'blue' | 'violet' | 'green' | 'amber' | 'red'
}) {
  return (
    <article className={`admin-stat-card tone-${tone}`}>
      <span className="admin-stat-icon">{icon}</span>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{helper}</small>
      </div>
    </article>
  )
}

export function formatAdminDate(value?: string | null, fallback = '暂无') {
  return formatAdminDateWithPreferences(value, fallback)
}

export { maskLicenseCode, maskLicenseCodeWithPrefix } from '@/lib/admin/mask-license'
