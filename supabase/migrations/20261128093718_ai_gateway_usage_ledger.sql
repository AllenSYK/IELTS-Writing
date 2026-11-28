-- Additive shadow accounting. The former usage events and model overrides remain readable.
create table public.model_configs (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null,
  version integer not null check (version > 0),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  encrypted_api_key text not null,
  effective_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (model_id, version)
);
create unique index model_configs_effective on public.model_configs (model_id, effective_at desc, version desc)
  where effective_at is not null and cancelled_at is null;

create table public.model_price_versions (
  id uuid primary key references public.model_configs(id),
  input_cny_per_million numeric(22,10) not null check (input_cny_per_million >= 0),
  output_cny_per_million numeric(22,10) not null check (output_cny_per_million >= 0)
);

create table public.feature_model_bindings (
  id uuid primary key default gen_random_uuid(),
  feature text not null,
  model_id uuid not null,
  effective_at timestamptz not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index feature_model_bindings_effective on public.feature_model_bindings (feature, effective_at desc, created_at desc, id desc)
  where cancelled_at is null;

create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  feature text not null,
  operation_id text not null,
  idempotency_key text not null,
  cost_owner text not null check (cost_owner in ('member', 'operations')),
  started_at timestamptz not null default clock_timestamp(),
  unique (user_id, feature, idempotency_key)
);
create index ai_requests_operation on public.ai_requests (user_id, operation_id);

create table public.ai_provider_calls (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.ai_requests(id),
  step_key text not null,
  retry_no integer not null check (retry_no between 0 and 15),
  fingerprint text not null,
  provider text not null,
  connection_scope text not null,
  model text not null,
  config_version_id uuid references public.model_configs(id),
  price_version_id uuid references public.model_price_versions(id),
  reserved_cny numeric(38,16) check (reserved_cny >= 0),
  provider_id text,
  duplicate_of uuid references public.ai_provider_calls(id),
  status text not null default 'started' check (status in ('started', 'succeeded', 'failed', 'cancelled', 'reconciled')),
  reconciliation text not null default 'pending_reconciliation'
    check (reconciliation in ('pending_reconciliation', 'configured_usage', 'vendor_verified', 'not_dispatched', 'duplicate_provider_call')),
  raw_usage jsonb,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  unique (request_id, step_key, retry_no)
);
create unique index ai_provider_calls_provider_identity on public.ai_provider_calls (provider, connection_scope, model, provider_id)
  where provider_id is not null and duplicate_of is null;
create index ai_provider_calls_pending on public.ai_provider_calls (started_at, id)
  where reconciliation = 'pending_reconciliation';

create table public.ai_usage_ledger (
  call_id uuid primary key references public.ai_provider_calls(id),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  input_cny_per_million numeric(22,10) not null check (input_cny_per_million >= 0),
  output_cny_per_million numeric(22,10) not null check (output_cny_per_million >= 0),
  input_cny numeric(38,16) generated always as
    (input_tokens::numeric * input_cny_per_million * 0.000001::numeric) stored,
  output_cny numeric(38,16) generated always as
    (output_tokens::numeric * output_cny_per_million * 0.000001::numeric) stored,
  additional_cny numeric(38,16) check (additional_cny >= 0),
  total_cny numeric(38,16) generated always as (
    (input_tokens::numeric * input_cny_per_million + output_tokens::numeric * output_cny_per_million) *
    0.000001::numeric + additional_cny
  ) stored,
  vendor_billed_cny numeric(38,16) check (vendor_billed_cny >= 0),
  reconciliation_evidence text,
  settled_at timestamptz not null default clock_timestamp()
);

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'model_configs', 'model_price_versions', 'feature_model_bindings',
    'ai_requests', 'ai_provider_calls', 'ai_usage_ledger'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', table_name);
    execute format('grant select, insert, update on public.%I to service_role', table_name);
  end loop;
end $$;

