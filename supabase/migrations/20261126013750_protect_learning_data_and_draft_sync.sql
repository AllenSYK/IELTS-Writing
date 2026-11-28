-- Keep existing RPC signatures compatible with older clients.
CREATE OR REPLACE FUNCTION private.create_writing_draft(
  p_id text,
  p_task_type text,
  p_request_id text,
  p_draft_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer;
  v_count integer;
  v_existing public.writing_drafts%ROWTYPE;
  v_created public.writing_drafts%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_ACCESS_DENIED';
  END IF;

  IF p_task_type NOT IN ('task1', 'task2', 'mock') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_CREATE_FAILED';
  END IF;

  IF length(p_id) < 1 OR length(p_id) > 180
    OR length(p_request_id) < 1 OR length(p_request_id) > 180 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_CREATE_FAILED';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':draft-create:' || p_task_type, 0)
  );

  SELECT *
  INTO v_existing
  FROM public.writing_drafts
  WHERE user_id = v_user_id
    AND request_id = p_request_id;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'id', v_existing.id,
      'taskType', v_existing.task_type,
      'created', false,
      'createdAt', v_existing.created_at,
      'updatedAt', v_existing.updated_at
    );
  END IF;

  -- Clear abandoned empty sessions after one day without charging delete quota.
  DELETE FROM public.writing_drafts
  WHERE user_id = v_user_id
    AND task_type = p_task_type
    AND updated_at < now() - interval '24 hours'
    AND (draft_data ->> 'completed') IS DISTINCT FROM 'true'
    AND NOT private.writing_draft_has_content(draft_data, task_type);

  v_limit := CASE WHEN p_task_type = 'mock' THEN 10 ELSE 20 END;

  SELECT count(*)
  INTO v_count
  FROM public.writing_drafts
  WHERE user_id = v_user_id
    AND task_type = p_task_type
    AND (draft_data ->> 'completed') IS DISTINCT FROM 'true'
    AND private.writing_draft_has_content(draft_data, task_type);

  IF v_count >= v_limit
    AND private.writing_draft_has_content(COALESCE(p_draft_data, '{}'::jsonb), p_task_type) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = CASE
        WHEN p_task_type = 'task1' THEN 'DRAFT_LIMIT_REACHED_TASK1'
        WHEN p_task_type = 'task2' THEN 'DRAFT_LIMIT_REACHED_TASK2'
        ELSE 'DRAFT_LIMIT_REACHED_FULL_TEST'
      END;
  END IF;

  INSERT INTO public.writing_drafts (
    id,
    user_id,
    task_type,
    request_id,
    draft_data,
    created_at,
    updated_at
  )
  VALUES (
    p_id,
    v_user_id,
    p_task_type,
    p_request_id,
    COALESCE(p_draft_data, '{}'::jsonb),
    now(),
    now()
  )
  RETURNING * INTO v_created;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_created.id,
    'taskType', v_created.task_type,
    'created', true,
    'createdAt', v_created.created_at,
    'updatedAt', v_created.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.update_writing_draft(
  p_id text,
  p_task_type text,
  p_draft_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer;
  v_count integer;
  v_existing public.writing_drafts%ROWTYPE;
  v_updated public.writing_drafts%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_ACCESS_DENIED';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.writing_drafts
  WHERE user_id = v_user_id
    AND id = p_id
    AND task_type = p_task_type
    AND (draft_data ->> 'completed') IS DISTINCT FROM 'true';

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_NOT_FOUND';
  END IF;

  IF NOT private.writing_draft_has_content(v_existing.draft_data, p_task_type)
    AND private.writing_draft_has_content(COALESCE(p_draft_data, '{}'::jsonb), p_task_type) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_user_id::text || ':draft-create:' || p_task_type, 0)
    );

    v_limit := CASE WHEN p_task_type = 'mock' THEN 10 ELSE 20 END;
    SELECT count(*)
    INTO v_count
    FROM public.writing_drafts
    WHERE user_id = v_user_id
      AND task_type = p_task_type
      AND id <> p_id
      AND (draft_data ->> 'completed') IS DISTINCT FROM 'true'
      AND private.writing_draft_has_content(draft_data, task_type);

    IF v_count >= v_limit THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = CASE
          WHEN p_task_type = 'task1' THEN 'DRAFT_LIMIT_REACHED_TASK1'
          WHEN p_task_type = 'task2' THEN 'DRAFT_LIMIT_REACHED_TASK2'
          ELSE 'DRAFT_LIMIT_REACHED_FULL_TEST'
        END;
    END IF;
  END IF;

  UPDATE public.writing_drafts
  SET draft_data = COALESCE(p_draft_data, '{}'::jsonb),
      updated_at = clock_timestamp()
  WHERE user_id = v_user_id
    AND id = p_id
    AND task_type = p_task_type
    AND (draft_data ->> 'completed') IS DISTINCT FROM 'true'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DRAFT_NOT_FOUND';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_updated.id,
    'taskType', v_updated.task_type,
    'updatedAt', v_updated.updated_at
  );
END;
$$;

