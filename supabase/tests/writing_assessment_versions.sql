begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000051'), ('00000000-0000-4000-8000-000000000052');

do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-000000000051';
  other_id uuid := '00000000-0000-4000-8000-000000000052';
  essay_id uuid := '00000000-0000-4000-8000-000000000053';
  task1 jsonb := '{"annotations":[],"criteria":{},"summary":"Task 1","overallBand":"6","bandEstimate":"6","scoring":{"rawCriteria":[5,6,6,6],"rawOverall":5.75,"displayOverall":6}}';
  task2 jsonb := '{"annotations":[],"criteria":{},"summary":"Task 2","overallBand":"6.5","bandEstimate":"6.5","scoring":{"rawCriteria":[7,6,6,6],"rawOverall":6.25,"displayOverall":6.5}}';
  first uuid;
  second uuid;
  regrade uuid;
  report jsonb;
begin
  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation)
    values(owner_id, 'task1', encode(sha256(convert_to('visual essay','UTF8')),'hex'),
      encode(sha256(convert_to('visual prompt','UTF8')),'hex'), task1) returning id into first;
  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation)
    values(owner_id, 'task2', encode(sha256(convert_to('long essay','UTF8')),'hex'),
      encode(sha256(convert_to('long prompt','UTF8')),'hex'), task2) returning id into second;
  task1 := jsonb_set(task1, '{scoring,assessmentId}', to_jsonb(first));
  task2 := jsonb_set(task2, '{scoring,assessmentId}', to_jsonb(second));
  report := jsonb_build_object('components', jsonb_build_object(
    'task1', jsonb_build_object('essay','visual essay','prompt','visual prompt','questionType','line_chart','evaluation',task1)
  ), 'evaluation','{"overallBand":""}'::jsonb);

  begin
    insert into public.writing_records(id,user_id,task_type,title,original_essay,evaluation,record_data)
      values(essay_id, other_id, 'mock','Mock','both',report->'evaluation',report);
    raise exception 'Foreign assessment accepted';
  exception when check_violation then null;
  end;
  insert into public.writing_records(id,user_id,task_type,title,original_essay,evaluation,record_data)
    values(essay_id,owner_id,'mock','Mock','both',report->'evaluation',report);
  assert (select count(*) from public.current_writing_assessment_events) = 1;

  report := jsonb_set(report, '{components,task2}', jsonb_build_object(
    'essay','long essay','prompt','long prompt','questionType','discussion','evaluation',task2));
  begin
    update public.writing_records set evaluation = '{"overallBand":"6.5"}',
      record_data = jsonb_set(report, '{evaluation,overallBand}', '"6.5"') where id = essay_id;
    raise exception 'Prematurely rounded mock accepted';
  exception when check_violation then null;
  end;

  report := jsonb_set(report, '{evaluation,overallBand}', '"6"');
  update public.writing_records set evaluation = report->'evaluation', record_data = report where id = essay_id;
  update public.writing_records set title = 'Saved again' where id = essay_id;
  assert (select count(*) from public.current_writing_assessment_events) = 2;
  assert (select count(*) from public.writing_assessments where assessment_version = 1) = 2;
  assert (select source_essay from public.writing_assessments where id = first) = 'visual essay';
  assert (select source_prompt from public.writing_assessments where id = second) = 'long prompt';

  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation)
    select user_id,task_type,essay_hash,prompt_hash,evaluation from public.writing_assessments where id = first
    returning id into regrade;
  update public.writing_records set record_data = jsonb_set(report, '{components,task1,evaluation,scoring,assessmentId}', to_jsonb(regrade))
    where id = essay_id;
  assert (select count(*) from public.writing_assessments assessment where assessment.essay_id = '00000000-0000-4000-8000-000000000053') = 3;
  assert (select bool_and(event_type = 'AssessmentCompleted') from public.current_writing_assessment_events);
  assert (select assessment_id from public.current_writing_assessment_events where task_type = 'task1') = regrade;
  begin
    update public.writing_records set record_data = report where id = essay_id;
    raise exception 'Superseded result accepted';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000051', true);
do $$
begin
  assert (select evaluation->'questionTypes' ? 'line_chart' from public.list_recent_writing_record_summaries(50));
  assert not has_table_privilege('public.writing_assessments', 'insert');
  assert not has_table_privilege('public.current_writing_assessment_events', 'select');
end;
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000052', true);
do $$
begin
  assert (select count(*) from public.list_recent_writing_record_summaries(50)) = 0;
end;
$$;
reset role;

delete from public.writing_records where id = '00000000-0000-4000-8000-000000000053';
do $$
begin
  assert (select count(*) from public.current_writing_assessment_events) = 0;
  assert (select count(*) from public.writing_assessments) = 0;
end;
$$;
rollback;
