begin;

alter table public.study_plan_tasks
  add column if not exists assigned_questions jsonb not null default '{}'::jsonb,
  add column if not exists training_reason jsonb,
  add column adaptive_version text,
  add column adaptive_attempt_id uuid references public.drill_attempts(id) on delete set null;
alter table public.study_plans add column if not exists adaptive_through date;

create unique index adaptive_task_attempt on public.study_plan_tasks(adaptive_attempt_id) where adaptive_attempt_id is not null;

create table public.adaptive_learning_state (
  user_id uuid primary key references public.study_plan_profiles(user_id) on delete cascade,
  plan_id uuid not null references public.study_plans(id) on delete cascade,
  version text not null,
  applied_revision bigint not null default 0,
  calculated_day date not null,
  snapshot jsonb not null,
  calculated_at timestamptz not null default now()
);

create table public.adaptive_learning_drill_items (
  task_id uuid primary key references public.study_plan_tasks(id) on delete cascade,
  content jsonb not null
);

create table public.adaptive_learning_events (
  revision bigint generated always as identity primary key,
  user_id uuid not null references public.study_plan_profiles(user_id) on delete cascade,
  event_type text not null check (event_type in ('AssessmentCompleted','DrillCompleted','EvidenceRemoved','TaskChanged')),
  event_id uuid not null,
  inserted_at timestamptz not null default now(),
  unique (user_id,event_type,event_id)
);
create index adaptive_learning_events_account on public.adaptive_learning_events(user_id, revision desc);
alter table public.adaptive_learning_events enable row level security;
alter table public.adaptive_learning_state enable row level security;
alter table public.adaptive_learning_drill_items enable row level security;
revoke all on public.adaptive_learning_events, public.adaptive_learning_state, public.adaptive_learning_drill_items from public, anon, authenticated;
grant select, insert, update, delete on public.adaptive_learning_events, public.adaptive_learning_state, public.adaptive_learning_drill_items to service_role;

create function private.adaptive_learning_lock(p_user uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_user::text || ':adaptive-learning-v2',0))
$$;

create function private.adaptive_learning_event(p_user uuid,p_type text,p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.study_plan_profiles where user_id=p_user) then return; end if;
  perform private.adaptive_learning_lock(p_user);
  insert into public.adaptive_learning_events(user_id,event_type,event_id)
    select p_user,p_type,p_id where exists(select 1 from public.study_plan_profiles where user_id=p_user)
    on conflict(user_id,event_type,event_id) do nothing;
end
$$;

create function private.adaptive_writing_matches(p_task public.study_plan_tasks,p_record uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.writing_records r
    where r.id=p_record and r.user_id=p_task.user_id and r.record_data->>'studyPlanTaskId'=p_task.id::text
      and r.task_type=case when p_task.task_type='full_test' then 'mock' else p_task.task_type end
      and (select count(distinct a.task_type) from public.writing_assessments a
        cross join lateral (select p_task.assigned_questions->a.task_type->'question' as q) assigned
        where a.essay_id=r.id and a.user_id=r.user_id and a.question_id=assigned.q->>'id'
          and a.source_prompt=(assigned.q->>'promptLead') || chr(10) || (assigned.q->>'promptDetail')
          and a.id::text=case when r.task_type='mock'
            then r.record_data#>>array['components',a.task_type,'evaluation','scoring','assessmentId']
            else r.evaluation#>>'{scoring,assessmentId}' end
      )=case when r.task_type='mock' then 2 else 1 end
  )
$$;

create function private.adaptive_assessment_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_task public.study_plan_tasks;
begin
  if tg_op='DELETE' then
    perform private.adaptive_learning_event(old.user_id,'EvidenceRemoved',old.id);
    return null;
  end if;
  perform private.adaptive_learning_event(new.user_id,'AssessmentCompleted',new.id);
  select t.* into v_task
  from public.study_plan_tasks t join public.writing_records r on r.id=new.essay_id and r.user_id=t.user_id
    and r.record_data->>'studyPlanTaskId'=t.id::text
  where t.user_id=new.user_id and t.adaptive_version is not null and t.status='in_progress';
  if found and private.adaptive_writing_matches(v_task,new.essay_id) then
    update public.study_plan_tasks set status='completed',completed_at=clock_timestamp(),writing_record_id=new.essay_id
      where id=v_task.id and status='in_progress';
  end if;
  return null;