create function public.ai_resolve_model(p_feature text)
returns setof public.model_configs language sql stable security invoker set search_path = '' as $$
  select mc.* from (
    select binding.model_id
    from public.feature_model_bindings binding
    where binding.feature = p_feature and binding.effective_at <= statement_timestamp() and binding.cancelled_at is null
    order by binding.effective_at desc, binding.created_at desc, binding.id desc limit 1
  ) active
  cross join lateral (
    select config.* from public.model_configs config
    where config.model_id = active.model_id and config.effective_at <= statement_timestamp() and config.cancelled_at is null
    order by config.effective_at desc, config.version desc limit 1
  ) mc
$$;

create function public.ai_change_model(
  p_actor uuid, p_request_id text, p_action text, p_model uuid default null,
  p_version uuid default null, p_effective timestamptz default null,
  p_definition jsonb default null, p_encrypted_key text default null,
  p_input_price numeric default null, p_output_price numeric default null, p_feature text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  target public.model_configs;
  active_binding uuid;
  binding_row public.feature_model_bindings;
  model_identity uuid;
  result_id uuid;
  activation timestamptz := coalesce(p_effective, statement_timestamp());
  previous_version integer;
begin
  if p_action = 'cancel_binding' then
    select * into strict binding_row from public.feature_model_bindings where id = p_version;
    perform pg_advisory_xact_lock(hashtextextended('ai-binding:' || binding_row.feature, 0));
    update public.feature_model_bindings set cancelled_at = clock_timestamp()
      where id = p_version and effective_at > clock_timestamp() and cancelled_at is null returning id into result_id;
    if result_id is null then raise exception 'AI_CONFIG_CONFLICT'; end if;
  elsif p_action = 'bind' then
    if p_feature is null or p_model is null then raise exception 'AI_CONFIG_INVALID'; end if;
    perform pg_advisory_xact_lock(hashtextextended('ai-binding:' || p_feature, 0));
    select id into active_binding from public.feature_model_bindings
      where feature = p_feature and cancelled_at is null
      order by created_at desc, id desc limit 1;
    if active_binding is distinct from p_version then raise exception 'AI_CONFIG_CONFLICT'; end if;
    perform pg_advisory_xact_lock(hashtextextended('ai-model:' || p_model::text, 0));
    if not exists (
      select 1 from public.model_configs where model_id = p_model and effective_at <= activation and cancelled_at is null
       order by effective_at desc, version desc limit 1
    ) then raise exception 'AI_MODEL_UNPUBLISHED'; end if;
    insert into public.feature_model_bindings(feature, model_id, effective_at)
      values (p_feature, p_model, activation) returning id into result_id;
  else
    if p_action <> 'draft' then
      select * into strict target from public.model_configs where id = p_version;
    end if;
    model_identity := coalesce(target.model_id, p_model, gen_random_uuid());
    perform pg_advisory_xact_lock(hashtextextended('ai-model:' || model_identity::text, 0));
    if p_action = 'draft' then
      if p_model is not null then
        select * into strict target from public.model_configs where model_id = p_model order by version desc limit 1;
        if target.id is distinct from p_version then raise exception 'AI_CONFIG_CONFLICT'; end if;
      end if;
      previous_version := coalesce(target.version, 0);
      if p_encrypted_key is null and p_definition->>'endpoint' = target.definition->>'endpoint' then
        p_encrypted_key := target.encrypted_api_key;
      end if;
      if p_encrypted_key is null then raise exception 'AI_KEY_MISSING'; end if;
      perform pg_advisory_xact_lock(hashtextextended('ai-connection:' ||
        jsonb_build_array(p_definition->>'provider', p_definition->>'endpoint', p_definition->>'model')::text, 0));
      if exists (select 1 from public.model_configs c where c.model_id <> model_identity
        and c.cancelled_at is null and c.definition->>'provider' = p_definition->>'provider'
        and c.definition->>'endpoint' = p_definition->>'endpoint' and c.definition->>'model' = p_definition->>'model')
      then raise exception 'AI_MODEL_DUPLICATE'; end if;
      insert into public.model_configs(model_id, version, definition, encrypted_api_key)
        values (model_identity, previous_version + 1, p_definition, p_encrypted_key) returning id into result_id;
      insert into public.model_price_versions(id, input_cny_per_million, output_cny_per_million)
        values (result_id, p_input_price, p_output_price);
    elsif p_action = 'publish' then
      update public.model_configs set effective_at = activation
        where id = p_version and effective_at is null and cancelled_at is null returning id into result_id;
      if result_id is null then raise exception 'AI_CONFIG_CONFLICT'; end if;
    elsif p_action = 'cancel_publication' then
      perform pg_advisory_xact_lock(hashtextextended('ai-model:' || model_identity::text, 0));
      if exists (select 1 from public.feature_model_bindings b
        where b.model_id = model_identity and b.cancelled_at is null
        and not exists (select 1 from public.model_configs c where c.model_id = model_identity and c.id <> p_version
          and c.cancelled_at is null and c.effective_at <= greatest(b.effective_at, statement_timestamp())))
      then raise exception 'AI_CONFIG_CONFLICT'; end if;
      update public.model_configs set cancelled_at = clock_timestamp()
        where id = p_version and effective_at > clock_timestamp() and cancelled_at is null returning id into result_id;
      if result_id is null then raise exception 'AI_CONFIG_CONFLICT'; end if;
    elsif p_action = 'rollback' then
      if target.effective_at is null or target.effective_at > statement_timestamp() or target.cancelled_at is not null
        then raise exception 'AI_MODEL_UNPUBLISHED'; end if;
      select max(version) into previous_version from public.model_configs where model_id = model_identity;
      insert into public.model_configs(model_id, version, definition, encrypted_api_key, effective_at)
        values (model_identity, previous_version + 1, target.definition, target.encrypted_api_key, activation) returning id into result_id;
      insert into public.model_price_versions(id, input_cny_per_million, output_cny_per_million)
        select result_id, input_cny_per_million, output_cny_per_million from public.model_price_versions where id = target.id;
    else raise exception 'AI_CONFIG_INVALID';
    end if;
  end if;

  insert into public.admin_audit_logs(admin_user_id, action, resource_type, resource_id, request_id, result, changed_fields)
    values (p_actor, 'ai_' || p_action, 'ai_gateway', result_id::text, p_request_id, 'success',
      jsonb_strip_nulls(jsonb_build_object('feature', coalesce(p_feature, binding_row.feature),
        'effectiveAt', case when p_action in ('publish','rollback','bind') then activation end,
        'sourceVersionId', case when p_action = 'rollback' then p_version end)));
  return result_id;
end
$$;

create function public.ai_begin_call(
  p_user uuid, p_feature text, p_operation text, p_key text, p_owner text,
  p_step text, p_retry integer, p_fingerprint text, p_provider text, p_model text,
  p_version uuid, p_input_limit integer, p_output_limit integer, p_connection_scope text
) returns table(call_id uuid, fresh boolean, same_input boolean) language plpgsql security invoker set search_path = '' as $$
declare
  request_uuid uuid;
  attempt_uuid uuid;
  price public.model_price_versions;
begin
  insert into public.ai_requests(user_id, feature, operation_id, idempotency_key, cost_owner)
    values (p_user, p_feature, p_operation, p_key, p_owner)
    on conflict (user_id, feature, idempotency_key) do nothing returning id into request_uuid;
  if request_uuid is null then
    select id into strict request_uuid from public.ai_requests
      where user_id = p_user and feature = p_feature and idempotency_key = p_key;
  end if;
  if p_version is not null then
    select * into strict price from public.model_price_versions where id = p_version;
  end if;
  insert into public.ai_provider_calls(request_id, step_key, retry_no, fingerprint, provider, connection_scope, model, config_version_id,
      price_version_id, reserved_cny)
    values (request_uuid, p_step, p_retry, p_fingerprint, p_provider, p_connection_scope, p_model, p_version, price.id,
      (p_input_limit * price.input_cny_per_million + p_output_limit * price.output_cny_per_million) * 0.000001::numeric)
    on conflict (request_id, step_key, retry_no) do nothing returning id into attempt_uuid;
  if attempt_uuid is not null then return query select attempt_uuid, true, true;
  else return query select c.id, false, c.fingerprint = p_fingerprint from public.ai_provider_calls c
    where c.request_id = request_uuid and c.step_key = p_step and c.retry_no = p_retry;
  end if;
end
$$;

create function public.ai_finish_call(
  p_call uuid, p_status text, p_provider_id text, p_usage jsonb,
  p_input_tokens integer, p_output_tokens integer, p_needs_extra boolean, p_dispatched boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  call public.ai_provider_calls;
  price public.model_price_versions;
  duplicate_uuid uuid;
  next_state text := 'pending_reconciliation';
begin
  select * into strict call from public.ai_provider_calls where id = p_call for update;
  if call.ended_at is not null then return; end if;
  if p_dispatched and p_provider_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(call.provider, call.connection_scope, call.model, p_provider_id)::text, 0));
    select id into duplicate_uuid from public.ai_provider_calls
      where provider = call.provider and connection_scope = call.connection_scope and model = call.model and provider_id = p_provider_id and duplicate_of is null;
  end if;
  if not p_dispatched then next_state := 'not_dispatched';
  elsif duplicate_uuid is not null then next_state := 'duplicate_provider_call';
  elsif call.price_version_id is not null and p_input_tokens is not null and p_output_tokens is not null then
    select * into strict price from public.model_price_versions where id = call.price_version_id;
    if not p_needs_extra then next_state := 'configured_usage'; end if;
    insert into public.ai_usage_ledger(call_id, input_tokens, output_tokens, input_cny_per_million, output_cny_per_million, additional_cny)
      values (p_call, p_input_tokens, p_output_tokens, price.input_cny_per_million, price.output_cny_per_million,
        case when not p_needs_extra then 0 end);
  end if;
  update public.ai_provider_calls set provider_id = p_provider_id, duplicate_of = duplicate_uuid, status = p_status, raw_usage = p_usage,
    input_tokens = p_input_tokens, output_tokens = p_output_tokens, ended_at = clock_timestamp(), reconciliation = next_state,
    reserved_cny = case when next_state = 'pending_reconciliation' then reserved_cny end
    where id = p_call;
