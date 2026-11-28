-- Versioned, server-only member AI budgets. Existing ledger rows remain authoritative.
create table public.ai_quota_policies (
  id uuid primary key default gen_random_uuid(),
  tier text not null check (tier in ('pro', 'max', 'ultra')),
  inputs jsonb not null,
  effective_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index ai_quota_policies_effective on public.ai_quota_policies(tier, effective_at desc)
  where effective_at is not null;

create table public.ai_quota_model_bounds (
  version_id uuid primary key references public.model_price_versions(id),
  extra_cny numeric(38,16) not null check (extra_cny >= 0),
  evidence text not null
);

-- These facts are recorded only from verified billing evidence. A missing fact preserves legacy access.
create table public.ai_quota_billing_periods (
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('stripe', 'stripe_payment')),
  source_id text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  ordered_at timestamptz not null,
  tier text not null check (tier in ('pro','max','ultra')),
  channel text not null check (channel in ('stripe','qr')),
  revenue_cny numeric(38,16) check (revenue_cny >= 0),
  payment_fee_cny numeric(38,16) check (payment_fee_cny >= 0),
  refunded_cny numeric(38,16) not null default 0 check (refunded_cny >= 0),
  evidence text not null,
  policy_id uuid references public.ai_quota_policies(id),
  primary key (source, source_id, ends_at),
  check (ends_at > starts_at and ordered_at < ends_at)
);
create index ai_quota_billing_periods_user on public.ai_quota_billing_periods(user_id, ends_at desc);

create table public.ai_quota_marketing_wallets (
  id uuid primary key default gen_random_uuid(),
  budget_cny numeric(38,16) not null check (budget_cny > 0),
  committed_cny numeric(38,16) not null default 0 check (committed_cny between 0 and budget_cny)
);

create table public.ai_quota_referrals (
  user_id uuid not null references auth.users(id) on delete cascade,
  award_key text not null,
  wallet_id uuid not null references public.ai_quota_marketing_wallets(id),
  policy_id uuid not null references public.ai_quota_policies(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  amount_cny numeric(38,16) not null check (amount_cny > 0),
  revoked_at timestamptz,
  primary key (user_id, award_key)
);
create index ai_quota_referrals_award on public.ai_quota_referrals(award_key);
create index ai_quota_referrals_active on public.ai_quota_referrals(user_id, ends_at desc) where revoked_at is null;

create table public.ai_quota_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  operation_key text not null,
  operation_kind text not null,
  plan jsonb not null,
  reserve_cny numeric(38,16) not null check (reserve_cny >= 0),
  started_at timestamptz not null,
  deadline timestamptz not null,
  closed_at timestamptz,
  unique(user_id, operation_key)
);
create unique index ai_quota_one_open on public.ai_quota_operations(user_id) where closed_at is null;
alter table public.ai_provider_calls add column quota_operation_id uuid references public.ai_quota_operations(id),
  add column quota_bound_cny numeric(38,16);
create index ai_quota_calls_operation on public.ai_provider_calls(quota_operation_id, config_version_id)
  where quota_operation_id is not null;
create index ai_quota_member_requests on public.ai_requests(user_id, started_at)
  where cost_owner = 'member';

