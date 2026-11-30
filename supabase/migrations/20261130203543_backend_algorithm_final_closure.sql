begin;

-- The v1 row and all references to it survive. A v2 key can point to it only
-- when the original Task 1 content proves the two inputs are identical.
create table public.question_identity_v2 (
  fingerprint text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  canonical_question_id text not null unique references public.canonical_questions(canonical_question_id) on delete cascade
);
alter table public.question_identity_v2 enable row level security;
revoke all on public.question_identity_v2 from public, anon, authenticated;
grant select, insert on public.question_identity_v2 to service_role;

create function private.task1_question_identity(q jsonb, p_prompt text, p_type text)
returns jsonb language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_array(
    case when p_type='letter' or q->>'trainingType' in ('general','general_training') then 'general'
         else coalesce(nullif(q->>'trainingType',''),'academic') end,
    case p_type when 'line_graph' then 'line_chart' when 'bar_graph' then 'bar_chart'
         when 'process_diagram' then 'process' else p_type end,
    btrim(regexp_replace(coalesce(nullif(concat_ws(' ',nullif(q->>'promptLead',''),nullif(q->>'promptDetail','')),''),p_prompt,''),'[ \t\r\n]+',' ','g')),
    nullif(q->'chartSpec','null'), nullif(q->'mapSpec','null'), nullif(q->'processSpec','null'),
    case when coalesce(nullif(q->'chartSpec','null'),nullif(q->'mapSpec','null'),nullif(q->'processSpec','null')) is null
      then nullif(q->'structuredData','null') end,
    case when coalesce(nullif(q->'chartSpec','null'),nullif(q->'mapSpec','null'),nullif(q->'processSpec','null')) is null
      and q->>'image' like '/ielts/%' then q->>'image' end)
$$;

create function private.task2_question_prompt(p_prompt text)
returns text language sql immutable security invoker set search_path = '' as $$
  select lower(btrim(regexp_replace(translate(normalize(coalesce(p_prompt,''),NFKC),'“”‘’',chr(34)||chr(34)||chr(39)||chr(39)),
    '[[:space:]]+', ' ', 'g')))
$$;

create index canonical_task2_prompt_identity on public.canonical_questions(private.task2_question_prompt(prompt_text))
  where task_type='task2';

