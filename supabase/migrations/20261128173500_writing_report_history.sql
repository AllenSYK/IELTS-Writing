begin;

create or replace function public.list_recent_writing_record_summaries(p_limit integer default 50)
returns table (
  id uuid, task_type text, title text, submitted_at timestamptz, processing_status text,
  request_id text, evaluation jsonb, study_plan_task_id text
)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.task_type, r.title, r.submitted_at, r.processing_status, r.request_id,
    jsonb_strip_nulls(jsonb_build_object(
      'overallBand', r.evaluation -> 'overallBand', 'bandEstimate', r.evaluation -> 'bandEstimate',
      'overall_band', r.evaluation -> 'overall_band', 'overall', r.evaluation -> 'overall',
      'summary', left(coalesce(r.evaluation ->> 'summary', r.evaluation ->> 'overallFeedback'), 450),
      'criteria', r.evaluation -> 'criteria', 'scores', r.evaluation -> 'scores', 'bandScores', r.evaluation -> 'bandScores',
      'taskAchievement', coalesce(r.evaluation -> 'taskAchievement', r.evaluation -> 'task_achievement'),
      'taskResponse', coalesce(r.evaluation -> 'taskResponse', r.evaluation -> 'task_response'),
      'coherenceCohesion', coalesce(r.evaluation -> 'coherenceCohesion', r.evaluation -> 'coherence_cohesion'),
      'lexicalResource', coalesce(r.evaluation -> 'lexicalResource', r.evaluation -> 'lexical_resource'),
      'grammaticalRangeAccuracy', coalesce(r.evaluation -> 'grammaticalRangeAccuracy', r.evaluation -> 'grammatical_range_accuracy'),
      'questionTypes', jsonb_build_array(r.record_data ->> 'questionType',
        r.record_data #>> '{components,task1,questionType}', r.record_data #>> '{components,task2,questionType}')
    )),
    r.record_data ->> 'studyPlanTaskId'
  from public.writing_records r
  where r.user_id = (select auth.uid())
    and (r.revision_reason is distinct from 'feedback_rewrite' or r.original_essay is distinct from ''
      or r.evaluation is distinct from '{}'::jsonb)
  order by r.submitted_at desc, r.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.list_recent_writing_record_summaries(integer) from public, anon;
grant execute on function public.list_recent_writing_record_summaries(integer) to authenticated;
commit;