do $$
declare name text;
begin
  foreach name in array array['ai_quota_policies','ai_quota_model_bounds','ai_quota_billing_periods',
    'ai_quota_marketing_wallets','ai_quota_referrals','ai_quota_operations'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', name);
    execute format('grant select, insert, update on public.%I to service_role', name);
  end loop;
end $$;

create function public.ai_quota_preview(p_inputs jsonb, p_days numeric default null)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
declare
  price numeric := (p_inputs->>'price')::numeric;
  overhead numeric := (p_inputs->>'infrastructure')::numeric + (p_inputs->>'risk')::numeric + (p_inputs->>'tax')::numeric;
  margin numeric := (p_inputs->>'margin')::numeric;
  days numeric := coalesce(p_days, (p_inputs->>'days')::numeric);
  budget numeric := (p_inputs->>'budget')::numeric;
  bonus numeric := coalesce((p_inputs->>'qrBonus')::numeric, 0.05);
  five numeric := coalesce((p_inputs->>'five')::numeric, 0.75);
  daily numeric := coalesce((p_inputs->>'daily')::numeric, 1.5);
  weekly numeric := coalesce((p_inputs->>'weekly')::numeric, 8.4);
  stripe_fee numeric;
  qr_fee numeric;
  safe numeric;
  qr_safe numeric;
  result jsonb;
begin
  if not coalesce(price > 0 and overhead >= 0 and (p_inputs->>'infrastructure')::numeric >= 0
    and (p_inputs->>'risk')::numeric >= 0 and (p_inputs->>'tax')::numeric >= 0
    and margin between 0 and 1 and days > 0 and days <= 366 and budget > 0 and bonus between 0 and 1
    and five > 0 and daily >= five and weekly >= daily, false) then raise exception 'AI_QUOTA_POLICY_INVALID'; end if;
  select case when fee->>'amount' is not null and (fee->>'amount')::numeric >= 0 then (fee->>'amount')::numeric
      when (fee->>'rate')::numeric between 0 and 1 and (fee->>'fixed')::numeric >= 0 and (fee->>'fx')::numeric > 0
      then price * (fee->>'rate')::numeric + (fee->>'fixed')::numeric * (fee->>'fx')::numeric end
    into stripe_fee from (select p_inputs->'stripeFee' fee) f;
  select case when fee->>'amount' is not null and (fee->>'amount')::numeric >= 0 then (fee->>'amount')::numeric
      when (fee->>'rate')::numeric between 0 and 1 and (fee->>'fixed')::numeric >= 0 and (fee->>'fx')::numeric > 0
      then price * (fee->>'rate')::numeric + (fee->>'fixed')::numeric * (fee->>'fx')::numeric end
    into qr_fee from (select p_inputs->'qrFee' fee) f;
  if stripe_fee is null or qr_fee is null then raise exception 'AI_QUOTA_POLICY_INVALID'; end if;
  safe := price - stripe_fee - overhead - price * margin;
  qr_safe := price - qr_fee - overhead - price * margin;
  result := jsonb_build_object('safe',safe,'qrSafe',qr_safe,'budget',budget,'qrBudget',budget*(1+bonus),
    'stripeFee',stripe_fee,'qrFee',qr_fee,'days',days,
    'five',least(budget,budget*five/days),'daily',least(budget,budget*daily/days),'weekly',least(budget,budget*weekly/days),
    'valid',safe > 0 and budget <= safe and qr_safe > 0 and budget*(1+bonus) <= qr_safe);
  return result;
end $$;

-- The purchased policy is pinned at the confirmed order time and never reset by reconciliation.
create function public.ai_quota_record_period(p_fact jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_source text := p_fact->>'source';
  v_id text := p_fact->>'sourceId';
  v_user uuid := (p_fact->>'userId')::uuid;
  v_start timestamptz := (p_fact->>'startsAt')::timestamptz;
  v_end timestamptz := (p_fact->>'endsAt')::timestamptz;
  v_order timestamptz := (p_fact->>'orderedAt')::timestamptz;
  v_policy uuid;
begin
  if v_source = 'stripe_payment' then
    if not exists (select 1 from public.stripe_billing_payments
      where checkout_session_id = v_id and user_id = v_user and (paid_at, expires_at) = (v_start, v_end))
    then raise exception 'AI_QUOTA_BILLING_MISMATCH'; end if;
  elsif v_source = 'stripe' then
    if not exists (select 1 from public.stripe_billing_subscriptions
      where stripe_subscription_id = v_id and user_id = v_user and paid_through = v_end)
    then raise exception 'AI_QUOTA_BILLING_MISMATCH'; end if;
  else raise exception 'AI_QUOTA_BILLING_MISMATCH';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || v_user::text, 0));
  select id into v_policy from public.ai_quota_policies where tier = p_fact->>'tier' and effective_at <= v_order
    order by effective_at desc,created_at desc,id desc limit 1;
  if coalesce((p_fact->>'standardProduct')::boolean,false) and not exists(select 1 from public.ai_quota_policies
    where id=v_policy and tier='pro' and coalesce((inputs->>'includeStandard')::boolean,false)) then v_policy := null; end if;
  if coalesce((p_fact->>'standardProduct')::boolean,false) and exists(select 1 from public.ai_quota_billing_periods
    where (source,source_id,ends_at)=(v_source,v_id,v_end)) then
    update public.ai_quota_billing_periods set
      payment_fee_cny=coalesce((p_fact->>'paymentFeeCny')::numeric,payment_fee_cny),
      revenue_cny=coalesce(revenue_cny,(p_fact->>'revenueCny')::numeric),
      refunded_cny=greatest(refunded_cny,coalesce((p_fact->>'refundedCny')::numeric,0))
    where (source,source_id,ends_at,user_id)=(v_source,v_id,v_end,v_user) returning policy_id into v_policy;
    return v_policy;
  end if;
  insert into public.ai_quota_billing_periods as prior(user_id,source,source_id,starts_at,ends_at,ordered_at,
    tier,channel,revenue_cny,payment_fee_cny,refunded_cny,evidence,policy_id)
  values(v_user,v_source,v_id,v_start,v_end,v_order,p_fact->>'tier',p_fact->>'channel',
    (p_fact->>'revenueCny')::numeric,(p_fact->>'paymentFeeCny')::numeric,
    coalesce((p_fact->>'refundedCny')::numeric,0),p_fact->>'evidence',v_policy)
  on conflict (source,source_id,ends_at) do update set
    revenue_cny = coalesce(prior.revenue_cny,excluded.revenue_cny),
    payment_fee_cny = coalesce(excluded.payment_fee_cny,prior.payment_fee_cny),
    refunded_cny = greatest(prior.refunded_cny,excluded.refunded_cny)
    where (prior.user_id,prior.starts_at,prior.ordered_at,prior.tier,prior.channel)
        = (excluded.user_id,excluded.starts_at,excluded.ordered_at,excluded.tier,excluded.channel)
      and (prior.revenue_cny is null or excluded.revenue_cny is null or prior.revenue_cny=excluded.revenue_cny)
  returning policy_id into v_policy;
  if not found then raise exception 'AI_QUOTA_BILLING_MISMATCH'; end if;
  return v_policy;
