-- Forward compatibility for hosted databases that have display metadata but
-- never received the earlier admin editing columns. Preserve live source
-- classifications and privacy defaults while making the intake schema usable.
alter table public.past_paper_questions
  add column if not exists source_note text,
  add column if not exists source_url text,
  add column if not exists source_date date,
  add column if not exists source_reliability text default 'uncertain'
    check (source_reliability in ('confirmed', 'multiple_reports', 'single_report', 'uncertain')),
  add column if not exists show_source_to_users boolean not null default false,
  add column if not exists internal_note text,
  add column if not exists user_note text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists is_featured boolean not null default false,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists is_recommended boolean not null default false,
  add column if not exists sort_weight integer not null default 0 check (sort_weight between -9999 and 9999),
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  drop constraint if exists past_paper_questions_source_type_check,
  add constraint past_paper_questions_source_type_check
    check (source_type in ('official', 'published_collection', 'recalled', 'curated',
      'official_public', 'published_book', 'exam_recall', 'platform_curated', 'user_submitted', 'other'));