end
$$;

create function public.ai_reconcile_call(
  p_actor uuid, p_request_id text, p_call uuid, p_provider_id text, p_evidence text,
  p_input_tokens integer, p_output_tokens integer, p_additional numeric, p_vendor_total numeric,
  p_input_price numeric default null, p_output_price numeric default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  call public.ai_provider_calls;
  price public.model_price_versions;
  settled public.ai_usage_ledger;
begin
  select * into strict call from public.ai_provider_calls where id = p_call for update;
  if call.reconciliation in ('not_dispatched', 'duplicate_provider_call') then raise exception 'AI_RECONCILIATION_CONFLICT'; end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(call.provider, call.connection_scope, call.model, p_provider_id)::text, 0));
  if exists (select 1 from public.ai_provider_calls c where c.id <> p_call and c.provider = call.provider
    and c.connection_scope = call.connection_scope and c.model = call.model and c.provider_id = p_provider_id and c.duplicate_of is null)
  then raise exception 'AI_RECONCILIATION_CONFLICT'; end if;
  if call.provider_id is not null and call.provider_id <> p_provider_id then raise exception 'AI_RECONCILIATION_CONFLICT'; end if;
  if call.ended_at is null and call.started_at > statement_timestamp() - interval '15 minutes'
    then raise exception 'AI_RECONCILIATION_CONFLICT'; end if;
  if call.price_version_id is not null then
    select * into strict price from public.model_price_versions where id = call.price_version_id;
    p_input_price := price.input_cny_per_million;
    p_output_price := price.output_cny_per_million;
  end if;
  select * into settled from public.ai_usage_ledger where call_id = p_call;
  if call.reconciliation = 'vendor_verified' then
    if settled.input_tokens is distinct from p_input_tokens or settled.output_tokens is distinct from p_output_tokens
      or settled.additional_cny is distinct from p_additional or settled.vendor_billed_cny is distinct from p_vendor_total
      or settled.input_cny_per_million is distinct from p_input_price or settled.output_cny_per_million is distinct from p_output_price
      or settled.reconciliation_evidence is distinct from p_evidence then raise exception 'AI_RECONCILIATION_CONFLICT'; end if;
    return;
  end if;
  insert into public.ai_usage_ledger(call_id, input_tokens, output_tokens, input_cny_per_million, output_cny_per_million,
      additional_cny, vendor_billed_cny, reconciliation_evidence)
    values (p_call, p_input_tokens, p_output_tokens, p_input_price, p_output_price, p_additional, p_vendor_total, p_evidence)
    on conflict (call_id) do update set input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
      additional_cny = excluded.additional_cny, vendor_billed_cny = excluded.vendor_billed_cny,
      reconciliation_evidence = excluded.reconciliation_evidence;
  update public.ai_provider_calls set provider_id = p_provider_id, reconciliation = 'vendor_verified',
    status = case when status = 'started' then 'reconciled' else status end, reserved_cny = null,
    input_tokens = p_input_tokens, output_tokens = p_output_tokens, ended_at = coalesce(ended_at, clock_timestamp())
    where id = p_call;
  insert into public.admin_audit_logs(admin_user_id, action, resource_type, resource_id, request_id, result, changed_fields)
    values (p_actor, 'ai_reconcile', 'ai_gateway', p_call::text, p_request_id, 'success', '{"vendorVerified":true}');