end
$$;

create trigger zz_adaptive_assessment_completed after update of essay_id on public.writing_assessments
for each row when(old.essay_id is null and new.essay_id is not null) execute function private.adaptive_assessment_event();
-- Match the deferred skill-removal lock order on report deletion.
create constraint trigger zz_adaptive_assessment_removed after delete on public.writing_assessments
deferrable initially deferred for each row when(old.essay_id is not null) execute function private.adaptive_assessment_event();

create function private.adaptive_drill_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.result->>'observable' is distinct from 'false' then
    perform private.adaptive_learning_event(new.user_id,'DrillCompleted',new.id);
    update public.study_plan_tasks set status='completed',completed_at=clock_timestamp()
      where user_id=new.user_id and adaptive_attempt_id=new.id and status='in_progress';
  end if;
  return null;
end
$$;

create trigger adaptive_drill_completed after update of result on public.drill_attempts
for each row when(old.result is null and new.result is not null) execute function private.adaptive_drill_event();

create function private.adaptive_task_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.adaptive_version is null then return new; end if;
  if current_user in ('anon','authenticated') then raise exception 'ADAPTIVE_TASK_READ_ONLY' using errcode='42501'; end if;
  if old.status='completed' and (new.status,new.completed_at,new.writing_record_id,new.scheduled_date)
    is distinct from (old.status,old.completed_at,old.writing_record_id,old.scheduled_date) then
    raise exception 'ADAPTIVE_TASK_COMPLETE';
  end if;
  if new.status<>'completed' and new.writing_record_id is distinct from old.writing_record_id then
    raise exception 'ADAPTIVE_TASK_EVIDENCE_REQUIRED';
  end if;
  if new.status='completed' and old.status<>'completed' and (
    old.status<>'in_progress' or case when old.task_type in ('task1','task2','full_test')
      then not private.adaptive_writing_matches(old,new.writing_record_id)
      else not exists(select 1 from public.drill_attempts a where a.id=old.adaptive_attempt_id
        and a.user_id=old.user_id and a.result is not null and a.result->>'observable' is distinct from 'false') end
  ) then raise exception 'ADAPTIVE_TASK_EVIDENCE_REQUIRED'; end if;
  if new.status is distinct from old.status and new.status in ('in_progress','skipped') then
    if not pg_try_advisory_xact_lock(hashtextextended(new.user_id::text || ':adaptive-learning-v2',0))
      then raise exception 'ADAPTIVE_TASK_RETRY' using errcode='40001'; end if;
    perform private.adaptive_learning_event(new.user_id,'TaskChanged',gen_random_uuid());
  end if;
  return new;
end
$$;
create trigger adaptive_task_guard before update on public.study_plan_tasks
for each row when(old.adaptive_version is not null) execute function private.adaptive_task_guard();

create function private.adaptive_guard_active_plan() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists(select 1 from public.adaptive_learning_state where user_id=old.user_id and plan_id=old.id) then
    raise exception 'ADAPTIVE_PLAN_MANAGED';
  end if;
  return new;
end
$$;
create trigger adaptive_guard_active_plan before update of status on public.study_plans
for each row when(old.status='active' and new.status<>'active') execute function private.adaptive_guard_active_plan();

