begin;

insert into auth.users(id) values ('00000000-0000-4000-8000-000000000071'), ('00000000-0000-4000-8000-000000000072');

do $$
declare
  u uuid := '00000000-0000-4000-8000-000000000071';
  other uuid := '00000000-0000-4000-8000-000000000072';
  r uuid := '00000000-0000-4000-8000-000000000073';
  settings jsonb := '{"target":7,"minutes":60,"days":[1,3,5],"timezone":"America/Los_Angeles","examDate":null}';
  prompt1 text := 'Task 1' || chr(10) || 'Details';
  prompt2 text := 'Task 2' || chr(10) || 'Details';
  fresh jsonb;
  tasks jsonb;
  assessment1 uuid;
  assessment2 uuid;
  score1 jsonb := '{"criteria":{},"annotations":[],"summary":"T1","overallBand":"6","bandEstimate":"6","scoring":{"rawCriteria":[5,6,6,6],"rawOverall":5.75,"displayOverall":6,"algorithmVersion":"raw-v1","promptVersion":"rubric-v1","modelVersion":"model-v1"}}';
  score2 jsonb := '{"criteria":{},"annotations":[],"summary":"T2","overallBand":"6.5","bandEstimate":"6.5","scoring":{"rawCriteria":[7,6,6,6],"rawOverall":6.25,"displayOverall":6.5,"algorithmVersion":"raw-v1","promptVersion":"rubric-v1","modelVersion":"model-v1"}}';
  report jsonb;
  mock_id uuid;
  drill_id uuid;
  attempt uuid;
  claim jsonb;
  paper_id uuid := '00000000-0000-4000-8000-000000000074';
  paper_version timestamptz;
