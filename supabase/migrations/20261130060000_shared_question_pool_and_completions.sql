-- Shared Question Pool, Canonical Question Identity, Cross-Source Aliases,
-- User Question Completions, Idempotent Attempt Events, Safe Historical Backfill,
-- and Beijing-Time Skill Mastery Support.
-- Strictly backward-compatible additive migration; preserves all historical data and tables.

create table if not exists public.canonical_questions (
  canonical_question_id text primary key check (canonical_question_id ~ '^Q-T[12]-[0-9a-f]{64}$'),
  short_code text not null unique check (short_code ~ '^T[12]-[0-9A-F]{8,16}$'),
  fingerprint text not null unique check (fingerprint ~ '^[0-9a-f]{64}$'),
  canonicalization_version text not null default 'canonical-v1',
  task_type text not null check (task_type in ('task1', 'task2')),
  question_type text not null,
  subtype text,
  topic text,
  difficulty numeric(4,3) check (difficulty is null or (difficulty >= 0 and difficulty <= 1)),
  source_kind text not null check (source_kind in ('real_exam', 'ai_generated', 'authorized_public', 'private_upload')),
  is_shareable boolean not null default false,
  is_valid boolean not null default true,
  status text not null default 'active' check (status in ('active', 'quarantined', 'archived')),
  source_table text,
  source_record_id text,
  model_id text,
  model_version text,
  prompt_text text not null,
  question_payload jsonb not null check (jsonb_typeof(question_payload) = 'object'),
  feature_vector jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Private user uploads must never be marked shareable.
  constraint canonical_questions_private_never_shareable check (source_kind <> 'private_upload' or is_shareable = false)
);

create index if not exists canonical_questions_pool_idx
  on public.canonical_questions (task_type, source_kind, is_shareable, is_valid, status, question_type, subtype, topic, canonical_question_id);

create index if not exists canonical_questions_source_idx
  on public.canonical_questions (source_table, source_record_id)
  where source_record_id is not null;

