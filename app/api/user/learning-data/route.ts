import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'

export async function DELETE(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, message: '请先登录。' }, { status: 401 })
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return json({ success: false, message: '请使用设置页面提交确认。' }, { status: 415 })
  }


  const confirmation = z.object({ confirmation: z.literal('删除全部学习记录') })
  if (!confirmation.safeParse(await request.json().catch(() => null)).success) {
    return json({ success: false, message: '请先确认删除全部学习记录。' }, { status: 400 })
  }
  const service = createSupabaseServiceRoleClient()
  const { data: uploads, error: listError } = await service.from('writing_task_uploads')
    .select('storage_path').eq('user_id', user.id).not('storage_path', 'is', null)
  if (listError) return json({ success: false, message: '暂时无法读取待删除图片，请重试。' }, { status: 503 })

  const paths = (uploads ?? []).map((upload) => upload.storage_path as string)
  if (paths.length) {
    const { error } = await service.storage.from('writing-task-uploads').remove(paths)
    if (error) return json({ success: false, message: '上传图片删除未完成，请重试。' }, { status: 503 })
  }

  const { error } = await service.rpc('delete_user_learning_data', { p_user_id: user.id, p_removed_paths: paths })
  if (error) {
    console.error('[delete-user-learning-data]', error.code)
    return json({ success: false, message: '学习记录删除未完成，请重试。' }, { status: 503 })
  }
  return json({ success: true })
}
