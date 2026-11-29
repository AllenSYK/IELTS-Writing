-- Membership rights are independent of Stripe orders. Never create fictional
-- payments/subscriptions when an administrator grants access.
create table public.membership_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('admin', 'migration')),
  plan text not null default 'standard',
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  duration_days integer check (duration_days between 1 and 3650),
  reason text not null check (length(btrim(reason)) between 2 and 500),
  granted_by uuid references auth.users(id) on delete set null,
  request_id uuid unique,
  legacy_activation_id uuid unique references public.license_activations(id),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  check (expires_at > starts_at),
  check ((source = 'admin' and request_id is not null and duration_days is not null)
    or (source = 'migration' and legacy_activation_id is not null))
);
create index membership_entitlements_access_idx on public.membership_entitlements(user_id, expires_at desc);
create index membership_entitlements_created_idx on public.membership_entitlements(created_at desc, id);
create index membership_entitlements_granted_by_idx on public.membership_entitlements(granted_by);
alter table public.membership_entitlements enable row level security;
revoke all on public.membership_entitlements from public, anon, authenticated;
grant select, insert, update, delete on public.membership_entitlements to service_role;

-- Reproduce the previously effective access snapshot, including its earliest
-- limit, to the microsecond. Original rows remain as a read-only archive.
insert into public.membership_entitlements (
  user_id, source, plan, starts_at, expires_at, reason, legacy_activation_id, last_used_at
)
select p.id, 'migration', a.plan, least(a.activated_at, now()),
  least(p.license_expires_at, a.expires_at, a.code_expires_at),
  '原有会员权益等时长转换', a.id, a.last_used_at
from public.profiles p
join lateral (
  select a.*, c.plan, c.status as code_status, c.expires_at as code_expires_at
  from public.license_activations a join public.license_codes c on c.id = a.license_id
  where a.user_id = p.id and a.status = 'active' and a.expires_at > now()
  order by a.expires_at desc, a.id limit 1
) a on true
where p.role <> 'admin' and p.license_status = 'active' and p.license_expires_at > now()
  and a.code_status not in ('disabled', 'expired', 'revoked')
  and (a.code_expires_at is null or a.code_expires_at > now())
  and exists (select 1 from auth.users u where u.id = p.id and u.deleted_at is null)
on conflict (legacy_activation_id) do nothing;

-- One indexed read for user-facing authorization; no activation code lookup.
create function public.get_membership_access_state(p_user_id uuid)
returns table (
  profile_id uuid, profile_email text, profile_phone text, profile_role text,
  profile_license_status text, profile_license_expires_at timestamptz,
  profile_display_name text, profile_manual_average_score numeric,
  activation_id uuid, activation_license_id uuid, activation_email text,
  activation_activated_at timestamptz, activation_expires_at timestamptz,
  activation_status text, activation_last_used_at timestamptz,
  license_id uuid, license_plan text, license_status text, license_expires_at timestamptz,
  activation_source text
)
language sql stable security invoker set search_path = ''
as $$
  select p.id, p.email, p.phone, p.role,
    case when p.license_status = 'suspended' then 'suspended' when e.id is not null then 'active' else p.license_status end,
    coalesce(e.expires_at, p.license_expires_at), p.display_name, p.manual_average_score,
    e.id, e.id, coalesce(p.email, p.phone, p.id::text), e.starts_at, e.expires_at, e.status, e.last_used_at,
    e.id, e.plan, e.status, e.expires_at,
    case when e.source = 'admin' then 'admin_grant' when e.source = 'migration' then 'membership_migration' end
  from public.profiles p
  left join lateral (
    select * from public.membership_entitlements
    where user_id = p_user_id and status = 'active' and starts_at <= now() and expires_at > now()
    order by expires_at desc, id limit 1
  ) e on true
  where p.id = p_user_id;
$$;
revoke all on function public.get_membership_access_state(uuid) from public, anon, authenticated;
grant execute on function public.get_membership_access_state(uuid) to service_role;