end $$;

-- Both sides of one invitation are committed under one wallet lock. Module 08 supplies qualified award keys.
create function public.ai_quota_award_referral(
  p_wallet uuid,p_award text,p_inviter uuid,p_invitee uuid,p_policy uuid,p_start timestamptz,p_base_days numeric
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  amount numeric;
  count_existing integer;
begin
  if p_inviter = p_invitee or p_award is null or length(p_award) not between 1 and 128
    or p_base_days is null or p_base_days < 7 or p_base_days > 366 then raise exception 'AI_QUOTA_REFERRAL_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-quota-referral:' || p_award,0));
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || least(p_inviter,p_invitee)::text,0));
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || greatest(p_inviter,p_invitee)::text,0));
  perform 1 from public.ai_quota_marketing_wallets where id = p_wallet for update;
  select round((inputs->>'budget')::numeric * 7 / p_base_days,16) into strict amount
    from public.ai_quota_policies where id = p_policy and effective_at <= p_start;
  select count(*) into count_existing from public.ai_quota_referrals where award_key = p_award
    and user_id in (p_inviter,p_invitee) and (wallet_id,policy_id,starts_at,amount_cny) = (p_wallet,p_policy,p_start,amount);
  if count_existing = 2 then return; end if;
  if exists(select 1 from public.ai_quota_referrals where award_key=p_award) then
    raise exception 'AI_QUOTA_REFERRAL_INVALID';
  end if;
  update public.ai_quota_marketing_wallets set committed_cny = committed_cny + 2*amount
    where id = p_wallet and committed_cny + 2*amount <= budget_cny;
  if not found then raise exception 'AI_QUOTA_MARKETING_EXHAUSTED'; end if;
  insert into public.ai_quota_referrals(user_id,award_key,wallet_id,policy_id,starts_at,ends_at,amount_cny)
    values(p_inviter,p_award,p_wallet,p_policy,p_start,p_start+interval '168 hours',amount),
      (p_invitee,p_award,p_wallet,p_policy,p_start,p_start+interval '168 hours',amount);
