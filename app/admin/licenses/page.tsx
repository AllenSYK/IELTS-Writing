import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'

export default async function RetiredActivationPage({ searchParams }: { searchParams: Promise<{ userId?: string }> }) {
  await requireWebAdmin().catch((error) => {
    if (error instanceof Response && error.status === 401) redirect('/admin/login')
    if (error instanceof Response && error.status === 403) redirect('/admin/login?reason=not_admin')
    throw error
  })
  const { userId } = await searchParams
  const params = new URLSearchParams({ type: 'entitlements' })
  if (userId) params.set('userId', userId)
  redirect(`/admin/memberships?${params}`)
}
