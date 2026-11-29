alter table public.writing_records add column error_extraction_failed_at timestamptz;

alter table public.writing_error_patterns
  add column next_review_at timestamptz default now(),
  add column review_stage smallint not null default 0 check (review_stage between 0 and 5),
  add column correct_streak integer not null default 0,
  add column independent_review_count integer not null default 0,
  add column last_independent_review_at timestamptz,
  add column relapse_count integer not null default 0,
  add column mastered_at timestamptz,
  add column archived_from_status text;

alter table public.writing_error_patterns drop constraint writing_error_patterns_status_check;
alter table public.writing_error_patterns add constraint writing_error_patterns_status_check
  check (status in ('active', 'improving', 'consolidating', 'mastered', 'archived'));

-- The earlier similarity score is retained as history, but does not establish
-- evidence of spaced mastery under the new rules.
update public.writing_error_patterns
set status = 'consolidating', mastery_level = least(mastery_level, 0.75)
where status = 'mastered';

update public.writing_error_patterns set next_review_at = null where status = 'archived';

alter table public.writing_error_reviews
  add column assessment_method text not null default 'legacy'
    check (assessment_method in ('legacy', 'rules', 'ai', 'self', 'knowledge')),
  add column is_independent boolean not null default false;

create index writing_error_patterns_due_idx
  on public.writing_error_patterns(user_id, next_review_at) where status <> 'archived';