end $$;

create function public.ai_quota_revoke_referral(p_award text,p_user uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || p_user::text,0));
  update public.ai_quota_referrals set revoked_at = clock_timestamp()
    where award_key = p_award and user_id = p_user and revoked_at is null;
end $$;

create function public.ai_quota_limits(p_user uuid,p_now timestamptz,p_scope jsonb default null)
returns table(state text, starts_at timestamptz, ends_at timestamptz, l5 numeric,l24 numeric,l7 numeric,period numeric)
language plpgsql stable security invoker set search_path = '' as $$
declare
  purchased public.ai_quota_billing_periods;
  referral public.ai_quota_referrals;
  policy public.ai_quota_policies;
  checked jsonb;
  q numeric;
  days numeric;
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
        and s.status in ('active','past_due')
        and (p_scope is null or (s.stripe_account_id,s.livemode)=(p_scope->>'account',(p_scope->>'livemode')::boolean))))
    )
    order by b.ends_at desc,b.source,b.source_id limit 1;
  select r.* into referral from public.ai_quota_referrals r where r.user_id = p_user and r.revoked_at is null
    and r.starts_at <= p_now and r.ends_at > p_now order by r.ends_at,r.award_key limit 1;
  if purchased.source_id is not null and purchased.policy_id is null then
    return query select 'legacy',null::timestamptz,null::timestamptz,null::numeric,null::numeric,null::numeric,null::numeric;
    return;
  elsif purchased.policy_id is not null then
    starts_at := purchased.starts_at;
    ends_at := purchased.ends_at;
    days := extract(epoch from (ends_at-starts_at))/86400;
    select * into strict policy from public.ai_quota_policies where id = purchased.policy_id;
    checked := public.ai_quota_preview(policy.inputs,days);
    q := (checked->>case when purchased.channel='qr' then 'qrBudget' else 'budget' end)::numeric;
  elsif referral.policy_id is not null then
    starts_at := referral.starts_at;
    ends_at := referral.ends_at;
    days := 7;
    select * into strict policy from public.ai_quota_policies where id = referral.policy_id;
    q := referral.amount_cny;
  elsif exists(select 1 from public.ai_quota_billing_periods b where b.user_id=p_user and b.policy_id is not null
      and b.starts_at <= p_now and b.ends_at > p_now and (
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
  if purchased.policy_id is not null and referral.policy_id is not null then
    period := period + referral.amount_cny;
  end if;
  state := 'metered';
  return next;
end $$;

-- Reconciliation and admission share a per-user transaction lock.
create function public.ai_quota_lock_ledger()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid;
begin
  if tg_table_name = 'ai_usage_ledger' then
    select r.user_id into owner_id from public.ai_requests r join public.ai_provider_calls c on c.request_id=r.id
      where c.id=new.call_id and r.cost_owner='member';
  else
    select user_id into owner_id from public.ai_requests where id=new.request_id and cost_owner='member';
  end if;
  if owner_id is not null then perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || owner_id::text,0)); end if;
  return new;
end $$;
create trigger ai_quota_lock_ledger before insert or update on public.ai_usage_ledger
  for each row execute function public.ai_quota_lock_ledger();
create trigger ai_quota_lock_call before update on public.ai_provider_calls
  for each row execute function public.ai_quota_lock_ledger();

