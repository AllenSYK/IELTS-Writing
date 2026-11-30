begin;

-- App routes authenticate the user and validate receipts before using the trusted write role.
-- Existing read/delete ownership policies and all historical reports are preserved.
revoke insert, update on public.writing_records from public, anon, authenticated;

create function private.keep_writing_owner() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Writing record owner cannot change' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.keep_writing_owner() from public, anon, authenticated;
create trigger keep_writing_owner before update of user_id on public.writing_records
for each row execute function private.keep_writing_owner();

-- Signed assessments have a finite likelihood even at extreme representable priors.
-- Use the two logistic branches to avoid exponentiating a large positive number.
create or replace function private.writing_bkt_step(
  prior double precision, observed double precision, reliability double precision,
  guess double precision, slip double precision, learn double precision, feedback boolean
) returns double precision language sql immutable strict set search_path = '' as $$
  with odds as (
    select case when prior > 0 and prior < 1 and reliability > 0 then
      ln(prior) - ln(1-prior)
      + reliability * (
        observed * (ln(1-slip)-ln(guess)) + (1-observed) * (ln(slip)-ln(1-guess))
      )
    end as log_odds
  ), likelihood as (
    select log_odds, case when log_odds is null then null
      when abs(log_odds) > 740 then 0::float8 else exp(-abs(log_odds)) end as ratio
    from odds
  ), posterior as (
    select case when log_odds is null then prior
      when log_odds >= 0 then 1 / (1+ratio)
      else ratio / (1+ratio) end as p_obs
    from likelihood
  )
  select p_obs + case when feedback then (1-p_obs)*learn*reliability*observed else 0 end
  from posterior
$$;

create table public.shared_question_reservations (
  user_id uuid not null references auth.users(id) on delete cascade,
  canonical_question_id text not null references public.canonical_questions(canonical_question_id) on delete cascade,
  expires_at timestamptz not null,
  primary key (user_id, canonical_question_id)
);

create table public.shared_question_generation_leases (
  selection_key text primary key,
  owner uuid not null,
  expires_at timestamptz not null
);

alter table public.shared_question_reservations enable row level security;
alter table public.shared_question_generation_leases enable row level security;
revoke all on public.shared_question_reservations, public.shared_question_generation_leases from public, anon, authenticated;
grant select, insert, update, delete on public.shared_question_reservations, public.shared_question_generation_leases to service_role;

