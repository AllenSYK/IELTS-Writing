'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/components/ui/controls'
import { AdminError, formatAdminDate } from '@/components/admin/AdminUI'
import { adminJsonFetcher } from '@/lib/admin/fetch-json'
import styles from '@/app/admin/announcements/announcements.module.css'

type Data = {
  invites: { invitee_id: string; inviter_id: string; created_at: string }[]
  rewards: { invitee_id: string; recipient_id: string; award_key: string; trigger_order_id: string;
    award: { amount_cny: string; starts_at: string; ends_at: string; revoked_at: string | null } | null }[]
  wallet: { budget_cny: string; committed_cny: string } | null
  cap: number | null
  hasMore: boolean
}

export function InvitationAdmin() {
  const [page, setPage] = useState(1)
  const { data, error, mutate } = useSWR<Data>(`/api/admin/invitations?page=${page}`, adminJsonFetcher)
  return <section className={styles.page}>
    <header className={styles.header}><h1>邀请与奖励</h1><Link href="/admin/memberships/payments#marketing-settings">设置邀请预算</Link></header>
    {error && <AdminError message="无法读取邀请记录。" onRetry={() => void mutate()} />}
    {!data && !error && <p role="status">正在读取邀请记录…</p>}
    {data && <>
      <p>{data.wallet ? `预算 ¥${data.wallet.budget_cny} · 已承诺 ¥${data.wallet.committed_cny}` : '当前环境暂无营销钱包'}
        {data.cap !== null && ` · 每周期最多 ${data.cap} 份奖励`}</p>
      {data.invites.length ? <div className={styles.scroll} tabIndex={0} role="region" aria-label="邀请关系">
        <table className="admin-table">
          <thead><tr><th scope="col">邀请人</th><th scope="col">被邀请人</th><th scope="col">登记</th><th scope="col">奖励流水</th></tr></thead>
          <tbody>{data.invites.map((invite) => {
            const rewards = data.rewards.filter((reward) => reward.invitee_id === invite.invitee_id)
            return <tr key={invite.invitee_id}>
              <th scope="row"><Link href={`/admin/users?userId=${invite.inviter_id}`}>{invite.inviter_id}</Link></th>
              <td><Link href={`/admin/users?userId=${invite.invitee_id}`}>{invite.invitee_id}</Link></td>
              <td>{formatAdminDate(invite.created_at)}</td>
              <td>{rewards.length ? <ul>{rewards.map((reward) => <li key={reward.award_key}>
                {reward.recipient_id === invite.inviter_id ? '邀请人' : '被邀请人'} · {reward.award
                  ? `¥${reward.award.amount_cny} · ${reward.award.revoked_at ? '已撤销' : formatAdminDate(reward.award.ends_at) + ' 到期'}`
                  : '奖励账本记录待核验'} · 订单 {reward.trigger_order_id}
              </li>)}</ul> : '暂无奖励'}</td>
            </tr>
          })}</tbody>
        </table>
      </div> : <p>暂无邀请关系。</p>}
      <div className={styles.actions}>
        <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
        <span>第 {page} 页</span>
        <Button variant="secondary" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>下一页</Button>
      </div>
    </>}
  </section>
}
