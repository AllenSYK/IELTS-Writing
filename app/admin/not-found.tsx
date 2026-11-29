import { EmptyState } from '@/components/ui/controls'

export default function AdminNotFound() {
  return (
    <main>
      <EmptyState title="管理页面不存在" message="请检查链接是否正确。" href="/admin" action="返回管理首页" />
    </main>
  )
}
