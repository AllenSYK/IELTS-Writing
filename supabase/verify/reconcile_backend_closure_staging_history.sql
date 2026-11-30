-- Isolated staging ledger only. Keep the combined v8 staging batches intact.
-- Each registered SQL body must match the tracked file byte for byte.
begin;
do $$
declare entry record;
begin
  for entry in select * from (values
    ('20261130154739','20261130151355','backend_algorithm_integrity','f4b11fec0146581602dfd28295a63f8dfd8e7d086b81b806dfaf1f739f75ee7b'),
    ('20261130204857','20261130203543','backend_algorithm_final_closure','e1e27bf23f0d34da05cd61a809f6e364988edb9dc5da25b0d9d81adecc05421e'),
    ('20261130205226','20261130205034','closure_question_cache_and_review','f110c23b379a2accf684204ea613684f737ff7aa66b4346eebb3eb3d3a59bdd1'),
    ('20261130205850','20261130205806','preserve_legacy_plan_recovery','c0823e94a163a0b59c3e044f53f8f12bdb280296a7935deb2fec0ea12c955b3c')
  ) as expected(old_version,repository_version,migration_name,sha256)
  loop
    if (select count(*) from supabase_migrations.schema_migrations m
      where m.version in (entry.old_version,entry.repository_version))<>1 or not exists(
      select 1 from supabase_migrations.schema_migrations m
      where m.version in (entry.old_version,entry.repository_version) and m.name=entry.migration_name
        and cardinality(m.statements)=1 and encode(sha256(convert_to(m.statements[1],'UTF8')),'hex')=entry.sha256
    ) then
      raise exception 'Staging ledger does not match %, repair cancelled', entry.migration_name;
    end if;
    update supabase_migrations.schema_migrations m set version=entry.repository_version
      where m.version=entry.old_version;
  end loop;
end
$$;
commit;
