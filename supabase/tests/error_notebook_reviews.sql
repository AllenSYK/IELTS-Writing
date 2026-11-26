begin;

create function pg_temp.fail_review_progress() returns trigger language plpgsql as $$
begin
  if current_setting('notebook_test.fail_progress', true) = 'on' then
    raise exception 'INJECTED_PROGRESS_FAILURE';
  end if;
  return new;
end
$$;
create trigger test_fail_progress before update on public.writing_error_patterns
for each row execute function pg_temp.fail_review_progress();

do $$
declare
  actor uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  task1 uuid := gen_random_uuid();
  task2 uuid := gen_random_uuid();
  mock uuid := gen_random_uuid();
  empty_record uuid := gen_random_uuid();
  pattern uuid;
  advice uuid;
  knowledge uuid;
  attempt uuid := gen_random_uuid();
  failed_attempt uuid := gen_random_uuid();
  result jsonb;
  i integer;
  expected_intervals integer[] := array[1, 3, 7, 14, 30];
  tense jsonb := '[{
    "normalizedKey":"tense:fixture", "category":"tense", "title":"时态",
    "exampleWrong":"In 2010, sales increase.", "exampleCorrect":"In 2010, sales increased.",
    "sentenceExcerpt":"In 2010, sales increase.", "explanation":"过去的年份需要过去时。",
    "description":"过去的年份需要过去时。"
  }]';