create function public.error_notebook_exercise(p_user_id uuid, p_pattern_id uuid, p_record_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with pattern as (
    select id, example_wrong, example_correct, description
    from public.writing_error_patterns where user_id = p_user_id and id = p_pattern_id
  ), examples as (
    select
      case when right(o.sentence_excerpt, 1) = '…' then
        case when left(btrim(p.example_wrong), 200) || '…' = o.sentence_excerpt and p.example_correct = o.correction
          then p.example_wrong end
        else o.sentence_excerpt end as original,
      o.correction as reference, o.explanation, o.writing_record_id, o.created_at, o.id, 1 as priority
    from pattern p
    join public.writing_error_occurrences o on o.error_pattern_id = p.id
    join public.writing_records r on r.id = o.writing_record_id and r.user_id = p_user_id
    where o.user_id = p_user_id and not o.is_redundant
      and (p_record_id is null or o.writing_record_id = p_record_id)
  ), candidates as (
    select * from examples
    union all
    select p.example_wrong, p.example_correct, p.description, source.writing_record_id, source.created_at, source.id, 0
    from pattern p
    left join lateral (
      select e.writing_record_id, e.created_at, e.id from examples e
      where e.original = p.example_wrong and e.reference = p.example_correct
      order by e.created_at desc, e.id limit 1
    ) source on true
    where p_record_id is null
  )
  select jsonb_build_object('original', btrim(original), 'reference', btrim(reference),
    'explanation', btrim(explanation), 'sourceRecordId', writing_record_id)
  from candidates
  where nullif(regexp_replace(original, '[[:space:]]', '', 'g'), '') is not null
    and nullif(regexp_replace(reference, '[[:space:]]', '', 'g'), '') is not null
    and nullif(regexp_replace(explanation, '[[:space:]]', '', 'g'), '') is not null
    and btrim(explanation) !~* '^(暂无(中文)?(解释|说明|描述|解析)|无|none|n/a)[。.!！]?$'
    and btrim(regexp_replace(explanation, '^建议改为[：:][[:space:]]*', '')) <> btrim(reference)
    and btrim(regexp_replace(original, '[[:space:]]+', ' ', 'g')) <>
        btrim(regexp_replace(reference, '[[:space:]]+', ' ', 'g'))
    and char_length(original) <= 2500 and char_length(reference) <= 2500 and char_length(explanation) <= 2500
  order by priority, created_at desc nulls last, id limit 1
$$;

create function public.list_error_notebook(
  p_user_id uuid, p_record_id uuid, p_category text, p_status text, p_sort text,
  p_due boolean, p_offset integer, p_limit integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select p.*
    from public.writing_error_patterns p
    where p.user_id = p_user_id
      and (p_category is null or p.category = p_category)
      and (p_status is null or p.status = p_status)
      and (p_record_id is null or exists (
        select 1 from public.writing_error_occurrences o
        where o.error_pattern_id = p.id and o.writing_record_id = p_record_id and o.user_id = p_user_id
      ))
      and (not p_due or (p.status <> 'archived' and p.next_review_at <= now()
        and public.error_notebook_exercise(p_user_id, p.id, p_record_id) is not null))
  ), paged as (
    select p.*, row_number() over (
      order by case when p_due then p.next_review_at end,
        case when p_sort = 'count' then p.occurrence_count end desc,
        case when p_sort = 'mastery' then p.mastery_level end,
        p.last_seen_at desc, p.id
    ) as position
    from matching p
    order by position offset p_offset limit p_limit
  ), collected as (
    select p.position, jsonb_build_object(
      'id', p.id, 'category', p.category, 'subcategory', p.subcategory, 'title', p.title,
      'occurrenceCount', p.occurrence_count, 'lastSeenAt', p.last_seen_at, 'status', p.status,
      'masteryLevel', p.mastery_level, 'nextReviewAt', p.next_review_at,
      'isDue', coalesce(p.next_review_at <= now(), false),
      'relapseCount', p.relapse_count, 'independentReviewCount', p.independent_review_count,
      'reviewCount', (select count(*) from public.writing_error_reviews r
        where r.error_pattern_id = p.id and r.user_id = p_user_id),
      'exercise', case when exercise.value is not null then exercise.value - 'reference' - 'explanation' end,
      'exampleWrong', coalesce(exercise.value ->> 'original', source.sentence_excerpt,
        case when p_record_id is null then p.example_wrong end),
      'sourceRecordId', case when exercise.value is not null then exercise.value ->> 'sourceRecordId'
        else source.writing_record_id::text end
    ) as info
    from paged p
    cross join lateral (select public.error_notebook_exercise(p_user_id, p.id, p_record_id) as value) exercise
    left join lateral (
      select o.sentence_excerpt, o.writing_record_id from public.writing_error_occurrences o
      join public.writing_records r on r.id = o.writing_record_id and r.user_id = p_user_id
      where o.error_pattern_id = p.id and o.user_id = p_user_id and not o.is_redundant
        and (p_record_id is null or o.writing_record_id = p_record_id)
      order by o.created_at desc, o.id limit 1
    ) source on true
  )
  select jsonb_build_object('total', (select count(*) from matching),
    'patterns', coalesce(jsonb_agg(info order by position), '[]'::jsonb))
  from collected
$$;

create function public.get_error_notebook_overview(p_user_id uuid, p_record_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with scope as materialized (
    select p.* from public.writing_error_patterns p where p.user_id = p_user_id
      and (p_record_id is null or exists (
        select 1 from public.writing_error_occurrences o
        where o.error_pattern_id = p.id and o.writing_record_id = p_record_id and o.user_id = p_user_id
      ))
  ), occurrences as materialized (
    select p.category, r.id as record_id, r.task_type, r.submitted_at
    from scope p join public.writing_error_occurrences o on o.error_pattern_id = p.id
    join public.writing_records r on r.id = o.writing_record_id and r.user_id = p_user_id
    where o.user_id = p_user_id and o.counts_toward_pattern
      and (p_record_id is null or r.id = p_record_id)
  ), weeks as (
    select generate_series(date_trunc('week', now() at time zone 'UTC') - interval '7 weeks',
      date_trunc('week', now() at time zone 'UTC'), interval '1 week') as week
  )
  select jsonb_build_object(
    'recordTitle', (select r.title from public.writing_records r where r.id = p_record_id and r.user_id = p_user_id),
    'total', count(*),
    'due', count(*) filter (where status <> 'archived' and next_review_at <= now()
      and public.error_notebook_exercise(p_user_id, id, p_record_id) is not null),
    'mastered', count(*) filter (where status = 'mastered'),
    'frequent', coalesce((
      select jsonb_agg(to_jsonb(top) order by top.essays desc, top.category)
      from (select category, count(distinct record_id) as essays from occurrences group by category
        order by essays desc, category limit 5) top
    ), '[]'::jsonb),
    'recurring', coalesce((
      select jsonb_agg(to_jsonb(top) order by top.relapses desc, top.essays desc, top.id)
      from (select id, category, occurrence_count as essays, relapse_count as relapses from scope
        where occurrence_count > 1 order by relapses desc, essays desc, id limit 4) top
    ), '[]'::jsonb),
    'recentlyMastered', coalesce((
      select jsonb_agg(to_jsonb(top) order by top."masteredAt" desc, top.id)
      from (select id, category, mastered_at as "masteredAt" from scope
        where status = 'mastered' and mastered_at is not null order by mastered_at desc, id limit 4) top
    ), '[]'::jsonb),
    'byTask', coalesce((
      select jsonb_object_agg(task_type, essays)
      from (select task_type, count(distinct record_id) as essays from occurrences
        where task_type in ('task1', 'task2', 'mock') group by task_type) tasks
    ), '{}'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object('week', w.week::date, 'essays', totals.essays) order by w.week)
      from weeks w left join (
        select date_trunc('week', submitted_at at time zone 'UTC') as week, count(distinct record_id) as essays
        from occurrences group by 1
      ) totals on totals.week = w.week
      where p_record_id is null
    ), '[]'::jsonb)
  ) from scope