create function public.adaptive_learning_context(p_user uuid,p_day date,p_calendar boolean default true) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'profile',(select to_jsonb(p) - 'analysis_snapshot' from public.study_plan_profiles p where p.user_id=p_user),
    'state',(select to_jsonb(s) from public.adaptive_learning_state s where s.user_id=p_user),
    'revision',coalesce((select max(e.revision) from public.adaptive_learning_events e where e.user_id=p_user),0),
    'taskStamp',(select max(t.updated_at) from public.study_plan_tasks t where t.user_id=p_user),
    'versioned',coalesce((select jsonb_agg(jsonb_build_object(
      'id',e.essay_id,'task',e.task_type,'at',r.submitted_at,'availableAt',e.occurred_at,'raw',e.raw_criteria,
      'model',coalesce(a.evaluation#>>'{scoring,modelVersion}',a.evaluation->>'model'),
      'algorithm',a.evaluation#>>'{scoring,algorithmVersion}','promptVersion',a.evaluation#>>'{scoring,promptVersion}',
      'type',a.skill_question_type,'questionId',a.question_id,'hash',a.essay_hash || a.prompt_hash,'mock',r.task_type='mock')
      order by r.submitted_at,e.essay_id,e.task_type)
      from public.current_writing_assessment_events e join public.writing_assessments a on a.id=e.assessment_id
      join public.writing_records r on r.id=e.essay_id and r.user_id=e.user_id where e.user_id=p_user),'[]'::jsonb),
    'legacy',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'task',part.task,
      'at',r.submitted_at,'availableAt',r.submitted_at,'raw',part.eval->'criteria',
      'legacy',jsonb_build_object('ta',coalesce(part.eval->'taskAchievement',part.eval->'task_achievement')->'score',
        'tr',coalesce(part.eval->'taskResponse',part.eval->'task_response')->'score',
        'cc',coalesce(part.eval->'coherenceCohesion',part.eval->'coherence_cohesion')->'score',
        'lr',coalesce(part.eval->'lexicalResource',part.eval->'lexical_resource')->'score',
        'gra',coalesce(part.eval->'grammaticalRangeAccuracy',part.eval->'grammatical_range_accuracy')->'score'),
      'type',part.body->>'questionType','questionId',part.body->>'questionId','mock',r.task_type='mock') order by r.submitted_at,r.id,part.task)
      from public.writing_records r
      cross join lateral (select item.task, item.body,
        case when r.task_type='mock' then item.body->'evaluation' else r.evaluation end as eval
        from (values ('task1',case when r.task_type='mock' then r.record_data#>'{components,task1}' else r.record_data end),
          ('task2',case when r.task_type='mock' then r.record_data#>'{components,task2}' else r.record_data end)) item(task,body)
        where r.task_type in (item.task,'mock')) part
      where r.user_id=p_user and r.processing_status in ('complete','completed','partial') and btrim(r.original_essay)<>''
        and not exists(select 1 from public.writing_assessments a where a.essay_id=r.id and a.task_type=part.task)),'[]'::jsonb),
    'skills',coalesce((select jsonb_agg(to_jsonb(k) || jsonb_build_object('prior',v.p0) order by k.skill_id)
      from public.read_writing_skills(p_user) k join public.user_skill_states s on s.user_id=p_user and s.skill_id=k.skill_id
      join public.skill_parameter_versions v on v.version=s.parameter_version),'[]'::jsonb),
    'defaultPrior',(select p0 from public.skill_parameter_versions order by version desc limit 1),
    'reviews',coalesce((select jsonb_agg(jsonb_build_object('pattern',r.pattern_id,'skill',p.skill_id,
      'task',(select e.task_type from public.active_skill_errors e where e.user_id=p_user and e.pattern_id=r.pattern_id
        order by e.occurred_at desc,e.id desc limit 1),
      'due',r.due_at,'interval',greatest(1,extract(epoch from (r.due_at-r.last_review_at))/86400),'lapses',r.lapse_count)
      order by r.due_at,r.pattern_id)
      from public.review_states r join public.error_patterns p on p.id=r.pattern_id where r.user_id=p_user),'[]'::jsonb),
    'recentDrills',case when p_calendar then coalesce((select jsonb_agg(jsonb_build_object('id',a.drill_id,
      'question',q.question_key,'skill',q.skill_id,'at',a.submitted_at,'type',q.question_type,'finished',a.result is not null)
      order by a.submitted_at,a.id)
      from public.drill_attempts a join public.drill_questions q on q.id=a.drill_id where a.user_id=p_user),'[]'::jsonb) else '[]'::jsonb end,
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'date',t.scheduled_date,
      'task',t.task_type,'title',t.title,'minutes',t.estimated_minutes,'status',t.status,'completedAt',t.completed_at,
      'recordId',t.writing_record_id,'attemptId',t.adaptive_attempt_id,'version',t.adaptive_version,
      'reason',t.training_reason,'questionId',t.question_id,'locked',t.is_locked or t.started_at is not null or t.draft_id is not null)
      order by t.scheduled_date,t.created_at,t.id)
      from public.study_plan_tasks t where t.user_id=p_user and
      (t.status in ('completed','in_progress') or t.scheduled_date between p_day-35 and p_day+35)
      and (t.status in ('completed','in_progress') or exists(select 1 from public.study_plans p where p.id=t.plan_id and p.status='active'))),'[]'::jsonb)
  )
