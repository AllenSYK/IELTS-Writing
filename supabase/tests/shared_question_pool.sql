begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  record_id uuid := gen_random_uuid();
  question_id text := 'Q-T2-' || repeat('e', 64);
  table_name text;
  routine_name text;
  client_role text;
begin
  foreach table_name in array array[
    'canonical_questions', 'question_identity_aliases', 'question_duplicate_candidates',
    'user_question_completions', 'user_question_completion_events',
    'question_completion_backfill_unmatched', 'shared_question_pool_events'
  ] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || table_name)::regclass);
    foreach client_role in array array['anon', 'authenticated'] loop
      assert not has_table_privilege(client_role, 'public.' || table_name, 'select,insert,update,delete');
    end loop;
    assert has_table_privilege('service_role', 'public.' || table_name, 'select');
  end loop;

  for routine_name in
    select p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'register_canonical_question', 'draw_shared_pool_question',
      'record_user_question_completion', 'shared_question_pool_admin_snapshot'
    )
  loop
    assert not has_function_privilege('anon', routine_name, 'execute');
    assert not has_function_privilege('authenticated', routine_name, 'execute');
    assert has_function_privilege('service_role', routine_name, 'execute');
  end loop;

  insert into auth.users (id) values (owner_id);
  insert into public.canonical_questions (
    canonical_question_id, short_code, fingerprint, task_type, question_type,
    source_kind, prompt_text, question_payload
  ) values (question_id, 'T2-EEEEEEEE', repeat('e', 64), 'task2', 'opinion',
    'ai_generated', 'Should towns fund public transport?', '{}');
  insert into public.question_identity_aliases (source_kind, source_question_id, canonical_question_id)
  values ('ai_generated', record_id::text, question_id);

  set local role service_role;
  insert into public.writing_records (id, user_id, task_type, title, original_essay, processing_status, record_data)
  values (record_id, owner_id, 'task2', 'Release fixture', 'An essay that can be scored.', 'failed',
    jsonb_build_object('questionId', record_id));
  assert not exists (select 1 from public.user_question_completion_events where attempt_id = record_id);

  update public.writing_records set processing_status = 'complete' where id = record_id;
  update public.writing_records set submitted_at = submitted_at where id = record_id;
  assert (select count(*) = 1 from public.pending_question_completions where writing_record_id=record_id);
  assert not exists (select 1 from public.user_question_completion_events where attempt_id = record_id);
  -- The trusted resolver feeds the same idempotent completion after proving the source.
  perform public.record_user_question_completion(owner_id,question_id,record_id,'task2');
  perform public.record_user_question_completion(owner_id,question_id,record_id,'task2');
  assert (select count(*) = 1 from public.user_question_completion_events where attempt_id = record_id);
  assert (select completion_count = 1
    from public.user_question_completions where user_id = owner_id and canonical_question_id = question_id);
end;
$$;

rollback;
