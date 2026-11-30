begin;

do $$
declare
  learner uuid := gen_random_uuid();
  another uuid := gen_random_uuid();
  attempt uuid := gen_random_uuid();
  q1 text := 'Q-T2-' || repeat('a',64);
  q2 text := 'Q-T2-' || repeat('b',64);
  q3 text := 'Q-T2-' || repeat('c',64);
begin
  assert not has_table_privilege('authenticated','public.writing_records','insert,update');
  assert not has_function_privilege('authenticated','public.reserve_shared_pool_question(uuid,text)','execute');
  assert not has_function_privilege('anon','public.load_automatic_question_exclusions(uuid)','execute');
  assert not has_table_privilege('authenticated','public.pending_question_completions','select,delete');
  assert (select relrowsecurity from pg_class where oid='public.shared_question_reservations'::regclass);
  assert private.writing_bkt_step(0,1,1,.1,.12,.08,false)=0;
  assert private.writing_bkt_step(1,0,1,.1,.12,.08,false)=1;
  assert private.writing_bkt_step(1e-30,1,0,.1,.12,.08,true)=1e-30;
  assert abs(private.writing_bkt_step(.5,1,1,.1,.12,.08,false)-.8979591836734694)<1e-14;
  assert abs(private.writing_bkt_step(.5,0,1,.1,.12,.08,true)-.1176470588235294)<1e-14;

  insert into auth.users(id) values(learner),(another);
  insert into public.canonical_questions(canonical_question_id,short_code,fingerprint,task_type,question_type,source_kind,prompt_text,question_payload,is_shareable)
  values(q1,'T2-AAAAAAAA',repeat('a',64),'task2','opinion','ai_generated','Public sample.','{}',true),
        (q2,'T2-BBBBBBBB',repeat('b',64),'task2','opinion','ai_generated','Public sample 2.','{}',true),
        (q3,'T2-CCCCCCCC',repeat('c',64),'task2','opinion','ai_generated','Public sample 3.','{}',true);
  set local role service_role;
  insert into public.writing_records(id,user_id,task_type,title,original_essay,processing_status)
    values(attempt,learner,'task2','Synthetic attempt','A valid saved submission.','failed');
  assert exists(select 1 from public.pending_question_completions where writing_record_id=attempt and user_id=learner);
  begin
    update public.writing_records set user_id=another where id=attempt;
    raise exception 'record ownership changed';
  exception when check_violation then null;
  end;

  assert not exists (select 1 from public.draw_shared_pool_question(learner,'task2',p_start_id=>q1));
  delete from public.pending_question_completions where writing_record_id=attempt;
  assert (select canonical_question_id from public.draw_shared_pool_question(learner,'task2',p_start_id=>q1))=q1;
  assert (select canonical_question_id from public.draw_shared_pool_question(learner,'task2',p_start_id=>q1))=q2;
  assert (select canonical_question_id from public.draw_shared_pool_question(another,'task2',p_start_id=>q1))=q1;
  assert public.load_automatic_question_exclusions(learner)->'reservedCanonicalIds' ? q1;
  perform public.release_shared_question_reservation(learner,q2);
  perform public.record_user_question_completion(learner,q1,attempt,'task2');
  perform public.record_user_question_completion(learner,q1,attempt,'task2');
  assert (select completion_count from public.user_question_completions where user_id=learner and canonical_question_id=q1)=1;
  insert into public.question_duplicate_candidates(canonical_question_id,candidate_canonical_question_id,similarity_score,review_status)
    values(q1,q2,1,'confirmed_equivalent'),(q2,q3,1,'confirmed_equivalent');
  assert not public.is_automatic_question_available(learner,q3);
  assert public.load_automatic_question_exclusions(learner)->'canonicalIds' ? q3;

  assert public.claim_shared_question_generation('matching selection',learner);
  assert not public.claim_shared_question_generation('matching selection',another);
  perform public.release_shared_question_generation('matching selection',another);
  assert not public.claim_shared_question_generation('matching selection',another);
  perform public.release_shared_question_generation('matching selection',learner);
  assert public.claim_shared_question_generation('matching selection',another);
end;
$$;

rollback;
