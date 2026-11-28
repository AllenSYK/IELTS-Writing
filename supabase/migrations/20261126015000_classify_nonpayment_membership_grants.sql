alter table public.membership_entitlements add column grant_kind text
  check (grant_kind is null or (source = 'admin' and grant_kind in ('manual', 'gift')));

create or replace function public.get_membership_access_state(p_user_id uuid)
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
    case when e.grant_kind = 'gift' then 'gift_grant' when e.source = 'admin' then 'admin_grant' when e.source = 'migration' then 'membership_migration' end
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

create function public.admin_grant_membership_classified(
  p_actor_user_id uuid, p_user_id uuid, p_days integer, p_reason text, p_request_id uuid,
  p_stripe_account_id text, p_livemode boolean, p_grant_kind text
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_grant_kind is null or p_grant_kind not in ('gift', 'manual') then
    raise exception 'INVALID_MEMBERSHIP_GRANT';
  end if;
  v_result := public.admin_grant_membership(
    p_actor_user_id, p_user_id, p_days, p_reason, p_request_id, p_stripe_account_id, p_livemode
  );
  if v_result ->> 'replayed' = 'true' then
    if exists (select 1 from public.membership_entitlements
      where id = (v_result ->> 'id')::uuid and grant_kind is distinct from p_grant_kind) then
      raise exception 'GRANT_REQUEST_MISMATCH';
    end if;
  else
    update public.membership_entitlements set grant_kind = p_grant_kind where id = (v_result ->> 'id')::uuid;
  end if;
  return v_result;
end;
$$;

revoke all on function public.admin_grant_membership_classified(uuid, uuid, integer, text, uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_grant_membership_classified(uuid, uuid, integer, text, uuid, text, boolean, text) to service_role;