$$;

create function public.save_error_notebook_review(
  p_user_id uuid, p_pattern_id uuid, p_attempt_id uuid, p_method text, p_result text, p_score numeric
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  p public.writing_error_patterns%rowtype;
  previous public.writing_error_reviews%rowtype;
  reviewed_at timestamptz := now();
  is_objective boolean := p_method in ('rules', 'ai');
  is_independent boolean := false;
  intervals integer[] := array[1, 1, 3, 7, 14, 30];
  updated_progress boolean := false;
begin
  if p_method is null or p_result is null or not (
    (is_objective and p_result in ('correct', 'partial', 'incorrect')) or
    (p_method = 'self' and p_result in ('correct', 'incorrect')) or
    (p_method = 'knowledge' and p_result = 'attempted')
  ) then raise sqlstate 'PT400' using message = 'INVALID_REVIEW'; end if;

  select * into p from public.writing_error_patterns
  where id = p_pattern_id and user_id = p_user_id for update;
  if not found then raise sqlstate 'PT404' using message = 'PATTERN_NOT_FOUND'; end if;

  select * into previous from public.writing_error_reviews where id = p_attempt_id;
  if found then
    if previous.user_id <> p_user_id or previous.error_pattern_id <> p_pattern_id
        or previous.assessment_method <> p_method or previous.result <> p_result then
      raise sqlstate 'PT409' using message = 'ATTEMPT_ALREADY_USED';
    end if;
    return jsonb_build_object('masteryLevel', p.mastery_level, 'status', p.status,
      'independentReviewCount', p.independent_review_count, 'nextReviewAt', p.next_review_at,
      'progressUpdated', false, 'alreadySaved', true);
  end if;
  if p.status = 'archived' then raise sqlstate 'PT409' using message = 'PATTERN_ARCHIVED'; end if;

  is_independent := is_objective and (p.last_independent_review_at is null or (
    reviewed_at >= coalesce(p.next_review_at, reviewed_at)
    and reviewed_at >= p.last_independent_review_at + interval '20 hours'
  ));
  if is_independent then
    p.independent_review_count := p.independent_review_count + 1;
    p.last_independent_review_at := reviewed_at;
  end if;

  if is_objective and p_result = 'correct' and is_independent then
    p.correct_streak := p.correct_streak + 1;
    p.review_stage := least(p.review_stage + 1, 5, greatest(p.correct_streak, 4));
    updated_progress := true;
  elsif is_objective and p_result <> 'correct' then
    p.correct_streak := 0;
    p.review_stage := least(greatest(p.review_stage - 2, 0), 2);
    updated_progress := true;
  end if;

  if updated_progress then
    p.mastery_level := p.review_stage * 0.20;
    p.next_review_at := reviewed_at + case when p_result = 'correct'
      then make_interval(days => intervals[p.review_stage + 1]) else interval '1 day' end;
    p.status := case
      when p.review_stage = 5 and p.correct_streak >= 5 and p.independent_review_count >= 5 then 'mastered'
      when p.review_stage >= 2 then 'consolidating' else 'improving' end;
    p.mastered_at := case when p.status = 'mastered' then coalesce(p.mastered_at, reviewed_at) end;
  elsif is_objective and p.next_review_at <= reviewed_at then
    -- A new essay can make a mistake due again within the same review interval.
    p.next_review_at := reviewed_at + interval '1 day';
  elsif not is_objective then
    if p.status = 'active' then p.status := 'improving'; end if;
    if p.next_review_at is null or p.next_review_at <= reviewed_at then
      p.next_review_at := reviewed_at + case when p_method = 'knowledge' then interval '3 days' else interval '1 day' end;
    end if;
  end if;

  insert into public.writing_error_reviews (id, error_pattern_id, user_id, review_type, result,
    score, reviewed_at, assessment_method, is_independent)
  values (p_attempt_id, p_pattern_id, p_user_id, case when p_method = 'knowledge' then 'explain' else 'rewrite' end,
    p_result, p_score, reviewed_at, p_method, is_independent);

  update public.writing_error_patterns
  set status = p.status, mastery_level = p.mastery_level, review_stage = p.review_stage,
    next_review_at = p.next_review_at, last_reviewed_at = reviewed_at, updated_at = reviewed_at,
    correct_streak = p.correct_streak, independent_review_count = p.independent_review_count,
    last_independent_review_at = p.last_independent_review_at, mastered_at = p.mastered_at
  where id = p_pattern_id and user_id = p_user_id;

  return jsonb_build_object('masteryLevel', p.mastery_level, 'status', p.status,
    'independentReviewCount', p.independent_review_count, 'nextReviewAt', p.next_review_at,
    'progressUpdated', updated_progress, 'alreadySaved', false);
end
$$;

create function public.set_error_notebook_archived(p_user_id uuid, p_pattern_id uuid, p_archive boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  new_status text;
begin
  update public.writing_error_patterns
  set status = case when p_archive then 'archived'
      when status = 'archived' then coalesce(archived_from_status, 'active') else status end,
    archived_from_status = case when p_archive then
      case when status <> 'archived' then status else archived_from_status end end,
    next_review_at = case when p_archive then null
      when status = 'archived' then now() else next_review_at end,
    updated_at = now()
  where id = p_pattern_id and user_id = p_user_id returning status into new_status;
  if not found then raise sqlstate 'PT404' using message = 'PATTERN_NOT_FOUND'; end if;
  return new_status;
end
$$;

create function public.requeue_recurring_writing_error()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  essay_date timestamptz;
begin
  if not new.counts_toward_pattern then return new; end if;
  select submitted_at into essay_date from public.writing_records
    where id = new.writing_record_id and user_id = new.user_id;

  update public.writing_error_patterns
  set relapse_count = relapse_count + 1, correct_streak = 0,
    review_stage = least(review_stage, 1), mastery_level = least(mastery_level, 0.20),
    next_review_at = case when status <> 'archived' then now() end,
    archived_from_status = case when status = 'archived' then 'improving' end,
    status = case when status = 'archived' then status else 'improving' end,
    mastered_at = null, updated_at = now()
  where id = new.error_pattern_id and user_id = new.user_id
    and (essay_date > last_reviewed_at or exists (
      select 1 from public.writing_error_reviews review
      where review.error_pattern_id = new.error_pattern_id and review.user_id = new.user_id
        and review.reviewed_at < essay_date
    ));
  return new;
end
$$;

create trigger requeue_recurring_writing_error
after insert on public.writing_error_occurrences
for each row execute function public.requeue_recurring_writing_error();

-- Recognize reports collected before the per-report marker was introduced.
update public.writing_records r
set error_extracted_at = collected.first_collected_at
from (
  select user_id, writing_record_id, min(created_at) as first_collected_at
  from public.writing_error_occurrences where counts_toward_pattern
  group by user_id, writing_record_id
) collected
where r.id = collected.writing_record_id and r.user_id = collected.user_id
  and r.error_extracted_at is null;

-- Stop at the report marker while holding the same lock used for collection.
-- Retries stay idempotent even if extraction rules later change.
create or replace function public.save_writing_error_occurrences(p_user_id uuid, p_record_id uuid, p_errors jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_error jsonb;
  v_pattern uuid;
  v_key text;
  v_created integer := 0;
  v_total integer;
  v_submitted_at timestamptz;
  v_extracted_at timestamptz;
  v_added integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':error-notebook', 0));
  select submitted_at, error_extracted_at into v_submitted_at, v_extracted_at from public.writing_records
    where id = p_record_id and user_id = p_user_id for update;
  if not found then raise exception 'WRITING_RECORD_NOT_FOUND'; end if;
  if v_extracted_at is not null then
    select count(*) into v_total from public.writing_error_occurrences
      where user_id = p_user_id and writing_record_id = p_record_id and counts_toward_pattern;
    return jsonb_build_object('extracted', 0, 'total', v_total, 'alreadyExtracted', true);
  end if;
  if jsonb_typeof(p_errors) is distinct from 'array' or jsonb_array_length(p_errors) > 500 then
    raise exception 'INVALID_WRITING_ERRORS';
  end if;

  for v_error in select value from jsonb_array_elements(p_errors) order by value ->> 'normalizedKey'
  loop
    v_key := v_error ->> 'normalizedKey';
    insert into public.writing_error_patterns (
      user_id, category, normalized_key, title, description, example_wrong, example_correct,
      occurrence_count, first_seen_at, last_seen_at
    ) values (
      p_user_id, v_error ->> 'category', v_key, v_error ->> 'title', coalesce(v_error ->> 'description', ''),
      v_error ->> 'exampleWrong', v_error ->> 'exampleCorrect', 0, v_submitted_at, v_submitted_at
    ) on conflict (user_id, normalized_key) do nothing;

    select id into v_pattern from public.writing_error_patterns where user_id = p_user_id and normalized_key = v_key;
    insert into public.writing_error_occurrences (
      error_pattern_id, user_id, writing_record_id, sentence_excerpt, correction, explanation
    ) values (
      v_pattern, p_user_id, p_record_id, v_error ->> 'sentenceExcerpt',
      v_error ->> 'exampleCorrect', v_error ->> 'explanation'
    ) on conflict (error_pattern_id, writing_record_id) where counts_toward_pattern do nothing;
    get diagnostics v_added = row_count;
    if v_added > 0 then
      v_created := v_created + 1;
      update public.writing_error_patterns
      set occurrence_count = (select count(*) from public.writing_error_occurrences
            where error_pattern_id = v_pattern and counts_toward_pattern),
          first_seen_at = least(first_seen_at, v_submitted_at),
          last_seen_at = greatest(last_seen_at, v_submitted_at),
          updated_at = now()
      where id = v_pattern and user_id = p_user_id;
    end if;
  end loop;

  select count(*) into v_total from public.writing_error_occurrences
    where user_id = p_user_id and writing_record_id = p_record_id and counts_toward_pattern;
  update public.writing_records set error_extracted_at = now(), error_extraction_failed_at = null
    where id = p_record_id and user_id = p_user_id;
  return jsonb_build_object('extracted', v_created, 'total', v_total, 'alreadyExtracted', v_created = 0 and v_total > 0);
end;
$$;

revoke all on function public.error_notebook_exercise(uuid, uuid, uuid),
  public.list_error_notebook(uuid, uuid, text, text, text, boolean, integer, integer),
  public.get_error_notebook_overview(uuid, uuid),
  public.save_error_notebook_review(uuid, uuid, uuid, text, text, numeric),
  public.set_error_notebook_archived(uuid, uuid, boolean), public.requeue_recurring_writing_error()
from public, anon, authenticated;

grant execute on function public.error_notebook_exercise(uuid, uuid, uuid),
  public.list_error_notebook(uuid, uuid, text, text, text, boolean, integer, integer),
  public.get_error_notebook_overview(uuid, uuid),
  public.save_error_notebook_review(uuid, uuid, uuid, text, text, numeric),
  public.set_error_notebook_archived(uuid, uuid, boolean)
to service_role;

-- All notebook mutations now use authenticated application endpoints and the
-- service role, so direct clients cannot bypass the review or collection rules.
revoke insert, update, delete on public.writing_error_patterns,
  public.writing_error_occurrences, public.writing_error_reviews from public, anon, authenticated;
