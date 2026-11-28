import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { AdminPageHeader } from '@/components/admin/AdminPageHeader'
import { AdminEmpty, AdminError, AdminTableSkeleton } from '@/components/admin/AdminUI'
import { AdminDisplayDefaults, formatAdminDateWithPreferences } from '@/lib/admin/admin-display-config'
import { essayReviewReferencePattern, loadAdminEssayReviewPayments } from '@/lib/admin/essay-review-payments'
import { essayReviewPrice } from '@/lib/billing/essay-review-offer'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { EssayReviewTableRegion } from './EssayReviewTableRegion'

export const metadata: Metadata = { title: '单次作文批改订单' }

const pagePath = '/admin/essay-reviews'
const paymentStatuses = new Map<string, readonly [string, string]>([
  ['succeeded', ['已付款', 'good']],
  ['processing', ['付款处理中', 'warning']],
  ['requires_action', ['待顾客验证', 'warning']],
  ['requires_capture', ['待收款', 'warning']],
  ['requires_confirmation', ['待确认', 'neutral']],
  ['requires_payment_method', ['未付款', 'neutral']],
  ['canceled', ['已取消', 'neutral']],
  ['refunded', ['已全额退款', 'bad']],
  ['partially_refunded', ['已部分退款', 'warning']],
])

function formatAmount(amount: number, currency: string) {
  const formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency })
  return formatter.format(amount / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2))
}

async function EssayReviewRecords({ reference, cursor }: { reference?: string; cursor?: string }) {
  let data
  try {
    data = await loadAdminEssayReviewPayments({ reference, cursor })
  } catch (error) {
    console.error('[admin essay reviews]', { type: error instanceof Error ? error.name : 'unknown' })
    return <AdminError message="无法从 Stripe 读取记录。请刷新页面后重试。" />
  }

  if (!data) return <AdminEmpty title="当前环境未配置 Stripe" message="接入对应环境的 Stripe 账号后，这里会显示付款记录。" />

  return <>
    <div className="admin-selection-bar">
      <span>Stripe {data.livemode ? '正式环境' : '测试环境'} · 时间为北京时间</span>
    </div>
    {data.records.length ? (
      <EssayReviewTableRegion>
        <table className="admin-table admin-essay-review-table">
          <caption className="sr-only" id="essay-review-table-caption">作文批改付款记录</caption>
          <thead>
            <tr><th scope="col">付款编号</th><th scope="col">付款状态</th><th scope="col">订单金额</th><th scope="col">创建时间</th></tr>
          </thead>
          <tbody>
            {data.records.map((record) => {
              const [label, tone] = paymentStatuses.get(record.status) ?? ['需核对付款', 'warning']
              return <tr key={record.reference}>
                <th scope="row"><code>{record.reference}</code></th>
                <td>
                  <span className={`admin-status ${tone}`}>{label}</span>
                  {record.disputed ? <span className="admin-status bad">有争议记录</span> : null}
                  {record.refundedAmount > 0 ? <small>已退 {formatAmount(record.refundedAmount, record.currency)}</small> : null}
                </td>
                <td>{formatAmount(record.amount, record.currency)}</td>
                <td><time dateTime={record.createdAt}>{formatAdminDateWithPreferences(record.createdAt, '—', AdminDisplayDefaults)}</time></td>
              </tr>
            })}
          </tbody>
        </table>
      </EssayReviewTableRegion>
    ) : (
      <AdminEmpty title={reference ? '未找到这笔作文批改付款' : '暂无付款记录'}
        message={reference ? '请核对顾客发来的完整付款编号和当前 Stripe 环境。' : '付款出现在 Stripe 搜索列表中可能需要一点时间。'} />
    )}
    {cursor || data.nextCursor ? (
      <nav className="admin-pagination" aria-label="订单分页">
        {cursor ? <Link className="admin-secondary-button" href={pagePath} prefetch={false}>返回首页</Link> : null}
        {data.nextCursor ? <Link className="admin-secondary-button" href={{ pathname: pagePath, query: { cursor: data.nextCursor } }} prefetch={false}>下一页</Link> : null}
      </nav>
    ) : null}
  </>
}

export default async function AdminEssayReviewsPage({ searchParams }: {
  searchParams: Promise<{ reference?: string | string[]; cursor?: string | string[] }>
}) {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response && error.status === 401) redirect('/admin/login')
    if (error instanceof Response && error.status === 403) redirect('/admin/login?reason=not_admin')
    throw error
  }

  const params = await searchParams
  const reference = typeof params.reference === 'string' ? params.reference.trim() : ''
  const cursor = typeof params.cursor === 'string' && params.cursor.length <= 2048 ? params.cursor : undefined
  const invalidReference = Array.isArray(params.reference) || (reference !== '' && !essayReviewReferencePattern.test(reference))

  return (
    <main className="admin-section" data-main-content tabIndex={-1}>
      <AdminPageHeader title="单次作文批改订单" description={`核对每篇 ${essayReviewPrice} 的付款、退款和争议记录。`} />
      <section className="admin-panel admin-table-panel">
        <search aria-label="查找作文批改付款">
          <form action={pagePath} method="get" className="admin-essay-review-search">
            <label className="admin-field">
              <span>顾客付款编号</span>
              <input type="search" name="reference" defaultValue={reference.slice(0, 160)} maxLength={160}
                autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
                aria-describedby="essay-review-reference-help" aria-invalid={invalidReference || undefined} />
            </label>
            <button className="admin-primary-button" type="submit">查询付款</button>
            {reference || invalidReference ? <Link className="admin-secondary-button" href={pagePath} prefetch={false}>查看全部订单</Link> : null}
          </form>
        </search>
        <p className="admin-essay-review-help" id="essay-review-reference-help">
          {invalidReference ? '请输入以 pi_ 开头的完整付款编号。' : '输入顾客邮件中以 pi_ 开头的付款编号，可直接核对刚完成的付款。'}
        </p>
        {!invalidReference ? (
          <Suspense key={reference || cursor || 'all'} fallback={<AdminTableSkeleton columns={4} rows={4} />}>
            <EssayReviewRecords reference={reference || undefined} cursor={reference ? undefined : cursor} />
          </Suspense>
        ) : null}
      </section>
    </main>
  )
}
