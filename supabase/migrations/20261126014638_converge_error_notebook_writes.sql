alter table public.writing_records add column if not exists error_extracted_at timestamptz;

-- Preserve historical variants with distinct explanations or excerpts. Mark a
-- single occurrence per pattern and submitted essay for counting and new writes.
alter table public.writing_error_occurrences
  add column counts_toward_pattern boolean not null default true,
  add column is_redundant boolean not null default false;

with ranked as (
  select id, row_number() over (
    partition by error_pattern_id, writing_record_id
    order by (explanation is not null) desc, created_at, id
  ) as position
  from public.writing_error_occurrences
)
update public.writing_error_occurrences as occurrence
set counts_toward_pattern = false
from ranked
where occurrence.id = ranked.id and ranked.position > 1;

-- Preserve distinct historical examples and explanations while omitting only
-- identical copies in the notebook's user-facing occurrence query.
with identical as (
  select id, row_number() over (
    partition by error_pattern_id, writing_record_id, sentence_excerpt, correction, explanation
    order by created_at, id
  ) as position
  from public.writing_error_occurrences
)
update public.writing_error_occurrences as occurrence
set is_redundant = true
from identical
where occurrence.id = identical.id and identical.position > 1;

create unique index writing_error_occurrences_counted_once
  on public.writing_error_occurrences(error_pattern_id, writing_record_id)
  where counts_toward_pattern;

create index if not exists writing_error_occurrences_by_record
  on public.writing_error_occurrences(user_id, writing_record_id);

update public.writing_error_patterns as pattern
set occurrence_count = occurrence_counts.total
from (
  select error_pattern_id, count(*)::integer as total
  from public.writing_error_occurrences where counts_toward_pattern
  group by error_pattern_id
) as occurrence_counts
where pattern.id = occurrence_counts.error_pattern_id
  and pattern.occurrence_count is distinct from occurrence_counts.total;

create function public.save_writing_error_occurrences(p_user_id uuid, p_record_id uuid, p_errors jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_error jsonb;
  v_pattern uuid;
  v_key text;
  v_created integer := 0;
  v_total integer;
  v_submitted_at timestamptz;
  v_added integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':error-notebook', 0));
  select submitted_at into v_submitted_at from public.writing_records
    where id = p_record_id and user_id = p_user_id for update;
  if not found then raise exception 'WRITING_RECORD_NOT_FOUND'; end if;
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
  update public.writing_records set error_extracted_at = now()
    where id = p_record_id and user_id = p_user_id;
  return jsonb_build_object('extracted', v_created, 'total', v_total, 'alreadyExtracted', v_created = 0 and v_total > 0);
end;
$$;

revoke all on function public.save_writing_error_occurrences(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_writing_error_occurrences(uuid, uuid, jsonb) to service_role;
