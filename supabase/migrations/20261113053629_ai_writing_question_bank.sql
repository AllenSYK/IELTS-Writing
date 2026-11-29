create table public.ai_writing_questions (
  id text primary key check (id ~ '^AI-T[12]-[0-9a-f]{64}$'),
  task_type text not null check (task_type in ('task1', 'task2')),
  question_type text not null,
  selection_tag text,
  question jsonb not null check (jsonb_typeof(question) = 'object'),
  created_at timestamptz not null default now()
);

create index ai_writing_questions_by_type
  on public.ai_writing_questions (task_type, question_type, selection_tag, id);

create table public.ai_writing_question_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  question_id text not null references public.ai_writing_questions (id),
  issued_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (user_id, question_id)
);

alter table public.ai_writing_questions enable row level security;
alter table public.ai_writing_question_usage enable row level security;
revoke all on public.ai_writing_questions, public.ai_writing_question_usage from public, anon, authenticated;
grant select, insert on public.ai_writing_questions, public.ai_writing_question_usage to service_role;

-- A random starting point in the hash-based IDs lets us draw without sorting the whole bank.
create function public.draw_ai_writing_question(
  p_user_id uuid,
  p_task_type text,
  p_question_type text,
  p_selection_tag text,
  p_start_id text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  picked_id text;
  picked_question jsonb;
begin
  -- Serialize draws and new reservations for the same account, never across accounts.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-writing:' || p_user_id::text, 0));

  for attempt in 1..2 loop
    select q.id, q.question into picked_id, picked_question
    from public.ai_writing_questions q
    where q.task_type = p_task_type
      and (p_question_type is null or q.question_type = p_question_type)
      and (p_selection_tag is null or q.selection_tag = p_selection_tag)
      and (case when attempt = 1 then q.id >= p_start_id else q.id < p_start_id end)
      and not exists (
        select 1 from public.ai_writing_question_usage u
        where u.user_id = p_user_id and u.question_id = q.id
      )
    order by q.id
    limit 1;

    if found then
      insert into public.ai_writing_question_usage (user_id, question_id)
      values (p_user_id, picked_id)
      on conflict do nothing;

      if found then return picked_question; end if;
    end if;
  end loop;

  return null;
end;
$$;

-- Archive and reserve in the same round trip. If the reservation fails, no half-written
-- question or user marker can escape the transaction.
create function public.archive_and_reserve_ai_writing_question(
  p_user_id uuid,
  p_question_id text,
  p_task_type text,
  p_question_type text,
  p_selection_tag text,
  p_question jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai-writing:' || p_user_id::text, 0));
  insert into public.ai_writing_questions (id, task_type, question_type, selection_tag, question)
  values (p_question_id, p_task_type, p_question_type, p_selection_tag, p_question)
  on conflict do nothing;
  insert into public.ai_writing_question_usage (user_id, question_id)
  values (p_user_id, p_question_id)
  on conflict do nothing;
  return found;
end;
$$;

revoke all on function public.draw_ai_writing_question(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.archive_and_reserve_ai_writing_question(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.draw_ai_writing_question(uuid, text, text, text, text) to service_role;
grant execute on function public.archive_and_reserve_ai_writing_question(uuid, text, text, text, text, jsonb) to service_role;

-- Mark completion in the same transaction as the saved submission, including mock components.
-- Keep the marker when the user deletes the writing record from their history.
create function private.mark_ai_writing_question_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is null then return new; end if;

  insert into public.ai_writing_question_usage (user_id, question_id, completed_at)
  select distinct new.user_id, submitted.question_id, coalesce(new.submitted_at, now())
  from (values
    (case when new.task_type in ('task1', 'task2') then new.record_data->>'questionId' end,
      new.original_essay, case when new.task_type = 'task1' then 'AI-T1-' else 'AI-T2-' end),
    (case when new.task_type = 'mock' then coalesce(nullif(new.record_data#>>'{components,task1,questionId}', ''),
      split_part(new.record_data->>'questionId', '+', 1)) end, new.record_data#>>'{components,task1,essay}', 'AI-T1-'),
    (case when new.task_type = 'mock' then coalesce(nullif(new.record_data#>>'{components,task2,questionId}', ''),
      split_part(new.record_data->>'questionId', '+', 2)) end, new.record_data#>>'{components,task2,essay}', 'AI-T2-')
  ) as submitted(question_id, essay, prefix)
  where submitted.question_id ~ ('^' || submitted.prefix || '[0-9a-f]{64}$')
    and nullif(btrim(submitted.essay), '') is not null
    and exists (
      select 1 from public.ai_writing_question_usage u
      where u.user_id = new.user_id and u.question_id = submitted.question_id
    )
  on conflict (user_id, question_id) do update
    set completed_at = excluded.completed_at
    where ai_writing_question_usage.completed_at is null;

  return new;
end;
$$;

revoke all on function private.mark_ai_writing_question_completed() from public, anon, authenticated;

create trigger mark_ai_writing_question_completed
after insert or update of record_data, original_essay on public.writing_records
for each row execute function private.mark_ai_writing_question_completed();
