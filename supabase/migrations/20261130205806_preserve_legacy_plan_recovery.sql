begin;

create function private.automatic_assignments_blocked(p_user_id uuid,p_ids text,p_assignments jsonb,p_check_pending boolean)
returns boolean language sql stable security invoker set search_path = '' as $$
  select (
    p_check_pending and (nullif(p_ids,'') is not null or coalesce(p_assignments,'{}')<>'{}'::jsonb)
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

create or replace function private.automatic_assignments_blocked(p_user_id uuid,p_ids text,p_assignments jsonb)
returns boolean language sql stable security invoker set search_path = '' as $$
  select private.automatic_assignments_blocked(p_user_id,p_ids,p_assignments,true)
$$;

-- A pending report with no proven question identity must not block safe plan persistence.
-- Fresh selection and start still wait for pending completion reconciliation.
create or replace function private.reject_completed_plan_question() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status='pending' and (new.question_id is not null or new.assigned_questions<>'{}'::jsonb) then
    perform pg_advisory_xact_lock(hashtextextended('shared-pool-draw:'||new.user_id::text,0));
    if private.automatic_assignments_blocked(new.user_id,new.question_id::text,new.assigned_questions,false) then
      raise exception 'Previously submitted question cannot be assigned' using errcode='23514';
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.automatic_assignments_blocked(uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.automatic_assignments_blocked(uuid,text,jsonb,boolean) to service_role;

commit;