-- The application retries canonical identity work when a submission response is interrupted.
create table public.pending_question_completions (
  writing_record_id uuid primary key references public.writing_records(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp()
);
create index pending_question_completions_user on public.pending_question_completions(user_id,created_at);
alter table public.pending_question_completions enable row level security;
revoke all on public.pending_question_completions from public, anon, authenticated;
grant select, insert, delete on public.pending_question_completions to service_role;

create function private.enqueue_writing_question_completion() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user='service_role' and btrim(new.original_essay)<>'' and new.processing_status in ('complete','partial','failed')
    and (tg_op='INSERT' or old.record_data->'components' is distinct from new.record_data->'components'
      or old.processing_status is distinct from new.processing_status) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || new.user_id::text, 0));
    insert into public.pending_question_completions(writing_record_id,user_id)
    values(new.id,new.user_id) on conflict(writing_record_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.enqueue_writing_question_completion() from public, anon, authenticated;
create trigger enqueue_writing_question_completion after insert or update of record_data,processing_status on public.writing_records
for each row execute function private.enqueue_writing_question_completion();

create function public.load_automatic_question_exclusions(p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with recursive equivalents(id) as (
    select c.canonical_question_id from public.user_question_completions c where c.user_id=p_user_id
    union
    select case when e.id=d.canonical_question_id then d.candidate_canonical_question_id else d.canonical_question_id end
    from equivalents e join public.question_duplicate_candidates d
      on e.id in (d.canonical_question_id,d.candidate_canonical_question_id)
    where d.review_status='confirmed_equivalent'
  ), source_ids(id) as (
    select a.source_question_id from public.question_identity_aliases a join equivalents e on e.id=a.canonical_question_id
    union
    select u.question_id from public.ai_writing_question_usage u where u.user_id=p_user_id and u.completed_at is not null
  )
  select jsonb_build_object(
    'canonicalIds',coalesce((select jsonb_agg(id) from equivalents),'[]'::jsonb),
    'sourceQuestionIds',coalesce((select jsonb_agg(id) from source_ids),'[]'::jsonb),
    'task2Prompts',coalesce((select jsonb_agg(q.prompt_text) from public.canonical_questions q
      join equivalents e on e.id=q.canonical_question_id where q.task_type='task2'),'[]'::jsonb),
    'reservedCanonicalIds',coalesce((select jsonb_agg(r.canonical_question_id) from public.shared_question_reservations r
      where r.user_id=p_user_id and r.expires_at>statement_timestamp()),'[]'::jsonb))
$$;

-- An in-progress plan and a recent automatic allocation are both unavailable to a fresh draw.
create function public.is_automatic_question_available(p_user_id uuid, p_canonical_question_id text)
returns boolean language sql stable security invoker set search_path = '' as $$
  with recursive equivalents(id) as (
    select p_canonical_question_id
    union
    select case when e.id=d.canonical_question_id then d.candidate_canonical_question_id else d.canonical_question_id end
    from equivalents e join public.question_duplicate_candidates d
      on e.id in (d.canonical_question_id,d.candidate_canonical_question_id)
    where d.review_status='confirmed_equivalent'
  )
  select not exists (
    select 1 from public.user_question_completions c join equivalents e on e.id=c.canonical_question_id
    where c.user_id=p_user_id
  ) and not exists (
    select 1 from public.pending_question_completions p where p.user_id=p_user_id
  ) and not exists (
    select 1 from public.shared_question_reservations r join equivalents e on e.id=r.canonical_question_id
    where r.user_id=p_user_id and r.expires_at>statement_timestamp()
  ) and not exists (
    select 1 from public.study_plan_tasks t
    left join public.question_identity_aliases a
      on a.source_question_id=t.question_id::text and a.canonical_question_id=p_canonical_question_id
    where t.user_id=p_user_id and t.status in ('pending','in_progress')
      and (t.training_reason->'keys' ? p_canonical_question_id or a.canonical_question_id is not null)
  )
$$;

create function public.reserve_shared_pool_question(p_user_id uuid, p_canonical_question_id text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || p_user_id::text, 0));
  if not exists (select 1 from public.canonical_questions q where q.canonical_question_id=p_canonical_question_id
    and q.source_kind='ai_generated' and q.is_shareable and q.is_valid and q.status='active')
    or not public.is_automatic_question_available(p_user_id, p_canonical_question_id) then
    return false;
  end if;
  delete from public.shared_question_reservations r where r.user_id=p_user_id and r.expires_at<=clock_timestamp();
  insert into public.shared_question_reservations(user_id, canonical_question_id, expires_at)
  values (p_user_id, p_canonical_question_id, clock_timestamp()+interval '30 minutes')
  on conflict do nothing;
  return found;
end;
$$;

create or replace function public.draw_shared_pool_question(
  p_user_id uuid, p_task_type text, p_question_type text default null, p_subtype text default null,
  p_topic text default null, p_source_kind text default 'ai_generated', p_start_id text default null,
  p_exclude_canonical_ids text[] default '{}'::text[]
) returns table (canonical_question_id text, short_code text, source_kind text, question_payload jsonb)
language plpgsql security invoker set search_path = '' as $$
declare
  picked public.canonical_questions%rowtype;
  start_key text := coalesce(p_start_id,'');
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || p_user_id::text, 0));
  for pass in 1..2 loop
    select q.* into picked from public.canonical_questions q
    where q.task_type=p_task_type and q.source_kind=p_source_kind and q.is_shareable and q.is_valid and q.status='active'
      and (p_question_type is null or q.question_type=p_question_type) and (p_subtype is null or q.subtype=p_subtype)
      and (p_topic is null or q.topic=p_topic)
      and not (q.canonical_question_id=any(coalesce(p_exclude_canonical_ids,'{}'::text[])))
      and (case when pass=1 then q.canonical_question_id>=start_key else q.canonical_question_id<start_key end)
      and public.is_automatic_question_available(p_user_id,q.canonical_question_id)
    order by q.canonical_question_id limit 1;
    if found and public.reserve_shared_pool_question(p_user_id,picked.canonical_question_id) then
      return query select picked.canonical_question_id,picked.short_code,picked.source_kind,picked.question_payload;
      return;
    end if;
  end loop;