create function public.ai_quota_usage(p_user uuid,p_now timestamptz,p_start timestamptz,p_end timestamptz)
returns table(event_at timestamptz, charge numeric, held numeric, in_period boolean, overrun boolean)
language sql stable security invoker set search_path = '' as $$
  with relevant as (
    select coalesce(l.settled_at,c.ended_at,r.started_at) event_at,
      coalesce(l.vendor_billed_cny,l.total_cny,l.input_cny+l.output_cny,0) charge,
      case when c.reconciliation='pending_reconciliation'
        then greatest(coalesce(c.quota_bound_cny,c.reserved_cny,0) - coalesce(l.input_cny+l.output_cny,0),0)
        else 0 end held,
      coalesce(o.started_at,r.started_at) operation_started,
      coalesce(l.vendor_billed_cny,l.total_cny,l.input_cny+l.output_cny,0) > c.quota_bound_cny overrun
    from public.ai_requests r
    join public.ai_provider_calls c on c.request_id=r.id
    left join public.ai_usage_ledger l on l.call_id=c.id
    left join public.ai_quota_operations o on o.id=c.quota_operation_id
    where r.user_id=p_user and r.cost_owner='member'
      and (r.started_at >= least(p_start,p_now-interval '168 hours'-interval '10 minutes')
        or c.reconciliation='pending_reconciliation' or l.settled_at > p_now-interval '168 hours')
  )
  select event_at,charge,held,operation_started >= p_start and operation_started < p_end,coalesce(overrun,false)
    from relevant where event_at <= p_now
  union all
  select p_now,0,greatest(o.reserve_cny-coalesce((
    select sum(coalesce(c.quota_bound_cny,0)) from public.ai_provider_calls c where c.quota_operation_id=o.id
  ),0),0),true,false
  from public.ai_quota_operations o where o.user_id=p_user and o.closed_at is null and o.deadline>p_now
$$;

-- One snapshot is used for both admission and the public percentages.
create function public.ai_quota_snapshot(p_user uuid,p_now timestamptz default clock_timestamp(),p_scope jsonb default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  limits record;
  w record;
  total numeric;
  held_total numeric;
  period_use numeric;
  overrun boolean;
  wait_until timestamptz;
  result jsonb := '{}'::jsonb;
begin
  select * into strict limits from public.ai_quota_limits(p_user,p_now,p_scope);
  if limits.state <> 'metered' then return jsonb_build_object('state',limits.state); end if;
  select coalesce(sum(u.held),0), coalesce(sum(u.charge) filter(where u.in_period),0),
    coalesce(bool_or(u.overrun and u.in_period),false)
    into held_total,period_use,overrun from public.ai_quota_usage(p_user,p_now,limits.starts_at,limits.ends_at) u;
  period_use := period_use + held_total;
  for w in select * from (values ('five',interval '5 hours',limits.l5),('daily',interval '24 hours',limits.l24),
    ('weekly',interval '168 hours',limits.l7)) s(key,width,ceiling)
  loop
    select coalesce(sum(u.charge),0)+held_total into total
      from public.ai_quota_usage(p_user,p_now,limits.starts_at,limits.ends_at) u where u.event_at > p_now-w.width;
    -- Each debit ages out individually. A remaining hold has no known release time.
    with expirations as (
      select u.event_at+w.width expires,sum(u.charge) cost
        from public.ai_quota_usage(p_user,p_now,limits.starts_at,limits.ends_at) u
        where u.event_at > p_now-w.width and u.charge>0 group by 1
    ), projected as (
      select expires,total-sum(cost) over(order by expires) remaining from expirations
    )
    select min(expires) into wait_until from projected where remaining < w.ceiling;
    result := result || jsonb_build_object(w.key,jsonb_build_object(
      'usedPercent',least(100,total/w.ceiling*100),
      'recoversAt',case when total >= w.ceiling then wait_until end));
  end loop;
  return jsonb_build_object('state','metered','windows',result ||
    jsonb_build_object('period',jsonb_build_object('usedPercent',least(100,period_use/limits.period*100),'recoversAt',null)),
    'periodEndsAt',limits.ends_at,'remainingCny',greatest(limits.period-period_use,0)::text,'overrun',overrun,
    'busy',exists(select 1 from public.ai_quota_operations o where o.user_id=p_user and o.closed_at is null and o.deadline>p_now));
end $$;

-- Plan entries are generated by bounded business stages. Prices are loaded and calculated inside Postgres.
create function public.ai_quota_plan_cost(p_plan jsonb)
returns numeric language sql stable security invoker set search_path = '' as $$
  select case when count(*) between 1 and 12
    and count(distinct (j.feature,j.version))=count(*)
    and bool_and(b.version_id is not null and j.feature is not null and j.calls between 1 and 256
      and j.input between 1 and (c.definition->>'maxInputTokens')::integer
      and j.output between 1 and (c.definition->>'maxOutputTokens')::integer)
      then sum(j.calls * ((j.input*p.input_cny_per_million+j.output*p.output_cny_per_million)*0.000001::numeric+b.extra_cny))
    end
  from jsonb_to_recordset(p_plan) j(feature text,version uuid,calls integer,input integer,output integer)
  left join public.ai_quota_model_bounds b on b.version_id=j.version
  left join public.model_price_versions p on p.id=j.version
  left join public.model_configs c on c.id=j.version
$$;

create function public.ai_quota_open(p_user uuid,p_key text,p_kind text,p_plan jsonb,p_legacy_active boolean,p_scope jsonb default null,p_eligible_until timestamptz default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz;
  snapshot jsonb;
  v_id uuid;
  allowance numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || p_user::text,0));
  v_now := clock_timestamp();
  snapshot := public.ai_quota_snapshot(p_user,v_now,p_scope);
  p_legacy_active := p_legacy_active and coalesce(p_eligible_until>v_now,true);
  if snapshot->>'state'='inactive' or (snapshot->>'state'='legacy' and not p_legacy_active)
    then return jsonb_build_object('state','inactive'); end if;
  if exists(select 1 from public.ai_quota_operations where user_id=p_user and operation_key=p_key) then
    return jsonb_build_object('state','duplicate');
  end if;
  if not p_legacy_active and not exists(select 1 from public.ai_quota_referrals
    where user_id=p_user and starts_at<=v_now and ends_at>v_now and revoked_at is null) then
    return jsonb_build_object('state','inactive');
  end if;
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