create or replace function public.register_canonical_question(
  p_canonical_question_id text,
  p_short_code text,
  p_fingerprint text,
  p_canonicalization_version text,
  p_task_type text,
  p_question_type text,
  p_subtype text,
  p_topic text,
  p_difficulty numeric,
  p_source_kind text,
  p_is_shareable boolean,
  p_is_valid boolean,
  p_source_table text,
  p_source_record_id text,
  p_model_id text,
  p_model_version text,
  p_prompt_text text,
  p_question_payload jsonb,
  p_feature_vector jsonb default null,
  p_created_by uuid default null
)
returns table (
  canonical_question_id text,
  short_code text,
  was_created boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_existing_id text;
  v_existing_code text;
  v_shareable boolean := case when p_source_kind = 'private_upload' then false else coalesce(p_is_shareable, false) end;
  v_effective_code text := p_short_code;
  v_suffix integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('canonical-short:'||p_short_code,0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('canonical-q:' || p_fingerprint, 0));

  select cq.canonical_question_id, cq.short_code
    into v_existing_id, v_existing_code
  from public.canonical_questions cq
  where cq.fingerprint = p_fingerprint
  limit 1;

  if found then
    -- Upgrade metadata conservatively without allowing AI to impersonate real_exam or private to become shareable.
    update public.canonical_questions cq
    set
      subtype = coalesce(cq.subtype, p_subtype),
      topic = coalesce(cq.topic, p_topic),
      feature_vector = coalesce(cq.feature_vector, p_feature_vector),
      is_shareable = case
        when cq.source_kind = 'private_upload' then false
        else cq.is_shareable or (v_shareable and cq.source_kind = p_source_kind)
      end,
      updated_at = now()
    where cq.canonical_question_id = v_existing_id;

    if p_source_record_id is not null and length(btrim(p_source_record_id)) > 0 then
      insert into public.question_identity_aliases (source_kind, source_question_id, canonical_question_id, equivalence_type)
      values (p_source_kind, p_source_record_id, v_existing_id, 'exact')
      on conflict (source_kind, source_question_id) do nothing;
    end if;

    return query select v_existing_id, v_existing_code, false;
    return;
  end if;

  -- Ensure short_code uniqueness even in the improbable event of 8-hex collision.
  while exists (select 1 from public.canonical_questions cq where cq.short_code = v_effective_code) loop
    v_suffix := v_suffix + 1;
    v_effective_code := left(p_short_code, 11) || lpad(upper(to_hex(v_suffix)), greatest(2,length(to_hex(v_suffix))), '0');
  end loop;

  insert into public.canonical_questions (
    canonical_question_id, short_code, fingerprint, canonicalization_version,
    task_type, question_type, subtype, topic, difficulty,
    source_kind, is_shareable, is_valid, status,
    source_table, source_record_id, model_id, model_version,
    prompt_text, question_payload, feature_vector, created_by
  ) values (
    p_canonical_question_id, v_effective_code, p_fingerprint, coalesce(p_canonicalization_version, 'canonical-v1'),
    p_task_type, p_question_type, p_subtype, p_topic, p_difficulty,
    p_source_kind, v_shareable, coalesce(p_is_valid, true), 'active',
    p_source_table, p_source_record_id, p_model_id, p_model_version,
    p_prompt_text, p_question_payload, p_feature_vector, p_created_by
  )
  on conflict (fingerprint) do nothing;

  select cq.canonical_question_id, cq.short_code
    into v_existing_id, v_existing_code
  from public.canonical_questions cq
  where cq.fingerprint = p_fingerprint
  limit 1;

  if p_source_record_id is not null and length(btrim(p_source_record_id)) > 0 then
    insert into public.question_identity_aliases (source_kind, source_question_id, canonical_question_id, equivalence_type)
    values (p_source_kind, p_source_record_id, v_existing_id, 'exact')
    on conflict (source_kind, source_question_id) do nothing;
  end if;

  return query select v_existing_id, v_existing_code, (v_existing_id = p_canonical_question_id);
end;
$$;

create function public.register_task2_question_identity(
  p_fingerprint text,p_question jsonb,p_prompt text,p_source_kind text,p_source_table text,p_source_id text,
  p_features jsonb,p_shareable boolean,p_topic text,p_model_id text,p_model_version text,p_user_id uuid
) returns table(canonical_question_id text,short_code text,was_created boolean)
language plpgsql security invoker set search_path = '' as $$
declare target public.canonical_questions%rowtype; key text := private.task2_question_prompt(p_prompt);
begin
  perform pg_advisory_xact_lock(hashtextextended('question-task2:'||key,0));
  select q.* into target from public.canonical_questions q
  where q.task_type='task2' and private.task2_question_prompt(q.prompt_text)=key
  order by q.is_shareable desc, (q.source_kind<>'private_upload') desc, q.created_at, q.canonical_question_id limit 1;
  if not found then
    return query select * from public.register_canonical_question('Q-T2-'||p_fingerprint,'T2-'||upper(left(p_fingerprint,8)),
      p_fingerprint,'canonical-v1','task2',p_question->>'questionType',null,p_topic,
      case when p_shareable then .5 end,p_source_kind,p_shareable,true,
      p_source_table,p_source_id,p_model_id,p_model_version,p_prompt,p_question,p_features,p_user_id);
    return;
  end if;
  if p_source_id is not null then
    insert into public.question_identity_aliases(source_kind,source_question_id,canonical_question_id)
    values(p_source_kind,p_source_id,target.canonical_question_id) on conflict do nothing;
  end if;
  if p_shareable and p_source_kind<>'private_upload' then
    update public.canonical_questions q set
      is_shareable=true, source_kind=p_source_kind, source_table=p_source_table, source_record_id=p_source_id,
      question_type=p_question->>'questionType', question_payload=p_question, prompt_text=p_prompt,
      feature_vector=p_features, model_id=p_model_id, model_version=p_model_version, topic=p_topic, updated_at=clock_timestamp()
    where q.canonical_question_id=target.canonical_question_id and not q.is_shareable and q.status='active';
  end if;
  return query select target.canonical_question_id,target.short_code,false;
end
$$;

create function public.register_task1_question_identity(
  p_fingerprint text,p_legacy_fingerprint text,p_source_kind text,p_source_table text,p_source_id text,
  p_question jsonb,p_prompt text,p_features jsonb,p_shareable boolean,p_subtype text,
  p_model_id text,p_model_version text,p_user_id uuid
) returns table (canonical_question_id text, short_code text, was_created boolean)
language plpgsql security invoker set search_path = '' as $$
declare
  target public.canonical_questions%rowtype;
  matched record;
  created boolean := false;
  kind text := p_question->>'questionType';
  new_id text := 'Q-T1-'||p_fingerprint;
begin
  perform pg_advisory_xact_lock(hashtextextended('question-v2:'||p_fingerprint,0));
  select q.* into target from public.question_identity_v2 f join public.canonical_questions q
    using(canonical_question_id) where f.fingerprint=p_fingerprint;
  if not found then
    select q.* into target from public.canonical_questions q where q.task_type='task1' and
      (q.fingerprint=p_fingerprint or (q.fingerprint=p_legacy_fingerprint and
        private.task1_question_identity(q.question_payload,q.prompt_text,q.question_type)
          =private.task1_question_identity(p_question,p_prompt,kind)));
  end if;
  if target.canonical_question_id is null then
    select * into strict matched from public.register_canonical_question(new_id, 'T1-'||upper(left(p_fingerprint,8)),
      p_fingerprint,'canonical-v2','task1',kind,p_subtype,null,null,p_source_kind,p_shareable,true,
      p_source_table,p_source_id,p_model_id,p_model_version,p_prompt,p_question,p_features,p_user_id);
    created := matched.was_created;
    select q.* into strict target from public.canonical_questions q where q.canonical_question_id=matched.canonical_question_id;
  end if;
  insert into public.question_identity_v2 as f(fingerprint,canonical_question_id)
    values(p_fingerprint,target.canonical_question_id) on conflict on constraint question_identity_v2_pkey do nothing;

  if p_source_id is not null then
    insert into public.question_identity_aliases as a(source_kind,source_question_id,canonical_question_id)
      values(p_source_kind,p_source_id,target.canonical_question_id)
    on conflict (source_kind,source_question_id) do update set canonical_question_id=excluded.canonical_question_id
    where a.equivalence_type='exact' and a.canonical_question_id<>excluded.canonical_question_id
      and exists(select 1 from public.canonical_questions old where old.canonical_question_id=a.canonical_question_id
        and old.fingerprint=p_legacy_fingerprint and old.canonicalization_version='canonical-v1');
  end if;

  if p_shareable and p_source_kind<>'private_upload' then
    update public.canonical_questions q set
      is_shareable=true, source_kind=p_source_kind, source_table=p_source_table, source_record_id=p_source_id,
      question_payload=p_question, prompt_text=p_prompt, feature_vector=coalesce(q.feature_vector,p_features),
      model_id=coalesce(q.model_id,p_model_id), model_version=coalesce(q.model_version,p_model_version),
      subtype=coalesce(q.subtype,p_subtype), updated_at=clock_timestamp()
    where q.canonical_question_id=target.canonical_question_id
      and (q.source_kind=p_source_kind or q.source_kind='private_upload' or (not q.is_shareable and q.source_table='writing_records'))
      and q.status='active' and not q.is_shareable;
  end if;
  return query select target.canonical_question_id,target.short_code,created;
end;
$$;

-- Keep corrected historical associations where a v1 completion event has
-- already been counted against another question. Never rewrite that event.
create table public.historical_question_identity_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  attempt_id uuid not null,
  task_type text not null check(task_type in ('task1','task2')),
  canonical_question_id text not null references public.canonical_questions(canonical_question_id) on delete restrict,
  primary key(user_id,attempt_id,task_type)
);
alter table public.historical_question_identity_links enable row level security;
revoke all on public.historical_question_identity_links from public, anon, authenticated;
grant select, insert, delete on public.historical_question_identity_links to service_role;

