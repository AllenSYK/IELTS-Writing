import { json } from '@/lib/http'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import {
  draftListItemDisplay,
  managedDraftHasContent,
  normalizeManagedDraftData,
  type DraftListItem,
  type DraftTask
} from '@/lib/writing-drafts'

function draftContent(task: DraftTask) {
  return [task.questionId, task.promptLead, task.promptDetail, task.essay.trim()]
}

export async function GET() {
  const user = await getCurrentSupabaseUser()
  if (!user) {
    return json({ success: false, message: '请先登录' }, { status: 401 })
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .from('writing_drafts')
    .select('id, task_type, draft_data, created_at, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(50)

  if (error) {
    return json({ success: false, message: '草稿列表读取失败' }, { status: 500 })
  }

  const drafts: DraftListItem[] = []
  const emptyDrafts: DraftListItem[] = []
  const latestDraftByContent = new Map<string, string>()
  for (const row of data ?? []) {
    const taskType = row.task_type as 'task1' | 'task2' | 'mock'
    const draftData = normalizeManagedDraftData(row.draft_data, taskType)
    if (!draftData || draftData.completed) continue
    const item = {
      id: row.id as string,
      taskType,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string
    }
    if (managedDraftHasContent(draftData, taskType)) {
      const tasks = draftData.kind === 'full_test' ? [draftData.task1, draftData.task2] : [draftData.task]
      const content = JSON.stringify([taskType, ...tasks.map(draftContent)])
      const sameContentAs = latestDraftByContent.get(content)
      if (!sameContentAs) latestDraftByContent.set(content, item.id)
      drafts.push({ ...item, ...draftListItemDisplay(draftData, taskType), sameContentAs })
    } else {
      emptyDrafts.push(item)
    }
  }

  return json({ success: true, drafts, emptyDrafts })
}
