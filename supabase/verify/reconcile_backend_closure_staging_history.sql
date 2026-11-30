-- This repairs only the isolated Supabase staging ledger for this rehearsal.
-- The recorded SQL must match the tracked file byte for byte. No migration
-- body is run by this repair. Keep the combined v8 staging batches intact.
begin;
do $$
declare repaired integer;
begin
  with expected(old_version,repository_version,migration_name,sha256) as (values
    ('20261130154739','20261130151355','backend_algorithm_integrity','f4b11fec0146581602dfd28295a63f8dfd8e7d086b81b806dfaf1f739f75ee7b'),
    ('20261130204857','20261130203543','backend_algorithm_final_closure','e1e27bf23f0d34da05cd61a809f6e364988edb9dc5da25b0d9d81adecc05421e'),
    ('20261130205226','20261130205034','closure_question_cache_and_review','f110c23b379a2accf684204ea613684f737ff7aa66b4346eebb3eb3d3a59bdd1')
  )
  update supabase_migrations.schema_migrations m set version=e.repository_version
  from expected e
  where m.version=e.old_version and m.name=e.migration_name and cardinality(m.statements)=1
    and encode(sha256(convert_to(m.statements[1],'UTF8')),'hex')=e.sha256
    and not exists(select 1 from supabase_migrations.schema_migrations x where x.version=e.repository_version);
  get diagnostics repaired=row_count;
  if repaired<>3 then
    raise exception 'Unexpected staging ledger, repaired % of 3 entries. Transaction cancelled.',repaired;
  end if;
end
$$;
commit;
