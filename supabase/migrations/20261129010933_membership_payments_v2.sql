-- Membership v2 extends the Module 03 policy and cost ledger. Historical purchases stay in place.
create table public.membership_payment_settings (
  scope text primary key,
  marketing_wallet_id uuid references public.ai_quota_marketing_wallets(id),
  referral_cap integer not null default 3 check (referral_cap between 0 and 100),
  updated_at timestamptz not null default statement_timestamp()
);

create table public.membership_qr_accounts (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  channel text not null check (channel in ('wechat_pay','alipay')),
  payee text not null check (length(payee) between 2 and 120),
  account_reference text not null check (length(account_reference) between 3 and 120),
  image_mime text not null check (image_mime in ('image/png','image/jpeg','image/webp')),
  image_base64 text not null check (length(image_base64) between 1 and 400000),
  active boolean not null default true,
  created_at timestamptz not null default statement_timestamp()
);
create unique index membership_qr_active on public.membership_qr_accounts(scope,channel) where active;

create table public.membership_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  scope text not null,
  request_id uuid not null,
  policy_id uuid not null references public.ai_quota_policies(id),
  tier text not null check (tier in ('pro','max','ultra')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'cny' check (currency = 'cny'),
  method text not null check (method in ('stripe','qr')),
  qr_account_id uuid references public.membership_qr_accounts(id),
  memo text not null unique default ('IELTS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
  created_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null,
  terms_version text not null,
  legacy_ends_at timestamptz,
  stripe_customer_id text,
  stripe_session_id text unique,
  transaction_id text,
  payment_method text,
  payment_state text not null default 'pending'
    check (payment_state in ('pending','processing','failed','paid','refunded','disputed','charged_back')),
  refunded_minor integer not null default 0 check (refunded_minor >= 0 and refunded_minor <= amount_minor),
  paid_at timestamptz,
  paid_minor integer check (paid_minor = amount_minor),
  settlement_minor bigint,
  settlement_fee_minor bigint check (settlement_fee_minor >= 0),
  settlement_currency text check (settlement_currency ~ '^[a-z]{3}$'),
  exchange_rate numeric check (exchange_rate > 0),
  conversion_fee_minor bigint check (conversion_fee_minor >= 0),
  settlement_reference text,
  qr_bonus_applied boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  observed_at timestamptz,
  last_used_at timestamptz,
  unique(user_id,request_id),
  check (expires_at > created_at),
  check ((method='qr') = (qr_account_id is not null)),
  check ((starts_at is null and ends_at is null) or (starts_at is not null and ends_at > starts_at))
);
create index membership_orders_user on public.membership_orders(user_id,scope,created_at desc);
create index membership_orders_entitlement on public.membership_orders(user_id,scope,starts_at,ends_at)
  where payment_state='paid';
create unique index membership_stripe_transaction on public.membership_orders(scope,transaction_id)
  where method='stripe' and transaction_id is not null;

create table public.membership_order_events (
  id text primary key,
  order_id uuid not null references public.membership_orders(id),
  kind text not null,
  recorded_at timestamptz not null default statement_timestamp()
);

create table public.membership_payment_proofs (
  order_id uuid primary key references public.membership_orders(id),
  transaction_id text not null check (transaction_id ~ '^[A-Za-z0-9_-]{6,120}$'),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  mime text not null check (mime in ('image/png','image/jpeg','image/webp')),
  allow_ocr boolean not null default false,
  bytes bytea check (octet_length(bytes) between 1 and 2800000),
  submitted_at timestamptz not null default statement_timestamp(),
  delete_after timestamptz not null default statement_timestamp() + interval '30 days',
  deleted_at timestamptz
);

-- An independently checked bank/merchant statement reference is globally unique within its channel.
create table public.membership_qr_receipts (
  order_id uuid primary key references public.membership_orders(id),
  scope text not null,
  channel text not null,
  transaction_id text not null,
  statement_reference text not null,
  verified_by uuid references auth.users(id) on delete set null,
  unique(scope,channel,transaction_id),
  unique(scope,channel,statement_reference)
);

create table public.membership_invite_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9A-F]{12}$')
);
create table public.membership_invites (
  invitee_id uuid primary key references auth.users(id) on delete cascade,
  inviter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default statement_timestamp(),
  check (invitee_id <> inviter_id)
);
create index membership_invites_inviter on public.membership_invites(inviter_id,created_at desc);

