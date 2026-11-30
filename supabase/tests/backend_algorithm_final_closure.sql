begin;
insert into auth.users(id) values ('0138fdde-9101-4421-a343-2cb316e93001'),('0138fdde-9101-4421-a343-2cb316e93002');
set local role service_role;
do $$
declare
  learner uuid := '0138fdde-9101-4421-a343-2cb316e93001';
  other_user uuid := '0138fdde-9101-4421-a343-2cb316e93002';
  lease uuid := gen_random_uuid();
  other_lease uuid := gen_random_uuid();
  legacy text := 'Q-T1-'||repeat('a',64);
  variant text := 'Q-T1-'||repeat('b',64);
  legacy_json jsonb := '{"id":"closure-primary","taskType":"task1","questionType":"line_chart","promptLead":"The chart describes plant output from 2021 to 2025.","chartSpec":{"kind":"line","yAxis":{"unit":"MW"},"series":[{"name":"Plant A","values":[10,15]}]}}';
  alternative jsonb := jsonb_set(legacy_json,'{chartSpec,yAxis,unit}','"mW"')||'{"id":"closure-variant"}';
  essay text := 'This synthetic essay compares the amount produced by two sites over several years.';
  submitted jsonb;
  attempts jsonb;
  attempt uuid;
  report uuid;
  matched text;
  problem text := 'Should public transport be made free to improve air quality? Discuss both views.';
  task2 text;
  review uuid;
begin
  assert not has_table_privilege('authenticated','public.writing_submission_attempts','SELECT');
  assert not has_function_privilege('anon','public.claim_writing_submission(uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.finish_writing_submission(uuid,uuid,uuid,jsonb,text,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.register_task1_question_identity(text,text,text,text,text,jsonb,text,jsonb,boolean,text,text,text,uuid)','execute');
  assert not has_function_privilege('authenticated','public.generate_study_plan_slot_for_user(uuid,date,date,jsonb,jsonb,jsonb,text,jsonb)','execute');

  perform public.register_canonical_question(legacy,'T1-AAAAAAAA',repeat('a',64),'canonical-v1','task1','line_chart',
    null,null,.5,'ai_generated',true,true,'ai_writing_questions','closure-primary',null,null,legacy_json->>'promptLead',legacy_json);
  select canonical_question_id into matched from public.register_task1_question_identity(repeat('c',64),repeat('a',64),
    'real_exam','past_paper_questions','closure-equivalent',legacy_json,legacy_json->>'promptLead',null,false,null,null,null,learner);
  assert matched=legacy, 'dual read must reuse the original canonical ID';
  select canonical_question_id into matched from public.register_task1_question_identity(repeat('b',64),repeat('a',64),
    'ai_generated','ai_writing_questions','closure-variant',alternative,alternative->>'promptLead',null,true,null,null,null,learner);
  assert matched=variant, 'MW and mW must never share the old fingerprint resolution';
  assert (select question_payload#>>'{chartSpec,yAxis,unit}' from public.canonical_questions where canonical_question_id=legacy)='MW';
  assert (select question_payload#>>'{chartSpec,yAxis,unit}' from public.canonical_questions where canonical_question_id=variant)='mW';

  insert into public.question_duplicate_candidates(canonical_question_id,candidate_canonical_question_id,similarity_score)
    values(legacy,variant,1) returning id into review;
  assert not public.review_question_identity_duplicate(learner,review,'confirmed_equivalent');
  assert public.review_question_identity_duplicate(learner,review,'rejected_distinct');
  assert public.review_question_identity_duplicate(learner,review,'rejected_distinct');

  select canonical_question_id into task2 from public.register_task2_question_identity(repeat('d',64),
    '{"id":"closure-t2","taskType":"task2","questionType":"discussion"}',problem,'real_exam','past_paper_questions',
    'closure-t2',null,false,null,null,null,null);
  select canonical_question_id into matched from public.register_task2_question_identity(repeat('e',64),
    '{"id":"closure-t2-ai","taskType":"task2","questionType":"agree_disagree"}',lower(problem),'ai_generated','ai_writing_questions',
    'closure-t2-ai',null,true,null,null,null,null);
  assert matched=task2, 'Task 2 identity persists across sources and category labels';

  submitted := jsonb_build_array(
    jsonb_build_object('type','task1','key',repeat('1',64),'canonicalId',legacy,'sourceKind','ai_generated','sourceQuestionId','closure-primary',
      'prompt',legacy_json->>'promptLead','essay',essay,'draftId','closure-mock'),
    jsonb_build_object('type','task2','key',repeat('2',64),'canonicalId',task2,'sourceKind','real_exam','prompt',problem,
      'essay',essay,'draftId','closure-mock'));
  attempts := public.claim_writing_submission(learner,lease,submitted);
  attempt := (attempts#>>'{0,attemptId}')::uuid;
  assert jsonb_array_length(attempts)=2 and attempts#>>'{0,status}'='claimed';
  assert public.claim_writing_submission(learner,other_lease,submitted)#>>'{0,status}'='busy';
  assert not public.is_automatic_question_available(learner,legacy);
  assert public.is_automatic_question_available(learner,variant);
  assert public.is_automatic_question_available(other_user,legacy);
  assert public.finish_writing_submission(other_user,attempt,lease,null,null,null) is null;
  perform public.finish_writing_submission(learner,attempt,lease,null,null,null);
  assert public.claim_writing_submission(learner,other_lease,submitted)#>>'{0,attemptId}'=attempt::text;
  assert (select completion_count from public.user_question_completions where user_id=learner and canonical_question_id=legacy)=1;
  report := public.finish_writing_submission(learner,attempt,other_lease,'{"overallBand":"6.5"}','line_chart','[]');
  assert report is not null;
  assert public.claim_writing_submission(learner,lease,submitted)#>>'{0,assessmentId}'=report::text;
  assert private.automatic_assignments_blocked(learner,null,jsonb_build_object('task1',jsonb_build_object('question',legacy_json)));
  assert not private.automatic_assignments_blocked(other_user,null,jsonb_build_object('task1',jsonb_build_object('question',legacy_json)));

  raise notice 'dual-read retained v1 ID, case-sensitive chart collision split, Task 2 cross-source unified, mock rows %, retry count 1, cross-user isolation passed', jsonb_array_length(attempts);
end
$$;
rollback;