create function public.admin_grant_membership(
  p_actor_user_id uuid, p_user_id uuid, p_days integer, p_reason text, p_request_id uuid,
  p_stripe_account_id text default null, p_livemode boolean default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_existing public.membership_entitlements%rowtype;
  v_base timestamptz := now();
  v_billing_end timestamptz;
begin
  -- A retry must not extend access a second time, even across different users.
  if p_request_id is null or p_days is null or p_days not between 1 and 3650
    or p_reason is null or length(btrim(p_reason)) not between 2 and 500 then
    raise exception 'INVALID_MEMBERSHIP_GRANT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  perform p.id from public.profiles p join auth.users u on u.id = p.id
    where p.id = p_actor_user_id and p.role = 'admin' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now()) for share of p;
  if not found then
    raise exception 'ACTOR_NOT_ADMIN';
  end if;
  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found or not exists (select 1 from auth.users where id = p_user_id and deleted_at is null) then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_profile.role = 'admin' then raise exception 'ADMIN_MEMBERSHIP_NOT_ALLOWED'; end if;
  if v_profile.license_status = 'suspended' or exists (select 1 from auth.users
    where id = p_user_id and banned_until > now()) then raise exception 'ACCOUNT_DISABLED'; end if;
  select * into v_existing from public.membership_entitlements where request_id = p_request_id;
  if found then
    if v_existing.user_id <> p_user_id or v_existing.granted_by <> p_actor_user_id
      or v_existing.duration_days <> p_days or v_existing.reason <> btrim(p_reason) then
      raise exception 'GRANT_REQUEST_MISMATCH';
    end if;
    return jsonb_build_object('id', v_existing.id, 'expiresAt', v_existing.expires_at, 'replayed', true);
  end if;
  select greatest(v_base, max(expires_at)) into v_base from public.membership_entitlements
    where user_id = p_user_id and status = 'active' and starts_at <= now();
  -- Billing scope is supplied only by the authenticated server. Ignore other
  -- Stripe accounts, test mode and unverified or risk-held periods.
  if p_stripe_account_id is not null and p_livemode is not null then
    select max(ends_at) into v_billing_end from (
      select case when status in ('active', 'past_due') then paid_through else trial_end end as ends_at
      from public.stripe_billing_subscriptions
      where user_id = p_user_id and stripe_account_id = p_stripe_account_id and livemode = p_livemode and not risk_hold
        and ((status in ('active', 'past_due') and paid_through > now())
          or (status = 'trialing' and trial_start <= now() and trial_end > now()
            and trial_offer in ('no_card', 'card')
            and trial_end <= trial_start + case when trial_offer = 'card' then interval '72 hours' else interval '24 hours' end))
      union all
      select expires_at from public.stripe_billing_payments
      where user_id = p_user_id and stripe_account_id = p_stripe_account_id and livemode = p_livemode
        and not risk_hold and expires_at > now()
    ) periods;
    v_base := greatest(v_base, v_billing_end);
  end if;
  insert into public.membership_entitlements (
    user_id, source, starts_at, expires_at, duration_days, reason, granted_by, request_id
  ) values (p_user_id, 'admin', now(), v_base + p_days * interval '24 hours', p_days,
    btrim(p_reason), p_actor_user_id, p_request_id) returning * into v_existing;
  -- Suspension remains an account control; access does not depend on old codes.
  update public.profiles set license_status = 'active', license_expires_at = v_existing.expires_at where id = p_user_id;
  insert into public.admin_audit_logs(admin_user_id, action, resource_type, resource_id, request_id, result, changed_fields)
    values(p_actor_user_id, 'grant_membership', 'membership', v_existing.id::text, p_request_id::text, 'success',
      jsonb_build_object('user_id', p_user_id, 'days', p_days, 'expires_at', v_existing.expires_at));
  return jsonb_build_object('id', v_existing.id, 'expiresAt', v_existing.expires_at, 'replayed', false);
end;
$$;
revoke all on function public.admin_grant_membership(uuid, uuid, integer, text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_grant_membership(uuid, uuid, integer, text, uuid, text, boolean) to service_role;

-- Keep account suspension independent from the retired activation system.
create or replace function public.admin_set_user_access(p_user_id uuid, p_action text)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.profiles where id = p_user_id for update;
  if p_action = 'disable' then
    update public.profiles set license_status = 'suspended' where id = p_user_id;
  elsif p_action = 'enable' then
    update public.profiles set license_status = 'inactive', license_expires_at = null where id = p_user_id;
  else raise exception 'INVALID_USER_ACCESS_ACTION'; end if;
end;
$$;

-- Old codes cannot issue or mutate rights after conversion. Old API URLs are
-- retired in the app as well. Keep historical tables for audit/rollback.
revoke execute on function public.activate_license_code(text, uuid, text) from service_role;
revoke execute on function public.admin_mutate_license(uuid, text, text, integer, integer, timestamptz, boolean, text, boolean) from service_role;
revoke execute on function public.admin_mutate_binding(uuid, text, integer, text) from service_role;