create table public.membership_invite_rewards (
  invitee_id uuid not null references public.membership_invites(invitee_id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  trigger_order_id uuid not null references public.membership_orders(id),
  scope text not null,
  recipient_order_id uuid references public.membership_orders(id),
  award_key text not null unique,
  created_at timestamptz not null default statement_timestamp(),
  primary key(invitee_id,recipient_id,scope)
);
create index membership_invite_rewards_recipient on public.membership_invite_rewards(recipient_id,scope,created_at);
create index membership_invite_rewards_trigger on public.membership_invite_rewards(trigger_order_id);
alter table public.ai_quota_billing_periods drop constraint ai_quota_billing_periods_source_check,
  add check (source in ('stripe','stripe_payment','membership_order')),
  add column issued_budget_cny numeric(38,16) check (issued_budget_cny > 0);

do $$
declare name text;
begin
  foreach name in array array['membership_payment_settings','membership_qr_accounts','membership_orders','membership_order_events',
    'membership_payment_proofs','membership_qr_receipts','membership_invite_codes','membership_invites','membership_invite_rewards'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',name);
    execute format('grant select,insert,update on public.%I to service_role',name);
  end loop;
end $$;

create function public.membership_create_invite_code(p_user uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  loop
    insert into public.membership_invite_codes(user_id,code)
      values(p_user,upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))) on conflict do nothing;
    exit when exists(select 1 from public.membership_invite_codes where user_id=p_user);
  end loop;
end $$;

create function public.membership_auth_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform public.membership_create_invite_code(new.id);
  -- Only the server may populate app metadata at creation. No later update changes the relationship.
  insert into public.membership_invites(invitee_id,inviter_id)
    select new.id,c.user_id from public.membership_invite_codes c
    where c.code=new.raw_app_meta_data->>'membership_invite_code' and c.user_id<>new.id
    on conflict do nothing;
  return new;
end $$;

do $$
declare existing_user uuid;
begin
  for existing_user in select id from auth.users loop
    perform public.membership_create_invite_code(existing_user);
  end loop;
end $$;
create trigger membership_auth_signup after insert on auth.users for each row execute function public.membership_auth_signup();

create function public.membership_catalog()
returns table(tier text, policy_id uuid, amount_minor integer, qr_bonus_percent numeric)
language sql stable security invoker set search_path='' as $$
  select current.tier,current.id,((current.inputs->>'price')::numeric*100)::integer,
    100*coalesce((current.inputs->>'qrBonus')::numeric,0.05)
  from (
    select distinct on (p.tier) p.* from public.ai_quota_policies p
    where p.effective_at<=statement_timestamp() order by p.tier,p.effective_at desc,p.created_at desc,p.id desc
  ) current
  where public.ai_quota_preview(current.inputs,30)->>'valid'='true'
    and (current.inputs->>'price')::numeric*100 between 1 and 99999999
    and trunc((current.inputs->>'price')::numeric*100)=(current.inputs->>'price')::numeric*100
  order by array_position(array['pro','max','ultra'],current.tier)
$$;

create function public.membership_begin_order(
  p_user uuid,p_scope text,p_request uuid,p_tier text,p_method text,p_channel text,
  p_terms text,p_legacy_ends timestamptz,p_customer text default null,p_expected_policy uuid default null
) returns public.membership_orders language plpgsql security invoker set search_path='' as $$
declare
  v_existing public.membership_orders;
  v_plan record;
  v_qr uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:'||p_user::text,0));
  if not exists(select 1 from public.profiles where id=p_user and license_status<>'suspended') then
    raise exception 'MEMBERSHIP_UNAVAILABLE';
  end if;
  select * into v_existing from public.membership_orders where user_id=p_user and request_id=p_request;
  if found then
    if (v_existing.scope,v_existing.tier,v_existing.method) is distinct from (p_scope,p_tier,p_method)
      or (p_expected_policy is not null and v_existing.policy_id<>p_expected_policy)
      or (p_method='qr' and not exists(select 1 from public.membership_qr_accounts where id=v_existing.qr_account_id and channel=p_channel))
      then raise exception 'MEMBERSHIP_ORDER_CONFLICT'; end if;
    return v_existing;
  end if;
  if p_method='qr' then
    select id into v_qr from public.membership_qr_accounts where scope=p_scope and channel=p_channel and active;
    if not found then raise exception 'MEMBERSHIP_CHANNEL_UNAVAILABLE'; end if;
  elsif p_method<>'stripe' or not exists(select 1 from public.stripe_billing_customers
    where user_id=p_user and 'test:'||stripe_account_id=p_scope and not livemode and stripe_customer_id=p_customer)
    then raise exception 'MEMBERSHIP_CHANNEL_UNAVAILABLE';
  end if;
  select * into v_plan from public.membership_catalog() c where c.tier=p_tier;
  if not found then raise exception 'MEMBERSHIP_PLAN_UNAVAILABLE'; end if;
  if p_expected_policy is not null and v_plan.policy_id<>p_expected_policy then raise exception 'MEMBERSHIP_OFFER_CHANGED'; end if;
  insert into public.membership_orders(user_id,scope,request_id,tier,policy_id,amount_minor,method,qr_account_id,
    expires_at,terms_version,legacy_ends_at,stripe_customer_id)
  values(p_user,p_scope,p_request,p_tier,v_plan.policy_id,v_plan.amount_minor,p_method,v_qr,
    date_trunc('second',statement_timestamp())+interval '45 minutes',p_terms,p_legacy_ends,p_customer)
  returning * into v_existing;
  return v_existing;
end $$;

create function public.membership_save_proof(p_user uuid,p_scope text,p_id uuid,p_tx text,p_digest text,p_mime text,p_image text,p_allow_ocr boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare v_order public.membership_orders;
begin
  select * into strict v_order from public.membership_orders where id=p_id and user_id=p_user and scope=p_scope and method='qr' for update;
  if v_order.payment_state not in ('pending','processing') or v_order.expires_at <= statement_timestamp() then
    raise exception 'MEMBERSHIP_ORDER_EXPIRED';
  end if;
  if not exists(select 1 from public.membership_payment_proofs where order_id=p_id and digest=p_digest and transaction_id=p_tx and allow_ocr=p_allow_ocr) then
    insert into public.membership_payment_proofs as proof(order_id,transaction_id,digest,mime,bytes,allow_ocr)
    values(p_id,p_tx,p_digest,p_mime,decode(p_image,'base64'),p_allow_ocr)
    on conflict (order_id) do update set transaction_id=excluded.transaction_id,digest=excluded.digest,
      mime=excluded.mime,bytes=excluded.bytes,allow_ocr=excluded.allow_ocr,submitted_at=excluded.submitted_at,delete_after=excluded.delete_after,deleted_at=null;
  end if;
  update public.membership_orders set payment_state='processing' where id=p_id;
end $$;

create function public.membership_purge_proofs()
returns void language sql security invoker set search_path='' as $$
  update public.membership_payment_proofs set bytes=null,deleted_at=statement_timestamp()
    where bytes is not null and delete_after<=statement_timestamp()
$$;

-- Recipient budgets may come from two different policies. The existing quota ledger keeps both awards,
-- shares the marketing wallet and does not free previously committed or spent amounts after a reversal.
create function public.membership_activate_invite_rewards(p_user uuid,p_scope text)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_reward record;
  v_order public.membership_orders;
  v_settings public.membership_payment_settings;
  v_amount numeric;
  v_now timestamptz := statement_timestamp();
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:'||p_user::text,0));
  select * into v_settings from public.membership_payment_settings where scope=p_scope;
  if v_settings.marketing_wallet_id is null or v_settings.referral_cap=0 then return; end if;
  select o.* into v_order from public.membership_orders o
    where (o.user_id,o.scope,o.payment_state)=(p_user,p_scope,'paid') and o.starts_at<=v_now and o.ends_at>v_now
    order by o.ends_at desc limit 1;
  if not found then return; end if;
  select round((p.inputs->>'budget')::numeric*7/(extract(epoch from (v_order.ends_at-v_order.starts_at))/86400),16)
    into v_amount from public.ai_quota_policies p where p.id=v_order.policy_id;
  for v_reward in select r.* from public.membership_invite_rewards r
    join public.membership_orders t on t.id=r.trigger_order_id and t.payment_state='paid'
    where r.recipient_id=p_user and r.scope=p_scope and r.recipient_order_id is null
    order by r.created_at,r.award_key limit v_settings.referral_cap loop
    if (select count(*) from public.membership_invite_rewards r
      where r.scope=p_scope and r.recipient_order_id=v_order.id) >= v_settings.referral_cap then return; end if;
    update public.ai_quota_marketing_wallets set committed_cny=committed_cny+v_amount
      where id=v_settings.marketing_wallet_id and committed_cny+v_amount<=budget_cny;
    if not found then return; end if;
    insert into public.ai_quota_referrals(user_id,award_key,wallet_id,policy_id,starts_at,ends_at,amount_cny)
      values(p_user,v_reward.award_key,v_settings.marketing_wallet_id,v_order.policy_id,v_now,v_order.ends_at,v_amount);
    update public.membership_invite_rewards set recipient_order_id=v_order.id
      where (invitee_id,recipient_id,scope)=(v_reward.invitee_id,p_user,p_scope);
  end loop;
end $$;

create function public.membership_apply_payment(p_id uuid,p_event text,p_kind text,p_fact jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_order public.membership_orders;
  v_policy public.ai_quota_policies;
  v_at timestamptz := (p_fact->>'paidAt')::timestamptz;
  v_now timestamptz := statement_timestamp();
  v_observed timestamptz := (p_fact->>'observedAt')::timestamptz;
  v_transaction text := p_fact->>'transactionId';
  v_phase text := p_fact->>'phase';
  v_refund integer := coalesce((p_fact->>'refundedMinor')::integer,0);
  v_net bigint := (p_fact->>'netMinor')::bigint;
  v_fee bigint := (p_fact->>'feeMinor')::bigint;
  v_currency text := p_fact->>'settlementCurrency';
  v_budget numeric;
  v_checked jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_inviter uuid;
begin
  select * into strict v_order from public.membership_orders where id=p_id;
  -- Serialize qualification and later admission for this buyer; reward activation is per recipient.
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:'||v_order.user_id::text,0));
  select * into strict v_order from public.membership_orders where id=p_id for update;
  if v_observed is null or v_phase is null or v_phase not in ('processing','failed','paid','disputed','charged_back','refunded') then
    raise exception 'MEMBERSHIP_PAYMENT_MISMATCH';
  end if;
  insert into public.membership_order_events(id,order_id,kind) values(p_event,p_id,p_kind) on conflict do nothing;
  if not found then return; end if;
  if v_phase in ('processing','failed') then
    update public.membership_orders set payment_state=v_phase,observed_at=v_observed where id=p_id and paid_at is null
      and (observed_at is null or observed_at<v_observed);
    return;
  end if;
  if (p_fact->>'currency', (p_fact->>'amountMinor')::integer)
    is distinct from (v_order.currency,v_order.amount_minor)
    or v_transaction is null or v_at is null or v_at<date_trunc('second',v_order.created_at) or v_at>v_now+interval '2 minutes'
    or (v_order.transaction_id is not null and v_order.transaction_id<>v_transaction)
    or v_refund not between 0 and v_order.amount_minor then raise exception 'MEMBERSHIP_PAYMENT_MISMATCH'; end if;
  v_refund := greatest(v_refund,v_order.refunded_minor);
  if v_refund>0 then v_phase := 'refunded';
  elsif v_order.payment_state='charged_back' then v_phase := 'charged_back';
  elsif v_order.observed_at>v_observed then v_phase := v_order.payment_state;
  end if;

  if v_order.paid_at is null then
    select * into strict v_policy from public.ai_quota_policies where id=v_order.policy_id;
    v_checked := public.ai_quota_preview(v_policy.inputs,30);
    if v_checked->>'valid'<>'true' then raise exception 'MEMBERSHIP_PLAN_UNAVAILABLE'; end if;
    v_budget := (v_checked->>'budget')::numeric;
    if v_order.method='qr' and v_currency='cny' and v_net is not null and
      v_net::numeric/100-(v_policy.inputs->>'infrastructure')::numeric-(v_policy.inputs->>'risk')::numeric
      -(v_policy.inputs->>'tax')::numeric-(v_policy.inputs->>'price')::numeric*(v_policy.inputs->>'margin')::numeric
      >= (v_checked->>'qrBudget')::numeric then
      v_budget := (v_checked->>'qrBudget')::numeric;
      v_order.qr_bonus_applied := true;
    end if;

    -- Keep any already paid/queued time. A later refund never rewrites another purchase's promise.
    select greatest(v_now,v_order.legacy_ends_at,max(ends_at)) into v_start from public.membership_orders
      where user_id=v_order.user_id and scope=v_order.scope and payment_state in ('paid','disputed')
        and id<>p_id;
    v_end := v_start+interval '720 hours';
    insert into public.ai_quota_billing_periods(user_id,source,source_id,starts_at,ends_at,ordered_at,tier,channel,
      revenue_cny,payment_fee_cny,refunded_cny,evidence,policy_id,issued_budget_cny)
    values(v_order.user_id,'membership_order',p_id::text,v_start,v_end,v_order.created_at,v_order.tier,
      case when v_order.qr_bonus_applied then 'qr' else 'stripe' end,
      v_order.amount_minor::numeric/100,case when v_currency='cny' then v_fee::numeric/100 end,
      v_refund::numeric/100,v_transaction,v_order.policy_id,v_budget);
  else
    v_start := v_order.starts_at;
    v_end := v_order.ends_at;
    update public.ai_quota_billing_periods set refunded_cny=v_refund::numeric/100,
      payment_fee_cny=case when v_currency='cny' and v_fee is not null then v_fee::numeric/100 else payment_fee_cny end
      where source='membership_order' and source_id=p_id::text and ends_at=v_end;
  end if;

  update public.membership_orders set payment_state=v_phase,transaction_id=v_transaction,
    payment_method=coalesce(p_fact->>'paymentMethod',payment_method),paid_at=coalesce(paid_at,v_at),
    paid_minor=amount_minor,settlement_minor=coalesce(v_net,settlement_minor),
    settlement_fee_minor=coalesce(v_fee,settlement_fee_minor),
    settlement_currency=coalesce(v_currency,settlement_currency),
    exchange_rate=coalesce((p_fact->>'exchangeRate')::numeric,exchange_rate),
    conversion_fee_minor=coalesce((p_fact->>'conversionFeeMinor')::bigint,conversion_fee_minor),
    settlement_reference=coalesce(p_fact->>'settlementReference',settlement_reference),
    refunded_minor=v_refund,starts_at=v_start,ends_at=v_end,qr_bonus_applied=v_order.qr_bonus_applied,
    observed_at=greatest(observed_at,v_observed)
    where id=p_id;

  if v_phase in ('refunded','charged_back') then
    update public.ai_quota_referrals a set revoked_at=v_now from public.membership_invite_rewards r
      where (r.trigger_order_id=p_id or r.recipient_order_id=p_id) and r.award_key=a.award_key and a.revoked_at is null;
  elsif v_phase='paid' and not exists(select 1 from public.membership_orders
      where user_id=v_order.user_id and scope=v_order.scope and id<>p_id and paid_at is not null
        and (paid_at,id)<(v_at,p_id))
    and not (exists(select 1 from public.stripe_billing_payments
        where user_id=v_order.user_id and 'test:'||stripe_account_id=v_order.scope and not livemode and not risk_hold)
      or exists(select 1 from public.stripe_billing_subscriptions
        where user_id=v_order.user_id and 'test:'||stripe_account_id=v_order.scope and not livemode and paid_through is not null))
    then
    select inviter_id into v_inviter from public.membership_invites where invitee_id=v_order.user_id;
    if v_inviter is not null then
      insert into public.membership_invite_rewards(invitee_id,recipient_id,trigger_order_id,scope,award_key)
        values(v_order.user_id,v_order.user_id,p_id,v_order.scope,'membership:'||p_id||':invitee'),
          (v_order.user_id,v_inviter,p_id,v_order.scope,'membership:'||p_id||':inviter')
        on conflict do nothing;
    end if;
  end if;
end $$;

create function public.membership_verify_qr(p_actor uuid,p_scope text,p_id uuid,p_action text,p_fact jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_order public.membership_orders;
  v_qr public.membership_qr_accounts;
  v_time timestamptz := (p_fact->>'paidAt')::timestamptz;
  v_tx text := p_fact->>'transactionId';
  v_reference text := p_fact->>'statementReference';
  v_fee integer := (p_fact->>'feeMinor')::integer;
  v_refund integer := (p_fact->>'refundedMinor')::integer;
  v_now timestamptz := statement_timestamp();
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='admin') then raise exception 'MEMBERSHIP_ADMIN_REQUIRED'; end if;
  select * into strict v_order from public.membership_orders where id=p_id and scope=p_scope and method='qr';
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:'||v_order.user_id::text,0));
  select * into strict v_order from public.membership_orders where id=p_id for update;
  select * into strict v_qr from public.membership_qr_accounts where id=v_order.qr_account_id;
  if p_action='confirm' then
    if v_order.paid_at is not null then
      if v_order.transaction_id=v_tx and v_order.settlement_reference=v_reference then return; end if;
      raise exception 'MEMBERSHIP_PAYMENT_MISMATCH';
    end if;
    if v_reference is null or p_fact->>'confirmed' is distinct from 'true'
      or p_fact->>'memo' is distinct from v_order.memo
      or p_fact->>'account' is distinct from v_qr.account_reference
      or p_fact->>'channel' is distinct from v_qr.channel
      or p_fact->>'currency' is distinct from 'cny'
      or (p_fact->>'amountMinor')::integer is distinct from v_order.amount_minor
      or v_time is null or v_time<v_order.created_at or v_time>=v_order.expires_at
      or v_fee is null or v_fee<0 or v_fee>v_order.amount_minor
      or not exists(select 1 from public.membership_payment_proofs where order_id=p_id and transaction_id=v_tx)
      then raise exception 'MEMBERSHIP_PAYMENT_MISMATCH'; end if;
    insert into public.membership_qr_receipts(order_id,scope,channel,transaction_id,statement_reference,verified_by)
      values(p_id,p_scope,v_qr.channel,v_tx,v_reference,p_actor);
    perform public.membership_apply_payment(p_id,'qr:'||p_id,'statement_verified',p_fact||jsonb_build_object(
      'phase','paid','observedAt',v_now,'settlementCurrency','cny','netMinor',v_order.amount_minor-v_fee,
      'paymentMethod',v_qr.channel,'settlementReference',v_reference,'refundedMinor',0));
  elsif p_action='refund' then
    if v_order.paid_at is null or v_refund is null or v_refund not between 1 and v_order.amount_minor
      or p_fact->>'confirmed' is distinct from 'true' or v_reference is null
      then raise exception 'MEMBERSHIP_PAYMENT_MISMATCH'; end if;
    perform public.membership_apply_payment(p_id,'qr-refund:'||p_id||':'||v_reference,'statement_refunded',jsonb_build_object(
      'phase','refunded','observedAt',v_now,'paidAt',v_order.paid_at,'transactionId',v_order.transaction_id,
      'amountMinor',v_order.amount_minor,'currency','cny','refundedMinor',v_refund));
  else raise exception 'MEMBERSHIP_PAYMENT_MISMATCH'; end if;
  insert into public.admin_audit_logs(admin_user_id,action,resource_type,resource_id,request_id,result,changed_fields)
    values(p_actor,'membership_qr_'||p_action,'membership_order',p_id::text,gen_random_uuid()::text,'success',
      jsonb_build_object('statementReference',v_reference));
end $$;

-- New orders share the existing rolling limits and usage calculation.
create or replace function public.ai_quota_limits(p_user uuid,p_now timestamptz,p_scope jsonb default null)
returns table(state text, starts_at timestamptz, ends_at timestamptz, l5 numeric,l24 numeric,l7 numeric,period numeric)
language plpgsql stable security invoker set search_path = '' as $$
declare
  purchased public.ai_quota_billing_periods;
  referral public.ai_quota_referrals;
  policy public.ai_quota_policies;
  checked jsonb;
  q numeric;
  days numeric;
  bonus numeric;
begin
  if exists (select 1 from public.profiles where id = p_user and license_status = 'suspended') then
    return query select 'inactive',null::timestamptz,null::timestamptz,null::numeric,null::numeric,null::numeric,null::numeric;
    return;
  end if;
  select b.* into purchased from public.ai_quota_billing_periods b
    where b.user_id = p_user and b.starts_at <= p_now and b.ends_at > p_now
    and (
      (b.source = 'stripe_payment' and exists(select 1 from public.stripe_billing_payments p
        where p.checkout_session_id = b.source_id and p.user_id = p_user and not p.risk_hold and p.expires_at = b.ends_at
        and (p_scope is null or (p.stripe_account_id,p.livemode)=(p_scope->>'account',(p_scope->>'livemode')::boolean))))
      or (b.source = 'stripe' and exists(select 1 from public.stripe_billing_subscriptions s
        where s.stripe_subscription_id = b.source_id and s.user_id = p_user and not s.risk_hold and s.paid_through >= b.ends_at
        and s.status in ('active','past_due','canceled')
        and (p_scope is null or (s.stripe_account_id,s.livemode)=(p_scope->>'account',(p_scope->>'livemode')::boolean))))
      or (b.source='membership_order' and exists(select 1 from public.membership_orders o
        where o.id::text=b.source_id and o.user_id=p_user and o.payment_state='paid'
        and (p_scope is null or o.scope=case when (p_scope->>'livemode')::boolean then 'live:' else 'test:' end || (p_scope->>'account'))))
    )
    order by b.ends_at desc,b.source,b.source_id limit 1;
  select r.* into referral from public.ai_quota_referrals r where r.user_id = p_user and r.revoked_at is null
    and r.award_key not like 'membership:%' and r.starts_at <= p_now and r.ends_at > p_now order by r.ends_at,r.award_key limit 1;
  if purchased.source_id is not null and purchased.policy_id is null then
    return query select 'legacy',null::timestamptz,null::timestamptz,null::numeric,null::numeric,null::numeric,null::numeric;
    return;
  elsif purchased.policy_id is not null then
    starts_at := purchased.starts_at;
    ends_at := purchased.ends_at;
    days := extract(epoch from (ends_at-starts_at))/86400;
    select * into strict policy from public.ai_quota_policies where id = purchased.policy_id;
    checked := public.ai_quota_preview(policy.inputs,days);
    q := coalesce(purchased.issued_budget_cny,(checked->>case when purchased.channel='qr' then 'qrBudget' else 'budget' end)::numeric);
    if purchased.source='membership_order' then
      select coalesce(sum(a.amount_cny),0) into bonus
      from public.membership_invite_rewards r
      join public.membership_orders t on t.id=r.trigger_order_id and t.payment_state='paid'
      join public.ai_quota_referrals a on a.award_key=r.award_key and a.user_id=p_user and a.revoked_at is null
      where r.recipient_id=p_user and r.recipient_order_id::text=purchased.source_id
        and a.starts_at<=p_now and a.ends_at>p_now;
    end if;
  elsif referral.policy_id is not null then
    starts_at := referral.starts_at;
    ends_at := referral.ends_at;
    days := 7;
    select * into strict policy from public.ai_quota_policies where id = referral.policy_id;
    q := referral.amount_cny;
  elsif exists(select 1 from public.ai_quota_billing_periods b where b.user_id=p_user and b.policy_id is not null
      and b.source<>'membership_order' and b.starts_at <= p_now and b.ends_at > p_now and (
        p_scope is null or (b.source='stripe_payment' and exists(select 1 from public.stripe_billing_payments p
          where p.checkout_session_id=b.source_id and (p.stripe_account_id,p.livemode)=(p_scope->>'account',(p_scope->>'livemode')::boolean)))
        or (b.source='stripe' and exists(select 1 from public.stripe_billing_subscriptions s
          where s.stripe_subscription_id=b.source_id and (s.stripe_account_id,s.livemode)=(p_scope->>'account',(p_scope->>'livemode')::boolean)))
      )) then
    return query select 'inactive',null::timestamptz,null::timestamptz,null::numeric,null::numeric,null::numeric,null::numeric;
    return;
  else
    return query select 'legacy',null::timestamptz,null::timestamptz,null::numeric,null::numeric,null::numeric,null::numeric;
    return;
  end if;
  period := q;
  l5 := least(q,q*coalesce((policy.inputs->>'five')::numeric,0.75)/days);
  l24 := least(q,q*coalesce((policy.inputs->>'daily')::numeric,1.5)/days);
  l7 := least(q,q*coalesce((policy.inputs->>'weekly')::numeric,8.4)/days);
  if purchased.source='membership_order' then
    period := period + coalesce(bonus,0);
  elsif purchased.policy_id is not null and referral.policy_id is not null then
    period := period + referral.amount_cny;
  end if;
  state := 'metered';
  return next;
end $$;

create or replace function public.ai_quota_open(p_user uuid,p_key text,p_kind text,p_plan jsonb,p_legacy_active boolean,p_scope jsonb default null,p_eligible_until timestamptz default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz;
  snapshot jsonb;
  v_id uuid;
  allowance numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || p_user::text,0));
  v_now := clock_timestamp();
  if p_legacy_active and p_scope->>'account' is not null and (p_scope->>'livemode')::boolean is false then
    perform public.membership_activate_invite_rewards(p_user,'test:'||(p_scope->>'account'));
  end if;
  snapshot := public.ai_quota_snapshot(p_user,v_now,p_scope);
  p_legacy_active := p_legacy_active and coalesce(p_eligible_until>v_now,true);
  if snapshot->>'state'='inactive' or (snapshot->>'state'='legacy' and not p_legacy_active)
    then return jsonb_build_object('state','inactive'); end if;
  if exists(select 1 from public.ai_quota_operations where user_id=p_user and operation_key=p_key) then
    return jsonb_build_object('state','duplicate');
  end if;
  if not p_legacy_active then return jsonb_build_object('state','inactive'); end if;
  if exists(select 1 from public.ai_quota_operations where user_id=p_user and closed_at is null and deadline>v_now)
    then return jsonb_build_object('state','busy'); end if;
  if snapshot->>'state'='legacy' then
    update public.ai_quota_operations set closed_at=v_now where user_id=p_user and closed_at is null;
    insert into public.ai_quota_operations(user_id,operation_key,operation_kind,plan,reserve_cny,started_at,deadline)
      values(p_user,p_key,p_kind,'[]',0,v_now,v_now+interval '10 minutes') returning id into v_id;
    return jsonb_build_object('state','legacy','id',v_id);
  end if;
  if (snapshot->>'overrun')::boolean or exists (
    select 1 from public.ai_requests r join public.ai_provider_calls c on c.request_id=r.id
    where r.user_id=p_user and r.cost_owner='member' and c.reconciliation='pending_reconciliation'
      and c.quota_bound_cny is null and c.reserved_cny is null
  ) then return jsonb_build_object('state','overrun'); end if;
  if exists(select 1 from jsonb_each(snapshot->'windows') w
    where w.key <> 'period' and (w.value->>'usedPercent')::numeric >= 100)
  then return jsonb_build_object('state','rolling'); end if;
  allowance := public.ai_quota_plan_cost(p_plan);
  if allowance is null then return jsonb_build_object('state','unbounded'); end if;
  if allowance > (snapshot->>'remainingCny')::numeric or (snapshot->>'remainingCny')::numeric <= 0 then
    return jsonb_build_object('state','period');
  end if;
  update public.ai_quota_operations set closed_at=v_now where user_id=p_user and closed_at is null and deadline<=v_now;
  insert into public.ai_quota_operations(user_id,operation_key,operation_kind,plan,reserve_cny,started_at,deadline)
    values(p_user,p_key,p_kind,p_plan,allowance,v_now,v_now+interval '10 minutes') returning id into v_id;
  return jsonb_build_object('state','open','id',v_id);
end $$;

create or replace function public.ai_quota_admin_snapshot()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with periods as (
    select b.*,p.inputs,
      coalesce(b.issued_budget_cny,case when b.channel='qr' then (p.inputs->>'budget')::numeric*(1+coalesce((p.inputs->>'qrBonus')::numeric,0.05))
        else (p.inputs->>'budget')::numeric end) budget
    from public.ai_quota_billing_periods b left join public.ai_quota_policies p on p.id=b.policy_id
    where b.ordered_at>statement_timestamp()-interval '30 days'
  ), calls as (
    select r.user_id,r.feature,r.cost_owner,c.model,c.id,c.started_at,c.reconciliation,
      l.vendor_billed_cny,l.total_cny,coalesce(l.vendor_billed_cny,l.total_cny,l.input_cny+l.output_cny,0) actual,
      coalesce(l.vendor_billed_cny,l.total_cny,l.input_cny+l.output_cny,0)>c.quota_bound_cny overrun,
      case when c.reconciliation='pending_reconciliation'
        then greatest(coalesce(c.quota_bound_cny,c.reserved_cny,0)-coalesce(l.input_cny+l.output_cny,0),0)
        else 0 end held
    from public.ai_requests r join public.ai_provider_calls c on c.request_id=r.id
    left join public.ai_usage_ledger l on l.call_id=c.id
    where c.started_at>statement_timestamp()-interval '30 days' or c.reconciliation='pending_reconciliation'
  ), totals as (
    select coalesce(sum(revenue_cny),0) revenue,coalesce(sum(payment_fee_cny),0) fees,coalesce(sum(refunded_cny),0) refunds,
      coalesce(sum((inputs->>'risk')::numeric),0) risk,coalesce(sum((inputs->>'infrastructure')::numeric),0) infrastructure,
      coalesce(sum((inputs->>'tax')::numeric),0) tax,coalesce(sum(budget),0) issued,
      count(*) filter(where payment_fee_cny is null) missing_fees,
      count(*) filter(where revenue_cny is null) missing_revenue,
      count(*) filter(where inputs is null) missing_policy
    from periods
  ), spend as (
    select coalesce(sum(actual) filter(where started_at>statement_timestamp()-interval '30 days'),0) actual,
      coalesce(sum(total_cny) filter(where started_at>statement_timestamp()-interval '30 days' and vendor_billed_cny is null),0) configured,
      coalesce(sum(vendor_billed_cny) filter(where started_at>statement_timestamp()-interval '30 days'),0) reconciled,
      coalesce(sum(held),0) held,count(*) filter(where reconciliation='pending_reconciliation') outstanding
    from calls
  )
  select jsonb_build_object(
    'policies',coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('state',
      case when p.effective_at is null then 'draft' when p.effective_at>statement_timestamp() then 'scheduled' else 'effective' end)
      order by created_at desc) from public.ai_quota_policies p),'[]'::jsonb),
    'models',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'label',m.definition->>'displayName','version',m.version,
      'extraCny',b.extra_cny::text,'evidence',b.evidence) order by m.created_at desc)
      from public.model_configs m left join public.ai_quota_model_bounds b on b.version_id=m.id
      where m.effective_at is not null and m.cancelled_at is null),'[]'::jsonb),
    'wallets',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'budget',w.budget_cny::text,'committed',w.committed_cny::text))
      from public.ai_quota_marketing_wallets w),'[]'::jsonb),
    'totals',jsonb_build_object('revenue',revenue::text,'fees',fees::text,'refunds',refunds::text,'risk',risk::text,
      'issued',(issued+coalesce((select sum(amount_cny) from public.ai_quota_referrals
        where starts_at>statement_timestamp()-interval '30 days'),0))::text,
      'configured',configured::text,'reconciled',reconciled::text,
      'reserved',(held+coalesce((select sum(greatest(o.reserve_cny-coalesce((select sum(c.quota_bound_cny)
        from public.ai_provider_calls c where c.quota_operation_id=o.id),0),0)) from public.ai_quota_operations o
        where o.closed_at is null and o.deadline>statement_timestamp()),0))::text,'outstanding',outstanding,
      'missingFees',missing_fees,'missingRevenue',missing_revenue,'missingPolicy',missing_policy,
      'contribution',case when missing_fees=0 and missing_revenue=0 and missing_policy=0 and outstanding=0
        then (revenue-fees-refunds-risk-infrastructure-tax-actual)::text end),
    'breakdown',coalesce((select jsonb_agg(to_jsonb(r)) from (select user_id,feature,model,cost_owner, sum(actual)::text cost,count(*) calls
      from calls where started_at>statement_timestamp()-interval '30 days' group by user_id,feature,model,cost_owner
      order by sum(actual) desc limit 100) r),'[]'::jsonb),
    'overruns',coalesce((select jsonb_agg(to_jsonb(r)) from (select id,user_id,model,actual::text cost,started_at
      from calls where overrun order by started_at desc limit 100) r),'[]'::jsonb))
  from totals,spend
