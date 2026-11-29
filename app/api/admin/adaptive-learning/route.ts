import { z } from 'zod'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const userId = z.string().uuid().safeParse(new URL(request.url).searchParams.get('userId'))
    if (!userId.success) return json({ message: '用户标识无效。' }, { status: 400 })
    const path = new URL(request.url)
    const diagnosis = service.from('adaptive_learning_state')
      .select('version,applied_revision,calculated_day,calculated_at,snapshot')
      .eq('user_id', userId.data).maybeSingle()
    if (path.searchParams.get('details') === '1') {
      const [state, skills, reviews, drills, evidence, settings, tasks] = await Promise.all([
        diagnosis,
        service.from('user_skill_states').select('skill_id,p,confidence,n_eff,coverage,parameter_version,last_evidence_at')
          .eq('user_id', userId.data).order('skill_id'),
        service.from('review_states').select('pattern_id,stage,due_at,consecutive_correct,lapse_count,error_patterns(label)')
          .eq('user_id', userId.data).order('due_at').limit(50),
        service.from('drill_attempts').select('id,drill_id,pattern_id,hinted,submitted_at,parameter_version,drill_questions(skill_id,format,version,difficulty)')
          .eq('user_id', userId.data).order('created_at', { ascending: false }).limit(25),
        service.from('active_skill_evidence').select('id,skill_id,observed,reliability,performed_at,parameter_version')
          .eq('user_id', userId.data).order('performed_at', { ascending: false }).limit(40),
        service.from('skill_parameter_versions').select('version,p0,guess,slip,learn,half_life_days,created_at')
          .order('version', { ascending: false }).limit(10),
        service.from('study_plan_tasks').select('id,scheduled_date,status,task_type,focus_criteria,estimated_minutes,adaptive_version,training_reason')
          .eq('user_id', userId.data).order('scheduled_date', { ascending: false }).limit(30)
      ])
      if ([state, skills, reviews, drills, evidence, settings, tasks].some((result) => result.error)) {
        return json({ message: '学习诊断暂时无法读取。' }, { status: 503 })
      }
      return json({ diagnosis: state.data, skills: skills.data, reviews: reviews.data, drills: drills.data,
        evidence: evidence.data, parameters: settings.data, tasks: tasks.data })
    }
    const { data, error } = await diagnosis
    if (error) return json({ message: '诊断暂时无法读取。' }, { status: 503 })
    return data ? json({ diagnosis: data }) : json({ message: '暂无学习计划诊断。' }, { status: 404 })
  } catch (error) { return adminApiError(error, '无法读取学习诊断。') }
}