begin
  insert into auth.users(id, email) values (actor, 'notebook-test@example.invalid'), (stranger, 'notebook-other@example.invalid');
  insert into public.writing_records(id,user_id,task_type,title,original_essay,evaluation,submitted_at) values
    (task1,actor,'task1','首篇图表','In 2010, sales increase.','{}',now() - interval '3 days'),
    (task2,actor,'task2','后续作文','In 2010, sales increase.','{}',now() + interval '1 day'),
    (mock,actor,'mock','模考','Some people disagree.','{}',now() - interval '1 day'),
    (empty_record,actor,'task1','零条报告','Sentence with no errors.','{}',now());
  set local role service_role;

  if has_function_privilege('authenticated', 'public.save_error_notebook_review(uuid,uuid,uuid,text,text,numeric)', 'execute')
    or has_function_privilege('anon', 'public.list_error_notebook(uuid,uuid,text,text,text,boolean,integer,integer)', 'execute')
    or has_table_privilege('authenticated', 'public.writing_error_patterns', 'update')
    or has_table_privilege('authenticated', 'public.writing_error_reviews', 'insert') then
    raise exception 'privileged notebook RPC exposed';
  end if;

  result := public.save_writing_error_occurrences(actor, empty_record, '[]');
  if (result ->> 'total')::int <> 0 or (select error_extracted_at is null from public.writing_records where id = empty_record) then
    raise exception 'zero-result collection did not persist';
  end if;
  perform public.save_writing_error_occurrences(actor, task1, tense);
  result := public.save_writing_error_occurrences(actor, task1, tense);
  if result ->> 'total' <> '1' or result ->> 'extracted' <> '0' then raise exception 'duplicate occurrence'; end if;
  result := public.save_writing_error_occurrences(actor, task1, '[{"normalizedKey":"grammar:later-rule","category":"tense","title":"时态"}]');
  if result ->> 'total' <> '1' or result ->> 'extracted' <> '0' then raise exception 'rule change reprocessed a completed report'; end if;
  perform public.save_writing_error_occurrences(actor, mock, '[
    {"normalizedKey":"overview:advice","category":"overview","title":"概述","description":"Add a clearer overview.",
     "explanation":"Add a clearer overview."},
    {"normalizedKey":"cohesion:review","category":"cohesion","title":"衔接","exampleWrong":"Some people disagree.",
     "exampleCorrect":"However, some people disagree.","description":"点明对照关系。",
     "sentenceExcerpt":"Some people disagree.","explanation":"点明对照关系。"}
  ]');
  select id into pattern from public.writing_error_patterns where user_id = actor and category = 'tense';
  select id into advice from public.writing_error_patterns where user_id = actor and category = 'overview';
  select id into knowledge from public.writing_error_patterns where user_id = actor and category = 'cohesion';

  if public.error_notebook_exercise(actor, advice, mock) is not null
    or public.error_notebook_exercise(stranger, pattern, task1) is not null
    or public.error_notebook_exercise(actor, pattern, mock) is not null then raise exception 'invalid or out-of-scope exercise'; end if;
  result := public.list_error_notebook(actor, task1, null, null, 'recent', true, 0, 20);
  if result ->> 'total' <> '1' or result #>> '{patterns,0,exercise,sourceRecordId}' <> task1::text
    or result #> '{patterns,0,exercise}' ? 'reference' then raise exception 'wrong due list or exposed answer'; end if;
  result := public.get_error_notebook_overview(actor, task1);
  if result ->> 'recordTitle' <> '首篇图表' or result ->> 'total' <> '1' or result ->> 'due' <> '1'
    or result #>> '{byTask,task1}' <> '1' then raise exception 'report scope mismatch'; end if;
  result := public.get_error_notebook_overview(actor, null);
  if result ->> 'total' <> '3' or result ->> 'due' <> '2' or result #>> '{byTask,mock}' <> '1'
    or jsonb_array_length(result -> 'trend') <> 8 then raise exception 'global scope mismatch'; end if;

  perform public.save_error_notebook_review(actor, pattern, gen_random_uuid(), 'self', 'correct', null);
  perform public.save_error_notebook_review(actor, knowledge, gen_random_uuid(), 'knowledge', 'attempted', null);
  if exists (select 1 from public.writing_error_patterns where id in (pattern, knowledge)
    and (mastery_level <> 0 or independent_review_count <> 0 or next_review_at <= now()))
    then raise exception 'self or knowledge inflated objective mastery'; end if;

  perform set_config('notebook_test.fail_progress', 'on', true);
  begin
    perform public.save_error_notebook_review(actor, pattern, failed_attempt, 'rules', 'correct', null);
    raise exception 'fault injection did not run';
  exception when others then
    if sqlerrm <> 'INJECTED_PROGRESS_FAILURE' then raise; end if;
  end;
  perform set_config('notebook_test.fail_progress', 'off', true);
  if exists (select 1 from public.writing_error_reviews where id = failed_attempt) then raise exception 'failed write was not atomic'; end if;

  result := public.save_error_notebook_review(actor, pattern, attempt, 'ai', 'correct', null);
  if result ->> 'status' <> 'improving' or result ->> 'independentReviewCount' <> '1' then raise exception 'first valid review not counted'; end if;
  result := public.save_error_notebook_review(actor, pattern, attempt, 'ai', 'correct', null);
  if result ->> 'alreadySaved' <> 'true' or result ->> 'independentReviewCount' <> '1' then raise exception 'same attempt counted twice'; end if;
  result := public.save_error_notebook_review(actor, pattern, gen_random_uuid(), 'rules', 'correct', null);
  if result ->> 'independentReviewCount' <> '1' or result ->> 'progressUpdated' <> 'false' then raise exception 'same-day repeat inflated progress'; end if;
  for i in 2..5 loop
    update public.writing_error_patterns set last_independent_review_at = now() - interval '31 days',
      next_review_at = now() - interval '1 minute' where id = pattern;
    result := public.save_error_notebook_review(actor, pattern, gen_random_uuid(), 'rules', 'correct', null);
    if result ->> 'independentReviewCount' <> i::text
      or (result ->> 'nextReviewAt')::timestamptz <> now() + make_interval(days => expected_intervals[i])
      or (i < 5 and result ->> 'status' = 'mastered')
      then raise exception 'incorrect interval or early mastery on stage %', i; end if;
  end loop;
  if result ->> 'status' <> 'mastered' then raise exception 'distributed mastery never reached'; end if;

  result := public.save_error_notebook_review(actor, pattern, gen_random_uuid(), 'rules', 'incorrect', null);
  if (result ->> 'nextReviewAt')::timestamptz <> now() + interval '1 day'
    or result ->> 'status' = 'mastered' then raise exception 'incorrect result did not shorten interval'; end if;

  perform public.save_writing_error_occurrences(actor, task2, tense);
  perform public.save_writing_error_occurrences(actor, task2, tense);
  if not exists (select 1 from public.writing_error_patterns where id = pattern and relapse_count = 1
    and occurrence_count = 2 and status = 'improving' and mastery_level <= 0.20 and next_review_at = now())
    then raise exception 'relapse was miscounted or the pattern was not requeued'; end if;

  perform public.set_error_notebook_archived(actor, pattern, true);
  result := public.list_error_notebook(actor, task1, null, null, 'recent', true, 0, 20);
  if result ->> 'total' <> '0' then raise exception 'archived pattern still due'; end if;
  if public.set_error_notebook_archived(actor, pattern, false) <> 'improving' then raise exception 'restore lost status'; end if;
  if (select count(*) from public.writing_error_reviews where id = attempt) <> 1 then raise exception 'review identity not unique'; end if;
end
$$;
rollback;