$$;

create function public.membership_save_qr_account(p_actor uuid,p_scope text,p_channel text,p_config jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='admin') then raise exception 'MEMBERSHIP_ADMIN_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('membership-qr:'||p_scope||':'||p_channel,0));
  update public.membership_qr_accounts set active=false where scope=p_scope and channel=p_channel and active;
  if p_config is not null then
    insert into public.membership_qr_accounts(scope,channel,payee,account_reference,image_mime,image_base64)
      values(p_scope,p_channel,p_config->>'payee',p_config->>'account',p_config->>'mime',p_config->>'image');
  end if;
  insert into public.admin_audit_logs(admin_user_id,action,resource_type,resource_id,request_id,result,changed_fields)
    values(p_actor,'membership_qr_config','membership_payment_settings',p_scope,gen_random_uuid()::text,'success',
      jsonb_build_object('channel',p_channel,'active',p_config is not null));
end $$;

create function public.membership_clear_deleted_user_proofs()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.membership_payment_proofs set bytes=null,deleted_at=statement_timestamp()
    where order_id=new.id and bytes is not null;
  return new;
end $$;
create trigger membership_clear_deleted_user_proofs after update of user_id on public.membership_orders
  for each row when (old.user_id is not null and new.user_id is null)
  execute function public.membership_clear_deleted_user_proofs();