create or replace function public.record_user_question_completion(
  p_user_id uuid,
  p_canonical_question_id text,
  p_attempt_id uuid,
  p_task_type text,
  p_assessment_id uuid default null,
  p_source_kind text default 'ai_generated',
  p_completed_at timestamptz default now()
)
returns table (
  completion_count integer,
  inserted_event boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_inserted boolean := false;
  v_count integer := 1;
  v_previous_id text;
  v_completed_at timestamptz := coalesce(p_completed_at, now());
begin
  perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||p_user_id::text,0));
  if not exists(select 1 from public.canonical_questions q where q.canonical_question_id=p_canonical_question_id
    and q.task_type=p_task_type) then
    raise exception 'Completion task mismatch' using errcode='23514';
  end if;
  if p_assessment_id is not null and not exists(select 1 from public.writing_assessments a
    where a.id=p_assessment_id and a.user_id=p_user_id and a.task_type=p_task_type) then
    raise exception 'Completion assessment mismatch' using errcode='23514';
  end if;

  select e.canonical_question_id into v_previous_id from public.user_question_completion_events e
  where e.user_id=p_user_id and e.attempt_id=p_attempt_id and e.task_type=p_task_type;
  if found and v_previous_id<>p_canonical_question_id then
    if exists(select 1 from public.writing_records r where r.id=p_attempt_id and r.user_id=p_user_id) then
      insert into public.historical_question_identity_links(user_id,attempt_id,task_type,canonical_question_id)
        values(p_user_id,p_attempt_id,p_task_type,p_canonical_question_id) on conflict do nothing;
      return query select 1,false;
      return;
    end if;
    raise exception 'Completion identity mismatch' using errcode='23514';
  end if;

  insert into public.user_question_completion_events (
    user_id, attempt_id, task_type, canonical_question_id, assessment_id, source_kind, completed_at
  ) values (
    p_user_id, p_attempt_id, p_task_type, p_canonical_question_id, p_assessment_id, coalesce(p_source_kind, 'ai_generated'), v_completed_at
  )
  on conflict (user_id, attempt_id, task_type) do update
    set assessment_id = coalesce(public.user_question_completion_events.assessment_id, excluded.assessment_id)
  returning (xmax = 0) into v_inserted;

  if v_inserted then
    insert into public.user_question_completions (
      user_id, canonical_question_id, first_completed_at, last_completed_at,
      completion_count, latest_attempt_id, latest_assessment_id, source_kind
    ) values (
      p_user_id, p_canonical_question_id, v_completed_at, v_completed_at,
      1, p_attempt_id, p_assessment_id, coalesce(p_source_kind, 'ai_generated')
    )
    on conflict (user_id, canonical_question_id) do update
      set
        first_completed_at = least(public.user_question_completions.first_completed_at, excluded.first_completed_at),
        last_completed_at = greatest(public.user_question_completions.last_completed_at, excluded.last_completed_at),
        completion_count = public.user_question_completions.completion_count + 1,
        latest_attempt_id = case when (excluded.last_completed_at,excluded.latest_attempt_id)
          >= (public.user_question_completions.last_completed_at,public.user_question_completions.latest_attempt_id)
          then excluded.latest_attempt_id else public.user_question_completions.latest_attempt_id end,
        latest_assessment_id = case when (excluded.last_completed_at,excluded.latest_attempt_id)
          >= (public.user_question_completions.last_completed_at,public.user_question_completions.latest_attempt_id)
          then excluded.latest_assessment_id else public.user_question_completions.latest_assessment_id end
    returning public.user_question_completions.completion_count into v_count;
  else
    select uqc.completion_count into v_count
    from public.user_question_completions uqc
    where uqc.user_id = p_user_id and uqc.canonical_question_id = p_canonical_question_id;
    v_count := coalesce(v_count, 1);
  end if;

  return query select v_count, v_inserted;
