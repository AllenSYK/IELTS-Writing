begin;
do $$
declare
  actor uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  saved_id uuid := gen_random_uuid();
  plan_job_id uuid := gen_random_uuid();
  draft jsonb := '{"kind":"single","task":{"essay":"original test essay","updatedAt":"2026-11-26T00:00:00Z"}}';
  next_draft jsonb := '{"kind":"single","task":{"essay":"new device edit","updatedAt":"2026-11-26T00:01:00Z"}}';
  initial_revision timestamptz;
  saved_draft jsonb;
  result jsonb;
  i integer;
begin
  insert into auth.users(id, email) values (actor, 'learning-audit@example.invalid'), (other_user, 'learning-other@example.invalid');
  insert into public.profiles(id) values (actor), (other_user) on conflict (id) do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', actor::text, true);
  if has_function_privilege('authenticated', 'public.delete_user_learning_data(uuid,text[])', 'execute')
    or has_function_privilege('anon', 'public.sync_writing_draft(text,text,jsonb,boolean,timestamptz)', 'execute') then
    raise exception 'privileged learning functions are accessible to the wrong role';
  end if;
  for i in 1..20 loop
    saved_draft := public.sync_writing_draft('draft-audit-' || i, 'task1', draft, true, null);
    if i = 1 then initial_revision := (saved_draft ->> 'updatedAt')::timestamptz; end if;
  end loop;
  begin
    perform public.sync_writing_draft('draft-audit-overflow', 'task1', draft, true, null);
    raise exception 'draft quota failed';
  exception when others then
    if sqlerrm <> 'DRAFT_LIMIT_REACHED_TASK1' then raise; end if;
  end;
  perform public.sync_writing_draft('draft-audit-1', 'task1', next_draft, false, initial_revision);
  begin
    perform public.sync_writing_draft('draft-audit-1', 'task1', draft, false, initial_revision);
    raise exception 'a stale editor overwrote a newer cloud draft';
  exception when others then
    if sqlerrm <> 'DRAFT_CONFLICT' then raise; end if;
  end;
  perform public.delete_writing_drafts(array['draft-audit-2','draft-audit-3']);
  result := public.delete_writing_drafts(array['draft-audit-2','draft-audit-3']);
  if result ->> 'used' <> '2' then raise exception 'batch retry consumed deletion quota twice'; end if;
  begin
    perform public.sync_writing_draft('draft-audit-2', 'task1', draft, true, null);
    raise exception 'a stale editor recreated a deleted draft';
  exception when others then
    if sqlerrm <> 'DRAFT_NOT_FOUND' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', other_user::text, true);
  if exists (select 1 from public.writing_drafts) then raise exception 'draft RLS leaked the other account'; end if;
  perform public.sync_writing_draft('draft-other', 'task1', draft, true, null);

  perform set_config('request.jwt.claim.sub', actor::text, true);
  if has_table_privilege('public.writing_records', 'insert') or has_table_privilege('public.writing_records', 'update') then
    raise exception 'browser role can write scores directly';
  end if;
  set local role service_role;
  insert into public.writing_records(id, user_id, task_type, title, original_essay, evaluation, record_data)
    values (saved_id, actor, 'task1', 'Regression', 'new device edit', '{"overallBand":"7"}', '{"submittedDraftId":"draft-audit-1"}');
  set local role authenticated;
  if exists (select 1 from public.writing_drafts where id = 'draft-audit-1') then
    raise exception 'successfully submitted draft was not cleaned up';
  end if;
  if (select count(*) from public.list_recent_writing_record_summaries()) <> 1 then
    raise exception 'history projection lost the saved essay';
  end if;

  set local role service_role;
  perform public.save_writing_error_occurrences(actor, saved_id, '[{"normalizedKey":"collocation:a=>b","category":"collocation","title":"搭配","exampleWrong":"a","exampleCorrect":"b"}]');
  result := public.save_writing_error_occurrences(actor, saved_id, '[{"normalizedKey":"collocation:a=>b","category":"collocation","title":"搭配","exampleWrong":"a","exampleCorrect":"b"}]');
  if result ->> 'total' <> '1' or result ->> 'extracted' <> '0' then raise exception 'retry duplicated a notebook occurrence'; end if;

  insert into public.study_plan_generation_jobs (id, user_id, job_type, status)
  values (plan_job_id, actor, 'initial_generation', 'running');
  perform public.save_generated_study_plan(
    plan_job_id, actor, date '2026-11-26', date '2026-12-23', '{}'::jsonb, '{}'::jsonb,
    '{"examDate":"2026-11-01"}'::jsonb, 'regression',
    '[{"taskType":"full_test","scheduledDate":"2026-12-01","questionId":"bank-one+bank-two","questionSource":"question_bank"}]'::jsonb
  );
  if not exists (
    select 1 from public.study_plan_tasks task join public.study_plans plan on plan.id = task.plan_id
    where task.user_id = actor and task.question_id = 'bank-one+bank-two' and plan.current_phase = 'foundation'
  ) then raise exception 'expired exam or bank mock pair was not saved correctly'; end if;

  perform public.change_learning_transfer_consent(actor, false, '20261103');
  set local role authenticated;
  begin
    perform public.sync_writing_draft('draft-revoked', 'task1', draft, true, null);
    raise exception 'withdrawal was ignored by the draft write boundary';
  exception when others then
    if sqlerrm <> 'TRANSFER_CONSENT_REQUIRED' then raise; end if;
  end;

  set local role service_role;
  perform public.delete_user_learning_data(actor, array[]::text[]);
  if exists (select 1 from public.writing_records where user_id = actor)
    or exists (select 1 from public.writing_drafts where user_id = actor)
    or exists (select 1 from public.writing_error_occurrences where user_id = actor)
    or not exists (select 1 from public.writing_drafts where user_id = other_user)
    or not exists (select 1 from public.privacy_consents where user_id = actor and consent_status = 'withdrawn') then
    raise exception 'learning data deletion was incomplete or crossed account boundaries';
  end if;
  perform public.change_learning_transfer_consent(actor, true, '20261103');
end
$$;
rollback;