end
$$;

create function public.ai_admin_snapshot()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'models', coalesce((
      select jsonb_agg(config.definition || jsonb_build_object(
        'versionId', config.id, 'modelId', config.model_id, 'version', config.version,
        'effectiveAt', config.effective_at, 'cancelledAt', config.cancelled_at,
        'keyConfigured', config.encrypted_api_key <> '', 'inputPrice', trim_scale(price.input_cny_per_million)::text,
        'outputPrice', trim_scale(price.output_cny_per_million)::text
      ) order by config.model_id, config.version desc)
      from public.model_configs config join public.model_price_versions price on price.id = config.id
    ), '[]'::jsonb),
    'bindings', coalesce((
      select jsonb_agg(jsonb_build_object('id', binding.id, 'feature', binding.feature, 'modelId', binding.model_id,
        'effectiveAt', binding.effective_at, 'cancelledAt', binding.cancelled_at)
        order by binding.created_at desc, binding.id desc)
      from public.feature_model_bindings binding
    ), '[]'::jsonb),
    'calls', coalesce((
      select jsonb_agg(jsonb_build_object('callId', latest.id, 'operationId', request.operation_id, 'feature', request.feature,
        'provider', latest.provider, 'model', latest.model, 'providerRequestId', latest.provider_id,
        'inputTokens', latest.input_tokens, 'outputTokens', latest.output_tokens, 'costOwner', request.cost_owner,
        'reservedCny', trim_scale(latest.reserved_cny)::text, 'inputCny', trim_scale(ledger.input_cny)::text,
        'outputCny', trim_scale(ledger.output_cny)::text, 'totalCny', trim_scale(ledger.total_cny)::text,
        'vendorBilledCny', trim_scale(ledger.vendor_billed_cny)::text, 'status', latest.status,
        'operationTotalCny', (select trim_scale(sum(operation_ledger.total_cny))::text
          from public.ai_requests operation_request
          join public.ai_provider_calls operation_call on operation_call.request_id = operation_request.id
          join public.ai_usage_ledger operation_ledger on operation_ledger.call_id = operation_call.id
          where operation_request.user_id is not distinct from request.user_id
            and operation_request.operation_id = request.operation_id),
        'retry', latest.retry_no, 'reconciliation', latest.reconciliation, 'priceVersionId', latest.price_version_id,
        'startedAt', latest.started_at, 'overdue', latest.reconciliation = 'pending_reconciliation'
          and latest.started_at < statement_timestamp() - interval '15 minutes'
      ) order by latest.reconciliation = 'pending_reconciliation' desc, latest.started_at desc)
      from (
        (select * from public.ai_provider_calls where reconciliation = 'pending_reconciliation'
          order by started_at asc limit 50)
        union all
        (select * from public.ai_provider_calls where reconciliation <> 'pending_reconciliation'
          order by started_at desc limit 50)
      ) latest
      join public.ai_requests request on request.id = latest.request_id
      left join public.ai_usage_ledger ledger on ledger.call_id = latest.id
    ), '[]'::jsonb)
  )
$$;

do $$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('ai_resolve_model','ai_change_model','ai_begin_call','ai_finish_call','ai_reconcile_call','ai_admin_snapshot')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