create function public.ai_quota_close(p_user uuid,p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || p_user::text,0));
  update public.ai_quota_operations set closed_at=clock_timestamp() where user_id=p_user and id=p_id and closed_at is null;
end $$;

create function public.ai_quota_claim_call(
  p_quota_operation uuid,p_user uuid,p_feature text,p_operation text,p_key text,p_owner text,
  p_step text,p_retry integer,p_fingerprint text,p_provider text,p_model text,
  p_version uuid,p_input_limit integer,p_output_limit integer,p_connection_scope text
) returns table(call_id uuid,fresh boolean,same_input boolean,needs_extra boolean)
language plpgsql security invoker set search_path = '' as $$
declare
  op public.ai_quota_operations;
  entry record;
  claim record;
  bound numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-quota:' || p_user::text,0));
  select * into strict op from public.ai_quota_operations where id=p_quota_operation and user_id=p_user
    and operation_key=p_key and closed_at is null and deadline>clock_timestamp();
  select * into strict entry from jsonb_to_recordset(op.plan) j(feature text,version uuid,calls integer,input integer,output integer)
    where j.feature=p_feature and j.version=p_version;
  if p_owner<>'member' or p_input_limit not between 1 and entry.input or p_output_limit not between 1 and entry.output
    then raise exception 'AI_QUOTA_CALL_OUTSIDE_PLAN'; end if;
  select * into strict claim from public.ai_begin_call(p_user,p_feature,p_operation,p_key,p_owner,
    p_step,p_retry,p_fingerprint,p_provider,p_model,p_version,p_input_limit,p_output_limit,p_connection_scope);
  if claim.fresh then
    if (select count(*) from public.ai_provider_calls c join public.ai_requests r on r.id=c.request_id
      where c.quota_operation_id=op.id and c.config_version_id=p_version and r.feature=p_feature) >= entry.calls
      then raise exception 'AI_QUOTA_CALL_OUTSIDE_PLAN'; end if;
    select (entry.input*p.input_cny_per_million+entry.output*p.output_cny_per_million)*0.000001::numeric+b.extra_cny
      into strict bound from public.model_price_versions p join public.ai_quota_model_bounds b on b.version_id=p.id
      where p.id=p_version;
    update public.ai_provider_calls set quota_operation_id=op.id,quota_bound_cny=bound where id=claim.call_id;
  end if;
  return query select claim.call_id,claim.fresh,claim.same_input,b.extra_cny>0
    from public.ai_quota_model_bounds b where b.version_id=p_version;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'ai_quota_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',f);
    execute format('grant execute on function %s to service_role',f);
  end loop;
