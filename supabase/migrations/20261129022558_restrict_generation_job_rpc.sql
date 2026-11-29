begin;

-- The application resolves the authenticated account before calling this function.
-- Keep the extension API and its scoped service-role call intact.
revoke all on function public.get_active_generation_job(uuid) from public, anon, authenticated;
grant execute on function public.get_active_generation_job(uuid) to service_role;

commit;
