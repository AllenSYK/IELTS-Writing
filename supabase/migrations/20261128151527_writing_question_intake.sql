-- Additive intake schema. The existing renderer payloads and published question IDs stay valid.
alter table public.writing_task_uploads
  alter column pixel_width drop not null,
  alter column pixel_height drop not null,
  add column original_text text;
revoke update, delete on public.writing_task_uploads from authenticated;

create table public.question_bank_batches (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  adapter text not null,
  state text not null default 'preview' check (state in ('preview', 'partial', 'committed', 'rolled_back')),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.past_paper_questions
  add column question_bank_batch_id uuid references public.question_bank_batches(id),
  add column question_bank_archived_by uuid references public.question_bank_batches(id),
  add column question_bank_exact_hash text,
  add column question_bank_features jsonb;
create unique index question_bank_exact_hash_idx on public.past_paper_questions(question_bank_exact_hash)
  where question_bank_exact_hash is not null;

create table public.question_bank_lines (
  batch_id uuid not null references public.question_bank_batches(id),
  row_no integer not null check (row_no > 0),
  raw jsonb,
  canonical jsonb,
  features jsonb,
  issues jsonb not null default '[]',
  duplicates jsonb not null default '[]',
  state text not null default 'ready' check (state in ('ready', 'blocked', 'created', 'linked', 'failed')),
  question_id uuid references public.past_paper_questions(id),
  message text,
  processed_by uuid references auth.users(id) on delete set null,
  processed_at timestamptz,
  primary key (batch_id, row_no)
);
create index question_bank_lines_question_idx on public.question_bank_lines(question_id) where question_id is not null;

create table public.question_exam_occurrences (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.past_paper_questions(id),
  exam_date date,
  exam_year integer check (exam_year between 1980 and 2200),
  exam_session text not null,
  exam_mode text not null,
  exam_country text,
  exam_region text,
  exam_city text,
  occurrence_key text not null,
  unique (question_id, occurrence_key)
);

create table public.question_exam_occurrence_batches (
  occurrence_id uuid not null references public.question_exam_occurrences(id),
  batch_id uuid not null,
  row_no integer not null,
  source_date date,
  source_url text not null,
  source_type text not null,
  reliability text not null,
  primary key (occurrence_id, batch_id, row_no),
  foreign key (batch_id, row_no) references public.question_bank_lines(batch_id, row_no)
);
create index question_exam_occurrence_batches_line_idx on public.question_exam_occurrence_batches(batch_id, row_no);

create table public.question_upload_candidates (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid unique references public.writing_task_uploads(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  source_url text,
  file_name text,
  source_hash text not null,
  recognized jsonb not null,
  confirmed_question jsonb not null,
  features jsonb not null,
  duplicate_status text not null default 'unchecked' check (duplicate_status in ('unchecked', 'none', 'candidates')),
  authorized_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending', 'in_review', 'accepted', 'rejected')),
  batch_id uuid unique references public.question_bank_batches(id),
  copyright_evidence text,
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);
create index question_upload_candidates_review_idx on public.question_upload_candidates(state, authorized_at);
create index question_upload_candidates_user_idx on public.question_upload_candidates(user_id);

alter table public.question_bank_batches enable row level security;
alter table public.question_bank_lines enable row level security;
alter table public.question_exam_occurrences enable row level security;
alter table public.question_exam_occurrence_batches enable row level security;
alter table public.question_upload_candidates enable row level security;
revoke all on public.question_bank_batches, public.question_bank_lines, public.question_exam_occurrences,
  public.question_exam_occurrence_batches, public.question_upload_candidates from public, anon, authenticated;
grant select, insert, update on public.question_bank_batches, public.question_bank_lines, public.question_exam_occurrences,
  public.question_exam_occurrence_batches, public.question_upload_candidates to service_role;

create function public.confirm_question_upload(p_user uuid, p_upload uuid, p_question jsonb, p_features jsonb, p_source_url text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  upload_row public.writing_task_uploads%rowtype;
begin
  select * into upload_row from public.writing_task_uploads
    where id = p_upload and user_id = p_user and expires_at > now() for update;
  if not found then return false; end if;
  if upload_row.status = 'confirmed' then return true; end if;
  if upload_row.status <> 'parsed' or p_question->>'taskType' is distinct from upload_row.task_type then return false; end if;

  update public.writing_task_uploads set
    status = 'confirmed', confirmed_question = p_question, confirmed_at = now()
    where id = p_upload;

  if p_features is not null then
    insert into public.question_upload_candidates (
      upload_id, user_id, source_url, file_name, source_hash, recognized, confirmed_question, features
    ) values (
      p_upload, p_user, p_source_url, upload_row.original_file_name, upload_row.content_hash, upload_row.parse_result, p_question, p_features
    );
  end if;
  return true;
end
$$;

create function public.create_question_bank_preview(
  p_actor uuid, p_filename text, p_adapter text, p_lines jsonb,
  p_candidate uuid default null, p_copyright text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  batch uuid;
begin
  if coalesce(jsonb_array_length(p_lines), 0) not between 1 and 500 then raise exception 'QUESTION_BATCH_SIZE'; end if;
  insert into public.question_bank_batches(filename, adapter, created_by) values (p_filename, p_adapter, p_actor) returning id into batch;
  insert into public.question_bank_lines(batch_id, row_no, raw, canonical, features, issues, duplicates, state)
    select batch, input.row, input.raw, input.question, input.features, input.issues, input.duplicates,
      case when jsonb_array_length(input.issues) > 0 then 'blocked' else 'ready' end
    from jsonb_to_recordset(p_lines) as input(row integer, raw jsonb, question jsonb, features jsonb, issues jsonb, duplicates jsonb);

  if p_candidate is not null then
    update public.question_upload_candidates set state = 'in_review', batch_id = batch, copyright_evidence = p_copyright,
      duplicate_status = case when exists (
        select 1 from public.question_bank_lines where batch_id = batch and jsonb_array_length(duplicates) > 0
      ) then 'candidates' else 'none' end
      where id = p_candidate and state = 'pending' and p_copyright is not null;
    if not found then raise exception 'QUESTION_CANDIDATE_CHANGED'; end if;
  end if;
  return batch;
end
$$;

create function public.apply_question_bank_batch(p_actor uuid, p_batch uuid, p_rows integer[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  batch public.question_bank_batches%rowtype;
  item public.question_bank_lines%rowtype;
  question jsonb;
  match_id uuid;
  match_status text;
  match_visible boolean;
  occurrence uuid;
  appearance_key text;
  result_state text;
  result_message text;
begin
  if coalesce(cardinality(p_rows), 0) not between 1 and 100 then raise exception 'QUESTION_CHUNK_SIZE'; end if;
  perform pg_catalog.pg_advisory_xact_lock(47031, 4);
  select * into batch from public.question_bank_batches where id = p_batch for update;
  if not found or batch.state = 'rolled_back' then raise exception 'QUESTION_BATCH_UNAVAILABLE'; end if;

  for item in select * from public.question_bank_lines
      where batch_id = p_batch and row_no = any(p_rows) and state = 'ready' order by row_no
  loop
    begin
      question := item.canonical;
      match_id := null;
      match_status := null;
      match_visible := null;
      result_state := 'linked';
      result_message := '已关联现有题目。';
      select id, status, is_visible into match_id, match_status, match_visible
        from public.past_paper_questions where question_bank_exact_hash = item.features->>'exactHash'
        for update;
      if match_id is null then
        -- Exact legacy text matches were fingerprinted on preview. Verify the reviewed text has stayed the same.
        select paper.id, paper.status, paper.is_visible into match_id, match_status, match_visible
          from jsonb_array_elements(item.duplicates) d
          join public.past_paper_questions paper on paper.id::text = d->>'id'
          where d->>'level' = 'exact' and d->>'questionText' = paper.question_text
            and paper.task_type = question->>'taskType' and paper.status = 'published' and paper.is_visible
          order by paper.id limit 1 for update of paper;
      end if;
      if match_id is not null and (match_status <> 'published' or not match_visible) then
        update public.question_bank_lines set state = 'failed', message = '同题已归档或隐藏，须先核对既有版本。',
          processed_by = p_actor, processed_at = now() where batch_id = p_batch and row_no = item.row_no;
        continue;
      end if;
      if match_id is null then
        insert into public.past_paper_questions (
          status, is_visible, task_type, title, question_text, summary, source_type, source_name, source_url,
          source_date, source_year, source_reliability, show_source_to_users, exam_date, exam_session, exam_mode,
          exam_country, exam_region, exam_city, completeness, task1_visual_types, task1_visual_data, task2_question_type,
          topics, primary_topic, frequency_source, created_by, reviewed_by, reviewed_at, published_at, display_published_at,
          question_bank_batch_id, question_bank_exact_hash, question_bank_features
        ) values (
          'published', true, question->>'taskType', question->>'title', question->>'questionText', question->>'summary',
          question->>'sourceType', question->>'sourceName', question->>'sourceUrl', (question->>'sourceDate')::date,
          (question->>'examYear')::integer, question->>'reliability', true, (question->>'examDate')::date,
          question->>'examSession', question->>'examMode', question->>'examCountry', question->>'examRegion', question->>'examCity',
          question->>'completeness', question->'task1VisualTypes', nullif(question->'task1VisualData', 'null'::jsonb), question->>'task2QuestionType',
          array(select jsonb_array_elements_text(question->'topics')), question->'topics'->>0, 'unknown',
          p_actor, p_actor, now(), now(), now(), p_batch, item.features->>'exactHash', item.features->'vector'
        ) returning id into match_id;
        result_state := 'created';
        result_message := '已收录新题。';
      end if;

      if question ? 'examDate' or question ? 'examYear' or nullif(question->>'examRegion', '') is not null then
        appearance_key := jsonb_build_array(question->'examDate', question->'examYear', question->'examSession',
          question->'examMode', question->'examCountry', question->'examRegion', question->'examCity',
          case when not question ? 'examDate' then question->'sourceDate' end,
          case when not question ? 'examDate' then question->'sourceUrl' end)::text;
        insert into public.question_exam_occurrences (
          question_id, exam_date, exam_year, exam_session, exam_mode, exam_country, exam_region, exam_city,
          occurrence_key
        ) values (
          match_id, (question->>'examDate')::date, (question->>'examYear')::integer, question->>'examSession', question->>'examMode',
          question->>'examCountry', question->>'examRegion', question->>'examCity', appearance_key
        ) on conflict (question_id, occurrence_key) do update set occurrence_key = excluded.occurrence_key
        returning id into occurrence;
        insert into public.question_exam_occurrence_batches(
          occurrence_id, batch_id, row_no, source_date, source_url, source_type, reliability
        ) values (occurrence, p_batch, item.row_no, (question->>'sourceDate')::date,
          question->>'sourceUrl', question->>'sourceType', question->>'reliability') on conflict do nothing;
        if result_state = 'linked' then result_message := '已关联现有题目和考试出现记录。'; end if;
      end if;

      update public.question_bank_lines set state = result_state, question_id = match_id, message = result_message,
        processed_by = p_actor, processed_at = now() where batch_id = p_batch and row_no = item.row_no;
    exception when check_violation or not_null_violation or invalid_text_representation or datetime_field_overflow then
      update public.question_bank_lines set state = 'failed', message = '数据库拒绝了该行的字段或日期，请核对原文件。',
        processed_by = p_actor, processed_at = now() where batch_id = p_batch and row_no = item.row_no;
    end;
  end loop;

  update public.question_bank_batches set
    state = case when exists(select 1 from public.question_bank_lines where batch_id = p_batch and state = 'ready')
      then 'partial' else 'committed' end, updated_by = p_actor, updated_at = now()
    where id = p_batch;
  update public.question_upload_candidates set state = 'accepted', reviewed_by = p_actor, reviewed_at = now()
    where batch_id = p_batch and state = 'in_review'
      and exists(select 1 from public.question_bank_lines where batch_id = p_batch and state in ('created', 'linked'));

  return (select jsonb_object_agg(state, count) from (
    select state, count(*) as count from public.question_bank_lines where batch_id = p_batch group by state
  ) totals);
end
$$;

create function public.roll_back_question_bank_batch(p_actor uuid, p_batch uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(47031, 4);
  update public.question_bank_batches set state = 'rolled_back', updated_by = p_actor, updated_at = now() where id = p_batch;
  if not found then return false; end if;

  update public.past_paper_questions paper set status = 'archived', is_visible = false, updated_by = p_actor, question_bank_archived_by = p_batch
    from public.question_bank_batches origin
    where paper.status = 'published' and paper.question_bank_batch_id = origin.id and origin.state = 'rolled_back'
      and exists (select 1 from public.question_bank_lines line where line.batch_id = p_batch and line.question_id = paper.id)
      and not exists (
        select 1 from public.question_bank_lines line join public.question_bank_batches ref on ref.id = line.batch_id
        where line.question_id = paper.id and ref.state <> 'rolled_back' and line.state in ('created', 'linked')
      );
  update public.question_upload_candidates set state = 'rejected', reviewed_by = p_actor, reviewed_at = now(), review_note = '收录批次已回滚。'
    where batch_id = p_batch;
  return true;
end
$$;

revoke execute on function public.confirm_question_upload(uuid, uuid, jsonb, jsonb, text),
  public.create_question_bank_preview(uuid, text, text, jsonb, uuid, text),
  public.apply_question_bank_batch(uuid, uuid, integer[]), public.roll_back_question_bank_batch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_question_upload(uuid, uuid, jsonb, jsonb, text),
  public.create_question_bank_preview(uuid, text, text, jsonb, uuid, text),
  public.apply_question_bank_batch(uuid, uuid, integer[]), public.roll_back_question_bank_batch(uuid, uuid) to service_role;

create view public.active_question_exam_occurrences with (security_invoker = true) as
  select occurrence.*, evidence.sources
  from public.question_exam_occurrences occurrence
  join lateral (
    select jsonb_agg(to_jsonb(report) order by report."sourceDate" desc nulls last, report."sourceUrl") as sources
    from (
      select distinct ref.source_date as "sourceDate", ref.source_url as "sourceUrl",
        ref.source_type as "sourceType", ref.reliability
      from public.question_exam_occurrence_batches ref
      join public.question_bank_batches batch on batch.id = ref.batch_id
      where ref.occurrence_id = occurrence.id and batch.state <> 'rolled_back'
    ) report
  ) evidence on evidence.sources is not null;
revoke all on public.active_question_exam_occurrences from public, anon, authenticated;
grant select on public.active_question_exam_occurrences to service_role;

create function public.browse_question_bank(p_filters jsonb, p_page integer, p_size integer, p_sort text, p_seed text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with eligible as materialized (
    select paper.id, paper.display_published_at, paper.created_at, paper.frequency_score, paper.frequency_level,
      case paper.difficulty when 'easy' then 1 when 'medium' then 2 when 'hard' then 3 end as difficulty_order
    from public.past_paper_questions paper
    where paper.status = 'published' and paper.is_visible
      and (not (p_filters ? 'taskType') or paper.task_type = p_filters->>'taskType'
        or (p_filters->>'taskType' = 'task1' and paper.task_type in ('task1_academic', 'task1_general')))
      and (not (p_filters ? 'frequencyLevel') or paper.frequency_level = p_filters->>'frequencyLevel')
      and (not (p_filters ? 'sourceTypes') or (p_filters->'sourceTypes') ? paper.source_type)
      and (not (p_filters ? 'task1VisualType') or paper.task1_visual_types ? (p_filters->>'task1VisualType'))
      and (not (p_filters ? 'task2QuestionType') or paper.task2_question_type = p_filters->>'task2QuestionType')
      and (not (p_filters ? 'topic') or (p_filters->>'topic') = any(paper.topics) or paper.primary_topic = p_filters->>'topic')
      and (not (p_filters ? 'completeness') or paper.completeness = p_filters->>'completeness')
      and (not (p_filters ? 'search') or strpos(lower(concat_ws(' ', paper.title, paper.summary, case when paper.show_source_to_users then paper.source_name end,
        array_to_string(paper.keywords, ' '))), lower(p_filters->>'search')) > 0)
      and (
        not (p_filters ?| array['year','examDateFrom','examDateTo','examSession','examMode','region'])
        or exists (
          select 1 from (
            select occurrence.exam_date, occurrence.exam_year, occurrence.exam_session, occurrence.exam_mode,
              occurrence.exam_country, occurrence.exam_region, occurrence.exam_city
            from public.active_question_exam_occurrences occurrence where occurrence.question_id = paper.id
            union all
            select paper.exam_date, paper.source_year, paper.exam_session, paper.exam_mode, paper.exam_country, paper.exam_region, paper.exam_city
              where paper.question_bank_batch_id is null
          ) occurrence
          where (not (p_filters ? 'year') or occurrence.exam_year = (p_filters->>'year')::integer)
            and (not (p_filters ? 'examDateFrom') or occurrence.exam_date >= (p_filters->>'examDateFrom')::date)
            and (not (p_filters ? 'examDateTo') or occurrence.exam_date <= (p_filters->>'examDateTo')::date)
            and (not (p_filters ? 'examSession') or occurrence.exam_session = p_filters->>'examSession')
            and (not (p_filters ? 'examMode') or occurrence.exam_mode = p_filters->>'examMode')
            and (not (p_filters ? 'region') or strpos(lower(concat_ws(' ', occurrence.exam_country, occurrence.exam_region, occurrence.exam_city)),
              lower(p_filters->>'region')) > 0)
        )
      )
  ), page as (
    select id, row_number() over ordering as position from eligible
    window ordering as (order by
      case when p_sort = 'random' then md5(id::text || ':' || coalesce(p_seed, '')) end,
      case when p_sort = 'newest' then display_published_at end desc nulls last,
      case when p_sort = 'frequency' then frequency_score end desc nulls last,
      case when p_sort = 'frequency' then
        case frequency_level when 'high' then 1 when 'medium_high' then 2 when 'normal' then 3 else 4 end end,
      case when p_sort = 'difficulty_asc' then difficulty_order end asc nulls last,
      case when p_sort = 'difficulty_desc' then difficulty_order end desc nulls last,
      case when p_sort <> 'random' then created_at end desc, id)
    order by position
    offset (p_page - 1)::bigint * p_size limit p_size
  )
  select jsonb_build_object(
    'total', (select count(*) from eligible),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'id', paper.id, 'status', paper.status, 'taskType', paper.task_type, 'title', paper.title, 'summary', paper.summary,
      'sourceType', paper.source_type, 'sourceName', case when paper.show_source_to_users then paper.source_name end, 'sourceYear', paper.source_year,
      'sourceReliability', paper.source_reliability, 'sourceDate', case when paper.show_source_to_users then paper.source_date end,
      'sourceUrl', case when paper.show_source_to_users then paper.source_url end,
      'frequencyLevel', paper.frequency_level, 'difficulty', paper.difficulty, 'task1VisualTypes', paper.task1_visual_types,
      'task2QuestionType', paper.task2_question_type, 'topics', paper.topics, 'primaryTopic', paper.primary_topic,
      'secondaryTopics', paper.secondary_topics, 'createdAt', paper.created_at, 'completeness', paper.completeness,
      'examDate', case when paper.question_bank_batch_id is null then paper.exam_date end,
      'examSession', case when paper.question_bank_batch_id is null then paper.exam_session end,
      'examMode', case when paper.question_bank_batch_id is null then paper.exam_mode end,
      'examRegion', case when paper.question_bank_batch_id is null then paper.exam_region end,
      'displayPublishedAt', paper.display_published_at, 'examSessionLabel', paper.exam_session_label,
      'examSessionSource', paper.exam_session_source, 'appearanceFrequency', paper.appearance_frequency,
      'frequencySource', paper.frequency_source,
      'occurrences', (
        select coalesce(jsonb_agg(jsonb_build_object('examDate', occurrence.exam_date, 'examYear', occurrence.exam_year,
          'examSession', occurrence.exam_session, 'examMode', occurrence.exam_mode, 'examCountry', occurrence.exam_country,
          'examRegion', occurrence.exam_region, 'examCity', occurrence.exam_city, 'sources', occurrence.sources)
          order by occurrence.exam_date desc nulls last, occurrence.id), '[]'::jsonb)
        from public.active_question_exam_occurrences occurrence where occurrence.question_id = paper.id
      )
    ) order by page.position), '[]'::jsonb)
  ) from page join public.past_paper_questions paper using (id)
$$;

create function public.question_bank_years()
returns integer[] language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(y.year order by y.year desc), '{}'::integer[]) from (
    select source_year as year from public.past_paper_questions
      where status = 'published' and is_visible and source_year is not null and question_bank_batch_id is null
    union
    select occurrence.exam_year from public.active_question_exam_occurrences occurrence
      join public.past_paper_questions paper on paper.id = occurrence.question_id
      where paper.status = 'published' and paper.is_visible and occurrence.exam_year is not null
  ) y
$$;

revoke execute on function public.browse_question_bank(jsonb, integer, integer, text, text), public.question_bank_years()
  from public, anon, authenticated;
grant execute on function public.browse_question_bank(jsonb, integer, integer, text, text), public.question_bank_years() to service_role;

create function public.restore_question_bank_batch(p_actor uuid, p_batch uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(47031, 4);
  update public.question_bank_batches set
    state = case when exists(select 1 from public.question_bank_lines where batch_id = p_batch and state = 'ready')
      then 'partial' else 'committed' end,
    updated_by = p_actor, updated_at = now() where id = p_batch and state = 'rolled_back';
  if not found then return false; end if;
  update public.past_paper_questions paper set status = 'published', is_visible = true, updated_by = p_actor, question_bank_archived_by = null
    where status = 'archived' and question_bank_archived_by is not null and exists (
      select 1 from public.question_bank_lines line
      where line.batch_id = p_batch and line.question_id = paper.id and line.state in ('created', 'linked')
    );
  update public.question_upload_candidates set
    state = case when exists(
      select 1 from public.question_bank_lines where batch_id = p_batch and state in ('created', 'linked')
    ) then 'accepted' else 'in_review' end,
    reviewed_by = p_actor, reviewed_at = now(), review_note = null
    where batch_id = p_batch and state = 'rejected' and review_note = '收录批次已回滚。';
  return true;
end
$$;
revoke execute on function public.restore_question_bank_batch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.restore_question_bank_batch(uuid, uuid) to service_role;

-- Preserve immutable imported content and keep rollback state authoritative.
create function public.protect_imported_question_version()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.question_bank_batch_id is not null and (
    row(old.task_type, old.question_text, old.task1_visual_types, old.task1_visual_data, old.task2_question_type, old.topics)
      is distinct from row(new.task_type, new.question_text, new.task1_visual_types, new.task1_visual_data, new.task2_question_type, new.topics)
    or (new.question_bank_archived_by is not null and new.status = 'published')
  ) then raise exception 'QUESTION_VERSION_IMMUTABLE'; end if;
  return new;
end
$$;
create trigger protect_imported_question_version before update on public.past_paper_questions
  for each row execute function public.protect_imported_question_version();
revoke execute on function public.protect_imported_question_version() from public, anon, authenticated;