end;
$$;

create function private.completed_question_ids(p_user_id uuid)
returns table (id text) language sql stable security invoker set search_path = '' as $$
  with recursive seeds(id) as (
    select c.canonical_question_id from public.user_question_completions c where c.user_id=p_user_id
    union select h.canonical_question_id from public.historical_question_identity_links h where h.user_id=p_user_id
    union select a.canonical_question_id from public.ai_writing_question_usage u
      join public.question_identity_aliases a on a.source_kind='ai_generated' and a.source_question_id=u.question_id
      where u.user_id=p_user_id and u.completed_at is not null
  ), equivalents(id) as (
    select s.id from seeds s
    union
    select case when e.id=d.canonical_question_id then d.candidate_canonical_question_id else d.canonical_question_id end
    from equivalents e join public.question_duplicate_candidates d
      on e.id in (d.canonical_question_id,d.candidate_canonical_question_id)
    where d.review_status='confirmed_equivalent'
  )
  select e.id from equivalents e
$$;

create or replace function public.load_automatic_question_exclusions(p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with ids as materialized (select id from private.completed_question_ids(p_user_id)),
  reserved as materialized (
    select r.canonical_question_id as id from public.shared_question_reservations r
    where r.user_id=p_user_id and r.expires_at>statement_timestamp()
  ), source_ids(id) as (
    select a.source_question_id from public.question_identity_aliases a join ids e on e.id=a.canonical_question_id
    union select u.question_id from public.ai_writing_question_usage u where u.user_id=p_user_id and u.completed_at is not null
  )
  select jsonb_build_object(
    'canonicalIds',coalesce((select jsonb_agg(id) from (
      select id from ids union select 'Q-T1-'||f.fingerprint from public.question_identity_v2 f join ids e on e.id=f.canonical_question_id
    ) all_ids),'[]'::jsonb),
    'sourceQuestionIds',coalesce((select jsonb_agg(id) from source_ids),'[]'::jsonb),
    'task2Prompts',coalesce((select jsonb_agg(q.prompt_text) from public.canonical_questions q
      join ids e on e.id=q.canonical_question_id where q.task_type='task2'),'[]'::jsonb),
    'legacyTask1',coalesce((select jsonb_agg(q.question_payload||jsonb_build_object('taskType','task1','questionType',q.question_type,'promptText',q.prompt_text))
      from public.canonical_questions q join ids e on e.id=q.canonical_question_id where q.task_type='task1'
      and not exists(select 1 from public.question_identity_v2 f where f.canonical_question_id=q.canonical_question_id)),'[]'::jsonb),
    'reservedCanonicalIds',coalesce((select jsonb_agg(id) from (
      select id from reserved union select 'Q-T1-'||f.fingerprint from public.question_identity_v2 f join reserved r on r.id=f.canonical_question_id
    ) all_reserved),'[]'::jsonb))
$$;

create function private.question_was_completed(p_user_id uuid,p_question jsonb,p_prompt text,p_type text,p_id text)
returns boolean language sql stable security invoker set search_path = '' as $$
  with completed as materialized (select id from private.completed_question_ids(p_user_id))
  select exists (
    select 1 from completed c join public.canonical_questions q on q.canonical_question_id=c.id
    where c.id=p_id or (
      q.task_type=p_question->>'taskType' and case q.task_type when 'task2' then
        private.task2_question_prompt(q.prompt_text)=private.task2_question_prompt(p_prompt)
      else private.task1_question_identity(q.question_payload,q.prompt_text,q.question_type)
        =private.task1_question_identity(p_question,p_prompt,p_type) end)
  ) or exists (
    select 1 from public.ai_writing_question_usage u where u.user_id=p_user_id and u.completed_at is not null
      and u.question_id=p_question->>'id'
  )
$$;

create or replace function public.is_automatic_question_available(p_user_id uuid,p_canonical_question_id text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.canonical_questions q where q.canonical_question_id=p_canonical_question_id
    and not private.question_was_completed(p_user_id,q.question_payload||jsonb_build_object('taskType',q.task_type),q.prompt_text,q.question_type,q.canonical_question_id)
    and not exists(select 1 from public.pending_question_completions p where p.user_id=p_user_id)
    and not exists(select 1 from public.shared_question_reservations r where r.user_id=p_user_id
      and r.canonical_question_id=q.canonical_question_id and r.expires_at>statement_timestamp())
    and not exists (
      select 1 from public.study_plan_tasks t
      left join public.question_identity_aliases a on a.canonical_question_id=q.canonical_question_id
        and a.source_question_id=any(string_to_array(t.question_id::text,'+'))
      where t.user_id=p_user_id and t.status in ('pending','in_progress')
      and (t.training_reason->'keys' ? q.canonical_question_id or a.canonical_question_id is not null
        or exists(select 1 from public.question_identity_v2 f where f.canonical_question_id=q.canonical_question_id
          and t.training_reason->'keys' ? ('Q-T1-'||f.fingerprint))))
  )
$$;

create or replace function public.reserve_shared_pool_question(p_user_id uuid, p_canonical_question_id text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || p_user_id::text, 0));
  if not exists (select 1 from public.canonical_questions q where q.canonical_question_id=p_canonical_question_id
    and (q.source_kind='ai_generated' or q.source_table='built_in_questions') and q.is_shareable and q.is_valid and q.status='active')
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

