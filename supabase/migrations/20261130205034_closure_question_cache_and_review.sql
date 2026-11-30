begin;

create or replace function public.adaptive_learning_library(p_user uuid,p_features text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare public_items jsonb; private_items jsonb; ai_items jsonb; ai_features jsonb;
begin
  select coalesce(jsonb_agg(item order by item->'row'->>'id'),'[]'::jsonb) into public_items
  from (
    select distinct on (q.id) jsonb_build_object('row',to_jsonb(q)-'ai_analysis'-'source_image_path'-'created_by',
      'vector',f.vector,'difficulty',f.difficulty,'supportsDrill',f.supports_drill,'revision',f.source_hash) item
    from public.question_features f join public.past_paper_questions q on q.id=f.question_id and q.updated_at=f.source_updated_at
    where f.review_status='approved' and f.version=p_features and q.status='published' and q.is_visible
    order by q.id,f.reviewed_at desc nulls last,f.source_hash
  ) eligible;

  if to_regclass('public.writing_task_uploads') is not null then
    execute 'select coalesce(jsonb_agg(confirmed_question order by id),''[]''::jsonb) from public.writing_task_uploads
      where user_id=$1 and status=''confirmed'' and confirmed_question is not null' into private_items using p_user;
  end if;
  if to_regclass('public.ai_writing_question_usage') is not null then
    execute 'select coalesce(jsonb_agg(question order by id),''[]''::jsonb)
      from public.ai_writing_question_usage u join public.ai_writing_questions q on q.id=u.question_id
      where u.user_id=$1 and u.completed_at is null' into ai_items using p_user;
  end if;
  select coalesce(jsonb_object_agg(cache.source_record_id, jsonb_build_object('vector',cache.feature_vector,
    'difficulty',coalesce(cache.difficulty,.5),'estimatedMinutes',cache.feature_estimated_minutes,
    'confidence',cache.feature_confidence,'source',cache.feature_source)), '{}'::jsonb)
  into ai_features
  from public.canonical_questions cache join public.ai_writing_question_usage u on u.question_id=cache.source_record_id
  join public.ai_writing_questions bank on bank.id=u.question_id and bank.question=cache.question_payload
  where cache.source_table='ai_writing_questions' and cache.source_kind='ai_generated'
    and cache.status='active' and cache.is_shareable and cache.is_valid
    and cache.feature_version=p_features and u.user_id=p_user and u.completed_at is null;
  return jsonb_build_object('aiFeatures',ai_features,'public',public_items,'private',coalesce(private_items,'[]'::jsonb),'ai',coalesce(ai_items,'[]'::jsonb));
end
$$;

create function public.review_question_identity_duplicate(p_admin uuid,p_candidate uuid,p_decision text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare candidate public.question_duplicate_candidates%rowtype;
begin
  if p_decision not in ('confirmed_equivalent','rejected_distinct') then
    raise exception 'Unsupported review decision' using errcode='22023';
  end if;
  select * into candidate from public.question_duplicate_candidates where id=p_candidate for update;
  if not found then return false; end if;
  if candidate.review_status<>'pending' then return candidate.review_status=p_decision; end if;

  if p_decision='confirmed_equivalent' then
    if not exists (
      select 1 from public.canonical_questions a join public.canonical_questions b on a.task_type=b.task_type
      where a.canonical_question_id=candidate.canonical_question_id and b.canonical_question_id=candidate.candidate_canonical_question_id
      and a.source_kind<>'private_upload' and b.source_kind<>'private_upload'
      and (a.task_type='task2' or private.task1_question_identity(a.question_payload,a.prompt_text,a.question_type)
        =private.task1_question_identity(b.question_payload,b.prompt_text,b.question_type))
    ) then
      return false;
    end if;
    insert into public.question_identity_aliases(source_kind,source_question_id,canonical_question_id,equivalence_type,confirmed_by)
      values('ai_generated',candidate.candidate_canonical_question_id,candidate.canonical_question_id,'confirmed_equivalent',p_admin)
      on conflict do nothing;
    update public.canonical_questions set status='archived',is_shareable=false,updated_at=clock_timestamp()
      where canonical_question_id=candidate.candidate_canonical_question_id;
  end if;
  update public.question_duplicate_candidates set review_status=p_decision,reviewed_by=p_admin,reviewed_at=clock_timestamp()
    where id=p_candidate;
  return true;
end
$$;
revoke all on function public.review_question_identity_duplicate(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_question_identity_duplicate(uuid,uuid,text) to service_role;

commit;
