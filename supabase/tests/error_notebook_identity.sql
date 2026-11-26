begin;

do $$
declare
  actor uuid := gen_random_uuid();
  first_report uuid := gen_random_uuid();
  second_report uuid := gen_random_uuid();
  tense_pattern uuid;
  analysis_pattern uuid;
  deletion_pattern uuid;
  attempt uuid := gen_random_uuid();
  result jsonb;
  errors jsonb := '[
    {"category":"tense","title":"时态","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","exampleCorrect":"Sales increased.","explanation":"使用过去时。"},
    {"category":"tense","title":"时态","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","exampleCorrect":"Sales rose.","explanation":"同一位置的另一改法。"},
    {"category":"word_choice","title":"用词","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","exampleCorrect":"Sales increased.","explanation":"重复改法。"},
    {"category":"tense","title":"时态","sourceLocation":"task2:16:31","exampleWrong":"Sales increase.","exampleCorrect":"Sales increased.","explanation":"使用过去时。"},
    {"category":"cohesion","title":"衔接","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","exampleCorrect":" Sales  increase. ","explanation":"交代两句之间的关系。"},
    {"category":"paragraph_structure","title":"段落结构","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","explanation":"交代两句之间的关系！"},
    {"category":"idea_development","title":"论证展开","sourceLocation":"task2:0:15","exampleWrong":"Sales increase.","explanation":"增加能够支持结论的数字。"},
    {"category":"task_response","title":"任务回应","sourceLocation":"task2:32:45","exampleWrong":"I like cakes.","exampleCorrect":"I like cakes.","explanation":"删除整个段落，与题目无关。"}
  ]';
begin
  insert into auth.users(id,email) values (actor,'notebook-identity@example.invalid');
  insert into public.writing_records(id,user_id,task_type,title,original_essay,evaluation,submitted_at) values
    (first_report,actor,'task2','First','Sales increase. Sales increase. I like cakes.','{}',now() - interval '1 day'),
    (second_report,actor,'task2','Second','Attendance figures increase.','{}',now() + interval '1 day');
  set local role service_role;

  -- One winner for alternate references at the same location, one for the
  -- repeated location, and three independent pieces of structural feedback.
  -- The real extractor orders these before the RPC. Start with its canonical correction.
  result := public.save_writing_error_occurrences(actor, first_report, jsonb_build_array(errors -> 0));
  if (result ->> 'total')::int <> 1 then raise exception 'initial extraction failed'; end if;
  update public.writing_records set evaluation = '{"annotationsAdded":true}' where id = first_report;
  begin
    perform public.save_writing_error_occurrences(actor, first_report, errors, now() - interval '1 minute');
    raise exception 'stale grading snapshot accepted';
  exception when sqlstate 'PT409' then null;
  end;

  result := public.save_writing_error_occurrences(actor, first_report, errors);
  if result ->> 'extracted' <> '4' or result ->> 'total' <> '5' then raise exception 'unexpected occurrence count %', result; end if;
  result := public.save_writing_error_occurrences(actor, first_report, errors);
  if result ->> 'extracted' <> '0' or result ->> 'total' <> '5' then raise exception 'retry duplicated an occurrence %', result; end if;

  select id into strict tense_pattern from public.writing_error_patterns where user_id = actor and category = 'tense';
  select id into strict analysis_pattern from public.writing_error_patterns where user_id = actor
    and category in ('cohesion', 'paragraph_structure');
  select id into strict deletion_pattern from public.writing_error_patterns where user_id = actor and category = 'task_response';

  if (select occurrence_count from public.writing_error_patterns where id = tense_pattern) <> 1
    or (select count(*) from public.writing_error_occurrences where error_pattern_id = tense_pattern) <> 2 then
    raise exception 'independent locations or distinct-essay count lost';
  end if;
  if public.error_notebook_exercise(actor, analysis_pattern, first_report) ->> 'kind' <> 'knowledge'
    or public.error_notebook_exercise(actor, analysis_pattern, first_report) ->> 'reference' is not null
    or public.error_notebook_exercise(actor, deletion_pattern, first_report) ->> 'kind' <> 'delete'
    or public.error_notebook_exercise(actor, deletion_pattern, first_report) ->> 'reference' is not null then
    raise exception 'same-text answer became a correction or removal was mislabeled';
  end if;

  begin
    insert into public.writing_error_occurrences (
      user_id, writing_record_id, error_pattern_id, error_category, source_location, exercise_kind, counts_toward_pattern
    ) values (actor, first_report, analysis_pattern, 'tense', 'task2:0:15', 'grammar', false);
    raise exception 'direct insert bypassed location uniqueness';
  exception when unique_violation then null;
  end;
  begin
    insert into public.writing_error_occurrences (
      user_id, writing_record_id, error_pattern_id, error_category, source_location, exercise_kind, advice_key, counts_toward_pattern
    )
    select actor, first_report, analysis_pattern, 'article', source_location, exercise_kind, advice_key, false
      from public.writing_error_occurrences where error_pattern_id = tense_pattern and source_location = 'task2:0:15';
    raise exception 'direct insert bypassed cross-category advice uniqueness';
  exception when unique_violation then null;
  end;

  result := public.save_error_notebook_review(actor, tense_pattern, attempt, 'rules', 'correct', null);
  if result ->> 'masteryLevel' <> '0.20' or result ->> 'independentReviewCount' <> '1' then
    raise exception 'valid review did not update mastery %', result;
  end if;
  result := public.save_error_notebook_review(actor, tense_pattern, attempt, 'rules', 'correct', null);
  if result ->> 'alreadySaved' <> 'true' or result ->> 'independentReviewCount' <> '1' then
    raise exception 'review retry advanced mastery %', result;
  end if;
  perform public.save_writing_error_occurrences(actor, second_report, jsonb_build_array((errors -> 0) ||
    '{"exampleWrong":"Attendance figures increase.","exampleCorrect":"Attendance figures increased.","sourceLocation":"task2:0:28"}'::jsonb));
  if not exists (select 1 from public.writing_error_patterns where id = tense_pattern and occurrence_count = 2 and relapse_count = 1) then
    raise exception 'reappearance in another essay did not count once';
  end if;
end
$$;

rollback;