end $$;

create function public.ai_quota_publication_preview(p_inputs jsonb,p_effective timestamptz)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with features(feature, stages, max_output) as (values ('essay_grading',12,4800),('task1_prompt',2,4000),('task2_prompt',2,4000)),
  configured as (
    select f.feature,c.id version,
      case when f.feature='essay_grading' then f.stages*(1+(c.definition->>'maxRetries')::integer)
        else f.stages*least(2,1+(c.definition->>'maxRetries')::integer) end calls,
      (c.definition->>'maxInputTokens')::integer input,
      least(f.max_output,(c.definition->>'maxOutputTokens')::integer) output
    from features f
    join lateral (
      select m.* from public.feature_model_bindings b
      join lateral (
        select cc.* from public.model_configs cc where cc.model_id=b.model_id and cc.effective_at<=p_effective
          and cc.cancelled_at is null order by cc.effective_at desc,cc.version desc limit 1
      ) m on true
      where b.feature=f.feature and b.effective_at<=p_effective and b.cancelled_at is null
      order by b.effective_at desc,b.created_at desc,b.id desc limit 1
    ) c on (c.definition->>'enabled')::boolean
  ), price as (
    select public.ai_quota_plan_cost(coalesce(jsonb_agg(to_jsonb(configured)) filter(where feature='essay_grading'),'[]'::jsonb)) mock_grading,
      case when count(*) filter(where feature like 'task%')=2 then
        public.ai_quota_plan_cost(jsonb_agg(to_jsonb(configured)) filter(where feature like 'task%')) end mock_preparation
    from configured
  ), preview as (select public.ai_quota_preview(p_inputs) sizing)
  select sizing || jsonb_build_object('mockGrading',mock_grading,'mockPreparation',mock_preparation,
    'mockGradingEstimate',floor((sizing->>'budget')::numeric/nullif(mock_grading,0)),
    'mockPreparationEstimate',floor((sizing->>'budget')::numeric/nullif(mock_preparation,0)),
    'publishable',
    (sizing->>'valid')::boolean and coalesce(mock_grading <= (sizing->>'budget')::numeric
      and mock_preparation <= (sizing->>'budget')::numeric,false))
  from price,preview
$$;