-- Hosted deployments with pg_cron purge the private bytes daily. The admin queue also runs the same purge.
do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('membership-proof-retention','15 3 * * *','select public.membership_purge_proofs()');
  end if;
end $$;

do $$
declare fn regprocedure;
begin
  foreach fn in array array[
    'public.membership_create_invite_code(uuid)'::regprocedure,'public.membership_auth_signup()'::regprocedure,
    'public.membership_catalog()'::regprocedure,
    'public.membership_begin_order(uuid,text,uuid,text,text,text,text,timestamptz,text,uuid)'::regprocedure,
    'public.membership_save_proof(uuid,text,uuid,text,text,text,text,boolean)'::regprocedure,
    'public.membership_purge_proofs()'::regprocedure,'public.membership_activate_invite_rewards(uuid,text)'::regprocedure,
    'public.membership_apply_payment(uuid,text,text,jsonb)'::regprocedure,'public.membership_verify_qr(uuid,text,uuid,text,jsonb)'::regprocedure,
    'public.membership_save_qr_account(uuid,text,text,jsonb)'::regprocedure,'public.membership_clear_deleted_user_proofs()'::regprocedure
  ] loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',fn);
    execute format('grant execute on function %s to service_role',fn);
  end loop;
end $$;
notify pgrst,'reload schema';

