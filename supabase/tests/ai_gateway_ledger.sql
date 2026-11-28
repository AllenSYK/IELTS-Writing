begin;

do $$
declare
  actor uuid := gen_random_uuid();
  other_actor uuid := gen_random_uuid();
  v1 uuid;
  v2 uuid;
  v3 uuid;
  model_key uuid;
  scheduled uuid;
  binding uuid;
  attempt_one uuid;
  attempt_two uuid;
  duplicate_attempt uuid;
  no_usage uuid;
  legacy_call uuid;
  second_model_version uuid;
  second_model_call uuid;
  snapshot jsonb;
  target jsonb := '{"provider":"fixture","endpoint":"https://api.openai.com/v1/chat/completions","model":"m1","displayName":"Fixture"}';
  rejected boolean;
  claim record;
  config_total numeric;
begin
  insert into auth.users(id, email) values (actor, 'model-admin@example.invalid'), (other_actor, 'model-user@example.invalid');

  if has_table_privilege('anon', 'public.model_configs', 'select')
    or has_table_privilege('authenticated', 'public.ai_usage_ledger', 'select')
    or has_function_privilege('authenticated', 'public.ai_admin_snapshot()', 'execute')
    or has_function_privilege('anon', 'public.ai_begin_call(uuid,text,text,text,text,text,integer,text,text,text,uuid,integer,integer,text)', 'execute') then
    raise exception 'browser roles must not read or mutate gateway data';
  end if;

  set local role service_role;
  v1 := public.ai_change_model(actor, 'first', 'draft', p_definition => target, p_encrypted_key => 'fixture-ciphertext',
    p_input_price => 1.1234567891, p_output_price => 4.9876543219);
  select model_id into strict model_key from public.model_configs where id = v1;
  if (select count(*) from public.ai_resolve_model('essay_grading')) <> 0 then
    raise exception 'draft cannot serve traffic';
  end if;

  perform public.ai_change_model(actor, 'first', 'publish', p_version => v1);
  binding := public.ai_change_model(actor, 'binding', 'bind', p_model => model_key, p_feature => 'essay_grading');
  perform public.ai_change_model(actor, 'binding-2', 'bind', p_model => model_key, p_feature => 'essay_example');
  if (select id from public.ai_resolve_model('essay_grading')) <> v1
    or (select id from public.ai_resolve_model('essay_example')) <> v1 then
    raise exception 'both features must resolve the same version';
  end if;

  select * into claim from public.ai_begin_call(other_actor, 'essay_grading', 'op-1', 'key-1', 'member',
    'scoring', 0, 'fingerprint', 'fixture', 'm1', v1, 200, 100, 'fixture-endpoint');
  attempt_one := claim.call_id;
  if not claim.fresh or (select reserved_cny from public.ai_provider_calls where id = attempt_one)
    <> (200 * 1.1234567891 + 100 * 4.9876543219) * 0.000001 then raise exception 'reservation should use first version'; end if;

  select * into claim from public.ai_begin_call(other_actor, 'essay_grading', 'op-1', 'key-1', 'member',
    'scoring', 0, 'fingerprint', 'fixture', 'm1', v1, 200, 100, 'fixture-endpoint');
  if claim.fresh or not claim.same_input or claim.call_id <> attempt_one then raise exception 'claim must be idempotent'; end if;
  select * into claim from public.ai_begin_call(other_actor, 'essay_grading', 'op-1', 'key-1', 'member',
    'scoring', 0, 'different', 'fixture', 'm1', v1, 200, 100, 'fixture-endpoint');
  if claim.fresh or claim.same_input then raise exception 'a key cannot replay different input'; end if;

  perform public.ai_finish_call(attempt_one, 'failed', 'req-1',
    '{"prompt_tokens":6,"completion_tokens":4,"prompt_tokens_details":{"cached_tokens":3},"completion_tokens_details":{"reasoning_tokens":2}}',
    6, 4, false, true);
  perform public.ai_finish_call(attempt_one, 'succeeded', 'req-1', '{}', 999, 999, false, true);
  if (select total_cny from public.ai_usage_ledger where call_id = attempt_one)
    <> (6 * 1.1234567891 + 4 * 4.9876543219) * 0.000001 then
    raise exception 'failed attempt must settle actual tokens, without duplicating included token details';
  end if;

  select call_id into attempt_two from public.ai_begin_call(other_actor, 'essay_grading', 'op-1', 'key-1', 'member',
    'scoring', 1, 'retry', 'fixture', 'm1', v1, 200, 100, 'fixture-endpoint');
  perform public.ai_finish_call(attempt_two, 'succeeded', 'req-2', '{"billable_image_units":1}', 3, 8, true, true);
  if (select total_cny from public.ai_usage_ledger where call_id = attempt_two) is not null
    or (select reconciliation from public.ai_provider_calls where id = attempt_two) <> 'pending_reconciliation' then
    raise exception 'unverified additional fees must keep the total pending';
  end if;

  perform public.ai_reconcile_call(actor, 'invoice-2', attempt_two, 'req-2', 'invoice:2', 3, 8, 0.005, 0.004);
  perform public.ai_reconcile_call(actor, 'invoice-duplicate', attempt_two, 'req-2', 'invoice:2', 3, 8, 0.005, 0.004);
  if (select count(*) from public.admin_audit_logs where resource_id = attempt_two::text) <> 1 then
    raise exception 'reconciliation should be idempotent';
  end if;
  if (select vendor_billed_cny from public.ai_usage_ledger where call_id = attempt_two) <> 0.004
    or (select total_cny from public.ai_usage_ledger where call_id = attempt_two)
       <> 0.005 + (3 * 1.1234567891 + 8 * 4.9876543219) * 0.000001 then
    raise exception 'configured and vendor costs must remain distinct';
  end if;

  select call_id into duplicate_attempt from public.ai_begin_call(other_actor, 'essay_grading', 'op-1', 'key-1', 'member',
    'scoring', 2, 'retry-again', 'fixture', 'm1', v1, 200, 100, 'fixture-endpoint');
  perform public.ai_finish_call(duplicate_attempt, 'succeeded', 'req-2', '{}', 3, 8, false, true);
  if (select duplicate_of from public.ai_provider_calls where id = duplicate_attempt) <> attempt_two
     or exists (select 1 from public.ai_usage_ledger where call_id = duplicate_attempt) then
    raise exception 'same provider request must not be charged twice';
  end if;

  v2 := public.ai_change_model(actor, 'price', 'draft', p_model => model_key, p_version => v1,
    p_definition => target, p_input_price => 80, p_output_price => 120);
  perform public.ai_change_model(actor, 'price', 'publish', p_version => v2, p_effective => statement_timestamp() + interval '2 days');
  if (select id from public.ai_resolve_model('essay_grading')) <> v1 then raise exception 'future publish applied early'; end if;
  scheduled := public.ai_change_model(actor, 'scheduled', 'bind', p_feature => 'essay_grading', p_model => model_key,
    p_version => binding, p_effective => statement_timestamp() + interval '3 days');
  perform public.ai_change_model(actor, 'cancel-plan', 'cancel_binding', p_version => scheduled);
  perform public.ai_change_model(actor, 'cancel-plan', 'cancel_publication', p_version => v2);
  v2 := public.ai_change_model(actor, 'price-now', 'draft', p_model => model_key, p_version => v2,
    p_definition => target, p_input_price => 80, p_output_price => 120);
  perform public.ai_change_model(actor, 'price-now', 'publish', p_version => v2);
  if (select id from public.ai_resolve_model('essay_grading')) <> v2 then raise exception 'version was not published'; end if;

  select call_id into no_usage from public.ai_begin_call(other_actor, 'essay_grading', 'op-2', 'key-2', 'member',
    'scoring', 0, 'missing', 'fixture', 'm1', v2, 200, 100, 'fixture-endpoint');
  perform public.ai_finish_call(no_usage, 'cancelled', 'req-3', null, null, null, false, true);
  update public.ai_provider_calls set started_at = statement_timestamp() - interval '16 minutes' where id = no_usage;
  if (select reserved_cny from public.ai_provider_calls where id = no_usage) <> 0.028
    or exists (select 1 from public.ai_usage_ledger where call_id = no_usage) then
    raise exception 'missing usage must retain the full reservation with no zero settlement';
  end if;
  snapshot := public.ai_admin_snapshot();
  if not exists (select 1 from jsonb_array_elements(snapshot->'calls') as item
      where item->>'callId' = no_usage::text and item->>'overdue' = 'true') then
    raise exception 'overdue claims belong in the admin queue';
  end if;
  if snapshot::text like '%fixture-ciphertext%' then raise exception 'snapshot disclosed encrypted credential'; end if;
  select sum(total_cny) into config_total from public.ai_usage_ledger where call_id in (attempt_one, attempt_two);
  if not exists (select 1 from jsonb_array_elements(snapshot->'calls') as item where item->>'callId' = attempt_two::text
    and (item->>'operationTotalCny')::numeric = config_total) then raise exception 'business operation cost must sum paid calls'; end if;
  perform public.ai_reconcile_call(actor, 'invoice-3', no_usage, 'req-3', 'invoice:3', 5, 6, 0, 0.00112);
  if (select total_cny from public.ai_usage_ledger where call_id = no_usage) <> 0.00112 then
    raise exception 'later calls must use the new price';
  end if;

  v3 := public.ai_change_model(actor, 'rollback', 'rollback', p_version => v1);
  if (select id from public.ai_resolve_model('essay_grading')) <> v3
    or (select input_cny_per_million from public.model_price_versions where id = v3) <> 1.1234567891 then
    raise exception 'rollback must publish a new version with the historical price';
  end if;
  if (select total_cny from public.ai_usage_ledger where call_id = no_usage) <> 0.00112 then
    raise exception 'rollback must not recalculate history';
  end if;

  select call_id into legacy_call from public.ai_begin_call(actor, 'model_connection_test', 'legacy', 'legacy', 'operations',
    'completion', 0, 'legacy', 'fixture', 'm1', null, 100, 100, 'fixture-endpoint');
  perform public.ai_finish_call(legacy_call, 'succeeded', 'req-legacy', '{}', 1, 2, false, true);
  if exists (select 1 from public.ai_usage_ledger where call_id = legacy_call) then
    raise exception 'legacy calls without verified prices must remain unpriced';
  end if;
  perform public.ai_reconcile_call(actor, 'legacy-invoice', legacy_call, 'req-legacy', 'invoice:legacy', 1, 2, 0, 0.002, 100, 200);

  second_model_version := public.ai_change_model(actor, 'second-model', 'draft',
    p_definition => target || '{"model":"m2"}', p_encrypted_key => 'different-fixture-ciphertext',
    p_input_price => 3, p_output_price => 9);
  perform public.ai_change_model(actor, 'second-model', 'publish', p_version => second_model_version);
  perform public.ai_change_model(actor, 'second-feature', 'bind', p_feature => 'task2_prompt',
    p_model => (select model_id from public.model_configs where id = second_model_version));
  if (select id from public.ai_resolve_model('task2_prompt')) <> second_model_version then
    raise exception 'independent business must use its assigned model';
  end if;
  select call_id into second_model_call from public.ai_begin_call(other_actor, 'task2_prompt', 'op-3', 'key-3', 'member',
    'completion', 0, 'second-model', 'fixture', 'm2', second_model_version, 100, 100, 'fixture-endpoint');
  perform public.ai_finish_call(second_model_call, 'succeeded', 'req-other-model', '{}', 2, 4, false, true);
  if (select total_cny from public.ai_usage_ledger where call_id = second_model_call) <> 0.000042 then
    raise exception 'distinct model must settle with its own price';
  end if;

  rejected := false;
  begin
    perform public.ai_change_model(actor, 'bad-key-destination', 'draft', p_model => model_key, p_version => v3,
      p_definition => target || '{"endpoint":"https://api.deepseek.com/v1/chat/completions"}',
      p_input_price => 1, p_output_price => 2);
  exception when raise_exception then
    rejected := sqlerrm = 'AI_KEY_MISSING';
  end;
  if not rejected then raise exception 'a credential must not be replayed at a changed endpoint'; end if;
end $$;

rollback;
