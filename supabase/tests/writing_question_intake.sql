begin;
do $$
declare
  actor uuid := '00000000-0000-4000-8000-000000000041';
  member uuid := '00000000-0000-4000-8000-000000000042';
  upload uuid := '00000000-0000-4000-8000-000000000044';
  base jsonb := '{"taskType":"task2","title":"City planning","questionText":"Cities grow. What should governments do?",
    "summary":"Public transit and housing","sourceType":"exam_recall","sourceName":"Local reports","sourceUrl":"https://example.invalid/a",
    "examDate":"2025-03-01","sourceDate":"2025-03-07","examYear":2025,"examSession":"morning","examMode":"computer",
    "examRegion":"Bristol","completeness":"complete","reliability":"single_report","task1VisualTypes":[],"task1VisualData":null,
    "task2QuestionType":"direct_question","topics":["transport"]}';
  entry jsonb;
  b1 uuid;
  b2 uuid;
  paper_id uuid;
  candidate uuid;
  result jsonb;
  initial_papers bigint;
  initial_visible integer;
  last_page integer;
begin
  insert into auth.users(id) values(actor), (member);
  insert into public.writing_task_uploads (
    id, user_id, request_id, task_type, status, original_file_name, mime_type, file_extension, file_size, content_hash, parse_result, original_text
  ) values (upload, member, 'module04-test', 'task2', 'parsed','prompt.txt','text/plain','txt',100,'checksum',
    '{"taskType":"task2","questionText":"Cities grow. What should governments do?"}', 'Original text');
  if public.confirm_question_upload(actor, upload, '{"taskType":"task2"}', null, null) then raise exception 'Cross-user confirm succeeded'; end if;
  if not public.confirm_question_upload(member, upload, '{"taskType":"task2"}', '{"vector":{"version":1}}', 'https://example.invalid/authorized') then
    raise exception 'Owner confirmation failed'; end if;
  select id into candidate from public.question_upload_candidates where upload_id = upload;
  if candidate is null then raise exception 'Consent did not record candidate'; end if;
  update public.question_upload_candidates set state = 'rejected' where id = candidate;
  if (select status from public.writing_task_uploads where id = upload) <> 'confirmed' then raise exception 'Practice lost on rejection'; end if;
  if not public.confirm_question_upload(member, upload, '{"taskType":"task2"}', null, null)
    or (select count(*) from public.question_upload_candidates where upload_id = upload) <> 1 then raise exception 'Confirmation is not idempotent'; end if;

  if has_table_privilege('authenticated','public.question_upload_candidates','select')
    or has_table_privilege('authenticated','public.writing_task_uploads','update')
    or has_function_privilege('anon','public.browse_question_bank(jsonb,integer,integer,text,text)','execute')
    or has_function_privilege('authenticated','public.confirm_question_upload(uuid,uuid,jsonb,jsonb,text)','execute')
    or not has_function_privilege('service_role','public.apply_question_bank_batch(uuid,uuid,integer[])','execute') then
    raise exception 'Intake grants are incorrect';
  end if;

  entry := jsonb_build_object('row',1,'question',base,'raw',base,'issues','[]'::jsonb,'duplicates','[]'::jsonb,
     'features','{"exactHash":"paper-a","vector":{"version":1}}'::jsonb);
  select count(*) into initial_papers from public.past_paper_questions;
  initial_visible := (public.browse_question_bank('{}',1,12,'random','seed')->>'total')::integer;
  b1 := public.create_question_bank_preview(actor, 'test.csv', 'csv', jsonb_build_array(entry,
    entry || '{"row":2,"issues":["Missing picture"]}'));
  if (select count(*) from public.past_paper_questions) <> initial_papers then raise exception 'Preview published a question'; end if;
  result := public.apply_question_bank_batch(actor, b1, array[1,2]);
  if result <> '{"blocked":1,"created":1}'::jsonb then raise exception 'Unexpected approval result: %', result; end if;
  select id into paper_id from public.past_paper_questions where question_bank_exact_hash = 'paper-a';
  if (select question_bank_features->>'version' from public.past_paper_questions where id = paper_id) <> '1' then raise exception 'Missing feature vector'; end if;

  b2 := public.create_question_bank_preview(actor, 'test.xlsx', 'xlsx', jsonb_build_array(
    entry || jsonb_build_object('question', base || '{"sourceUrl":"https://example.invalid/b","sourceDate":"2025-03-08"}'),
    entry || jsonb_build_object('row', 2, 'question', base || '{"examDate":"2025-04-04","examRegion":"London","sourceUrl":"https://example.invalid/c"}')));
  result := public.apply_question_bank_batch(actor, b2, array[1]);
  if result <> '{"linked":1,"ready":1}'::jsonb
     or (select state from public.question_bank_batches where id = b2) <> 'partial' then raise exception 'Chunk apply failed: %', result; end if;
  if public.apply_question_bank_batch(actor, b2, array[1,2]) <> '{"linked":2}'::jsonb then raise exception 'Chunk completion failed'; end if;
  if (select count(*) from public.past_paper_questions) <> initial_papers + 1
     or (select count(*) from public.active_question_exam_occurrences where question_id = paper_id) <> 2
     or (select jsonb_array_length(sources) from public.active_question_exam_occurrences where exam_date = '2025-03-01') <> 2 then
     raise exception 'Question, appearance and evidence dedupe failed';
  end if;

  insert into public.past_paper_questions (task_type,title,question_text,status,source_type,created_by)
    select 'task2','Fixture '||i,'Which policy should change in fixture '||i||'?','published','curated', actor from generate_series(1,355) i;
  last_page := (initial_visible + 356 + 11) / 12;
  result := public.browse_question_bank('{}',last_page,12,'random','seed');
  if (result->>'total')::integer <> initial_visible + 356
     or jsonb_array_length(result->'items') <> initial_visible + 356 - (last_page - 1) * 12 then
    raise exception 'Pagination truncates seeded corpus';
  end if;
  result := public.browse_question_bank('{"taskType":"task2","sourceTypes":["exam_recall"],"topic":"transport","frequencyLevel":"normal",
    "year":2025,"examDateFrom":"2025-04-01","examDateTo":"2025-04-30","examSession":"morning","examMode":"computer",
    "region":"London","completeness":"complete","search":"Local reports"}',1,12,'frequency',null);
  if result->>'total' <> '1' then raise exception 'Actual browse filter mismatch %', result; end if;
  if public.browse_question_bank('{"region":"Bristol","examDateFrom":"2025-04-01"}',1,12,'newest',null)->>'total' <> '0'
    then raise exception 'Exam filters matched across different appearances'; end if;
  if public.question_bank_years() <> array[2025] then raise exception 'Year aggregation failed'; end if;

  perform public.roll_back_question_bank_batch(actor,b1);
  if (select status from public.past_paper_questions where id = paper_id) <> 'published'
     or (select jsonb_array_length(sources) from public.active_question_exam_occurrences where exam_date = '2025-03-01') <> 1 then
    raise exception 'First rollback removed shared question or unrelated evidence';
  end if;
  perform public.roll_back_question_bank_batch(actor,b2);
  if (select status from public.past_paper_questions where id = paper_id) <> 'archived'
    or exists (select 1 from public.active_question_exam_occurrences where question_id = paper_id) then raise exception 'Rollback failed'; end if;
  perform public.restore_question_bank_batch(actor,b1);
  if (select status from public.past_paper_questions where id = paper_id) <> 'published'
    or (select count(*) from public.active_question_exam_occurrences where question_id = paper_id) <> 1 then raise exception 'Restore failed'; end if;
  begin
    update public.past_paper_questions set question_text = 'Edited text' where id = paper_id;
    raise exception 'Approved version unexpectedly edited';
  exception when raise_exception then
    if sqlerrm <> 'QUESTION_VERSION_IMMUTABLE' then raise; end if;
  end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000041', true);
do $$
begin
  if exists (select 1 from public.writing_task_uploads) then raise exception 'Uploader row leaked across accounts'; end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000042', true);
do $$
begin
  if (select count(*) from public.writing_task_uploads) <> 1 then raise exception 'Own upload could not be read'; end if;
end $$;
reset role;
set local role service_role;
select public.browse_question_bank('{}',1,12,'newest',null);
reset role;
rollback;
