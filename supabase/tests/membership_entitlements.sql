begin;
do $$
declare
  v_admin uuid := gen_random_uuid();
  v_user uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_request uuid := gen_random_uuid();
  v_first jsonb;
  v_retry jsonb;
  v_end timestamptz;
  v_rejected boolean;
begin
  insert into auth.users(id, email) values
    (v_admin, 'membership-admin-' || v_admin || '@example.invalid'),
    (v_user, 'membership-user-' || v_user || '@example.invalid'),
    (v_other, 'membership-other-' || v_other || '@example.invalid');
  insert into public.profiles(id, role, license_status) values
    (v_admin, 'admin', 'inactive'), (v_user, 'user', 'inactive'), (v_other, 'user', 'inactive')
    on conflict (id) do update set role = excluded.role, license_status = excluded.license_status;
  set local role service_role;
  v_first := public.admin_grant_membership(v_admin, v_user, 30, '测试赋予权益', v_request);
  if (v_first->>'expiresAt')::timestamptz <> now() + interval '720 hours' then
    raise exception 'new membership must grant exactly 30 days';
  end if;
  v_retry := public.admin_grant_membership(v_admin, v_user, 30, '测试赋予权益', v_request);
  if v_retry->>'id' <> v_first->>'id' or not (v_retry->>'replayed')::boolean then
    raise exception 'retry must return original entitlement';
  end if;
  if (select count(*) from public.admin_audit_logs where request_id = v_request::text) <> 1 then
    raise exception 'grant and audit must commit exactly once';
  end if;
  v_first := public.admin_grant_membership(v_admin, v_user, 5, '追加五天权益', gen_random_uuid());
  if (v_first->>'expiresAt')::timestamptz <> now() + interval '840 hours' then
    raise exception 'grant must extend existing rights without losing time';
  end if;
  select activation_expires_at into v_end from public.get_membership_access_state(v_user);
  if v_end <> now() + interval '840 hours' then raise exception 'access projection does not match grant'; end if;
  perform public.admin_set_user_access(v_user, 'disable');
  if (select profile_license_status from public.get_membership_access_state(v_user)) <> 'suspended' then
    raise exception 'suspension must override member access';
  end if;
  v_rejected := false;
  begin perform public.admin_grant_membership(v_admin, v_user, 1, '禁用账号测试', gen_random_uuid());
  exception when others then if sqlerrm <> 'ACCOUNT_DISABLED' then raise; end if; v_rejected := true; end;
  if not v_rejected then raise exception 'disabled account received membership'; end if;
  perform public.admin_set_user_access(v_user, 'enable');
  if (select profile_license_status from public.get_membership_access_state(v_user)) <> 'active' then
    raise exception 're-enabling must preserve grants';
  end if;
  v_rejected := false;
  begin perform public.admin_grant_membership(v_other, v_user, 1, '普通用户测试', gen_random_uuid());
  exception when others then if sqlerrm <> 'ACTOR_NOT_ADMIN' then raise; end if; v_rejected := true; end;
  if not v_rejected then raise exception 'non-admin granted membership'; end if;
  v_rejected := false;
  begin perform public.admin_grant_membership(v_admin, v_other, 30, '测试赋予权益', v_request);
  exception when others then if sqlerrm <> 'GRANT_REQUEST_MISMATCH' then raise; end if; v_rejected := true; end;
  if not v_rejected then raise exception 'request ID reused for another account'; end if;
  insert into public.stripe_billing_customers(user_id, stripe_customer_id, stripe_account_id, livemode)
    values(v_other, 'cus_membership_' || v_other, 'acct_membership_grant_test', false);
  insert into public.stripe_billing_subscriptions(stripe_subscription_id, user_id, stripe_customer_id,
    stripe_account_id, livemode, price_id, billing_interval, status, paid_through, risk_hold, created_at, observed_at)
    values
    ('sub_membership_valid_' || v_other, v_other, 'cus_membership_' || v_other, 'acct_membership_grant_test', false, 'price_test', 'month', 'active', now() + interval '40 days', false, now(), now()),
    ('sub_membership_risk_' || v_other, v_other, 'cus_membership_' || v_other, 'acct_membership_grant_test', false, 'price_test', 'month', 'active', now() + interval '100 days', true, now(), now()),
    ('sub_membership_foreign_' || v_other, v_other, 'cus_membership_' || v_other, 'acct_other_test', false, 'price_test', 'month', 'active', now() + interval '200 days', false, now(), now()),
    ('sub_membership_live_' || v_other, v_other, 'cus_membership_' || v_other, 'acct_membership_grant_test', true, 'price_test', 'month', 'active', now() + interval '300 days', false, now(), now());
  v_first := public.admin_grant_membership(v_admin, v_other, 1, '验证已付款权益追加', gen_random_uuid(), 'acct_membership_grant_test', false);
  if (v_first->>'expiresAt')::timestamptz <> now() + interval '984 hours' then
    raise exception 'grant must extend verified billing rights in the matching Stripe scope only';
  end if;
  v_request := gen_random_uuid();
  v_first := public.admin_grant_membership_classified(v_admin, v_user, 2, '赠送回归测试', v_request, null, null, 'gift');
  if (select activation_source from public.get_membership_access_state(v_user)) <> 'gift_grant' then
    raise exception 'gift membership must be distinct from a manual grant';
  end if;
  v_retry := public.admin_grant_membership_classified(v_admin, v_user, 2, '赠送回归测试', v_request, null, null, 'gift');
  if v_first->>'id' <> v_retry->>'id' or v_retry->>'replayed' <> 'true' then
    raise exception 'gift retries must keep the original entitlement';
  end if;
  begin
    perform public.admin_grant_membership_classified(v_admin, v_user, 2, '赠送回归测试', v_request, null, null, 'manual');
    raise exception 'grant classification was changed by a replay';
  exception when raise_exception then
    if sqlerrm <> 'GRANT_REQUEST_MISMATCH' then raise; end if;
  end;
  if has_function_privilege('authenticated', 'public.admin_grant_membership(uuid,uuid,integer,text,uuid,text,boolean)', 'execute')
    or has_function_privilege('anon', 'public.get_membership_access_state(uuid)', 'execute')
    or has_table_privilege('authenticated', 'public.membership_entitlements', 'insert') then
    raise exception 'membership privileges exposed to browser roles';
  end if;
  reset role;
end;
$$;
rollback;
