begin;
do $$
<<fixture>>
declare
  member uuid := gen_random_uuid();
  invitee uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  qr_member uuid := gen_random_uuid();
  version uuid := gen_random_uuid();
  newer uuid := gen_random_uuid();
  wallet uuid := gen_random_uuid();
  policy uuid;
  draft uuid;
  op uuid;
  call_id uuid;
  setup_at timestamptz := clock_timestamp();
  starts timestamptz := setup_at-interval '1 day';
  ends timestamptz := starts+interval '30 days';
  inputs jsonb := '{"price":"30","stripeFee":{"amount":"1"},"qrFee":{"rate":"0.01","fixed":"0.5","fx":"2"},"infrastructure":"1","risk":"1","tax":"1","margin":"0.1","days":"30","budget":"30","includeStandard":true}';
  plan jsonb;
  state jsonb;
  amount numeric;
  recovers timestamptz;
begin
  if has_function_privilege('anon','public.ai_quota_admin_snapshot()','EXECUTE')
    or has_function_privilege('authenticated','public.ai_quota_open(uuid,text,text,jsonb,boolean,jsonb,timestamptz)','EXECUTE')
    or has_table_privilege('authenticated','public.ai_quota_operations','SELECT')
    or not has_function_privilege('service_role','public.ai_quota_admin_snapshot()','EXECUTE')
  then raise exception 'quota privileges'; end if;

  insert into auth.users(id,email) values(member,'member-quota@example.invalid'),(actor,'admin-quota@example.invalid'),(invitee,'invite-quota@example.invalid'),(qr_member,'qr-quota@example.invalid');
  insert into public.profiles(id,license_status) values(member,'active'),(invitee,'active') on conflict(id) do update set license_status='active';
  insert into public.model_configs(id,model_id,version,effective_at,definition,encrypted_api_key)
    values(version,gen_random_uuid(),1,setup_at-interval '3 days',
    '{"displayName":"fixture","enabled":true,"maxRetries":1,"maxInputTokens":1000,"maxOutputTokens":1000}','fixture'),
    (newer,gen_random_uuid(),1,setup_at-interval '3 days',
    '{"displayName":"new fixture","enabled":true,"maxRetries":0,"maxInputTokens":1000,"maxOutputTokens":1000}','fixture');
  insert into public.model_price_versions values(version,100,0),(newer,200,0);
  insert into public.ai_quota_model_bounds values(version,0.02,'fixture'),(newer,0,'fixture');
  insert into public.feature_model_bindings(feature,model_id,effective_at)
    select feature,c.model_id,setup_at-interval '2 days' from public.model_configs c
    cross join (values('essay_grading'),('task1_prompt'),('task2_prompt')) x(feature) where c.id=fixture.version;

  if (public.ai_quota_preview(inputs)->>'valid')::boolean then raise exception 'unsafe payment margin'; end if;
  if (public.ai_quota_publication_preview(inputs || '{"price":"100","budget":"0.5"}', setup_at)->>'publishable')::boolean
    then raise exception 'unfunded full exam'; end if;
  inputs := inputs || '{"price":"100"}';
  state := public.ai_quota_preview(inputs);
  if (state->>'qrBudget')::numeric<>31.50 or (state->>'stripeFee')::numeric<>1
    or (state->>'qrFee')::numeric<>2 or (state->>'five')::numeric<>0.75 or not (state->>'valid')::boolean
  then raise exception 'PFBRM / QR default %',state; end if;
  draft := (public.ai_quota_admin_change(actor,'draft','{"action":"draft","tier":"pro","inputs":null}'::jsonb ||
    jsonb_build_object('inputs',inputs))->>'versionId')::uuid;
  perform public.ai_quota_admin_change(actor,'publish',jsonb_build_object('action','publish','versionId',draft));

  -- An earlier version is selected at order time. Later versions and rollback leave it pinned.
  insert into public.ai_quota_policies(tier,inputs,effective_at) values('pro',inputs,starts-interval '2 hours') returning id into policy;
  insert into public.stripe_billing_customers(user_id,stripe_account_id,livemode,stripe_customer_id)
    values(member,'acct_quota',false,'cus_quota'),(invitee,'acct_quota',false,'cus_invitee');
  insert into public.stripe_billing_payments(checkout_session_id,payment_intent_id,stripe_customer_id,user_id,
    stripe_account_id,livemode,amount,currency,paid_at,expires_at)
    values('cs_quota','pi_quota','cus_quota',member,'acct_quota',false,1999,'cny',starts,ends),
      ('cs_old','pi_old','cus_invitee',invitee,'acct_quota',false,1999,'cny',starts,ends);
  perform public.ai_quota_record_period(jsonb_build_object('userId',member,'source','stripe_payment','sourceId','cs_quota',
    'tier','pro','channel','stripe','startsAt',starts,'endsAt',ends,'orderedAt',starts,'revenueCny','19.99','evidence','local'));
  perform public.ai_quota_record_period(jsonb_build_object('userId',invitee,'source','stripe_payment','sourceId','cs_old',
    'tier','pro','channel','qr','startsAt',starts,'endsAt',ends,'orderedAt',starts-interval '1 day','revenueCny','19.99','evidence','older'));
  if (public.ai_quota_snapshot(invitee)->>'state')<>'legacy' then raise exception 'old purchase changed'; end if;
  if public.ai_quota_open(invitee,'expired-snapshot','single_grading','[]',true,null,setup_at-interval '1 minute')->>'state'<>'inactive'
    then raise exception 'expired snapshot admitted'; end if;
  insert into public.stripe_billing_customers(user_id,stripe_account_id,livemode,stripe_customer_id)
    values(qr_member,'acct_quota',false,'cus_quota_qr');
  perform public.ai_quota_sync_stripe('stripe_payment',jsonb_build_object('user_id',qr_member,
    'checkout_session_id','cs_quota_qr','payment_intent_id','pi_quota_qr','stripe_customer_id','cus_quota_qr',
    'stripe_account_id','acct_quota','livemode',false,'amount',1999,'currency','cny'),
    jsonb_build_object('userId',qr_member,'sourceId','cs_quota_qr','orderedAt',starts,
      'tier','pro','channel','qr','revenueCny','19.99','paymentFeeCny','0.5','evidence','pi_quota_qr'));
  if (select limits.period from public.ai_quota_limits(qr_member,clock_timestamp()) limits)<>31.5
    or (select limits.l5 from public.ai_quota_limits(qr_member,clock_timestamp()) limits)<>0.7875 then
    raise exception 'verified QR bonus';
  end if;
  perform public.ai_quota_admin_change(actor,'rollback',jsonb_build_object('action','rollback','versionId',policy));
  if (select policy_id from public.ai_quota_billing_periods where source_id='cs_quota')<>policy then
    raise exception 'retroactive entitlement';
  end if;

  insert into public.ai_quota_marketing_wallets values(wallet,14,0);
  perform public.ai_quota_award_referral(wallet,'confirmed-invite',member,invitee,policy,setup_at,30);
  perform public.ai_quota_award_referral(wallet,'confirmed-invite',member,invitee,policy,setup_at,30);
  if (select committed_cny from public.ai_quota_marketing_wallets where id=wallet)<>14 then raise exception 'referral counted twice'; end if;
  begin
    perform public.ai_quota_award_referral(wallet,'over-budget-invite',member,invitee,policy,setup_at,30);
    raise exception 'referral budget skipped';
  exception when raise_exception then
    if sqlerrm<>'AI_QUOTA_MARKETING_EXHAUSTED' then raise; end if;
  end;
  perform public.ai_quota_revoke_referral('confirmed-invite',member);

  -- Seed a confirmed 0.74 CNY debit, ten minutes old.
  select a.call_id into call_id from public.ai_begin_call(member,'task1_prompt','prior','prior','member',
    'one',0,'f0','local','first',version,7400,1,'endpoint') a;
  perform public.ai_finish_call(call_id,'succeeded','prior-call','{}',7400,0,false,true);
  update public.ai_usage_ledger l set settled_at=setup_at-interval '10 minutes' where l.call_id=fixture.call_id;
  plan := jsonb_build_array(jsonb_build_object('feature','essay_grading','version',version,'calls',1,'input',1000,'output',1000));
  if public.ai_quota_plan_cost(plan)<>0.12 then raise exception 'reserve calculation'; end if;
  update public.ai_usage_ledger l set input_tokens=7500 where l.call_id=fixture.call_id;
  if public.ai_quota_open(member,'at-limit','single_grading',plan,true)->>'state'<>'rolling' then
    raise exception 'exact limit should deny';
  end if;
  update public.ai_usage_ledger l set input_tokens=7400 where l.call_id=fixture.call_id;
  state := public.ai_quota_open(member,'example','single_grading',plan,true);
  if state->>'state'<>'open' then raise exception '0.74 smooth admission %',state; end if;
  op := (state->>'id')::uuid;
  if public.ai_quota_open(member,'second','single_grading',plan,true)->>'state'<>'busy'
    or public.ai_quota_open(member,'example','single_grading',plan,true)->>'state'<>'duplicate'
  then raise exception 'parallel or duplicate admission'; end if;
  select a.call_id into call_id from public.ai_quota_claim_call(op,member,'essay_grading','example','example','member',
    'score',0,'f1','local','first',version,1000,1000,'endpoint') a;
  perform public.ai_finish_call(call_id,'succeeded','grade-call','{}',1000,0,false,true);
  perform public.ai_finish_call(call_id,'succeeded','grade-call','{}',9999,0,false,true);
  perform public.ai_quota_close(member,op);
  select sum(charge) into amount from public.ai_quota_usage(member,clock_timestamp(),starts,ends);
  if amount<>0.84 or public.ai_quota_open(member,'blocked','single_grading',plan,true)->>'state'<>'rolling'
    then raise exception 'short window overshoot / idempotent settle %',amount; end if;
  recovers := (public.ai_quota_snapshot(member)#>>'{windows,five,recoversAt}')::timestamptz;
  if recovers<>setup_at+interval '4 hours 50 minutes' then raise exception 'per-event recovery %',recovers; end if;

  update public.ai_usage_ledger l set settled_at=setup_at-interval '5 hours';
  if (public.ai_quota_snapshot(member,setup_at)#>>'{windows,five,usedPercent}')::numeric<>0
    or round((public.ai_quota_snapshot(member,setup_at)#>>'{windows,daily,usedPercent}')::numeric,3)<>56 then
    raise exception 'strict five-hour lower bound';
  end if;
  update public.ai_usage_ledger l set settled_at=setup_at-interval '24 hours';
  if (public.ai_quota_snapshot(member,setup_at)#>>'{windows,daily,usedPercent}')::numeric<>0
    or (public.ai_quota_snapshot(member,setup_at)#>>'{windows,weekly,usedPercent}')::numeric<=0 then
    raise exception 'strict daily lower bound';
  end if;
  update public.ai_usage_ledger l set settled_at=setup_at-interval '168 hours';
  if (public.ai_quota_snapshot(member,setup_at)#>>'{windows,weekly,usedPercent}')::numeric<>0 then
    raise exception 'strict weekly lower bound';
  end if;

  plan := jsonb_build_array(jsonb_build_object('feature','essay_grading','version',newer,'calls',160,'input',1000,'output',1000));
  if public.ai_quota_open(member,'too-big','mock_grading',plan,true)->>'state'<>'period' then raise exception 'hard period'; end if;
  plan := jsonb_set(plan,'{0,calls}','2');
  state := public.ai_quota_open(member,'missing-usage','mock_grading',plan,true);
  op := (state->>'id')::uuid;
  select a.call_id into call_id from public.ai_quota_claim_call(op,member,'essay_grading','example-next','missing-usage','member',
    'score',0,'f2','local','second',newer,500,1000,'endpoint') a;
  perform public.ai_finish_call(call_id,'failed','price-second','{}',null,null,false,true);
  perform public.ai_quota_close(member,op);
  select sum(held) into amount from public.ai_quota_usage(member,setup_at+interval '8 days',starts,ends);
  if amount<>0.2 then raise exception 'hold lost outside rolling window %',amount; end if;
  perform public.ai_reconcile_call(actor,'reconcile',call_id,'price-second','fixture',1000,0,0,0.2);
  select sum(held) into amount from public.ai_quota_usage(member,clock_timestamp(),starts,ends);
  if amount<>0 then raise exception 'reservation overlaps settlement %',amount; end if;

  state := public.ai_quota_open(member,'overrun','single_grading',plan,true);
  op := (state->>'id')::uuid;
  select a.call_id into call_id from public.ai_quota_claim_call(op,member,'essay_grading','unexpected','overrun','member',
    'score',0,'f3','local','second',newer,1000,1000,'endpoint') a;
  perform public.ai_finish_call(call_id,'succeeded','extra-cost','{}',1500,0,false,true);
  update public.stripe_billing_payments set risk_hold=true where checkout_session_id='cs_quota';
  -- The admitted operation can use its remaining attempt even after access is revoked.
  select a.call_id into call_id from public.ai_quota_claim_call(op,member,'essay_grading','unexpected','overrun','member',
    'score',1,'f4','local','second',newer,1000,1000,'endpoint') a;
  perform public.ai_finish_call(call_id,'cancelled',null,null,null,null,false,false);
  perform public.ai_quota_close(member,op);
  if public.ai_quota_open(member,'refund','single_grading',plan,true)->>'state'<>'inactive' then
    raise exception 'refund hold bypass';
  end if;
  update public.stripe_billing_payments set risk_hold=false where checkout_session_id='cs_quota';
  if public.ai_quota_open(member,'overrun-block','single_grading',plan,true)->>'state'<>'overrun'
    or jsonb_array_length(public.ai_quota_admin_snapshot()->'overruns')<>1 then
    raise exception 'overrun missing or allowed';
  end if;
end $$;
rollback;
