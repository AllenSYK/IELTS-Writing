create table public.legacy_unlimited_ai_entitlements (
  entitlement_id uuid primary key references public.membership_entitlements(id) on delete cascade,
  granted_at timestamptz not null default now()
);

alter table public.legacy_unlimited_ai_entitlements enable row level security;
revoke all on public.legacy_unlimited_ai_entitlements from public, anon, authenticated, service_role;
grant select on public.legacy_unlimited_ai_entitlements to service_role;

create function public.legacy_unlimited_ai_until(p_user uuid)
returns timestamptz
language sql stable security invoker set search_path = ''
as $$
  select max(entitlement.expires_at)
  from public.membership_entitlements entitlement
  join public.legacy_unlimited_ai_entitlements grant_record on grant_record.entitlement_id = entitlement.id
  where entitlement.user_id = p_user
    and entitlement.source = 'migration'
    and entitlement.status = 'active'
    and entitlement.starts_at <= now()
    and now() < entitlement.expires_at
$$;

revoke all on function public.legacy_unlimited_ai_until(uuid) from public, anon, authenticated;
grant execute on function public.legacy_unlimited_ai_until(uuid) to service_role;