-- The same per-user lock serializes submission, fresh draws and protected planning.
create table public.writing_submission_attempts (
  attempt_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_type text not null check(task_type in ('task1','task2')),
  submission_key text not null check(submission_key ~ '^[0-9a-f]{64}$'),
  draft_id text,
  canonical_question_id text not null references public.canonical_questions(canonical_question_id) on delete restrict,
  source_question_id text,
  prompt text not null,
  original_essay text not null,
  submitted_at timestamptz not null default clock_timestamp(),
  assessment_id uuid unique references public.writing_assessments(id) on delete set null,
  lease_id uuid,
  lease_until timestamptz,
  unique(user_id,task_type,submission_key),
  check((lease_id is null)=(lease_until is null)),
  check(char_length(btrim(original_essay)) between 50 and 12000)
);
create index writing_submission_attempts_draft on public.writing_submission_attempts(user_id,draft_id,task_type)
  where draft_id is not null;
alter table public.writing_submission_attempts enable row level security;
revoke all on public.writing_submission_attempts from public, anon, authenticated;
grant select,insert,update,delete on public.writing_submission_attempts to service_role;

create function public.claim_writing_submission(p_user_id uuid,p_lease_id uuid,p_tasks jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  task jsonb;
  current_attempt public.writing_submission_attempts%rowtype;
  report jsonb;
  results jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_tasks)<>'array' or jsonb_array_length(p_tasks) not between 1 and 2 or
    (select count(distinct t->>'type') from jsonb_array_elements(p_tasks) t)<>jsonb_array_length(p_tasks) then
    raise exception 'Invalid submission tasks' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||p_user_id::text,0));
  for task in select value from jsonb_array_elements(p_tasks) loop
    if not exists(select 1 from public.canonical_questions q where q.canonical_question_id=task->>'canonicalId'
      and q.task_type=task->>'type') then
      raise exception 'Unknown submission question' using errcode='23514';
    end if;
    insert into public.writing_submission_attempts(user_id,task_type,submission_key,draft_id,
      canonical_question_id,source_question_id,prompt,original_essay)
      values(p_user_id,task->>'type',task->>'key',task->>'draftId',task->>'canonicalId',
        task->>'sourceQuestionId',task->>'prompt',task->>'essay')
      on conflict(user_id,task_type,submission_key) do nothing;
    select a.* into strict current_attempt from public.writing_submission_attempts a where a.user_id=p_user_id
      and a.task_type=task->>'type' and a.submission_key=task->>'key' for update;
    if current_attempt.canonical_question_id<>task->>'canonicalId' or current_attempt.original_essay<>task->>'essay'
       or current_attempt.prompt<>task->>'prompt' then
      raise exception 'Submission source changed' using errcode='23514';
    end if;
    perform public.record_user_question_completion(p_user_id,current_attempt.canonical_question_id,current_attempt.attempt_id,
      current_attempt.task_type,current_attempt.assessment_id,task->>'sourceKind',current_attempt.submitted_at);
    report := null;
    if current_attempt.assessment_id is not null then
      select a.evaluation into report from public.writing_assessments a
        where a.id=current_attempt.assessment_id and a.user_id=p_user_id and a.task_type=current_attempt.task_type;
    elsif current_attempt.lease_until is null or current_attempt.lease_until<=clock_timestamp() then
      update public.writing_submission_attempts
        set lease_id=p_lease_id,lease_until=clock_timestamp()+interval '6 minutes'
        where attempt_id=current_attempt.attempt_id returning * into current_attempt;
    end if;
    results := results||jsonb_build_array(jsonb_build_object(
      'attemptId',current_attempt.attempt_id,'assessmentId',current_attempt.assessment_id,
      'status',case when report is not null then 'graded' when current_attempt.lease_id=p_lease_id then 'claimed' else 'busy' end,
      'evaluation',report));
  end loop;
  return results;
