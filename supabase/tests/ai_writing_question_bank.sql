begin;

insert into auth.users (id) values
  ('98765432-1111-4111-8111-111111111111'),
  ('98765432-2222-4222-8222-222222222222');

do $$
declare
  first_user uuid := '98765432-1111-4111-8111-111111111111';
  second_user uuid := '98765432-2222-4222-8222-222222222222';
  map_id text := 'AI-T1-' || repeat('1', 64);
  new_map_id text := 'AI-T1-' || repeat('2', 64);
  essay_id text := 'AI-T2-' || repeat('3', 64);
  record_id uuid := gen_random_uuid();
begin
  if has_table_privilege('authenticated', 'public.ai_writing_questions', 'select')
    or has_table_privilege('authenticated', 'public.ai_writing_question_usage', 'insert')
    or has_function_privilege('authenticated', 'public.archive_and_reserve_ai_writing_question(uuid,text,text,text,text,jsonb)', 'execute')
    or has_function_privilege('anon', 'public.draw_ai_writing_question(uuid,text,text,text,text)', 'execute') then
    raise exception 'Question bank is exposed to a public role';
  end if;

  insert into public.ai_writing_questions (id, task_type, question_type, selection_tag, question)
  values (map_id, 'task1', 'map', 'campus_plan', jsonb_build_object('id', map_id));

  if public.draw_ai_writing_question(first_user, 'task1', 'map', 'town_change', map_id) is not null
    or public.draw_ai_writing_question(first_user, 'task1', 'floor_plan', 'campus_plan', map_id) is not null then
    raise exception 'Draw ignored the selected type or tag';
  end if;
  if public.draw_ai_writing_question(first_user, 'task1', 'map', 'campus_plan', map_id)->>'id' is distinct from map_id
    or public.draw_ai_writing_question(second_user, 'task1', 'map', 'campus_plan', map_id)->>'id' is distinct from map_id
    or public.draw_ai_writing_question(first_user, 'task1', 'map', 'campus_plan', map_id) is not null then
    raise exception 'The same question should be available to another account, only once per account';
  end if;

  if not public.archive_and_reserve_ai_writing_question(first_user, new_map_id, 'task1', 'map', 'campus_plan', jsonb_build_object('id', new_map_id))
    or public.archive_and_reserve_ai_writing_question(first_user, new_map_id, 'task1', 'map', 'campus_plan', jsonb_build_object('id', new_map_id))
    or not public.archive_and_reserve_ai_writing_question(first_user, essay_id, 'task2', 'agree_disagree', 'education', jsonb_build_object('id', essay_id)) then
    raise exception 'Reservations are not unique per account and question';
  end if;

  insert into public.writing_records (id, user_id, task_type, title, original_essay, record_data)
  values (record_id, first_user, 'mock', 'Mock exam', 'A submitted essay', jsonb_build_object(
    'questionId', new_map_id || '+' || essay_id,
    'components', jsonb_build_object(
      'task1', jsonb_build_object('questionId', new_map_id, 'essay', 'A map response'),
      'task2', jsonb_build_object('questionId', essay_id, 'essay', 'An essay response')
    )
  ));

  delete from public.writing_records where id = record_id;
  if (select count(*) from public.ai_writing_question_usage
      where user_id = first_user and question_id in (new_map_id, essay_id) and completed_at is not null) <> 2 then
    raise exception 'Mock components should remain completed after deleting the writing record';
  end if;
  insert into public.writing_records (id, user_id, task_type, title, original_essay, record_data)
  values (record_id, second_user, 'task1', 'Map exercise', 'A submitted map essay', jsonb_build_object('questionId', map_id));
  if not exists (select 1 from public.ai_writing_question_usage
    where user_id = second_user and question_id = map_id and completed_at is not null) then
    raise exception 'A single Task 1 submission did not record completion';
  end if;

  if public.draw_ai_writing_question(first_user, 'task1', null, null, map_id) is not null
    or public.draw_ai_writing_question(second_user, 'task1', null, null, map_id)->>'id' is distinct from new_map_id then
    raise exception 'A newly archived question was repeated or unavailable to another account';
  end if;
end;
$$;

rollback;