end;
$$;

create function public.release_shared_question_reservation(p_user_id uuid, p_canonical_question_id text)
returns void language sql security invoker set search_path = '' as $$
  delete from public.shared_question_reservations where user_id=p_user_id and canonical_question_id=p_canonical_question_id
$$;

create function public.claim_shared_question_generation(p_key text, p_owner uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.shared_question_generation_leases as l(selection_key,owner,expires_at)
  values (p_key,p_owner,clock_timestamp()+interval '5 minutes')
  on conflict(selection_key) do update set owner=excluded.owner,expires_at=excluded.expires_at
  where l.expires_at<=clock_timestamp();
  return found;
end;
$$;

create function public.release_shared_question_generation(p_key text, p_owner uuid)
returns void language sql security invoker set search_path = '' as $$
  delete from public.shared_question_generation_leases where selection_key=p_key and owner=p_owner
$$;

revoke all on function public.load_automatic_question_exclusions(uuid), public.is_automatic_question_available(uuid,text), public.reserve_shared_pool_question(uuid,text),
  public.release_shared_question_reservation(uuid,text), public.claim_shared_question_generation(text,uuid), public.release_shared_question_generation(text,uuid) from public, anon, authenticated;
grant execute on function public.load_automatic_question_exclusions(uuid), public.is_automatic_question_available(uuid,text), public.reserve_shared_pool_question(uuid,text),
  public.release_shared_question_reservation(uuid,text), public.claim_shared_question_generation(text,uuid), public.release_shared_question_generation(text,uuid) to service_role;

-- Reuse one materialized ledger read for the period and each rolling window.
create or replace function public.ai_quota_snapshot(
  p_user uuid, p_now timestamptz default clock_timestamp(), p_scope jsonb default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  limits record;
  result jsonb;
begin
  select * into strict limits from public.ai_quota_limits(p_user,p_now,p_scope);
  if limits.state <> 'metered' then return jsonb_build_object('state',limits.state); end if;
  with usage as materialized (
    select * from public.ai_quota_usage(p_user,p_now,limits.starts_at,limits.ends_at)
  ), period as (
    select coalesce(sum(u.held),0) held_total,
      coalesce(sum(u.held),0)+coalesce(sum(u.charge) filter(where u.in_period),0) period_use,
      coalesce(bool_or(u.overrun and u.in_period),false) overrun
    from usage u
  ), limits_by_window as (
    select * from (values ('five',interval '5 hours',limits.l5),('daily',interval '24 hours',limits.l24),
      ('weekly',interval '168 hours',limits.l7)) w(name,width,ceiling)
  ), expiration as (
    select w.name,u.event_at+w.width expires,sum(u.charge) cost
    from limits_by_window w join usage u on u.event_at>p_now-w.width and u.charge>0
    group by w.name,u.event_at+w.width
  ), projected as (
    select name,expires,sum(cost) over(partition by name) spent,
      sum(cost) over(partition by name order by expires) recovered
    from expiration
  ), window_usage as (
    select w.name,w.ceiling, coalesce(max(x.spent),0)+p.held_total total,
      min(x.expires) filter(where x.spent+p.held_total-x.recovered<w.ceiling) recovers_at
    from limits_by_window w cross join period p left join projected x on x.name=w.name
    group by w.name,w.ceiling,p.held_total
  ), windows as (
    select jsonb_object_agg(name,jsonb_build_object('usedPercent',least(100,total/ceiling*100),
      'recoversAt',case when total>=ceiling then recovers_at end)) window_state
    from window_usage
  )
  select jsonb_build_object('state','metered','windows',w.window_state ||
    jsonb_build_object('period',jsonb_build_object('usedPercent',least(100,p.period_use/limits.period*100),'recoversAt',null)),
    'periodEndsAt',limits.ends_at,'remainingCny',greatest(limits.period-p.period_use,0)::text,'overrun',p.overrun,
    'busy',exists(select 1 from public.ai_quota_operations o where o.user_id=p_user and o.closed_at is null and o.deadline>p_now))
  into result from period p cross join windows w;
  return result;
end $$;

-- Feature metadata follows V5's deterministic 31-dimensional extractor. The question payload remains intact.
alter table public.canonical_questions
  add column feature_version text,
  add column feature_estimated_minutes smallint check(feature_estimated_minutes>0),
  add column feature_confidence numeric(3,2) check(feature_confidence between 0 and 1),
  add column feature_source text,
  add column feature_created_at timestamptz;

create function private.stamp_canonical_question_features() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.feature_vector is not null and new.feature_version is null then
    new.feature_version := 'writing-features-v1';
    new.feature_estimated_minutes := case new.task_type when 'task1' then 20 else 40 end;
    new.feature_confidence := case when new.source_kind='private_upload' then .50 else .75 end;
    new.feature_source := 'deterministic';
    new.feature_created_at := coalesce(new.created_at,clock_timestamp());
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_canonical_question_features() from public, anon, authenticated;
create trigger stamp_canonical_question_features before insert or update of feature_vector on public.canonical_questions
for each row execute function private.stamp_canonical_question_features();
update public.canonical_questions set feature_vector=feature_vector where feature_vector is not null;

create or replace function public.adaptive_learning_library(p_user uuid,p_features text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare public_items jsonb; private_items jsonb; ai_items jsonb; ai_features jsonb;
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
  select coalesce(jsonb_object_agg(cache.source_record_id, jsonb_build_object('vector',cache.feature_vector,
    'difficulty',coalesce(cache.difficulty,.5),'estimatedMinutes',cache.feature_estimated_minutes,
    'confidence',cache.feature_confidence,'source',cache.feature_source)), '{}'::jsonb)
  into ai_features
  from public.canonical_questions cache join public.ai_writing_question_usage u on u.question_id=cache.source_record_id
  where cache.source_table='ai_writing_questions' and cache.source_kind='ai_generated'
    and cache.status='active' and cache.is_shareable and cache.is_valid
    and cache.feature_version=p_features and u.user_id=p_user and u.completed_at is null;
  return jsonb_build_object('aiFeatures',ai_features,'public',public_items,'private',coalesce(private_items,'[]'::jsonb),'ai',coalesce(ai_items,'[]'::jsonb));
end
$$;

create or replace function public.commit_adaptive_learning(
  p_user uuid,p_version text,p_expected bigint,p_task_stamp timestamptz,p_profile_stamp timestamptz,
  p_day date,p_from date,p_through date,p_settings jsonb,p_snapshot jsonb,p_tasks jsonb
) returns boolean language plpgsql set search_path = '' as $$
declare v_plan uuid; v_count integer; v_profile_stamp timestamptz; v_task_stamp timestamptz;
begin
  perform private.adaptive_learning_lock(p_user);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || p_user::text, 0));
  if exists(select 1 from public.pending_question_completions where user_id=p_user) then return false; end if;
  if exists (
    with exclusion as materialized (select public.load_automatic_question_exclusions(p_user) as excluded)
    select 1 from jsonb_array_elements(p_tasks) t
    cross join lateral jsonb_array_elements_text(coalesce(t#>'{reason,keys}','[]'::jsonb)) k(id)
    cross join exclusion x
    where x.excluded->'canonicalIds' ? k.id or x.excluded->'reservedCanonicalIds' ? k.id
  ) then return false; end if;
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

commit;