create table if not exists public.question_identity_aliases (
  source_kind text not null check (source_kind in ('real_exam', 'ai_generated', 'authorized_public', 'private_upload', 'built_in', 'legacy')),
  source_question_id text not null check (length(btrim(source_question_id)) > 0),
  canonical_question_id text not null references public.canonical_questions (canonical_question_id) on delete cascade,
  equivalence_type text not null default 'exact' check (equivalence_type in ('exact', 'confirmed_equivalent')),
  confirmed_by uuid references auth.users (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  primary key (source_kind, source_question_id)
);

create index if not exists question_identity_aliases_canonical_idx
  on public.question_identity_aliases (canonical_question_id);

create index if not exists question_identity_aliases_source_id_idx
  on public.question_identity_aliases (source_question_id);

create table if not exists public.question_duplicate_candidates (
  id uuid primary key default gen_random_uuid(),
  canonical_question_id text not null references public.canonical_questions (canonical_question_id) on delete cascade,
  candidate_canonical_question_id text not null references public.canonical_questions (canonical_question_id) on delete cascade,
  similarity_score numeric(5,4) not null check (similarity_score >= 0 and similarity_score <= 1),
  shared_tokens integer not null default 0 check (shared_tokens >= 0),
  review_status text not null default 'pending' check (review_status in ('pending', 'confirmed_equivalent', 'rejected_distinct')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint question_duplicate_candidates_order check (canonical_question_id < candidate_canonical_question_id),
  unique (canonical_question_id, candidate_canonical_question_id)
);

create table if not exists public.user_question_completions (
  user_id uuid not null references auth.users (id) on delete cascade,
  canonical_question_id text not null references public.canonical_questions (canonical_question_id) on delete cascade,
  first_completed_at timestamptz not null default now(),
  last_completed_at timestamptz not null default now(),
  completion_count integer not null default 1 check (completion_count >= 1),
  latest_attempt_id uuid,
  latest_assessment_id uuid,
  source_kind text not null default 'ai_generated',
  primary key (user_id, canonical_question_id)
);

create index if not exists user_question_completions_user_idx
  on public.user_question_completions (user_id, last_completed_at desc);

create table if not exists public.user_question_completion_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  attempt_id uuid not null,
  task_type text not null check (task_type in ('task1', 'task2')),
  canonical_question_id text not null references public.canonical_questions (canonical_question_id) on delete cascade,
  assessment_id uuid,
  source_kind text not null default 'ai_generated',
  completed_at timestamptz not null default now(),
  primary key (user_id, attempt_id, task_type)
);

create index if not exists user_question_completion_events_canonical_idx
  on public.user_question_completion_events (canonical_question_id, completed_at desc);

create table if not exists public.question_completion_backfill_unmatched (
  id uuid primary key default gen_random_uuid(),
  writing_record_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  task_type text not null check (task_type in ('task1', 'task2')),
  source_question_id text,
  reason text not null,
  recorded_at timestamptz not null default now(),
  unique (writing_record_id, task_type)
);

create table if not exists public.shared_question_pool_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  event_type text not null check (event_type in ('hit', 'generated', 'invalid_rejected', 'duplicate_rejected', 'exhausted_failed')),
  task_type text not null check (task_type in ('task1', 'task2')),
  canonical_question_id text references public.canonical_questions (canonical_question_id) on delete set null,
  selection jsonb not null default '{}'::jsonb,
  reused boolean not null default false,
  ai_call_count integer not null default 0 check (ai_call_count >= 0),
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists shared_question_pool_events_created_idx
  on public.shared_question_pool_events (created_at desc, event_type);

-- Strict Row Level Security: only service_role may read/write directly.
alter table public.canonical_questions enable row level security;
alter table public.question_identity_aliases enable row level security;
alter table public.question_duplicate_candidates enable row level security;
alter table public.user_question_completions enable row level security;
alter table public.user_question_completion_events enable row level security;
alter table public.question_completion_backfill_unmatched enable row level security;
alter table public.shared_question_pool_events enable row level security;

revoke all on
  public.canonical_questions,
  public.question_identity_aliases,
  public.question_duplicate_candidates,
  public.user_question_completions,
  public.user_question_completion_events,
  public.question_completion_backfill_unmatched,
  public.shared_question_pool_events
from public, anon, authenticated;

grant select, insert, update, delete on
  public.canonical_questions,
  public.question_identity_aliases,
  public.question_duplicate_candidates,
  public.user_question_completions,
  public.user_question_completion_events,
  public.question_completion_backfill_unmatched,
  public.shared_question_pool_events
to service_role;

-- Register or reuse a canonical question atomically under concurrent inserts.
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
    v_effective_code := left(p_short_code, 11) || lpad(to_hex(v_suffix), 2, '0');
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

-- Draw an eligible shared question from E(u, r):
-- valid(q) AND shareable(q) AND status='active' AND matches(q, r)
-- AND q NOT IN Completed(u) (including confirmed aliases)
-- AND q NOT IN ActiveAssignments(u).
create or replace function public.draw_shared_pool_question(
  p_user_id uuid,
  p_task_type text,
  p_question_type text default null,
  p_subtype text default null,
  p_topic text default null,
  p_source_kind text default 'ai_generated',
  p_start_id text default null,
  p_exclude_canonical_ids text[] default '{}'::text[]
)
returns table (
  canonical_question_id text,
  short_code text,
  source_kind text,
  question_payload jsonb
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_start text := coalesce(p_start_id, 'Q-' || upper(p_task_type) || '-0');
  v_picked record;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared-pool-draw:' || p_user_id::text, 0));

  for v_attempt in 1..2 loop
    select cq.canonical_question_id, cq.short_code, cq.source_kind, cq.question_payload
      into v_picked
    from public.canonical_questions cq
    where cq.task_type = p_task_type
      and cq.source_kind = p_source_kind
      and cq.is_shareable = true
      and cq.is_valid = true
      and cq.status = 'active'
      and (p_question_type is null or cq.question_type = p_question_type)
      and (p_subtype is null or cq.subtype = p_subtype)
      and (p_topic is null or cq.topic = p_topic)
      and not (cq.canonical_question_id = any(coalesce(p_exclude_canonical_ids, '{}'::text[])))
      and (case when v_attempt = 1 then cq.canonical_question_id >= v_start else cq.canonical_question_id < v_start end)
      and not exists (
        select 1
        from public.user_question_completions uqc
        where uqc.user_id = p_user_id
          and uqc.canonical_question_id = cq.canonical_question_id
      )
      and not exists (
        select 1
        from public.question_identity_aliases qia_target
        join public.question_identity_aliases qia_equiv
          on qia_equiv.source_question_id = qia_target.source_question_id
        join public.user_question_completions uqc2
          on uqc2.user_id = p_user_id
          and uqc2.canonical_question_id = qia_equiv.canonical_question_id
        where qia_target.canonical_question_id = cq.canonical_question_id
      )
    order by cq.canonical_question_id
    limit 1;

    if found then
      return query select v_picked.canonical_question_id, v_picked.short_code, v_picked.source_kind, v_picked.question_payload;
      return;
    end if;
  end loop;
end;
$$;

-- Record user completion idempotently by (user_id, attempt_id, task_type).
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
  v_completed_at timestamptz := coalesce(p_completed_at, now());
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('uqc:' || p_user_id::text || ':' || p_canonical_question_id, 0));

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
        latest_attempt_id = excluded.latest_attempt_id,
        latest_assessment_id = coalesce(excluded.latest_assessment_id, public.user_question_completions.latest_assessment_id)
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

-- Admin pool telemetry & traceability snapshot.
create or replace function public.shared_question_pool_admin_snapshot(p_days integer default 30)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  v_hits bigint;
  v_generated bigint;
  v_invalid bigint;
  v_duplicate bigint;
  v_exhausted bigint;
  v_pool_size bigint;
  v_completions bigint;
  v_unmatched bigint;
  v_pending_dupes bigint;
begin
  select
    count(*) filter (where event_type = 'hit'),
    count(*) filter (where event_type = 'generated'),
    count(*) filter (where event_type = 'invalid_rejected'),
    count(*) filter (where event_type = 'duplicate_rejected'),
    count(*) filter (where event_type = 'exhausted_failed')
  into v_hits, v_generated, v_invalid, v_duplicate, v_exhausted
  from public.shared_question_pool_events
  where created_at >= v_since;

  select count(*) into v_pool_size
  from public.canonical_questions
  where is_shareable = true and is_valid = true and status = 'active';

  select count(*) into v_completions from public.user_question_completions;
  select count(*) into v_unmatched from public.question_completion_backfill_unmatched;
  select count(*) into v_pending_dupes from public.question_duplicate_candidates where review_status = 'pending';

  return jsonb_build_object(
    'windowDays', greatest(1, least(coalesce(p_days, 30), 365)),
    'poolActiveShareable', v_pool_size,
    'hits', v_hits,
    'generated', v_generated,
    'hitRate', case when (v_hits + v_generated) > 0 then round(v_hits::numeric / (v_hits + v_generated), 4) else 0 end,
    'invalidRejected', v_invalid,
    'duplicateRejected', v_duplicate,
    'exhaustedFailed', v_exhausted,
    'totalUserCompletions', v_completions,
    'unmatchedBackfillRecords', v_unmatched,
    'pendingDuplicateCandidates', v_pending_dupes
  );
end;
$$;

revoke all on function public.register_canonical_question(text, text, text, text, text, text, text, text, numeric, text, boolean, boolean, text, text, text, text, text, jsonb, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.draw_shared_pool_question(uuid, text, text, text, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.record_user_question_completion(uuid, text, uuid, text, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.shared_question_pool_admin_snapshot(integer) from public, anon, authenticated;

grant execute on function public.register_canonical_question(text, text, text, text, text, text, text, text, numeric, text, boolean, boolean, text, text, text, text, text, jsonb, jsonb, uuid) to service_role;
grant execute on function public.draw_shared_pool_question(uuid, text, text, text, text, text, text, text[]) to service_role;
grant execute on function public.record_user_question_completion(uuid, text, uuid, text, uuid, text, timestamptz) to service_role;
grant execute on function public.shared_question_pool_admin_snapshot(integer) to service_role;

-- Update skill mastery replay to count distinct independent mastery dates in Beijing Time (Asia/Shanghai),
-- matching the product-wide natural-day rule while preserving real UTC elapsed intervals for forgetting decay.
create or replace function private.replay_writing_skill(p_user uuid, p_skill text) returns void
language plpgsql set search_path = '' as $$
declare
  ev record;
  v_p float8;
  v_neff float8 := 0;
  v_last timestamptz;
  v_last_lapse timestamptz;
  v_guess float8;
  v_slip float8;
  v_learn float8;
  v_half float8;
  v_version integer;
  v_questions integer;
  v_days integer;
  v_span numeric;
  v_transfer boolean;
  v_coverage jsonb;
begin
  for ev in select e.*, params.p0, params.guess as default_guess, params.slip, params.learn, params.half_life_days
    from public.active_skill_evidence e join public.skill_parameter_versions params on params.version = e.parameter_version
    where e.user_id = p_user and e.skill_id = p_skill order by e.performed_at, e.id
  loop
    v_guess := coalesce(ev.guess, ev.default_guess);
    v_slip := ev.slip;
    v_learn := ev.learn;
    v_half := ev.half_life_days;
    v_version := ev.parameter_version;
    v_p := private.writing_bkt_step(
      coalesce(v_p * exp(-ln(2.0)::float8 * greatest(0, extract(epoch from ev.performed_at - v_last)::float8) / 86400 / v_half), ev.p0),
      ev.observed, ev.reliability, v_guess, v_slip, v_learn, ev.feedback
    );
    v_neff := v_neff + ev.reliability;
    v_last := ev.performed_at;
    if ev.independent and ev.observed = 0 then v_last_lapse := ev.performed_at; end if;
  end loop;

  if v_last is null then
    delete from public.user_skill_states where user_id = p_user and skill_id = p_skill;
    return;
  end if;

  select count(distinct question_key), count(distinct (performed_at at time zone 'Asia/Shanghai')::date),
    extract(epoch from max(performed_at) - min(performed_at)) / 86400, coalesce(bool_or(transfer), false)
  into v_questions, v_days, v_span, v_transfer
  from public.active_skill_evidence where user_id = p_user and skill_id = p_skill
    and independent and observed = 1 and (v_last_lapse is null or performed_at > v_last_lapse);

  select jsonb_build_object('questionTypes', count(distinct question_type),
    'independentDates', count(distinct (performed_at at time zone 'Asia/Shanghai')::date) filter (where independent),
    'transfer', count(*) filter (where independent and transfer), 'correctQuestions', v_questions)
  into v_coverage from public.active_skill_evidence where user_id = p_user and skill_id = p_skill;

  insert into public.user_skill_states(user_id, skill_id, p, g, s, l, h, n_eff, coverage,
    last_evidence_at, meets_mastery_requirements, parameter_version)
  values(p_user, p_skill, v_p, v_guess, v_slip, v_learn, v_half, v_neff, v_coverage, v_last,
    coalesce(v_questions >= 3 and v_days >= 2 and v_span >= 7 and v_transfer, false), v_version)
  on conflict(user_id, skill_id) do update set
    p=excluded.p, g=excluded.g, s=excluded.s, l=excluded.l, h=excluded.h, n_eff=excluded.n_eff,
    coverage=excluded.coverage, last_evidence_at=excluded.last_evidence_at,
    meets_mastery_requirements=excluded.meets_mastery_requirements, parameter_version=excluded.parameter_version;
end;
$$;

-- Safe DB-level backup sync when writing_records is written with a known question alias.
create or replace function private.sync_writing_record_question_completion() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_qid text;
  v_canonical text;
  v_source_kind text;
  v_task text;
begin
  if new.user_id is null or new.id is null then
    return new;
  end if;
  if new.processing_status not in ('complete', 'partial') then
    return new;
  end if;

  if new.task_type in ('task1', 'task2') and nullif(btrim(new.original_essay), '') is not null then
    v_qid := nullif(btrim(new.record_data->>'questionId'), '');
    if v_qid is not null then
      select qia.canonical_question_id, qia.source_kind
        into v_canonical, v_source_kind
      from public.question_identity_aliases qia
      where qia.source_question_id = v_qid
      limit 1;
      if v_canonical is not null then
        perform public.record_user_question_completion(
          new.user_id, v_canonical, new.id, new.task_type, null, coalesce(v_source_kind, 'ai_generated'), coalesce(new.submitted_at, now())
        );
      end if;
    end if;
  elsif new.task_type = 'mock' and jsonb_typeof(new.record_data->'components') = 'object' then
    foreach v_task in array array['task1', 'task2'] loop
      v_qid := nullif(btrim(new.record_data->'components'->v_task->>'questionId'), '');
      if v_qid is not null and nullif(btrim(new.record_data->'components'->v_task->>'essay'), '') is not null then
        select qia.canonical_question_id, qia.source_kind
          into v_canonical, v_source_kind
        from public.question_identity_aliases qia
        where qia.source_question_id = v_qid
        limit 1;
        if v_canonical is not null then
          perform public.record_user_question_completion(
            new.user_id, v_canonical, new.id, v_task, null, coalesce(v_source_kind, 'ai_generated'), coalesce(new.submitted_at, now())
          );
        end if;
      end if;
    end loop;
  end if;

  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists writing_records_sync_question_completion on public.writing_records;
create trigger writing_records_sync_question_completion
after insert or update of record_data, submitted_at, processing_status on public.writing_records
for each row execute function private.sync_writing_record_question_completion();
