begin;

create table public.writing_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  essay_id uuid references public.writing_records(id) on delete cascade,
  assessment_version integer,
  task_type text not null check (task_type in ('task1', 'task2')),
  question_id text,
  essay_hash text not null,
  prompt_hash text not null,
  source_essay text,
  source_prompt text,
  evaluation jsonb not null,
  occurred_at timestamptz not null default clock_timestamp(),
  check ((essay_id is null and assessment_version is null) or
         (essay_id is not null and assessment_version > 0)),
  unique (essay_id, task_type, assessment_version)
);

create index writing_assessments_pending on public.writing_assessments(occurred_at) where essay_id is null;
create index writing_assessments_user on public.writing_assessments(user_id);
alter table public.writing_assessments enable row level security;
revoke all on public.writing_assessments from public, anon, authenticated;
grant select, insert, update, delete on public.writing_assessments to service_role;

create function public.attach_writing_assessments() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  task text;
  source jsonb;
  result jsonb;
  previous public.writing_assessments%rowtype;
  receipt public.writing_assessments%rowtype;
  receipt_id text;
  submitted_essay text;
  submitted_prompt text;
  task1_raw numeric;
  task2_raw numeric;
  combined_band numeric;
begin
  if tg_op = 'UPDATE' and (new.id is distinct from old.id or
    ((new.task_type, new.user_id) is distinct from (old.task_type, old.user_id)
       and exists (select 1 from public.writing_assessments where essay_id = new.id))) then
    raise exception 'Writing record identity cannot change' using errcode = '23514';
  end if;

  for task in select unnest(case new.task_type
    when 'mock' then array['task1','task2']::text[] else array[new.task_type]::text[] end)
  loop
    select * into previous from public.writing_assessments
      where essay_id = new.id and task_type = task order by assessment_version desc limit 1;
    source := case when new.task_type = 'mock' then new.record_data->'components'->task else new.record_data end;
    result := case when new.task_type = 'mock' then source->'evaluation' else new.evaluation end;
    receipt_id := result#>>'{scoring,assessmentId}';

    if receipt_id is null then
      if previous.id is not null then
        raise exception 'A published assessment cannot be removed' using errcode = '23514';
      end if;
      continue;
    end if;
    if new.task_type <> 'mock' and result is distinct from source->'evaluation' then
      raise exception 'Writing assessment does not match report' using errcode = '23514';
    end if;

    select * into receipt from public.writing_assessments where id = receipt_id::uuid for update;
    submitted_essay := case when new.task_type = 'mock' then source->>'essay' else new.original_essay end;
    submitted_prompt := case when new.task_type = 'mock' then source->>'prompt' else new.prompt end;

    if receipt.id is null or receipt.user_id <> new.user_id or receipt.task_type <> task
      or receipt.essay_hash is distinct from encode(sha256(convert_to(submitted_essay, 'UTF8')), 'hex')
      or receipt.prompt_hash is distinct from encode(sha256(convert_to(coalesce(submitted_prompt, ''), 'UTF8')), 'hex')
      or receipt.evaluation->'scoring' is distinct from (result->'scoring') - 'assessmentId'
      or receipt.evaluation->'annotations' is distinct from result->'annotations'
      or receipt.evaluation->'criteria' is distinct from result->'criteria'
      or receipt.evaluation->>'overallBand' is distinct from result->>'overallBand'
      or receipt.evaluation->>'bandEstimate' is distinct from result->>'bandEstimate'
      or receipt.evaluation->>'model' is distinct from result->>'model'
      or receipt.evaluation->>'summary' is distinct from result->>'summary' then
      raise exception 'Invalid writing assessment receipt' using errcode = '23514';
    end if;

    if receipt.essay_id is null then
      if receipt.occurred_at < statement_timestamp() - interval '24 hours'
        or (previous.id is not null and receipt.occurred_at < previous.occurred_at) then
        raise exception 'Expired writing assessment receipt' using errcode = '23514';
      end if;
      update public.writing_assessments
        set essay_id = new.id, assessment_version = coalesce(previous.assessment_version, 0) + 1,
            question_id = source->>'questionId', source_essay = submitted_essay, source_prompt = submitted_prompt
        where id = receipt.id;
    elsif receipt.essay_id <> new.id or receipt.id is distinct from previous.id then
      raise exception 'Writing assessment is no longer current' using errcode = '23514';
    end if;

    if task = 'task1' then task1_raw := (result#>>'{scoring,rawOverall}')::numeric; end if;
    if task = 'task2' then task2_raw := (result#>>'{scoring,rawOverall}')::numeric; end if;
  end loop;

  if new.task_type = 'mock' and (task1_raw is not null or task2_raw is not null) then
    -- A legacy component can serve as a compatibility input when the other task is regraded.
    if task1_raw is not null and task2_raw is not null then
      combined_band := floor(2 * (task1_raw + 2 * task2_raw) / 3 + 0.5) / 2;
      if combined_band is distinct from nullif(new.evaluation->>'overallBand', '')::numeric
        or combined_band is distinct from nullif(new.record_data#>>'{evaluation,overallBand}', '')::numeric then
        raise exception 'Invalid combined writing band' using errcode = '23514';
      end if;
    elsif coalesce(new.record_data#>>'{components,task1,evaluation,overallBand}', '') = ''
      or coalesce(new.record_data#>>'{components,task2,evaluation,overallBand}', '') = '' then
      if coalesce(new.evaluation->>'overallBand', '') <> '' then
        raise exception 'Incomplete mock cannot have a combined score' using errcode = '23514';
      end if;
    end if;
  end if;
  return null;
end;
$$;

revoke all on function public.attach_writing_assessments() from public, anon, authenticated;
create trigger attach_writing_assessments after insert or update on public.writing_records
for each row execute function public.attach_writing_assessments();

create view public.current_writing_assessment_events with (security_invoker = true) as
select distinct on (essay_id, task_type)
  id as event_id, 'AssessmentCompleted'::text as event_type, user_id, essay_id, id as assessment_id, assessment_version, task_type, question_id,
  evaluation#>'{scoring,rawCriteria}' as raw_criteria,
  (evaluation#>>'{scoring,rawOverall}')::numeric as raw_overall,
  (evaluation#>>'{scoring,displayOverall}')::numeric as display_overall,
  evaluation->'annotations' as annotations, occurred_at, 'valid'::text as validity
from public.writing_assessments where essay_id is not null
order by essay_id, task_type, assessment_version desc;

revoke all on public.current_writing_assessment_events from public, anon, authenticated;
grant select on public.current_writing_assessment_events to service_role;
commit;
