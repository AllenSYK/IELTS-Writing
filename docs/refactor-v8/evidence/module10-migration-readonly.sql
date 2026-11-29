begin read only;

select version, name
from supabase_migrations.schema_migrations
where version in ('20260629120000', '20260630120000', '20260707120000', '20260708120000')
order by version;

select to_regprocedure('public._assert_map_v2(jsonb,text)') as map_check,
       to_regprocedure('public.validate_map_spec_v2()') as map_trigger_function;
select tgrelid::regclass::text as relation, tgname
from pg_trigger
where tgname = 'trg_validate_map_spec_v2' and not tgisinternal
order by relation;
select indexname
from pg_indexes
where schemaname = 'public' and tablename = 'past_paper_questions'
  and indexname like 'idx_past_paper_questions_%'
order by indexname;

select has_function_privilege('anon', oid, 'EXECUTE') as anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') as authenticated,
       has_function_privilege('service_role', oid, 'EXECUTE') as service_role
from pg_proc
where oid = to_regprocedure('public.get_active_generation_job(uuid)');

with sources as (
  select user_id, 'legacy_prepaid' as benefit
  from public.stripe_billing_payments
  where livemode and not risk_hold and paid_at <= now() and expires_at > now()
  union all
  select user_id, 'legacy_subscription'
  from public.stripe_billing_subscriptions
  where livemode and not risk_hold and status in ('active','past_due','canceled') and paid_through > now()
  union all
  select user_id, 'membership_entitlement'
  from public.membership_entitlements
  where status = 'active' and starts_at <= now() and expires_at > now()
), active as (
  select distinct user_id, benefit
  from sources join public.profiles on profiles.id = user_id
  where profiles.license_status <> 'suspended' and profiles.role <> 'admin'
)
select count(distinct user_id) as unique_active_users,
       count(*) filter (where benefit = 'legacy_prepaid') as prepaid_users,
       count(*) filter (where benefit = 'legacy_subscription') as subscription_users,
       count(*) filter (where benefit = 'membership_entitlement') as other_entitlement_users,
       to_regclass('public.ai_quota_billing_periods') is not null as quota_billing_periods_exists,
       to_regclass('public.membership_orders') is not null as membership_orders_exists,
       to_regclass('public.model_configs') is not null as model_configs_exists
from active;

rollback;
