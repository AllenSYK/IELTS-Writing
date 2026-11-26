-- A pattern is a learning topic. An occurrence is one issue at one location.
alter table public.writing_error_occurrences
  drop constraint if exists writing_error_occurrences_pattern_record_unique,
  add column source_location text,
  add column error_category text,
  add column advice_key text,
  add column original_text text,
  add column exercise_kind text check (exercise_kind in ('grammar', 'vocabulary', 'rewrite', 'knowledge', 'delete'));

create function private.notebook_text(value text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(normalize(value, NFC), '[[:space:]]+', ' ', 'g')), '')
$$;

create function private.notebook_advice(value text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(lower(private.notebook_text(value)), '[。.!！]+$', ''), '')
$$;

create function private.notebook_reference(original text, correction text)
returns text language sql immutable set search_path = '' as $$
  select case when private.notebook_text(original) is not null
    and private.notebook_text(correction) is not null
    and private.notebook_text(correction) <> private.notebook_text(original)
    then nullif(btrim(correction), '') end
$$;

create function private.notebook_kind(category text, original text, correction text, guidance text, requested_kind text)
returns text language sql immutable set search_path = '' as $$
  select case
    when requested_kind = 'delete' or (private.notebook_reference(original, correction) is null and
      private.notebook_text(guidance) ~* '^(建议|可|请|应当|应|需要)?[[:space:]]*(直接|整段|完全)?(删除|删去|删掉|移除)($|[，。！:：[:space:]]|(这|该|此|本)(一)?(段|句)|整段|整个段落|该段落|全文)|^(please[[:space:]]+)?(delete|remove|omit)([[:space:]]+(this|the|that|entire|whole)\M|[.!]?$)')
      then 'delete'
    when private.notebook_reference(original, correction) is null then 'knowledge'
    when category in ('article', 'tense', 'subject_verb_agreement', 'singular_plural', 'preposition', 'punctuation', 'map_tense') then 'grammar'
    when category in ('spelling', 'word_choice', 'collocation') then 'vocabulary'
    when category in ('sentence_structure', 'other') then 'rewrite'
    else 'knowledge'
  end
$$;

create function private.notebook_advice_key(kind text, reference text, guidance text)
returns text language sql immutable set search_path = '' as $$
  select case
    when kind = 'delete' then 'delete'
    when kind <> 'knowledge' then 'edit:' || md5(private.notebook_text(reference))
    else 'advice:' || md5(private.notebook_advice(guidance)) end
$$;