end;
$$;

create function public.finish_writing_submission(
  p_user_id uuid,p_attempt_id uuid,p_lease_id uuid,p_evaluation jsonb,p_question_type text,p_observations jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare a public.writing_submission_attempts%rowtype; receipt uuid;
begin
  select w.* into a from public.writing_submission_attempts w where w.user_id=p_user_id
    and w.attempt_id=p_attempt_id and w.lease_id=p_lease_id and w.assessment_id is null for update;
  if not found then return null; end if;
  if p_evaluation is not null then
    insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type,skill_observations)
      values(p_user_id,a.task_type,encode(sha256(convert_to(a.original_essay,'UTF8')),'hex'),
        encode(sha256(convert_to(a.prompt,'UTF8')),'hex'),p_evaluation,p_question_type,p_observations)
      returning id into receipt;
    update public.user_question_completion_events set assessment_id=receipt
      where user_id=p_user_id and attempt_id=p_attempt_id and task_type=a.task_type;
    update public.user_question_completions set latest_assessment_id=receipt
      where user_id=p_user_id and canonical_question_id=a.canonical_question_id and latest_attempt_id=p_attempt_id;
  end if;
  update public.writing_submission_attempts set lease_id=null,lease_until=null,assessment_id=receipt
    where attempt_id=p_attempt_id;
  return receipt;
end;
$$;

-- The old trigger accepted any alias with the same untyped source ID and hid
-- synchronization errors. Existing history and the transactional outbox stay.
drop trigger if exists writing_records_sync_question_completion on public.writing_records;
revoke all on function private.sync_writing_record_question_completion() from public,anon,authenticated;

-- Learning-data erasure removes stored submitted text. Permanent exclusions hold
-- only until a user deliberately erases all learning data or their account.
do $$
begin
  if to_regprocedure('public.delete_user_learning_data(uuid,text[])') is not null then
    alter function public.delete_user_learning_data(uuid,text[]) rename to delete_user_learning_data_before_submission;
    alter function public.delete_user_learning_data_before_submission(uuid,text[]) set schema private;
    execute $body$
      create function public.delete_user_learning_data(p_user_id uuid,p_removed_paths text[])
      returns void language plpgsql security invoker set search_path = '' as $fn$
      begin
        perform private.adaptive_learning_lock(p_user_id);
        perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||p_user_id::text,0));
        perform private.delete_user_learning_data_before_submission(p_user_id,p_removed_paths);
        delete from public.writing_submission_attempts where user_id=p_user_id;
        delete from public.historical_question_identity_links where user_id=p_user_id;
        delete from public.user_question_completion_events where user_id=p_user_id;
        delete from public.user_question_completions where user_id=p_user_id;
        delete from public.shared_question_reservations where user_id=p_user_id;
        delete from public.ai_writing_question_usage where user_id=p_user_id;
        delete from public.question_completion_backfill_unmatched where user_id=p_user_id;
      end;
      $fn$
    $body$;
    revoke all on function public.delete_user_learning_data(uuid,text[]) from public,anon,authenticated;
    grant execute on function public.delete_user_learning_data(uuid,text[]) to service_role;
  end if;