create function public.membership_invitation_summary(p_user uuid,p_scope text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_code text;
  v_records jsonb;
  v_now timestamptz := statement_timestamp();
begin
  perform public.membership_create_invite_code(p_user);
  if p_scope is not null then perform public.membership_activate_invite_rewards(p_user,p_scope); end if;
  select code into strict v_code from public.membership_invite_codes where user_id=p_user;
  with relationships as (
    select i.invitee_id,i.created_at,case when i.inviter_id=p_user then 'sent' else 'received' end direction
    from public.membership_invites i where i.inviter_id=p_user or i.invitee_id=p_user
    order by i.created_at desc,i.invitee_id limit 100
  ), rewards as (
    select i.*,a.starts_at,a.ends_at,case
        when a.revoked_at is not null or t.payment_state in ('refunded','charged_back') then 'revoked'
        when t.payment_state='disputed' or o.payment_state='disputed' then 'on_hold'
        when a.ends_at<=v_now then 'expired'
        when a.starts_at is not null then 'active'
        when r.trigger_order_id is not null then 'waiting_activation'
        else 'registered' end status,
      case when a.amount_cny is not null then round(least(a.amount_cny, greatest(0,spent.charge-b.issued_budget_cny-coalesce(prior.amount,0)))*100/a.amount_cny,1) end used
    from relationships i
    left join public.membership_invite_rewards r on r.invitee_id=i.invitee_id and r.recipient_id=p_user and r.scope=p_scope
    left join public.membership_orders t on t.id=r.trigger_order_id
    left join public.membership_orders o on o.id=r.recipient_order_id
    left join public.ai_quota_referrals a on a.award_key=r.award_key and a.user_id=p_user
    left join public.ai_quota_billing_periods b on b.source='membership_order' and b.source_id=o.id::text and b.ends_at=o.ends_at
    left join lateral (select sum(u.charge) charge from public.ai_quota_usage(p_user,v_now,o.starts_at,o.ends_at) u
      where u.in_period) spent on o.id is not null
    left join lateral (select sum(x.amount_cny) amount from public.membership_invite_rewards b2
      join public.ai_quota_referrals x on x.award_key=b2.award_key and x.user_id=p_user
      where b2.recipient_order_id=o.id and (x.starts_at,x.award_key)<(a.starts_at,a.award_key)) prior on o.id is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('createdAt',created_at,'direction',direction,
    'status',status,'startsAt',starts_at,'endsAt',ends_at,'usedPercent',used) order by created_at desc),'[]')
  into v_records from rewards;
  return jsonb_build_object('code',v_code,'records',v_records);
end $$;
revoke all on function public.membership_invitation_summary(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.membership_invitation_summary(uuid,text) to service_role;

create function public.membership_set_marketing(p_actor uuid,p_scope text,p_wallet uuid,p_cap integer)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='admin') then raise exception 'MEMBERSHIP_ADMIN_REQUIRED'; end if;
  insert into public.membership_payment_settings(scope,marketing_wallet_id,referral_cap)
    values(p_scope,p_wallet,p_cap) on conflict(scope) do update set
      marketing_wallet_id=excluded.marketing_wallet_id,referral_cap=excluded.referral_cap,updated_at=statement_timestamp();
  insert into public.admin_audit_logs(admin_user_id,action,resource_type,resource_id,request_id,result,changed_fields)
    values(p_actor,'membership_marketing_config','membership_payment_settings',p_scope,gen_random_uuid()::text,'success',
      jsonb_build_object('walletId',p_wallet,'referralCap',p_cap));
end $$;
revoke all on function public.membership_set_marketing(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.membership_set_marketing(uuid,text,uuid,integer) to service_role;
