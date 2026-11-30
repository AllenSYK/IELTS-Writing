begin;

do $$
declare
  member_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  grant_id uuid;
  expected_end timestamptz := now() + interval '2 days';
begin
  assert not has_table_privilege('anon', 'public.legacy_unlimited_ai_entitlements', 'select'), 'Anonymous role cannot read grants';
  assert not has_table_privilege('authenticated', 'public.legacy_unlimited_ai_entitlements', 'insert'), 'Members cannot grant unlimited AI';
  assert not has_table_privilege('service_role', 'public.legacy_unlimited_ai_entitlements', 'insert'), 'Application role cannot issue grants';
  assert not has_function_privilege('authenticated', 'public.legacy_unlimited_ai_until(uuid)', 'execute'), 'Members cannot read another account grant directly';
  assert has_function_privilege('service_role', 'public.legacy_unlimited_ai_until(uuid)', 'execute'), 'Application can check a grant';

  insert into auth.users(id) values (member_id), (other_id);
  insert into public.license_codes (code_hash, code_prefix, plan, duration_days)
  values (encode(extensions.digest(member_id::text, 'sha256'), 'hex'), 'FIXTURE', 'standard', 30);
  insert into public.license_activations (user_id, license_id, email, plan, expires_at)
  select member_id, id, 'release-fixture@example.invalid', 'standard', expected_end from public.license_codes
  where code_hash = encode(extensions.digest(member_id::text, 'sha256'), 'hex');

  insert into public.membership_entitlements (user_id, source, starts_at, expires_at, reason, legacy_activation_id)
  select member_id, 'migration', now() - interval '1 day', expected_end, 'SQL fixture', id
  from public.license_activations where user_id = member_id
  returning id into grant_id;

  assert public.legacy_unlimited_ai_until(member_id) is null;
  insert into public.legacy_unlimited_ai_entitlements(entitlement_id) values (grant_id);
  assert public.legacy_unlimited_ai_until(member_id) = expected_end, 'Granted member retains the original expiry';
  assert public.legacy_unlimited_ai_until(other_id) is null;
  update public.membership_entitlements
  set starts_at = now() - interval '2 days', expires_at = now() - interval '1 day'
  where id = grant_id;
  assert public.legacy_unlimited_ai_until(member_id) is null;
  update public.membership_entitlements set expires_at = expected_end where id = grant_id;
  update public.membership_entitlements set status = 'revoked' where id = grant_id;
  assert public.legacy_unlimited_ai_until(member_id) is null;
end;
$$;

rollback;