$$;

create function public.adaptive_learning_library(p_user uuid,p_features text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare public_items jsonb; private_items jsonb; ai_items jsonb;
begin
  select coalesce(jsonb_agg(item order by item->'row'->>'id'),'[]'::jsonb) into public_items
  from (
    select distinct on (q.id) jsonb_build_object('row',to_jsonb(q)-'ai_analysis'-'source_image_path'-'created_by',
      'vector',f.vector,'difficulty',f.difficulty,'supportsDrill',f.supports_drill,'revision',f.source_hash) item
    from public.question_features f join public.past_paper_questions q on q.id=f.question_id and q.updated_at=f.source_updated_at
    where f.review_status='approved' and f.version=p_features and q.status='published' and q.is_visible
    order by q.id,f.source_hash
  ) eligible;

  if to_regclass('public.writing_task_uploads') is not null then
    execute 'select coalesce(jsonb_agg(confirmed_question order by id),''[]''::jsonb) from public.writing_task_uploads
      where user_id=$1 and status=''confirmed'' and confirmed_question is not null' into private_items using p_user;
  end if;
  if to_regclass('public.ai_writing_question_usage') is not null then
    execute 'select coalesce(jsonb_agg(question order by id),''[]''::jsonb)
      from public.ai_writing_question_usage u join public.ai_writing_questions q on q.id=u.question_id
      where u.user_id=$1 and u.completed_at is null' into ai_items using p_user;
  end if;
  return jsonb_build_object('public',public_items,'private',coalesce(private_items,'[]'::jsonb),'ai',coalesce(ai_items,'[]'::jsonb));
end
$$;

create function public.commit_adaptive_learning(
  p_user uuid,p_version text,p_expected bigint,p_task_stamp timestamptz,p_profile_stamp timestamptz,
  p_day date,p_from date,p_through date,p_settings jsonb,p_snapshot jsonb,p_tasks jsonb
) returns boolean language plpgsql set search_path = '' as $$
declare v_plan uuid; v_count integer; v_profile_stamp timestamptz; v_task_stamp timestamptz;
begin
  perform private.adaptive_learning_lock(p_user);
  if p_expected <> coalesce((select max(revision) from public.adaptive_learning_events where user_id=p_user),0)
    then return false; end if;
  select updated_at into v_profile_stamp from public.study_plan_profiles where user_id=p_user for update;
  if v_profile_stamp is distinct from p_profile_stamp then return false; end if;

  select id into v_plan from public.study_plans where user_id=p_user and status='active' for update;
  perform 1 from public.study_plan_tasks
    where user_id=p_user and (scheduled_date>=p_from or status='in_progress') order by id for update;
  select max(updated_at) into v_task_stamp from public.study_plan_tasks where user_id=p_user;
  if v_task_stamp is distinct from p_task_stamp then return false; end if;

  insert into public.study_plan_profiles(user_id,overall_target,exam_date,sessions_per_week,minutes_per_session,preferred_days,timezone)
    values(p_user,(p_settings->>'target')::numeric,(p_settings->>'examDate')::date,
      jsonb_array_length(p_settings->'days'),(p_settings->>'minutes')::integer,
      array(select item::int from jsonb_array_elements_text(p_settings->'days') item),p_settings->>'timezone')
  on conflict(user_id) do update set overall_target=excluded.overall_target,exam_date=excluded.exam_date,
    sessions_per_week=excluded.sessions_per_week,minutes_per_session=excluded.minutes_per_session,
    preferred_days=excluded.preferred_days,timezone=excluded.timezone
  where (study_plan_profiles.overall_target,study_plan_profiles.exam_date,study_plan_profiles.sessions_per_week,
    study_plan_profiles.minutes_per_session,study_plan_profiles.preferred_days,study_plan_profiles.timezone) is distinct from
    (excluded.overall_target,excluded.exam_date,excluded.sessions_per_week,excluded.minutes_per_session,excluded.preferred_days,excluded.timezone);

  if v_plan is null then
    select coalesce(max(version),0)+1 into v_count from public.study_plans where user_id=p_user;
    insert into public.study_plans(user_id,version,period_start,period_end,goals_snapshot,preferences_snapshot)
      values(p_user,v_count,p_day,p_through,p_settings,p_settings) returning id into v_plan;
  else
    update public.study_plans set period_end=greatest(period_start,p_through),adaptive_through=null,
      goals_snapshot=goals_snapshot||p_settings,preferences_snapshot=preferences_snapshot||p_settings where id=v_plan;
  end if;

  -- Preserve the date, draft and status of every protected task, even in an older plan.
  delete from public.study_plan_tasks where user_id=p_user and plan_id=v_plan and scheduled_date>=p_from
    and status='pending' and not is_locked and started_at is null and draft_id is null;
  update public.study_plan_tasks set status='rescheduled'
    where user_id=p_user and plan_id=v_plan and adaptive_version is not null and scheduled_date<p_day
      and status='pending' and not is_locked and started_at is null and draft_id is null;

  with prepared as materialized (
    select gen_random_uuid() as id,t from jsonb_array_elements(p_tasks) t where (t->>'date')::date between p_from and p_through
  ), inserted as (
    insert into public.study_plan_tasks(id,plan_id,user_id,scheduled_date,task_type,source,question_id,title,description,
      estimated_minutes,status,generated_reason,writing_mode,question_source,assigned_questions,training_reason,adaptive_version)
      select id,v_plan,p_user,(t->>'date')::date,t->>'task',t->>'source',t->>'questionId',t->>'title','',
        (t->>'minutes')::int,'pending',t#>>'{reason,kind}',t->>'writingMode',
        case when t#>>'{reason,source}'='ai' then 'ai_generated' else 'question_bank' end,
        coalesce(t->'assignments','{}'::jsonb),t->'reason',p_version
      from prepared returning id
  )
  insert into public.adaptive_learning_drill_items(task_id,content)
    select inserted.id,p.t->'drill' from inserted join prepared p on p.id=inserted.id
    where jsonb_typeof(p.t->'drill')='object';

  insert into public.adaptive_learning_state(user_id,plan_id,version,applied_revision,calculated_day,snapshot)
    values(p_user,v_plan,p_version,p_expected,p_day,p_snapshot)
  on conflict(user_id) do update set plan_id=excluded.plan_id,version=excluded.version,applied_revision=excluded.applied_revision,
    calculated_day=excluded.calculated_day,snapshot=excluded.snapshot,calculated_at=clock_timestamp();
  return true;
end
$$;

create function public.adaptive_learning_task(p_user uuid,p_id uuid,p_action text) returns jsonb
language plpgsql set search_path = '' as $$
declare t public.study_plan_tasks; v_drill jsonb; v_attempt jsonb; ref jsonb; library jsonb;
begin
  -- The skill lock precedes the plan lock in both the completion and start paths.
  if p_action='drill' then perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':writing-skills',0)); end if;
  perform private.adaptive_learning_lock(p_user);
  select * into t from public.study_plan_tasks where id=p_id and user_id=p_user and adaptive_version is not null for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if t.status not in ('pending','in_progress') then return jsonb_build_object('status','closed'); end if;

  if p_action='skip' then
    update public.study_plan_tasks set status='skipped' where id=t.id;
    return jsonb_build_object('status','ok');
  end if;
  select content into v_drill from public.adaptive_learning_drill_items where task_id=t.id;
  if (p_action='drill' and v_drill is null) or (p_action='writing' and v_drill is not null)
    or p_action not in ('drill','writing') then return jsonb_build_object('status','wrong_type'); end if;

  if t.status='pending' and jsonb_array_length(coalesce(t.training_reason->'refs','[]'::jsonb))>0 then
    library := public.adaptive_learning_library(p_user,'writing-features-v1');
    for ref in select * from jsonb_array_elements(t.training_reason->'refs') loop
      if not exists(select 1 from jsonb_array_elements(coalesce(library->(ref->>'source'),'[]'::jsonb)) item
        where (ref->>'source'='public' and item#>>'{row,id}'=ref->>'id' and item->>'revision'=ref->>'revision')
           or (ref->>'source' in ('ai','private') and item->>'id'=ref->>'id')) then
        update public.study_plan_tasks set status='skipped',skip_reason='source_unavailable' where id=t.id;
        return jsonb_build_object('status','unavailable');
      end if;
    end loop;
  end if;

  if p_action='writing' then
    if t.status='pending' then
      update public.study_plan_tasks set status='in_progress',started_at=clock_timestamp(),draft_id=coalesce(draft_id,'draft-plan-'||t.id)
        where id=t.id;
    end if;
    return jsonb_build_object('status','ok','assignments',t.assigned_questions);
  end if;

  if t.adaptive_attempt_id is not null then
    return jsonb_build_object('status','ok','attemptId',t.adaptive_attempt_id);
  end if;
  v_attempt := public.open_writing_drill(p_user,v_drill,t.training_reason->>'review');
  if v_attempt->'result' is not null and jsonb_typeof(v_attempt->'result')<>'null'
    or exists(select 1 from public.study_plan_tasks where adaptive_attempt_id=(v_attempt->>'id')::uuid) then
    update public.study_plan_tasks set status='skipped',skip_reason='drill_previously_completed' where id=t.id;
    return jsonb_build_object('status','unavailable');
  end if;
  update public.study_plan_tasks set status='in_progress',started_at=clock_timestamp(),adaptive_attempt_id=(v_attempt->>'id')::uuid where id=t.id;
  return jsonb_build_object('status','ok','attemptId',v_attempt->>'id');
end
$$;

revoke all on function private.adaptive_learning_lock(uuid), private.adaptive_learning_event(uuid,text,uuid),
  private.adaptive_writing_matches(public.study_plan_tasks,uuid),private.adaptive_assessment_event(),
  private.adaptive_drill_event(),private.adaptive_task_guard(),private.adaptive_guard_active_plan() from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.adaptive_learning_lock(uuid),private.adaptive_learning_event(uuid,text,uuid),
  private.adaptive_writing_matches(public.study_plan_tasks,uuid) to service_role;
revoke all on function public.adaptive_learning_context(uuid,date,boolean),public.adaptive_learning_library(uuid,text),
  public.commit_adaptive_learning(uuid,text,bigint,timestamptz,timestamptz,date,date,date,jsonb,jsonb,jsonb),
  public.adaptive_learning_task(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.adaptive_learning_context(uuid,date,boolean),public.adaptive_learning_library(uuid,text),
  public.commit_adaptive_learning(uuid,text,bigint,timestamptz,timestamptz,date,date,date,jsonb,jsonb,jsonb),
  public.adaptive_learning_task(uuid,uuid,text) to service_role;

commit;