create function public.ai_quota_admin_change(p_actor uuid,p_request_id text,p_change jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  action text := p_change->>'action';
  v_id uuid := (p_change->>'versionId')::uuid;
  v_tier text := p_change->>'tier';
  v_inputs jsonb := p_change->'inputs';
  v_effective timestamptz := coalesce((p_change->>'effectiveAt')::timestamptz,statement_timestamp());
  version public.ai_quota_policies;
  result jsonb;
begin
  if coalesce((v_inputs->>'includeStandard')::boolean,false) and action='draft' and v_tier<>'pro' then
    raise exception 'AI_QUOTA_POLICY_INVALID';
  end if;
  if action = 'preview' then return public.ai_quota_publication_preview(v_inputs,v_effective);
  elsif action = 'draft' then
    perform public.ai_quota_preview(v_inputs);
    insert into public.ai_quota_policies(tier,inputs) values(v_tier,v_inputs) returning id into v_id;
  elsif action in ('publish','rollback') then
    select * into strict version from public.ai_quota_policies where id=v_id for update;
    if (action='publish' and version.effective_at is not null)
      or (action='rollback' and (version.effective_at is null or version.effective_at>statement_timestamp()))
      or v_effective<statement_timestamp() then raise exception 'AI_QUOTA_VERSION_CONFLICT'; end if;
    perform pg_advisory_xact_lock(hashtextextended('ai-quota-policy:'||version.tier,0));
    result := public.ai_quota_publication_preview(version.inputs,v_effective);
    if not (result->>'publishable')::boolean then raise exception 'AI_QUOTA_NOT_PUBLISHABLE'; end if;
    if action='publish' then
      update public.ai_quota_policies set effective_at=v_effective where id=v_id;
    else
      insert into public.ai_quota_policies(tier,inputs,effective_at) values(version.tier,version.inputs,v_effective)
        returning id into v_id;
    end if;
  elsif action='model_bound' then
    insert into public.ai_quota_model_bounds as b(version_id,extra_cny,evidence)
      values(v_id,(p_change->>'extraCny')::numeric,p_change->>'evidence') on conflict(version_id) do nothing;
    if not found and not exists(select 1 from public.ai_quota_model_bounds b where b.version_id=v_id
      and b.extra_cny=(p_change->>'extraCny')::numeric and b.evidence=p_change->>'evidence')
    then raise exception 'AI_QUOTA_VERSION_CONFLICT'; end if;
  elsif action='record_period' then
    v_id := public.ai_quota_record_period(p_change->'fact');
  elsif action='marketing_wallet' then
    insert into public.ai_quota_marketing_wallets(budget_cny) values((p_change->>'budgetCny')::numeric) returning id into v_id;
  else raise exception 'AI_QUOTA_POLICY_INVALID';
  end if;
  insert into public.admin_audit_logs(admin_user_id,action,resource_type,resource_id,request_id,result,changed_fields)
    values(p_actor,'ai_quota_'||action,'ai_quota',coalesce(v_id::text,p_change->'fact'->>'sourceId'),p_request_id,'success',
      jsonb_strip_nulls(jsonb_build_object('sourceVersionId',p_change->>'versionId','effectiveAt',
        case when action in ('publish','rollback') then v_effective end,'evidence',p_change->>'evidence')));
  return jsonb_build_object('versionId',v_id,'preview',result);
end $$;

create function public.ai_quota_admin_snapshot()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with periods as (
    select b.*,p.inputs,
      case when b.channel='qr' then (p.inputs->>'budget')::numeric*(1+coalesce((p.inputs->>'qrBonus')::numeric,0.05))
        else (p.inputs->>'budget')::numeric end budget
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

revoke all on function public.ai_quota_publication_preview(jsonb,timestamptz),
  public.ai_quota_admin_change(uuid,text,jsonb),public.ai_quota_admin_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.ai_quota_publication_preview(jsonb,timestamptz),
  public.ai_quota_admin_change(uuid,text,jsonb),public.ai_quota_admin_snapshot() to service_role;

-- Extend the existing signed-event persistence transaction without changing checkout or entitlement rules.
create function public.ai_quota_sync_stripe(p_source text,p_snapshot jsonb,p_fact jsonb default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  payment public.stripe_billing_payments;
begin
  if p_source='stripe_payment' then
    perform public.sync_stripe_payment(p_snapshot);
    if p_fact is null or p_fact='null'::jsonb then return; end if;
    select * into strict payment from public.stripe_billing_payments where checkout_session_id=p_snapshot->>'checkout_session_id';
    p_fact := p_fact || jsonb_build_object('startsAt',payment.paid_at,'endsAt',payment.expires_at);
  elsif p_source='stripe' then
    perform public.sync_stripe_subscription(p_snapshot);
    if p_fact is null or p_fact='null'::jsonb then return; end if;
    if not exists(select 1 from public.stripe_billing_subscriptions where stripe_subscription_id=p_fact->>'sourceId'
      and user_id=(p_fact->>'userId')::uuid and paid_through=(p_fact->>'endsAt')::timestamptz) then return; end if;
  else raise exception 'AI_QUOTA_BILLING_MISMATCH';
  end if;
  perform public.ai_quota_record_period(p_fact || jsonb_build_object('source',p_source,'standardProduct',true));
end $$;
revoke all on function public.ai_quota_sync_stripe(text,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.ai_quota_sync_stripe(text,jsonb,jsonb) to service_role;