end;
$$;

revoke all on function private.task1_question_identity(jsonb,text,text),private.task2_question_prompt(text),
  private.completed_question_ids(uuid),private.question_was_completed(uuid,jsonb,text,text,text),
  public.register_task2_question_identity(text,jsonb,text,text,text,text,jsonb,boolean,text,text,text,uuid),
  public.register_task1_question_identity(text,text,text,text,text,jsonb,text,jsonb,boolean,text,text,text,uuid),
  public.claim_writing_submission(uuid,uuid,jsonb),public.finish_writing_submission(uuid,uuid,uuid,jsonb,text,jsonb)
  from public,anon,authenticated;
grant execute on function private.task1_question_identity(jsonb,text,text),private.task2_question_prompt(text),
  private.completed_question_ids(uuid),private.question_was_completed(uuid,jsonb,text,text,text),
  public.register_task2_question_identity(text,jsonb,text,text,text,text,jsonb,boolean,text,text,text,uuid),
  public.register_task1_question_identity(text,text,text,text,text,jsonb,text,jsonb,boolean,text,text,text,uuid),
  public.claim_writing_submission(uuid,uuid,jsonb),public.finish_writing_submission(uuid,uuid,uuid,jsonb,text,jsonb)
  to service_role;

revoke execute on function public.complete_study_plan_task(uuid,text), public.complete_study_plan_task(uuid,uuid),
  public.complete_writing_draft(text,text), public.create_writing_draft(text,text,text,jsonb), public.delete_writing_draft(text),
  public.generate_study_plan_slot(date,date,jsonb,jsonb,jsonb,text,jsonb), public.get_writing_draft_delete_quota(),
  public.rebalance_study_plan_tasks(uuid[],jsonb), public.update_writing_draft(text,text,jsonb) from public,anon;

create function private.automatic_assignments_blocked(p_user_id uuid,p_ids text,p_assignments jsonb)
returns boolean language sql stable security invoker set search_path = '' as $$
  select (
    (nullif(p_ids,'') is not null or coalesce(p_assignments,'{}')<>'{}'::jsonb)
    and exists(select 1 from public.pending_question_completions p where p.user_id=p_user_id)
  ) or exists (
    select 1 from jsonb_each(coalesce(p_assignments,'{}')) a
    cross join lateral (select a.value->'question' as q) content
    where jsonb_typeof(content.q)='object' and private.question_was_completed(p_user_id,content.q,
      concat_ws(' ',q->>'promptLead',q->>'promptDetail'),q->>'questionType',null)
  ) or exists (
    select 1 from private.completed_question_ids(p_user_id) c join public.question_identity_aliases a on a.canonical_question_id=c.id
    where a.source_question_id=any(string_to_array(p_ids,'+'))
      and not exists(select 1 from jsonb_each(coalesce(p_assignments,'{}')) k
        where k.value#>>'{question,id}'=a.source_question_id)
  ) or exists (
    select 1 from public.ai_writing_question_usage u where u.user_id=p_user_id and u.completed_at is not null
      and u.question_id=any(string_to_array(p_ids,'+'))
  )
$$;

create function private.reject_completed_plan_question() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status='pending' and (new.question_id is not null or new.assigned_questions<>'{}'::jsonb) then
    perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||new.user_id::text,0));
    if private.automatic_assignments_blocked(new.user_id,new.question_id::text,new.assigned_questions) then
      raise exception 'Previously submitted question cannot be assigned' using errcode='23514';
    end if;
  end if;
  return new;
end
$$;
create trigger reject_completed_plan_question before insert on public.study_plan_tasks
  for each row execute function private.reject_completed_plan_question();

create function public.start_legacy_writing_task(p_user_id uuid,p_task_id uuid,p_ids text,p_assignments jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare task public.study_plan_tasks%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||p_user_id::text,0));
  select t.* into task from public.study_plan_tasks t where t.user_id=p_user_id and t.id=p_task_id
    and t.adaptive_version is null for update;
  if not found or task.status not in ('pending','in_progress') then return false; end if;
  if task.status='in_progress' then
    return task.question_id is not distinct from p_ids;
  end if;
  if private.automatic_assignments_blocked(p_user_id,p_ids,p_assignments) then return false; end if;
  update public.study_plan_tasks set status='in_progress',started_at=clock_timestamp(),
    question_id=p_ids,assigned_questions=coalesce(p_assignments,assigned_questions)
    where id=task.id and user_id=p_user_id;
  return true;
