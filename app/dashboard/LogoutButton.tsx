'use client'

import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { createSupabaseBrowserClient } from '@/lib/supabase/browser'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { clearUserRouteMemoryCaches } from '@/lib/user-route-cache'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { Button } from '@/components/ui/controls'
import { useToast } from '@/components/interaction-system'

export function LogoutButton() {
  const { pushToast } = useToast()
  const { userId, prepareForLogout } = useUserSession()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [loading, setLoading] = useState(false)

  async function logout() {
    if (loading) return
    setLoading(true)
    try {
      const supabase = createSupabaseBrowserClient()
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      if (userId) clearUserRouteMemoryCaches(userId)
      prepareForLogout()
      setConfirmOpen(false)
      window.location.replace('/login')
    } catch (error) {
      pushToast({
        kind: 'error',
        title: '退出登录失败',
        message: error instanceof Error ? error.message : '请检查网络后重试。'
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Button variant="danger" onClick={() => setConfirmOpen(true)} busy={loading}>
        {!loading && <LogOut size={16} aria-hidden="true" />}
        {loading ? '正在退出' : '退出登录'}
      </Button>
      <CenteredDialog
        open={confirmOpen}
        title="退出登录"
        description="确定要退出当前账号吗？"
        variant="confirmation"
        showClose={false}
        closeDisabled={loading}
        onClose={() => {
          if (!loading) setConfirmOpen(false)
        }}
        footer={
          <>
            <Button variant="secondary" autoFocus onClick={() => setConfirmOpen(false)} disabled={loading}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void logout()} busy={loading}>
              {loading ? '正在退出' : '退出登录'}
            </Button>
          </>
        }
      >
        <p className="logout-confirm-copy">退出后将返回登录页，当前账号的临时草稿、页面缓存和内存数据会被清理。</p>
      </CenteredDialog>
    </>
  )
}