begin
  tasks := '[
    {"date":"2026-11-28","task":"full_test","source":"built_in","questionId":"first+second","title":"Mock","minutes":60,
      "assignments":{"task1":{"question":{"id":"first","promptLead":"Task 1","promptDetail":"Details"}},
        "task2":{"question":{"id":"second","promptLead":"Task 2","promptDetail":"Details"}}},"reason":{"kind":"mock"}},
    {"date":"2026-11-30","task":"review","source":"review","questionId":"module07-drill","title":"Review","minutes":5,
      "drill":{"id":"module07-drill","version":"fixture","skill":"lang_verb_form","task":"task2","questionKey":"module07-drill",
        "questionType":"gap","format":"gap","difficulty":0.4},"reason":{"kind":"review","review":"present_perfect_past_participle"}}
  ]';
  assert public.commit_adaptive_learning(u,'adaptive-writing-v2',0,null,null,'2026-11-28','2026-11-28','2026-12-11',settings,'{}',tasks);
  select id into mock_id from public.study_plan_tasks where user_id=u and task_type='full_test';
  select id into drill_id from public.study_plan_tasks where user_id=u and task_type='review';
  assert public.adaptive_learning_task(other,mock_id,'writing')->>'status'='missing';
  assert public.adaptive_learning_task(u,mock_id,'writing')->>'status'='ok';

  begin
    update public.study_plan_tasks set status='completed',writing_record_id=r where id=mock_id;
    raise exception 'Missing receipt accepted';
  exception when raise_exception then
    assert SQLERRM='ADAPTIVE_TASK_EVIDENCE_REQUIRED';
  end;
  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type)
    values(u,'task1',encode(sha256(convert_to('first essay','UTF8')),'hex'),
      encode(sha256(convert_to(prompt1,'UTF8')),'hex'),score1,'line_chart') returning id into assessment1;
  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type)
    values(u,'task2',encode(sha256(convert_to('second essay','UTF8')),'hex'),
      encode(sha256(convert_to(prompt2,'UTF8')),'hex'),score2,'two_part') returning id into assessment2;
  score1 := jsonb_set(score1,'{scoring,assessmentId}',to_jsonb(assessment1));
  score2 := jsonb_set(score2,'{scoring,assessmentId}',to_jsonb(assessment2));
  report := jsonb_build_object('studyPlanTaskId',mock_id,'evaluation','{"overallBand":""}'::jsonb,
    'components',jsonb_build_object('task1',jsonb_build_object('questionId','first',
      'essay','first essay','prompt',prompt1,'evaluation',score1)));
  insert into public.writing_records(id,user_id,task_type,title,original_essay,evaluation,record_data,processing_status)
    values(r,u,'mock','Mock','first essay',report->'evaluation',report,'partial');
  assert (select status from public.study_plan_tasks where id=mock_id)='in_progress';
  report := jsonb_set(report,'{components,task2}',jsonb_build_object('questionId','second','essay','second essay','prompt',prompt2,'evaluation',score2));
  report := jsonb_set(report,'{evaluation,overallBand}','"6"');
  update public.writing_records set record_data=report,evaluation=report->'evaluation',processing_status='complete' where id=r;
  assert (select status from public.study_plan_tasks where id=mock_id)='completed';
  update public.writing_records set title='replayed transport' where id=r;
  assert (select count(*) from public.adaptive_learning_events where user_id=u and event_type='AssessmentCompleted')=2;
  begin
    update public.study_plan_tasks set status='pending' where id=mock_id;
    raise exception 'Completed task overwritten';
  exception when raise_exception then
    assert SQLERRM='ADAPTIVE_TASK_COMPLETE';
  end;
  begin
    update public.study_plans set status='replaced' where user_id=u;
    raise exception 'Active plan overwritten';
  exception when raise_exception then
    assert SQLERRM='ADAPTIVE_PLAN_MANAGED';
  end;

  attempt := (public.adaptive_learning_task(u,drill_id,'drill')->>'attemptId')::uuid;
  assert attempt is not null;
  assert attempt=(public.adaptive_learning_task(u,drill_id,'drill')->>'attemptId')::uuid;
  claim := public.claim_writing_drill(u,attempt,'incorrect but submitted');
  perform public.finish_writing_drill(u,attempt,(claim->>'lease')::uuid,'{"score":0,"feedback":"Try again","example":"correct","scoringVersion":"rule-v1"}');
  perform public.finish_writing_drill(u,attempt,(claim->>'lease')::uuid,'{"score":1,"feedback":"Retry"}');
  assert (select status from public.study_plan_tasks where id=drill_id)='completed';
  assert (select count(*) from public.adaptive_learning_events where user_id=u and event_type='DrillCompleted')=1;
  assert exists(select 1 from public.read_writing_skills(u) where skill_id='lang_verb_form');

  fresh := public.adaptive_learning_context(u,'2026-11-28',true);
  assert jsonb_array_length(fresh->'versioned')=2;
  assert jsonb_typeof(fresh#>'{versioned,0,raw}')='array';
  assert jsonb_array_length(public.adaptive_learning_context(other,'2026-11-28',true)->'versioned')=0;
  assert not public.commit_adaptive_learning(u,'adaptive-writing-v2',0,(fresh->>'taskStamp')::timestamptz,
    (fresh#>>'{profile,updated_at}')::timestamptz,'2026-11-28','2026-11-29','2026-12-11',settings,'{}','[]');
  assert public.commit_adaptive_learning(u,'adaptive-writing-v2',(fresh->>'revision')::bigint,(fresh->>'taskStamp')::timestamptz,
    (fresh#>>'{profile,updated_at}')::timestamptz,'2026-11-28','2026-11-29','2026-12-11',settings,'{}','[]');
  assert (select count(*) from public.study_plan_tasks where user_id=u and status='completed')=2;

  insert into public.past_paper_questions(id,task_type,title,question_text,created_by,status,is_visible)
    values(paper_id,'task2','Approved question','Why do people drive? What can cities change?',u,'published',true)
    returning updated_at into paper_version;
  insert into public.question_features(question_id,version,source_hash,source_updated_at,task_type,question_type,topics,difficulty,
    estimated_minutes,supports_drill,source,reliability,vector)
    values(paper_id,'writing-features-v1','fixture-source',paper_version,'task2','two_part','{}',.5,40,true,'curated',.9,'{"t2_multi_question":1}');
  assert jsonb_array_length(public.adaptive_learning_library(u,'writing-features-v1')->'public')=0;
  update public.question_features set review_status='approved' where question_id=paper_id;
  assert jsonb_array_length(public.adaptive_learning_library(u,'writing-features-v1')->'public')=1;
  update public.past_paper_questions set is_visible=false where id=paper_id;
  assert jsonb_array_length(public.adaptive_learning_library(u,'writing-features-v1')->'public')=0;

  insert into public.ai_writing_questions(id,task_type,question_type,question)
    values('AI-T2-'||repeat('a',64),'task2','two_part','{"id":"owned"}');
  insert into public.ai_writing_question_usage(user_id,question_id) values(u,'AI-T2-'||repeat('a',64));
  assert jsonb_array_length(public.adaptive_learning_library(u,'writing-features-v1')->'ai')=1;
  assert jsonb_array_length(public.adaptive_learning_library(other,'writing-features-v1')->'ai')=0;
  insert into public.writing_task_uploads(user_id,request_id,task_type,status,mime_type,file_extension,file_size,pixel_width,
    pixel_height,content_hash,confirmed_question)
    values (u,'confirmed-upload','task2','confirmed','text/plain','txt',64,1,1,'confirmed','{"id":"own-upload"}'),
      (u,'pending-upload','task2','parsed','text/plain','txt',64,1,1,'pending','{"id":"unconfirmed-upload"}');
  assert jsonb_array_length(public.adaptive_learning_library(u,'writing-features-v1')->'private')=1;
  assert jsonb_array_length(public.adaptive_learning_library(other,'writing-features-v1')->'private')=0;
end
$$;

set local role authenticated;
do $$
begin
  assert not has_table_privilege('public.adaptive_learning_state','select');
  assert not has_table_privilege('public.adaptive_learning_events','select');
  assert not has_table_privilege('public.adaptive_learning_drill_items','select');
  assert not has_function_privilege('public.adaptive_learning_context(uuid,date,boolean)','execute');
end
$$;
reset role;
rollback;
