-- Auth account existence and bans are verified through the server-side Auth Admin API.
-- Keep auth.users private: the service role has no direct SQL access to it.
create or replace function public.admin_grant_membership(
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
  perform p.id from public.profiles p
    where p.id = p_actor_user_id and p.role = 'admin' and p.license_status <> 'suspended' for share of p;
  if not found then
    raise exception 'ACTOR_NOT_ADMIN';
  end if;
  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_profile.role = 'admin' then raise exception 'ADMIN_MEMBERSHIP_NOT_ALLOWED'; end if;
  if v_profile.license_status = 'suspended' then raise exception 'ACCOUNT_DISABLED'; end if;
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

