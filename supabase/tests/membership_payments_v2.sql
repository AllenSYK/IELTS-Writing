begin;
do $$
declare
  inviter uuid := '00000000-0000-4000-8000-000000000081';
  buyer uuid := '00000000-0000-4000-8000-000000000082';
  admin_user uuid := '00000000-0000-4000-8000-000000000083';
  other_user uuid := '00000000-0000-4000-8000-000000000084';
  wallet uuid;
  invite_code text;
  pro_policy uuid;
  max_policy uuid;
  inviter_order public.membership_orders;
  buyer_order public.membership_orders;
  queued_order public.membership_orders;
  duplicate_order public.membership_orders;
  now_at timestamptz := statement_timestamp();
  env text := 'test:acct_test_module08';
  scope jsonb := '{"account":"acct_test_module08","livemode":false}';
  inputs jsonb := '{"price":"30","stripeFee":{"amount":"0.50"},"qrFee":{"amount":"0.40"},"infrastructure":"1","risk":"1","margin":"0.20","tax":"1","days":"30","budget":"12"}';
  statement jsonb;
  payment jsonb;
  balance numeric;
  reward_state text;
begin
  if has_table_privilege('authenticated','public.membership_payment_proofs','SELECT')
    or has_table_privilege('anon','public.membership_orders','UPDATE')
    or has_function_privilege('authenticated','public.membership_apply_payment(uuid,text,text,jsonb)','EXECUTE') then
    raise exception 'financial writes or proof exposed';
  end if;
  insert into auth.users(id,email) values (inviter,'inviter@example.invalid') on conflict (id) do nothing;
  select code into strict invite_code from public.membership_invite_codes where user_id=inviter;
  insert into auth.users(id,email,raw_app_meta_data) values
    (buyer,'buyer@example.invalid',jsonb_build_object('membership_invite_code',invite_code));
  insert into auth.users(id,email,raw_user_meta_data) values
    (other_user,'other@example.invalid',jsonb_build_object('membership_invite_code',invite_code)),
    (admin_user,'admin@example.invalid','{}');
  insert into public.profiles(id,license_status,role) values
    (inviter,'inactive','user'),(buyer,'inactive','user'),(other_user,'inactive','user'),(admin_user,'inactive','admin')
  on conflict (id) do update set license_status=excluded.license_status,role=excluded.role;
  if (select inviter_id from public.membership_invites where invitee_id=buyer) is distinct from inviter
    or exists(select 1 from public.membership_invites where invitee_id=other_user) then
    raise exception 'registration does not enforce trusted metadata';
  end if;
  perform public.membership_create_invite_code(inviter);
  if (select code from public.membership_invite_codes where user_id=inviter)<>invite_code then
    raise exception 'invite code changed after reread';
  end if;

  insert into public.ai_quota_policies(tier,effective_at,inputs) values ('pro',now_at-interval '1 day',inputs)
    returning id into pro_policy;
  insert into public.ai_quota_policies(tier,effective_at,inputs)
    values ('max',now_at-interval '1 day',inputs||'{"price":"60","budget":"24"}')
    returning id into max_policy;
  insert into public.ai_quota_policies(tier,effective_at,inputs) values
    ('ultra',now_at-interval '1 day',inputs||'{"price":"120","budget":"48"}');
  if (select array_agg(tier) from public.membership_catalog())<>array['pro','max','ultra'] then raise exception 'three tiers'; end if;
  if public.ai_quota_open(buyer,'unpaid','test','[]',false,scope)->>'state'<>'inactive' then raise exception 'unpaid AI allowed'; end if;

  insert into public.ai_quota_marketing_wallets(budget_cny) values(20) returning id into wallet;
  insert into public.membership_payment_settings(scope,marketing_wallet_id,referral_cap) values(env,wallet,1);
  perform public.membership_save_qr_account(admin_user,env,'alipay',
    '{"payee":"Fixture Merchant","account":"merchant-A","mime":"image/png","image":"eA=="}');
  select * into inviter_order from public.membership_begin_order(inviter,env,gen_random_uuid(),'pro','qr','alipay','test-terms',null);
  perform public.membership_save_proof(inviter,env,inviter_order.id,'trade_A01',repeat('a',64),'image/png','eA==',false);
  if (select starts_at from public.membership_orders where id=inviter_order.id) is not null
    or exists(select 1 from public.ai_quota_billing_periods where source_id=inviter_order.id::text) then
    raise exception 'proof directly granted an entitlement';
  end if;
  statement := jsonb_build_object('paidAt',now_at,'confirmed',true,'statementReference','merchant-line-A1',
    'account','merchant-A','channel','alipay','currency','cny','memo',inviter_order.memo,
    'amountMinor',3000,'feeMinor',40,'transactionId','trade_A01');
  begin
    perform public.membership_save_proof(other_user,env,inviter_order.id,'forged01',repeat('b',64),'image/png','eA==',true);
    raise exception 'foreign user could replace proof';
  exception when no_data_found then null;
  end;
  for payment in select jsonb_build_object('account','wrong-account')
    union all select '{"amountMinor":2000}'::jsonb union all select '{"memo":"old-receipt"}'::jsonb
    union all select '{"confirmed":false}'::jsonb union all select jsonb_build_object('paidAt',now_at-interval '1 day')
    union all select jsonb_build_object('paidAt',inviter_order.expires_at)
    union all select '{"currency":"gbp"}'::jsonb union all select '{"channel":"wechat_pay"}'::jsonb loop
    begin
      perform public.membership_verify_qr(admin_user,env,inviter_order.id,'confirm',statement||payment);
      raise exception 'incorrect statement accepted';
    exception when raise_exception then
      if sqlerrm<>'MEMBERSHIP_PAYMENT_MISMATCH' then raise; end if;
    end;
  end loop;
  perform public.membership_verify_qr(admin_user,env,inviter_order.id,'confirm',statement);
  perform public.membership_verify_qr(admin_user,env,inviter_order.id,'confirm',statement);
  select * into inviter_order from public.membership_orders where id=inviter_order.id;
  if inviter_order.payment_state<>'paid' or inviter_order.ends_at-inviter_order.starts_at<>interval '720 hours'
    or not inviter_order.qr_bonus_applied or inviter_order.settlement_minor<>2960 then
    raise exception 'verified QR does not create promised term and reward';
  end if;
  select period into balance from public.ai_quota_limits(inviter,now_at,scope);
  if balance<>12.6 then raise exception 'module 03 QR quota sizing incorrect: %',balance; end if;

  perform public.membership_save_qr_account(admin_user,env,'alipay',
    '{"payee":"Fixture Merchant 2","account":"merchant-B","mime":"image/png","image":"eA=="}');
  select * into duplicate_order from public.membership_begin_order(other_user,env,gen_random_uuid(),'pro','qr','alipay','test-terms',null);
  perform public.membership_save_proof(other_user,env,duplicate_order.id,'trade_A01',repeat('a',64),'image/png','eA==',false);
  begin
    perform public.membership_verify_qr(admin_user,env,duplicate_order.id,'confirm',
      statement||jsonb_build_object('account','merchant-B','memo',duplicate_order.memo));
    raise exception 'QR transaction replay succeeded';
  exception when unique_violation then null;
  end;
  perform public.membership_save_proof(other_user,env,duplicate_order.id,'trade_B01',repeat('c',64),'image/png','eA==',true);
  perform public.membership_verify_qr(admin_user,env,duplicate_order.id,'confirm',statement||
    jsonb_build_object('account','merchant-B','memo',duplicate_order.memo,'transactionId','trade_B01',
      'statementReference','merchant-line-B1','feeMinor',1000));
  if (select qr_bonus_applied from public.membership_orders where id=duplicate_order.id) then
    raise exception 'QR reward broke the margin floor';
  end if;

  insert into public.stripe_billing_customers(user_id,stripe_account_id,livemode,stripe_customer_id)
    values(buyer,'acct_test_module08',false,'cus_test_membership_v2');
  select * into buyer_order from public.membership_begin_order(buyer,env,gen_random_uuid(),'max','stripe',null,'test-terms',
    null,'cus_test_membership_v2');
  insert into public.ai_quota_policies(tier,effective_at,inputs)
    values ('max',now_at,inputs||'{"price":"80","budget":"30"}');
  if (select id from public.membership_begin_order(buyer,env,buyer_order.request_id,'max','stripe',null,'test-terms',null,'cus_test_membership_v2'))
      <>buyer_order.id then raise exception 'start request is not idempotent'; end if;
  begin
    perform public.membership_begin_order(buyer,env,gen_random_uuid(),'max','stripe',null,'test-terms',null,'cus_test_membership_v2',max_policy);
    raise exception 'a stale displayed price was accepted for a new order';
  exception when raise_exception then
    if sqlerrm<>'MEMBERSHIP_OFFER_CHANGED' then raise; end if;
  end;
  perform public.membership_apply_payment(buyer_order.id,'stripe-async-1','completed',jsonb_build_object('phase','processing','observedAt',now_at));
  perform public.membership_apply_payment(buyer_order.id,'stripe-async-2','failed',jsonb_build_object('phase','failed','observedAt',now_at+interval '1 second'));
  if (select payment_state from public.membership_orders where id=buyer_order.id)<>'failed'
    or exists(select 1 from public.membership_invite_rewards where trigger_order_id=buyer_order.id) then
    raise exception 'asynchronous failure granted access or rewards';
  end if;
  payment := jsonb_build_object('phase','paid','observedAt',now_at+interval '2 seconds','paidAt',now_at,
    'transactionId','pi_1','amountMinor',6000,'currency','cny','feeMinor',45,'netMinor',244,'settlementCurrency','gbp','exchangeRate',0.05);
  perform public.membership_apply_payment(buyer_order.id,'stripe-paid-1','async_success',payment);
  perform public.membership_apply_payment(buyer_order.id,'stripe-paid-1','async_success',payment);
  select * into buyer_order from public.membership_orders where id=buyer_order.id;
  if buyer_order.policy_id<>max_policy or buyer_order.amount_minor<>6000 or buyer_order.settlement_currency<>'gbp'
    or buyer_order.settlement_fee_minor<>45
    or (select count(*) from public.ai_quota_billing_periods where source_id=buyer_order.id::text)<>1 then
    raise exception 'pinned price/version, settlement fields or atomic period lost';
  end if;
  select period into balance from public.ai_quota_limits(buyer,now_at,scope);
  if balance<>24 then raise exception 'base budget incorrect: %',balance; end if;
  update public.ai_quota_marketing_wallets set budget_cny=1 where id=wallet;
  perform public.membership_activate_invite_rewards(buyer,env);
  perform public.membership_activate_invite_rewards(inviter,env);
  if (select committed_cny from public.ai_quota_marketing_wallets where id=wallet)<>0
    or exists(select 1 from public.membership_invite_rewards where trigger_order_id=buyer_order.id and recipient_order_id is not null)
    then raise exception 'reward exceeded marketing budget'; end if;
  update public.ai_quota_marketing_wallets set budget_cny=20 where id=wallet;
  perform public.membership_activate_invite_rewards(buyer,env);
  perform public.membership_activate_invite_rewards(inviter,env);
  perform public.membership_activate_invite_rewards(inviter,env);
  if (select committed_cny from public.ai_quota_marketing_wallets where id=wallet)<>8.4 then
    raise exception 'double credit or recipient tier calculation incorrect';
  end if;
  select period into balance from public.ai_quota_limits(inviter,now_at,scope);
  if balance<>15.4 then raise exception 'inviter budget not added: %',balance; end if;
  select period into balance from public.ai_quota_limits(buyer,now_at,scope);
  if balance<>29.6 then raise exception 'invitee budget not added: %',balance; end if;
  if exists(select 1 from public.ai_quota_limits(buyer,now_at,'{"account":"different","livemode":false}') where state='metered')
    or exists(select 1 from public.ai_quota_limits(buyer,buyer_order.ends_at,scope) where state='metered') then
    raise exception 'cross-scope or end-boundary leakage';
  end if;

  perform public.membership_apply_payment(buyer_order.id,'stripe-dispute-open','charge_dispute',
    payment||jsonb_build_object('phase','disputed','observedAt',now_at+interval '3 seconds'));
  select period into balance from public.ai_quota_limits(inviter,now_at,scope);
  if balance<>12.6 then raise exception 'dispute did not freeze related reward'; end if;
  perform public.membership_apply_payment(buyer_order.id,'stripe-dispute-won','charge_dispute',
    payment||jsonb_build_object('phase','paid','observedAt',now_at+interval '4 seconds'));
  perform public.membership_apply_payment(buyer_order.id,'stripe-dispute-delayed','charge_dispute',
    payment||jsonb_build_object('phase','disputed','observedAt',now_at+interval '3 seconds'));
  if (select payment_state from public.membership_orders where id=buyer_order.id)<>'paid' then
    raise exception 'old dispute displaced newer resolution';
  end if;

  select * into queued_order from public.membership_begin_order(buyer,env,gen_random_uuid(),'ultra','stripe',null,
    'test-terms',null,'cus_test_membership_v2');
  perform public.membership_apply_payment(queued_order.id,'stripe-next','completed',
    payment||'{"amountMinor":12000,"transactionId":"pi_2"}');
  if (select starts_at from public.membership_orders where id=queued_order.id)<>buyer_order.ends_at then
    raise exception 'renewal/upgrade consumed existing paid days';
  end if;
  perform public.membership_apply_payment(buyer_order.id,'stripe-first-refund','refund',
    payment||jsonb_build_object('phase','refunded','refundedMinor',100,'observedAt',now_at+interval '5 seconds'));
  perform public.membership_apply_payment(buyer_order.id,'stripe-stale-paid','completed',
    payment||jsonb_build_object('observedAt',now_at+interval '6 seconds'));
  if (select payment_state from public.membership_orders where id=buyer_order.id)<>'refunded'
    or (select committed_cny from public.ai_quota_marketing_wallets where id=wallet)<>8.4 then
    raise exception 'refund not terminal or marketing spend discarded';
  end if;
  reward_state := public.membership_invitation_summary(inviter,env)->'records'->0->>'status';
  if reward_state<>'revoked' then raise exception 'invite refund was not visible: %',reward_state; end if;
  select period into balance from public.ai_quota_limits(inviter,now_at,scope);
  if balance<>12.6 then raise exception 'unused referral amount was not removed after refund'; end if;
  perform public.membership_verify_qr(admin_user,env,duplicate_order.id,'refund',
    '{"statementReference":"qr-refund-loopback","confirmed":true,"refundedMinor":3000}');
  if (select payment_state from public.membership_orders where id=duplicate_order.id)<>'refunded' then
    raise exception 'QR statement refund not applied';
  end if;
  update public.membership_payment_proofs set delete_after=now_at-interval '1 second' where order_id=duplicate_order.id;
  perform public.membership_purge_proofs();
  if exists(select 1 from public.membership_payment_proofs where order_id=duplicate_order.id and (bytes is not null or deleted_at is null))
    or (select transaction_id from public.membership_qr_receipts where order_id=duplicate_order.id)<>'trade_B01' then
    raise exception 'retention removed evidence identity or did not clear image';
  end if;
end $$;
rollback;
