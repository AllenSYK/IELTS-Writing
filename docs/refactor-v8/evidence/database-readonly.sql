-- Module 00 reproduction queries. Run with authorized read-only access.
begin read only;

select task_type, count(*) as published, count(*) filter (where is_visible) as visible,
       count(*) filter (where task1_visual_data is null or task1_visual_data in ('null'::jsonb, '{}'::jsonb, '[]'::jsonb)) as missing_visual,
       count(*) filter (where is_visible and (task1_visual_data is null or task1_visual_data in ('null'::jsonb, '{}'::jsonb, '[]'::jsonb))) as visible_missing_visual
from public.past_paper_questions
where status = 'published'
group by task_type order by task_type;

select count(*) as all_rows, min(exam_date) as earliest, max(exam_date) as latest,
       count(*) filter (where exam_date is null) as undated,
       count(*) filter (where exam_date > date '2026-11-28') as after_audit_date
from public.past_paper_questions;

select task_type,
       count(*) filter (where extract(month from exam_date) = 1 and extract(day from exam_date) = 1) as january_1,
       count(*) filter (where source_year is not null and extract(year from exam_date) <> source_year) as conflicts_source_year,
       count(*) filter (where exam_date::date > created_at::date) as after_creation
from public.past_paper_questions where status = 'published'
group by task_type order by task_type;

select kind as visual_type, count(*) as visible_rows
from public.past_paper_questions
cross join lateral jsonb_array_elements_text(
  case when jsonb_typeof(task1_visual_types) = 'array' then task1_visual_types else '[]'::jsonb end
) as kind
where status = 'published' and is_visible and task_type = 'task1_academic'
group by kind order by kind;

select c.relname as name, c.relkind as kind, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1;

select table_name, ordinal_position, column_name, data_type, is_nullable, column_default
from information_schema.columns where table_schema = 'public' order by 1, 2;

select c.relname as relation, k.conname, pg_get_constraintdef(k.oid)
from pg_constraint k join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' order by 1, 2;

select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2;
select * from pg_policies where schemaname in ('public', 'storage') order by schemaname, tablename, policyname;
select table_name, grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role') order by 1, 2, 3;

select p.proname, pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid), p.prosecdef,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec,
       (select s from unnest(p.proconfig) s where s like 'search_path=%') as search_path
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and not exists (
  select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
) order by 1, 2;

select c.relname, t.tgname, pg_get_triggerdef(t.oid)
from pg_trigger t join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal and n.nspname in ('public', 'auth') order by 1, 2;

select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;
select version from supabase_migrations.schema_migrations order by version;
select current_setting('server_version') as version;
select extname from pg_extension order by extname;

rollback;