create index if not exists idx_writing_records_submitted_draft
  on public.writing_records (user_id, (record_data ->> 'submittedDraftId'))
  where record_data ? 'submittedDraftId';

create index if not exists idx_draft_deletion_events_user_draft
  on public.draft_deletion_events (user_id, draft_id);

create function private.sync_writing_draft(p_id text, p_task_type text, p_draft_data jsonb, p_allow_create boolean, p_remote_updated_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_existing public.writing_drafts%rowtype;
  v_key text;
  v_previous jsonb;
  v_incoming jsonb;
begin
  if v_user is null then
    raise exception 'DRAFT_ACCESS_DENIED';
  end if;
  if p_task_type not in ('task1', 'task2', 'mock') or length(p_id) not between 1 and 180
      or pg_column_size(p_draft_data) > 1048576 or p_draft_data ->> 'completed' = 'true' then
    raise exception 'DRAFT_UPDATE_FAILED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':draft-create:' || p_task_type, 0));
  select * into v_existing from public.writing_drafts where user_id = v_user and id = p_id for update;
  if not found then
    if not p_allow_create or p_id not like 'draft-%'
      or exists (select 1 from public.draft_deletion_events where user_id = v_user and draft_id = p_id)
      or exists (select 1 from public.writing_records where user_id = v_user
        and record_data ? 'submittedDraftId' and record_data ->> 'submittedDraftId' = p_id) then
      raise exception 'DRAFT_NOT_FOUND';
    end if;
    if not private.writing_draft_has_content(p_draft_data, p_task_type) then
      raise exception 'DRAFT_UPDATE_FAILED';
    end if;
    return private.create_writing_draft(p_id, p_task_type, p_id, p_draft_data);
  end if;

  if v_existing.task_type <> p_task_type or v_existing.draft_data ->> 'completed' = 'true' then
    raise exception 'DRAFT_NOT_FOUND';
  end if;
  if v_existing.draft_data = p_draft_data then
    return jsonb_build_object('createdAt', v_existing.created_at, 'updatedAt', v_existing.updated_at);
  end if;

  if p_remote_updated_at is not null and v_existing.updated_at is distinct from p_remote_updated_at then
    raise exception 'DRAFT_CONFLICT';
  end if;

  foreach v_key in array (case when p_task_type = 'mock' then array['task1', 'task2'] else array['task'] end)
  loop
    v_previous := coalesce(v_existing.draft_data -> v_key, v_existing.draft_data);
    v_incoming := p_draft_data -> v_key;
    if p_remote_updated_at is null and private.writing_draft_has_content(v_existing.draft_data, p_task_type)
      and v_previous ->> 'essay' is distinct from v_incoming ->> 'essay' then
      raise exception 'DRAFT_CONFLICT';
    end if;
  end loop;
  return private.update_writing_draft(p_id, p_task_type, p_draft_data);
end;
$$;

create function public.sync_writing_draft(p_id text, p_task_type text, p_draft_data jsonb, p_allow_create boolean, p_remote_updated_at timestamptz)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.sync_writing_draft(p_id, p_task_type, p_draft_data, p_allow_create, p_remote_updated_at); $$;

revoke all on function private.sync_writing_draft(text, text, jsonb, boolean, timestamptz) from public, anon;
revoke all on function public.sync_writing_draft(text, text, jsonb, boolean, timestamptz) from public, anon;
grant execute on function private.sync_writing_draft(text, text, jsonb, boolean, timestamptz) to authenticated;
grant execute on function public.sync_writing_draft(text, text, jsonb, boolean, timestamptz) to authenticated;

create function private.delete_writing_drafts(p_ids text[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id text;
begin
  if v_user is null then
    raise exception 'DRAFT_ACCESS_DENIED';
  end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then
    raise exception 'DRAFT_DELETE_FAILED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':draft-delete:' ||
    (timezone('Asia/Shanghai', now())::date)::text, 0));
  for v_id in select distinct unnest(p_ids) order by 1 loop
    -- A retry after a committed request must not consume quota again.
    if exists (select 1 from public.writing_drafts where user_id = v_user and id = v_id) then
      perform private.delete_writing_draft(v_id);
    end if;
  end loop;
  return private.get_writing_draft_delete_quota();
end;
$$;

create function public.delete_writing_drafts(p_ids text[])
returns jsonb language sql security invoker set search_path = ''
as $$ select private.delete_writing_drafts(p_ids); $$;

revoke all on function private.delete_writing_drafts(text[]) from public, anon;
revoke all on function public.delete_writing_drafts(text[]) from public, anon;
grant execute on function private.delete_writing_drafts(text[]) to authenticated;
grant execute on function public.delete_writing_drafts(text[]) to authenticated;

create function private.cleanup_submitted_writing_draft()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_draft text := new.record_data ->> 'submittedDraftId';
begin
  if v_draft is not null and new.processing_status in ('complete', 'partial') then
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || ':draft-create:' || new.task_type, 0));
    delete from public.writing_drafts
    where user_id = new.user_id and id = v_draft and task_type = new.task_type
      and case when new.task_type = 'mock' then
        coalesce(draft_data #>> '{task1,essay}', '') = new.record_data #>> '{components,task1,essay}'
        and coalesce(draft_data #>> '{task2,essay}', '') = new.record_data #>> '{components,task2,essay}'
      else
        coalesce(draft_data #>> '{task,essay}', draft_data ->> 'essay', '') = new.original_essay
      end;
  end if;
  return new;
end;
$$;

revoke all on function private.cleanup_submitted_writing_draft() from public, anon, authenticated;

create trigger cleanup_submitted_writing_draft
after insert or update of record_data on public.writing_records
for each row execute function private.cleanup_submitted_writing_draft();

-- Retain the legacy completion endpoint, with ownership and content checks.
create or replace function private.complete_writing_draft(p_id text, p_record_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'DRAFT_ACCESS_DENIED';
  end if;
  update public.writing_records
  set record_data = record_data || jsonb_build_object('submittedDraftId', p_id)
  where user_id = v_user and id::text = p_record_id and processing_status = 'complete';
  if not found then
    raise exception 'DRAFT_UPDATE_FAILED';
  end if;
  return jsonb_build_object('id', p_id, 'completed', true);
end;
$$;

-- Limit consent changes to the server-verified actor. Existing agreement evidence remains intact.
revoke insert, update, delete on public.privacy_consents from authenticated, anon;

create function public.change_learning_transfer_consent(p_user_id uuid, p_granted boolean, p_version text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_status text;
  v_prior_grant boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':learning-consent', 0));
  select consent_status into v_status from public.privacy_consents
  where user_id = p_user_id and consent_type = 'cross_border_transfer'
  order by created_at desc, id desc limit 1;

  if p_granted and v_status is distinct from 'granted' then
    insert into public.privacy_consents (user_id, consent_type, policy_version, consent_status, consented_at, source)
    values (p_user_id, 'cross_border_transfer', p_version, 'granted', now(), 'settings');
  elsif not p_granted and v_status is distinct from 'withdrawn' then
    update public.privacy_consents
    set consent_status = 'withdrawn', withdrawn_at = now(), updated_at = now()
    where user_id = p_user_id and consent_type = 'cross_border_transfer' and consent_status = 'granted';

    if not found then
      select exists (select 1 from public.user_agreements where user_id = p_user_id
        and agreement_type = 'privacy' and agreement_version = '2026-11-03') into v_prior_grant;
      insert into public.privacy_consents (
        user_id, consent_type, policy_version, consent_status, consented_at, withdrawn_at, source
      ) values (
        p_user_id, 'cross_border_transfer', p_version, 'withdrawn',
        case when v_prior_grant then (select accepted_at from public.user_agreements where user_id = p_user_id
          and agreement_type = 'privacy' and agreement_version = '2026-11-03') end,
        now(), 'settings'
      );
    end if;
  end if;
end;
$$;

revoke all on function public.change_learning_transfer_consent(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.change_learning_transfer_consent(uuid, boolean, text) to service_role;

create function public.delete_user_learning_data(p_user_id uuid, p_removed_paths text[])
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if exists (
    select 1 from public.writing_task_uploads where user_id = p_user_id
      and storage_path is not null and not (storage_path = any(p_removed_paths))
  ) then
    raise exception 'UPLOADS_CHANGED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':error-notebook', 0));
  delete from public.writing_error_patterns where user_id = p_user_id;
  delete from public.study_plan_generation_jobs where user_id = p_user_id;
  delete from public.study_plan_adjustment_transactions where user_id = p_user_id;
  delete from public.study_plan_adjustment_wallets where user_id = p_user_id;
  delete from public.study_plans where user_id = p_user_id;
  delete from public.study_plan_profiles where user_id = p_user_id;
  delete from public.writing_records where user_id = p_user_id;
  delete from public.writing_drafts where user_id = p_user_id;
  delete from public.ai_writing_question_usage where user_id = p_user_id;
  delete from public.writing_task_uploads where user_id = p_user_id;
  update public.profiles set manual_average_score = null where id = p_user_id;
end;
$$;

revoke all on function public.delete_user_learning_data(uuid, text[]) from public, anon, authenticated;
grant execute on function public.delete_user_learning_data(uuid, text[]) to service_role;

-- Enforce a recorded withdrawal at the database boundary for legacy clients
-- and direct session-authorized writes. Users can still read and erase data.
create function private.block_withdrawn_learning_writes()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (select consent_status from public.privacy_consents
      where user_id = new.user_id and consent_type = 'cross_border_transfer'
      order by created_at desc, id desc limit 1) = 'withdrawn' then
    raise exception 'TRANSFER_CONSENT_REQUIRED';
  end if;
  return new;
end;
$$;
revoke all on function private.block_withdrawn_learning_writes() from public, anon, authenticated;

create trigger block_withdrawn_writing_record
before insert or update of original_essay, evaluation, record_data on public.writing_records
for each row execute function private.block_withdrawn_learning_writes();

create trigger block_withdrawn_draft
before insert or update of draft_data on public.writing_drafts
for each row execute function private.block_withdrawn_learning_writes();

create trigger block_withdrawn_upload
before insert or update on public.writing_task_uploads
for each row execute function private.block_withdrawn_learning_writes();