end
$$;

create or replace function public.adaptive_learning_task(p_user uuid,p_id uuid,p_action text) returns jsonb
language plpgsql set search_path = '' as $$
declare t public.study_plan_tasks; v_drill jsonb; v_attempt jsonb; ref jsonb; library jsonb;
begin
  -- The skill lock precedes the plan lock in both the completion and start paths.
  if p_action='drill' then perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':writing-skills',0)); end if;
  perform private.adaptive_learning_lock(p_user);
  if p_action='writing' then
    perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||p_user::text,0));
  end if;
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
      if private.automatic_assignments_blocked(p_user,t.question_id::text,t.assigned_questions) then
        return jsonb_build_object('status','unavailable');
      end if;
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


revoke all on function private.automatic_assignments_blocked(uuid,text,jsonb),private.reject_completed_plan_question(),
  public.start_legacy_writing_task(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.automatic_assignments_blocked(uuid,text,jsonb),public.start_legacy_writing_task(uuid,uuid,text,jsonb)
  to service_role;

-- Preserve the UUID route and its owning-user checks. Retire the ambiguous text overload.
alter function public.complete_study_plan_task(uuid,text) rename to complete_study_plan_task_legacy;
revoke all on function public.complete_study_plan_task_legacy(uuid,text),private.complete_study_plan_task(uuid,text)
  from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.complete_study_plan_task(
  p_task_id uuid,
  p_writing_record_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_task public.study_plan_tasks%ROWTYPE;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_ACCESS_DENIED';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.writing_records r WHERE r.id=p_writing_record_id AND r.user_id=v_user_id
    AND r.processing_status IN ('complete','partial')) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_ACCESS_DENIED';
  END IF;

  -- Lock the row to prevent concurrent completion
  SELECT * INTO v_task
  FROM public.study_plan_tasks
  WHERE id = p_task_id
  FOR UPDATE;

  -- Task not found
  IF v_task IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_TASK_NOT_FOUND';
  END IF;

  -- Access denied: task belongs to another user
  IF v_task.user_id != v_user_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_ACCESS_DENIED';
  END IF;

  -- Idempotent: already completed with same writing_record_id
  IF v_task.status = 'completed' AND v_task.writing_record_id = p_writing_record_id THEN
    RETURN pg_catalog.jsonb_build_object(
      'taskId', v_task.id,
      'status', 'completed',
      'completedAt', v_task.completed_at,
      'idempotent', true
    );
  END IF;

  -- Conflict: already completed with different writing_record_id
  IF v_task.status = 'completed' AND v_task.writing_record_id IS NOT NULL
     AND v_task.writing_record_id != p_writing_record_id THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_TASK_ALREADY_LINKED';
  END IF;

  -- Invalid state transition
  IF v_task.status NOT IN ('pending', 'in_progress') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STUDY_PLAN_TASK_INVALID_STATE';
  END IF;

  -- Perform the completion
  UPDATE public.study_plan_tasks
  SET status = 'completed',
      writing_record_id = p_writing_record_id,
      completed_at = now(),
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_task;

  RETURN pg_catalog.jsonb_build_object(
    'taskId', v_task.id,
    'status', 'completed',
    'completedAt', v_task.completed_at,
    'idempotent', false
  );
END;
$$;


create function public.generate_study_plan_slot_for_user(
  p_user uuid,p_period_start date,p_period_end date,p_diagnosis jsonb,p_preferences jsonb,
  p_goals jsonb,p_ai_model text,p_tasks jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub',p_user::text,true);
  return private.generate_study_plan_slot(p_period_start,p_period_end,p_diagnosis,p_preferences,p_goals,p_ai_model,p_tasks);
end
$$;
revoke all on function public.generate_study_plan_slot_for_user(uuid,date,date,jsonb,jsonb,jsonb,text,jsonb),
  public.generate_study_plan_slot(date,date,jsonb,jsonb,jsonb,text,jsonb),
  private.generate_study_plan_slot(date,date,jsonb,jsonb,jsonb,text,jsonb),
  public.rebalance_study_plan_tasks(uuid[],jsonb),private.rebalance_study_plan_tasks(uuid[],jsonb)
  from public,anon,authenticated;
grant execute on function public.generate_study_plan_slot_for_user(uuid,date,date,jsonb,jsonb,jsonb,text,jsonb) to service_role;

commit;