-- Compare the changed tokens, preserving spelling, case and punctuation.
-- For example, "they has" -> "they have" recurs in a different sentence.
create function private.notebook_edit_signature(original text, reference text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  source_tokens text[] := array(select m[1] from regexp_matches(private.notebook_text(original), '[[:alnum:]_]+|[^[:space:]]', 'g') m);
  answer_tokens text[] := array(select m[1] from regexp_matches(private.notebook_text(reference), '[[:alnum:]_]+|[^[:space:]]', 'g') m);
  first_change integer := 1;
  source_end integer := cardinality(source_tokens);
  answer_end integer := cardinality(answer_tokens);
begin
  while first_change <= least(source_end, answer_end) and source_tokens[first_change] = answer_tokens[first_change] loop
    first_change := first_change + 1;
  end loop;
  while least(source_end, answer_end) >= first_change and source_tokens[source_end] = answer_tokens[answer_end] loop
    source_end := source_end - 1;
    answer_end := answer_end - 1;
  end loop;
  if source_end < first_change and answer_end < first_change then
    return jsonb_build_array(private.notebook_text(original), private.notebook_text(reference));
  end if;
  return jsonb_build_array(source_tokens[first_change:source_end], answer_tokens[first_change:answer_end]);
end
$$;

create function private.notebook_pattern_key(category text, kind text, original text, reference text, guidance text)
returns text language sql immutable set search_path = '' as $$
  select 'issue:' || md5(jsonb_build_array(category, kind,
    case when kind in ('knowledge', 'delete') then to_jsonb(coalesce(private.notebook_advice(guidance), private.notebook_text(original)))
      else private.notebook_edit_signature(original, reference) end)::text)
$$;

-- Historical occurrences have no offsets. Recover them only from an exact
-- quotation that identifies a single location, including the part in a mock.
create function private.notebook_source_location(task text, essay text, record_data jsonb, original text)
returns text language sql immutable set search_path = '' as $$
  with parts as (
    select task as part, essay as body where task <> 'mock' or (
      record_data #>> '{components,task1,essay}' is null and record_data #>> '{components,task2,essay}' is null)
    union all select 'task1', record_data #>> '{components,task1,essay}' where task = 'mock'
    union all select 'task2', record_data #>> '{components,task2,essay}' where task = 'mock'
  ), matches as (
    select part, body, strpos(body, original) as start_pos from parts
    where nullif(original, '') is not null and strpos(body, original) > 0
  )
  select case when count(*) = 1 and bool_and(strpos(substr(body, start_pos + 1), original) = 0) then
    min(part || ':' || (start_pos - 1)::text || ':' || (start_pos - 1 + char_length(original))::text) end
  from matches
$$;

with original as (
  select o.id, p.category, p.description, o.correction, o.explanation, r.task_type, r.original_essay, r.record_data,
    case when right(o.sentence_excerpt, 1) = '…' and left(btrim(p.example_wrong), 200) || '…' = o.sentence_excerpt
      then btrim(p.example_wrong)
      when right(o.sentence_excerpt, 1) <> '…' then nullif(btrim(o.sentence_excerpt), '') end as full_text
  from public.writing_error_occurrences o
  join public.writing_error_patterns p on p.id = o.error_pattern_id and p.user_id = o.user_id
  join public.writing_records r on r.id = o.writing_record_id and r.user_id = o.user_id
), classified as (
  select *, private.notebook_kind(category, full_text, correction, coalesce(explanation, description), null) as kind,
    private.notebook_reference(full_text, correction) as reference
  from original
)
update public.writing_error_occurrences o
set source_location = private.notebook_source_location(c.task_type, c.original_essay, c.record_data, c.full_text),
    error_category = c.category, original_text = c.full_text, exercise_kind = c.kind,
    advice_key = private.notebook_advice_key(c.kind, c.reference, c.explanation),
    correction = case when c.kind = 'delete' or c.full_text is not null then
      case when c.kind <> 'delete' then c.reference end else o.correction end
from classified c where o.id = c.id;

-- Capture duplicate-to-survivor mappings before moving any review or deleting
-- a row. Unlocated historical rows are left intact.
create temporary table notebook_duplicate_occurrences as
with ranked as (
  select o.id, first_value(o.id) over (
    partition by o.user_id, o.writing_record_id, o.source_location, o.error_category
    order by (o.exercise_kind = 'delete') desc, (o.correction is not null) desc,
      (o.explanation is not null) desc, p.mastery_level desc, o.created_at, o.id
  ) as keeper
  from public.writing_error_occurrences o join public.writing_error_patterns p on p.id = o.error_pattern_id
  where o.source_location is not null and not o.is_redundant
)
select id, keeper from ranked where id <> keeper;

insert into notebook_duplicate_occurrences
with ranked as (
  select o.id, first_value(o.id) over (
    partition by o.user_id, o.writing_record_id, o.source_location, o.advice_key
    order by (o.error_category not in ('other', 'word_choice', 'sentence_structure')) desc,
      p.mastery_level desc, (p.status <> 'archived') desc, o.created_at, o.id
  ) as keeper
  from public.writing_error_occurrences o join public.writing_error_patterns p on p.id = o.error_pattern_id
  where o.source_location is not null and o.advice_key is not null and not o.is_redundant
    and not exists (select 1 from notebook_duplicate_occurrences d where d.id = o.id)
)
select id, keeper from ranked where id <> keeper;

update notebook_duplicate_occurrences d set keeper = next.keeper
from notebook_duplicate_occurrences next where d.keeper = next.id;

-- Move a duplicate-only card's reviews to the surviving equivalent card.
-- Cards with independent occurrences stay in place.
create temporary table notebook_pattern_merges as
with targets as (
  select a.error_pattern_id as id, b.error_pattern_id as keeper, count(*) as matches
  from notebook_duplicate_occurrences d
  join public.writing_error_occurrences a on a.id = d.id
  join public.writing_error_occurrences b on b.id = d.keeper
  where a.error_pattern_id <> b.error_pattern_id
  group by a.error_pattern_id, b.error_pattern_id
)
select distinct on (t.id) t.id, t.keeper
from targets t join public.writing_error_patterns p on p.id = t.keeper
where not exists (
  select 1 from public.writing_error_occurrences o
  where o.error_pattern_id = t.id and not o.is_redundant
    and not exists (select 1 from notebook_duplicate_occurrences d where d.id = o.id)
)
order by t.id, t.matches desc, p.mastery_level desc, t.keeper;

delete from public.writing_error_occurrences o using notebook_duplicate_occurrences d where o.id = d.id;

-- Reuse the same canonical learning topic on subsequent essays. Older app
-- versions could assign several different keys to the same correction.
create temporary table notebook_canonical_patterns as
select p.id, p.user_id, private.notebook_pattern_key(p.category, sample.exercise_kind,
  sample.original_text, sample.correction, sample.explanation) as canonical_key
from public.writing_error_patterns p
join lateral (
  select o.* from public.writing_error_occurrences o
  where o.error_pattern_id = p.id and not o.is_redundant and o.original_text is not null
    and o.original_text = btrim(p.example_wrong)
  order by (o.correction is not null) desc, o.created_at, o.id limit 1
) sample on true;

insert into notebook_pattern_merges
with ranked as (
  select k.id, first_value(k.id) over (partition by k.user_id, k.canonical_key
    order by p.mastery_level desc, p.review_stage desc, (p.status <> 'archived') desc, p.created_at, p.id) as keeper
  from notebook_canonical_patterns k join public.writing_error_patterns p on p.id = k.id
)
select id, keeper from ranked where id <> keeper;

update notebook_pattern_merges m set keeper = next.keeper
from notebook_pattern_merges next where m.keeper = next.id;

drop index public.writing_error_occurrences_counted_once;
update public.writing_error_occurrences o set error_pattern_id = m.keeper
from notebook_pattern_merges m where o.error_pattern_id = m.id;

update public.writing_error_reviews r set error_pattern_id = m.keeper
from notebook_pattern_merges m where r.error_pattern_id = m.id;

with members as (
  select id, keeper from notebook_pattern_merges
  union select keeper, keeper from notebook_pattern_merges
), strongest as (
  select distinct on (m.keeper) m.keeper, p.*
  from members m join public.writing_error_patterns p on p.id = m.id
  order by m.keeper, p.mastery_level desc, p.review_stage desc, (p.status <> 'archived') desc, p.id
), progress as (
  select m.keeper, max(p.last_reviewed_at) as last_reviewed_at,
    max(p.last_independent_review_at) as last_independent_review_at,
    max(p.independent_review_count) as independent_review_count, max(p.relapse_count) as relapse_count
  from members m join public.writing_error_patterns p on p.id = m.id group by m.keeper
)
update public.writing_error_patterns p
set mastery_level = s.mastery_level, status = s.status, review_stage = s.review_stage, correct_streak = s.correct_streak,
    next_review_at = s.next_review_at, mastered_at = s.mastered_at, archived_from_status = s.archived_from_status,
    last_reviewed_at = g.last_reviewed_at, last_independent_review_at = g.last_independent_review_at,
    independent_review_count = greatest(g.independent_review_count, (
      select count(*) from public.writing_error_reviews r where r.error_pattern_id = p.id and r.is_independent)),
    relapse_count = g.relapse_count
from strongest s join progress g using (keeper) where p.id = s.keeper;

delete from public.writing_error_patterns p using notebook_pattern_merges m where p.id = m.id;
update public.writing_error_patterns p set normalized_key = c.canonical_key
from notebook_canonical_patterns c where p.id = c.id;

with ranking as (
  select id, row_number() over (partition by error_pattern_id, writing_record_id
    order by created_at, id) = 1 as counted
  from public.writing_error_occurrences where not is_redundant
)
update public.writing_error_occurrences o set counts_toward_pattern = coalesce(r.counted, false)
from public.writing_error_occurrences source left join ranking r on r.id = source.id
where source.id = o.id and o.counts_toward_pattern is distinct from coalesce(r.counted, false);

with counts as (
  select o.error_pattern_id, count(*)::integer as total, min(r.submitted_at) as first_seen, max(r.submitted_at) as last_seen
  from public.writing_error_occurrences o join public.writing_records r on r.id = o.writing_record_id
  where o.counts_toward_pattern group by o.error_pattern_id
)
update public.writing_error_patterns p
set occurrence_count = c.total, first_seen_at = c.first_seen, last_seen_at = c.last_seen
from counts c where p.id = c.error_pattern_id;

-- Existing ambiguous locations may remain null. All future writes require
-- identity fields, regardless of whether they use the collection function.
alter table public.writing_error_occurrences add constraint writing_error_occurrences_identified
  check (source_location is not null and error_category is not null and exercise_kind is not null) not valid;

create unique index writing_error_occurrences_counted_once
  on public.writing_error_occurrences(error_pattern_id, writing_record_id) where counts_toward_pattern;
create unique index writing_error_occurrences_location_once
  on public.writing_error_occurrences(user_id, writing_record_id, source_location, error_category)
  where not is_redundant;
create unique index writing_error_occurrences_advice_once
  on public.writing_error_occurrences(user_id, writing_record_id, source_location, advice_key)
  where not is_redundant;

drop table notebook_pattern_merges, notebook_duplicate_occurrences, notebook_canonical_patterns;

create or replace function public.error_notebook_exercise(p_user_id uuid, p_pattern_id uuid, p_record_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with pattern as (
    select id, category, example_wrong, example_correct, description
    from public.writing_error_patterns where user_id = p_user_id and id = p_pattern_id
  ), examples as (
    select coalesce(o.original_text,
        case when right(o.sentence_excerpt, 1) <> '…' then o.sentence_excerpt end) as original,
      o.correction, o.explanation, o.exercise_kind, p.category, o.writing_record_id, o.created_at, o.id, 0 as priority
    from pattern p
    join public.writing_error_occurrences o on o.error_pattern_id = p.id
    join public.writing_records r on r.id = o.writing_record_id and r.user_id = p_user_id
    where o.user_id = p_user_id and not o.is_redundant
      and (p_record_id is null or o.writing_record_id = p_record_id)
    union all
    select p.example_wrong, p.example_correct, p.description, null, p.category, null, null, null, 1
    from pattern p where p_record_id is null
  ), candidates as (
    select *, coalesce(exercise_kind, private.notebook_kind(category, original, correction, explanation, null)) as kind,
      private.notebook_reference(original, correction) as reference
    from examples
  )
  select jsonb_build_object('original', btrim(original), 'reference', case when kind <> 'delete' then reference end,
    'explanation', btrim(explanation), 'sourceRecordId', writing_record_id, 'kind', kind)
  from candidates
  where private.notebook_text(original) is not null and private.notebook_text(explanation) is not null
    and private.notebook_text(explanation) !~* '^(暂无(中文)?(解释|说明|描述|解析)|无|none|n/a)[。.!！]?$'
    and (kind in ('knowledge', 'delete') or reference is not null)
    and private.notebook_text(regexp_replace(explanation, '^建议改为[：:][[:space:]]*', '')) is distinct from
      private.notebook_text(reference)
    and private.notebook_text(regexp_replace(explanation, '^建议改为[：:][[:space:]]*', '')) <> private.notebook_text(original)
    and char_length(original) <= 2500 and coalesce(char_length(reference), 0) <= 2500 and char_length(explanation) <= 2500
  order by priority, (kind in ('knowledge', 'delete')), created_at desc nulls last, id limit 1
$$;

-- Editing a saved report can add previously missing grading results. Its
-- existing locations remain idempotent when the new snapshot is collected.
create function private.reset_error_collection_for_updated_report()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.evaluation is distinct from old.evaluation or new.original_essay is distinct from old.original_essay or
      new.record_data #> '{components,task1,evaluation}' is distinct from old.record_data #> '{components,task1,evaluation}' or
      new.record_data #> '{components,task2,evaluation}' is distinct from old.record_data #> '{components,task2,evaluation}' then
    new.error_extracted_at := null;
    new.error_extraction_failed_at := null;
  end if;
  return new;
end
$$;

create trigger reset_error_collection_for_updated_report before update of original_essay, evaluation, record_data on public.writing_records
for each row execute function private.reset_error_collection_for_updated_report();

drop function public.save_writing_error_occurrences(uuid, uuid, jsonb);
create function public.save_writing_error_occurrences(
  p_user_id uuid, p_record_id uuid, p_errors jsonb, p_expected_updated_at timestamptz default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  report public.writing_records%rowtype;
  issue record;
  location text;
  advice text;
  pattern_id uuid;
  added integer;
  extracted integer := 0;
  total integer;
begin
  select * into report from public.writing_records where id = p_record_id and user_id = p_user_id for update;
  if not found then raise sqlstate 'PT404' using message = 'WRITING_RECORD_NOT_FOUND'; end if;
  if report.error_extracted_at is not null then
    select count(*) into total from public.writing_error_occurrences
    where user_id = p_user_id and writing_record_id = p_record_id and not is_redundant;
    return jsonb_build_object('extracted', 0, 'total', total, 'alreadyExtracted', true);
  end if;
  if p_expected_updated_at is not null and p_expected_updated_at <> report.updated_at then
    raise sqlstate 'PT409' using message = 'WRITING_REPORT_CHANGED';
  end if;
  if jsonb_typeof(p_errors) is distinct from 'array' or jsonb_array_length(p_errors) > 500 then
    raise sqlstate 'PT400' using message = 'INVALID_WRITING_ERRORS';
  end if;

  for issue in
    with parsed as (
      select value as payload, nullif(value ->> 'category', '') as category,
        coalesce(nullif(btrim(value ->> 'exampleWrong'), ''), nullif(btrim(value ->> 'sentenceExcerpt'), '')) as original,
        coalesce(nullif(btrim(value ->> 'guidance'), ''), nullif(btrim(value ->> 'explanation'), ''),
          nullif(btrim(value ->> 'description'), '')) as guidance
      from jsonb_array_elements(p_errors)
    ), classified as (
      select *, private.notebook_kind(category, original, payload ->> 'exampleCorrect', guidance, payload ->> 'kind') as kind
      from parsed where category is not null and (original is not null or guidance is not null)
    ), prepared as (
      select *, case when kind <> 'delete' then private.notebook_reference(original, payload ->> 'exampleCorrect') end as reference
      from classified
    )
    select *, private.notebook_pattern_key(category, kind, original, reference, guidance) as pattern_key
    from prepared order by pattern_key
  loop
    location := coalesce(issue.payload ->> 'sourceLocation',
      case when not (issue.payload ? 'sourcePart') then
        private.notebook_source_location(report.task_type, report.original_essay, report.record_data, issue.original) end,
      coalesce(issue.payload ->> 'sourcePart', report.task_type) || ':unknown:' || md5(jsonb_build_array(
        coalesce(issue.payload ->> 'sourceAnchor', ''),
        coalesce(private.notebook_text(issue.original), private.notebook_advice(issue.guidance)))::text));
    if location !~ '^(task1|task2|mock):([0-9]+:[0-9]+|unknown:[0-9a-f]{32,64})$' then
      raise sqlstate 'PT400' using message = 'INVALID_ERROR_LOCATION';
    end if;
    advice := private.notebook_advice_key(issue.kind, issue.reference, issue.guidance);
    -- The report lock serializes collectors. Checking first also avoids
    -- creating an empty pattern for an occurrence rejected by the indexes.
    if exists (select 1 from public.writing_error_occurrences o
      where o.user_id = p_user_id and o.writing_record_id = p_record_id and o.source_location = location and not o.is_redundant
        and (o.error_category = issue.category or o.advice_key = advice
          or ((o.exercise_kind in ('knowledge', 'delete') or issue.kind in ('knowledge', 'delete'))
            and private.notebook_advice(o.explanation) = private.notebook_advice(issue.payload ->> 'explanation')))) then
      continue;
    end if;

    insert into public.writing_error_patterns (
      user_id, category, normalized_key, title, description, example_wrong, example_correct, occurrence_count, first_seen_at, last_seen_at
    ) values (
      p_user_id, issue.category, issue.pattern_key, coalesce(issue.payload ->> 'title', issue.category),
      coalesce(issue.payload ->> 'description', ''), issue.original, issue.reference, 0, report.submitted_at, report.submitted_at
    ) on conflict (user_id, normalized_key) do nothing;

    -- Across different essays, serialize the count and relapse update per
    -- pattern. Sorting by pattern key above keeps lock order consistent.
    select id into pattern_id from public.writing_error_patterns
    where user_id = p_user_id and normalized_key = issue.pattern_key for update;

    insert into public.writing_error_occurrences (
      error_pattern_id, user_id, writing_record_id, sentence_excerpt, correction, explanation,
      source_location, error_category, advice_key, original_text, exercise_kind, counts_toward_pattern
    ) values (
      pattern_id, p_user_id, p_record_id, issue.payload ->> 'sentenceExcerpt', issue.reference,
      coalesce(issue.payload ->> 'explanation', issue.guidance),
      location, issue.category, advice, issue.original, issue.kind,
      not exists (select 1 from public.writing_error_occurrences o
        where o.error_pattern_id = pattern_id and o.writing_record_id = p_record_id and o.counts_toward_pattern)
    ) on conflict do nothing;
    get diagnostics added = row_count;
    if added = 1 then
      extracted := extracted + 1;
      update public.writing_error_patterns
      set occurrence_count = (select count(*) from public.writing_error_occurrences o
          where o.error_pattern_id = pattern_id and o.counts_toward_pattern),
        first_seen_at = least(first_seen_at, report.submitted_at), last_seen_at = greatest(last_seen_at, report.submitted_at),
        updated_at = now()
      where id = pattern_id and user_id = p_user_id;
    end if;
  end loop;

  select count(*) into total from public.writing_error_occurrences
  where user_id = p_user_id and writing_record_id = p_record_id and not is_redundant;
  update public.writing_records set error_extracted_at = now(), error_extraction_failed_at = null
  where id = p_record_id and user_id = p_user_id;
  return jsonb_build_object('extracted', extracted, 'total', total, 'alreadyExtracted', extracted = 0 and total > 0);
end
$$;

revoke all on function public.save_writing_error_occurrences(uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_writing_error_occurrences(uuid, uuid, jsonb, timestamptz) to service_role;
