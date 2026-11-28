begin;

create table public.writing_skills (
  id text primary key,
  label text not null,
  skill_group text not null check (skill_group in ('task1','task2','language'))
);
create table public.skill_criterion_weights (
  skill_id text not null references public.writing_skills,
  version integer not null check (version > 0),
  weights jsonb not null,
  primary key (skill_id, version),
  check (jsonb_typeof(weights) = 'object' and
    coalesce((weights->>'TA')::numeric,0) + coalesce((weights->>'TR')::numeric,0) +
    coalesce((weights->>'CC')::numeric,0) + coalesce((weights->>'LR')::numeric,0) +
    coalesce((weights->>'GRA')::numeric,0) = 1)
);
create table public.error_patterns (
  id text primary key,
  skill_id text not null references public.writing_skills,
  label text not null
);

insert into public.writing_skills (id, label, skill_group) values
  ('t1_prompt_analysis', '审题识别', 'task1'),
  ('t1_paraphrase', '题目改写', 'task1'),
  ('t1_overview_identify', 'Overview 特征识别', 'task1'),
  ('t1_overview_expression', 'Overview 表达', 'task1'),
  ('t1_grouping', '数据分组', 'task1'),
  ('t1_trend', '趋势描述', 'task1'),
  ('t1_comparison', '数据比较', 'task1'),
  ('t1_accuracy', '数据准确性', 'task1'),
  ('t1_process', '流程描述', 'task1'),
  ('t1_map', '地图描述', 'task1'),
  ('t1_paragraphing', '段落组织', 'task1'),
  ('t2_prompt_analysis', '审题与任务拆解', 'task2'),
  ('t2_paraphrase', '开头段改写', 'task2'),
  ('t2_position', '立场表达', 'task2'),
  ('t2_topic_sentence', '主题句', 'task2'),
  ('t2_argument', '论证发展', 'task2'),
  ('t2_causal_reasoning', '因果推导', 'task2'),
  ('t2_evidence', '例证支持', 'task2'),
  ('t2_counterargument', '反方观点', 'task2'),
  ('t2_multi_question', '多问回应', 'task2'),
  ('t2_cohesion', '段落衔接', 'task2'),
  ('t2_conclusion', '结尾总结', 'task2'),
  ('lang_verb_form', '时态与动词形式', 'language'),
  ('lang_agreement', '主谓一致', 'language'),
  ('lang_article_number', '冠词与单复数', 'language'),
  ('lang_sentence_structure', '句子结构', 'language'),
  ('lang_complex_sentence', '复杂句控制', 'language'),
  ('lang_word_accuracy', '词汇准确性', 'language'),
  ('lang_collocation', '词汇搭配', 'language'),
  ('lang_register', '正式语言', 'language'),
  ('lang_spelling_punctuation', '拼写与标点', 'language');
insert into public.skill_criterion_weights (skill_id, version, weights) values
  ('t1_prompt_analysis', 1, '{"TA":1.0}'),
  ('t1_paraphrase', 1, '{"TA":0.6,"LR":0.4}'),
  ('t1_overview_identify', 1, '{"TA":1.0}'),
  ('t1_overview_expression', 1, '{"TA":0.8,"CC":0.2}'),
  ('t1_grouping', 1, '{"TA":0.4,"CC":0.6}'),
  ('t1_trend', 1, '{"TA":0.6,"LR":0.4}'),
  ('t1_comparison', 1, '{"TA":0.7,"LR":0.3}'),
  ('t1_accuracy', 1, '{"TA":1.0}'),
  ('t1_process', 1, '{"TA":0.8,"CC":0.2}'),
  ('t1_map', 1, '{"TA":0.8,"LR":0.2}'),
  ('t1_paragraphing', 1, '{"CC":0.8,"TA":0.2}'),
  ('t2_prompt_analysis', 1, '{"TR":1.0}'),
  ('t2_paraphrase', 1, '{"TR":0.6,"LR":0.4}'),
  ('t2_position', 1, '{"TR":1.0}'),
  ('t2_topic_sentence', 1, '{"TR":0.5,"CC":0.5}'),
  ('t2_argument', 1, '{"TR":1.0}'),
  ('t2_causal_reasoning', 1, '{"TR":0.7,"CC":0.3}'),
  ('t2_evidence', 1, '{"TR":1.0}'),
  ('t2_counterargument', 1, '{"TR":1.0}'),
  ('t2_multi_question', 1, '{"TR":1.0}'),
  ('t2_cohesion', 1, '{"CC":1.0}'),
  ('t2_conclusion', 1, '{"TR":0.7,"CC":0.3}'),
  ('lang_verb_form', 1, '{"GRA":1.0}'),
  ('lang_agreement', 1, '{"GRA":1.0}'),
  ('lang_article_number', 1, '{"GRA":1.0}'),
  ('lang_sentence_structure', 1, '{"GRA":0.8,"CC":0.2}'),
  ('lang_complex_sentence', 1, '{"GRA":1.0}'),
  ('lang_word_accuracy', 1, '{"LR":1.0}'),
  ('lang_collocation', 1, '{"LR":1.0}'),
  ('lang_register', 1, '{"LR":1.0}'),
  ('lang_spelling_punctuation', 1, '{"LR":0.5,"GRA":0.5}');
insert into public.error_patterns (id, skill_id, label) values
  ('t1_prompt_analysis', 't1_prompt_analysis', '审题识别'),
  ('t1_paraphrase', 't1_paraphrase', '题目改写'),
  ('t1_overview_identify', 't1_overview_identify', 'Overview 特征识别'),
  ('t1_overview_expression', 't1_overview_expression', 'Overview 表达'),
  ('t1_grouping', 't1_grouping', '数据分组'),
  ('t1_trend', 't1_trend', '趋势描述'),
  ('t1_comparison', 't1_comparison', '数据比较'),
  ('t1_accuracy', 't1_accuracy', '数据准确性'),
  ('t1_process', 't1_process', '流程描述'),
  ('t1_map', 't1_map', '地图描述'),
  ('t1_paragraphing', 't1_paragraphing', '段落组织'),
  ('t2_prompt_analysis', 't2_prompt_analysis', '审题与任务拆解'),
  ('t2_paraphrase', 't2_paraphrase', '开头段改写'),
  ('t2_position', 't2_position', '立场表达'),
  ('t2_topic_sentence', 't2_topic_sentence', '主题句'),
  ('t2_argument', 't2_argument', '论证发展'),
  ('t2_causal_reasoning', 't2_causal_reasoning', '因果推导'),
  ('t2_evidence', 't2_evidence', '例证支持'),
  ('t2_counterargument', 't2_counterargument', '反方观点'),
  ('t2_multi_question', 't2_multi_question', '多问回应'),
  ('t2_cohesion', 't2_cohesion', '段落衔接'),
  ('t2_conclusion', 't2_conclusion', '结尾总结'),
  ('lang_verb_form', 'lang_verb_form', '时态与动词形式'),
  ('lang_agreement', 'lang_agreement', '主谓一致'),
  ('lang_article_number', 'lang_article_number', '冠词与单复数'),
  ('lang_sentence_structure', 'lang_sentence_structure', '句子结构'),
  ('lang_complex_sentence', 'lang_complex_sentence', '复杂句控制'),
  ('lang_word_accuracy', 'lang_word_accuracy', '词汇准确性'),
  ('lang_collocation', 'lang_collocation', '词汇搭配'),
  ('lang_register', 'lang_register', '正式语言'),
  ('lang_spelling_punctuation', 'lang_spelling_punctuation', '拼写与标点'),
  ('present_perfect_past_participle', 'lang_verb_form', '完成时的过去分词'),
  ('tense_sequence', 'lang_verb_form', '时态一致性'),
  ('subject_verb_agreement', 'lang_agreement', '主语与谓语一致'),
  ('article_plural_conflict', 'lang_article_number', '冠词与复数冲突'),
  ('countability', 'lang_article_number', '名词可数性'),
  ('sentence_fragment', 'lang_sentence_structure', '句子成分缺失'),
  ('run_on_sentence', 'lang_sentence_structure', '独立分句连接'),
  ('subordinate_clause', 'lang_complex_sentence', '从句结构'),
  ('word_choice', 'lang_word_accuracy', '词义选择'),
  ('collocation', 'lang_collocation', '词语搭配'),
  ('register', 'lang_register', '语域不当'),
  ('spelling', 'lang_spelling_punctuation', '单词拼写'),
  ('punctuation', 'lang_spelling_punctuation', '标点使用');

create table public.skill_parameter_versions (
  version integer generated by default as identity primary key,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users on delete set null,
  p0 double precision not null check (p0 between .01 and .99),
  guess double precision not null check (guess between .01 and .49),
  slip double precision not null check (slip between .01 and .49),
  learn double precision not null check (learn between 0 and 1),
  half_life_days double precision not null check (half_life_days between 1 and 3650)
);
insert into public.skill_parameter_versions(p0, guess, slip, learn, half_life_days) values (.5,.10,.12,.08,60);

create table public.question_features (
  question_id uuid not null references public.past_paper_questions on delete cascade,
  version text not null,
  source_hash text not null,
  source_updated_at timestamptz not null,
  task_type text not null check (task_type in ('task1','task2')),
  question_type text not null,
  topics text[] not null,
  difficulty numeric not null check (difficulty between 0 and 1),
  estimated_minutes integer not null check (estimated_minutes > 0),
  supports_drill boolean not null,
  source text not null,
  reliability numeric not null check (reliability between 0 and 1),
  vector jsonb not null,
  review_status text not null default 'pending' check (review_status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  primary key (question_id, version, source_hash),
  check (jsonb_typeof(vector) = 'object')
);
create index question_features_recommend on public.question_features (version, task_type, question_id)
  where review_status = 'approved' and supports_drill;

create table public.drill_questions (
  id text primary key,
  version text not null,
  skill_id text not null references public.writing_skills,
  task_type text not null check (task_type in ('task1','task2')),
  question_key text not null,
  question_type text not null,
  pattern_id text references public.error_patterns,
  format text not null check (format in ('choice','gap','correction','rewrite','paragraph')),
  difficulty numeric not null check (difficulty between 0 and 1),
  content jsonb not null
);
create table public.drill_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  drill_id text not null references public.drill_questions,
  pattern_id text references public.error_patterns,
  hinted boolean not null default false,
  answer text,
  submitted_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  result jsonb,
  parameter_version integer not null references public.skill_parameter_versions,
  created_at timestamptz not null default now(),
  unique (user_id, drill_id)
);
create index drill_attempts_user_submitted on public.drill_attempts (user_id, submitted_at desc);

alter table public.writing_assessments
  add column skill_question_type text,
  add column skill_observations jsonb not null default '[]',
  add column skill_parameter_version integer references public.skill_parameter_versions;

create table public.skill_evidence_events (
  id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  skill_id text not null references public.writing_skills,
  task_type text not null check (task_type in ('task1','task2')),
  question_key text not null,
  question_type text not null,
  assessment_id uuid references public.writing_assessments on delete cascade,
  attempt_id uuid references public.drill_attempts on delete cascade,
  performed_at timestamptz not null,
  observed double precision not null check (observed between 0 and 1),
  reliability double precision not null check (reliability > 0 and reliability <= 1),
  guess double precision check (guess > 0 and guess <= .5),
  difficulty double precision check (difficulty between 0 and 1),
  hinted boolean not null default false,
  independent boolean not null,
  transfer boolean not null,
  feedback boolean not null,
  opportunity jsonb not null,
  parameter_version integer not null references public.skill_parameter_versions,
  algorithm_version text not null default 'bkt-v1',
  scoring_version text,
  model_version text,
  prompt_version text,
  check ((assessment_id is null) <> (attempt_id is null)),
  unique (assessment_id, skill_id),
  unique (attempt_id, skill_id)
);

create index skill_evidence_user_skill on public.skill_evidence_events (user_id, skill_id, performed_at, id);

create table public.error_occurrences (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  pattern_id text not null references public.error_patterns,
  assessment_id uuid references public.writing_assessments on delete cascade,
  attempt_id uuid references public.drill_attempts on delete cascade,
  occurred_at timestamptz not null,
  source_start integer,
  source_end integer,
  paragraph integer,
  original text not null,
  correction text,
  explanation text not null,
  delete_suggestion boolean not null default false,
  check ((assessment_id is null) <> (attempt_id is null)),
  unique (assessment_id, source_start, source_end, pattern_id),
  unique (attempt_id, pattern_id)
);
create index error_occurrences_user_recent on public.error_occurrences (user_id, occurred_at desc, id desc);
create index error_occurrences_user_pattern on public.error_occurrences (user_id, pattern_id, occurred_at desc);

create table public.user_skill_states (
  user_id uuid not null references auth.users on delete cascade,
  skill_id text not null references public.writing_skills,
  p double precision not null check (p between 0 and 1),
  g double precision not null,
  s double precision not null,
  l double precision not null,
  h double precision not null,
  n_eff double precision not null check (n_eff > 0),
  confidence double precision generated always as (1 - exp(-n_eff / 3)) stored,
  coverage jsonb not null,
  last_evidence_at timestamptz not null,
  meets_mastery_requirements boolean not null,
  parameter_version integer not null references public.skill_parameter_versions,
  primary key (user_id, skill_id)
);
create table public.review_states (
  user_id uuid not null references auth.users on delete cascade,
  pattern_id text not null references public.error_patterns,
  stage integer not null check (stage between 0 and 5),
  due_at timestamptz not null,
  last_review_at timestamptz not null,
  consecutive_correct integer not null,
  lapse_count integer not null,
  primary key (user_id, pattern_id)
);

do $$
declare name text;
begin
  foreach name in array array['writing_skills','skill_criterion_weights','error_patterns','skill_parameter_versions',
      'question_features','drill_questions','drill_attempts','skill_evidence_events','error_occurrences','user_skill_states','review_states']
  loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from public, anon, authenticated', name);
    execute format('grant select, insert, update, delete on public.%I to service_role', name);
  end loop;
end;
$$;

create schema if not exists private;

-- The likelihood ratio simplifies to the difference of two log likelihoods.
create function private.writing_bkt_step(
  prior double precision, observed double precision, reliability double precision,
  guess double precision, slip double precision, learn double precision, feedback boolean
) returns double precision language sql immutable strict set search_path = '' as $$
  select greatest(0::float8,least(1::float8,
    p_obs + case when feedback then (1 - p_obs) * learn * reliability * observed else 0 end))
  from (select 1 / (1 + exp(
    -(ln(greatest(1e-12,least(1-1e-12,prior)) / (1-greatest(1e-12,least(1-1e-12,prior))))
    + reliability * (observed * ln((1-slip)/guess) + (1-observed) * ln(slip/(1-guess)))
  ))) as p_obs) posterior
$$;

create index writing_assessments_skill_source on public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,occurred_at) where essay_id is not null;

create view public.active_skill_evidence with (security_invoker = true) as
select e.* from public.skill_evidence_events e
  left join public.writing_assessments a on a.id = e.assessment_id
where e.assessment_id is null or (
  not exists (
    select 1 from public.writing_assessments newer
    where newer.essay_id=a.essay_id and newer.task_type=a.task_type and newer.assessment_version>a.assessment_version
  ) and not exists (
    select 1 from public.writing_assessments duplicate
    where duplicate.user_id=a.user_id and duplicate.task_type=a.task_type
      and duplicate.essay_hash=a.essay_hash and duplicate.prompt_hash=a.prompt_hash
      and duplicate.essay_id<>a.essay_id and (duplicate.occurred_at,duplicate.essay_id)<(a.occurred_at,a.essay_id)
      and not exists (select 1 from public.writing_assessments newer where newer.essay_id=duplicate.essay_id
        and newer.task_type=duplicate.task_type and newer.assessment_version>duplicate.assessment_version)
  )
);

create view public.active_skill_errors with (security_invoker = true) as
select e.*, a.essay_id, a.task_type, a.question_id, a.source_prompt, a.assessment_version
from public.error_occurrences e left join public.writing_assessments a on a.id = e.assessment_id
where e.assessment_id is null or (
  not exists (
    select 1 from public.writing_assessments newer
    where newer.essay_id=a.essay_id and newer.task_type=a.task_type and newer.assessment_version>a.assessment_version
  ) and not exists (
    select 1 from public.writing_assessments duplicate
    where duplicate.user_id=a.user_id and duplicate.task_type=a.task_type
      and duplicate.essay_hash=a.essay_hash and duplicate.prompt_hash=a.prompt_hash
      and duplicate.essay_id<>a.essay_id and (duplicate.occurred_at,duplicate.essay_id)<(a.occurred_at,a.essay_id)
      and not exists (select 1 from public.writing_assessments newer where newer.essay_id=duplicate.essay_id
        and newer.task_type=duplicate.task_type and newer.assessment_version>duplicate.assessment_version)
  )
);

revoke all on public.active_skill_evidence, public.active_skill_errors from public, anon, authenticated;
grant select on public.active_skill_evidence, public.active_skill_errors to service_role;

create function private.replay_writing_skill(p_user uuid, p_skill text) returns void
language plpgsql set search_path = '' as $$
declare
  ev record;
  v_p float8;
  v_neff float8 := 0;
  v_last timestamptz;
  v_last_lapse timestamptz;
  v_guess float8;
  v_slip float8;
  v_learn float8;
  v_half float8;
  v_version integer;
  v_questions integer;
  v_days integer;
  v_span numeric;
  v_transfer boolean;
  v_coverage jsonb;
begin
  for ev in select e.*, params.p0, params.guess as default_guess, params.slip, params.learn, params.half_life_days
    from public.active_skill_evidence e join public.skill_parameter_versions params on params.version = e.parameter_version
    where e.user_id = p_user and e.skill_id = p_skill order by e.performed_at, e.id
  loop
    v_guess := coalesce(ev.guess, ev.default_guess);
    v_slip := ev.slip;
    v_learn := ev.learn;
    v_half := ev.half_life_days;
    v_version := ev.parameter_version;
    v_p := private.writing_bkt_step(
      coalesce(v_p * exp(-ln(2.0)::float8 * greatest(0, extract(epoch from ev.performed_at - v_last)::float8) / 86400 / v_half), ev.p0),
      ev.observed, ev.reliability, v_guess, v_slip, v_learn, ev.feedback
    );
    v_neff := v_neff + ev.reliability;
    v_last := ev.performed_at;
    if ev.independent and ev.observed = 0 then v_last_lapse := ev.performed_at; end if;
  end loop;

  if v_last is null then
    delete from public.user_skill_states where user_id = p_user and skill_id = p_skill;
    return;
  end if;

  select count(distinct question_key), count(distinct (performed_at at time zone 'UTC')::date),
    extract(epoch from max(performed_at) - min(performed_at)) / 86400, coalesce(bool_or(transfer), false)
  into v_questions, v_days, v_span, v_transfer
  from public.active_skill_evidence where user_id = p_user and skill_id = p_skill
    and independent and observed = 1 and (v_last_lapse is null or performed_at > v_last_lapse);

  select jsonb_build_object('questionTypes', count(distinct question_type),
    'independentDates', count(distinct (performed_at at time zone 'UTC')::date) filter (where independent),
    'transfer', count(*) filter (where independent and transfer), 'correctQuestions', v_questions)
  into v_coverage from public.active_skill_evidence where user_id = p_user and skill_id = p_skill;

  insert into public.user_skill_states(user_id, skill_id, p, g, s, l, h, n_eff, coverage,
    last_evidence_at, meets_mastery_requirements, parameter_version)
  values(p_user, p_skill, v_p, v_guess, v_slip, v_learn, v_half, v_neff, v_coverage, v_last,
    coalesce(v_questions >= 3 and v_days >= 2 and v_span >= 7 and v_transfer,false), v_version)
  on conflict(user_id, skill_id) do update set
    p=excluded.p, g=excluded.g, s=excluded.s, l=excluded.l, h=excluded.h, n_eff=excluded.n_eff,
    coverage=excluded.coverage, last_evidence_at=excluded.last_evidence_at,
    meets_mastery_requirements=excluded.meets_mastery_requirements, parameter_version=excluded.parameter_version;
end;
$$;

create function private.replay_writing_review(p_user uuid, p_pattern text) returns void
language plpgsql set search_path = '' as $$
declare
  ev record;
  next_stage integer := 0;
  last_at timestamptz;
  due timestamptz;
  streak integer := 0;
  lapses integer := 0;
  ladder integer[] := array[1,3,7,14,30];
begin
  for ev in
    select occurred_at as at, 'essay:' || assessment_id::text as key, 0::float8 as observed,
      true as independent, false as corrected
    from public.active_skill_errors where user_id = p_user and pattern_id = p_pattern and assessment_id is not null
    group by assessment_id, occurred_at
    union all
    select performed_at, e.id, observed, independent, feedback
    from public.active_skill_evidence e join public.drill_attempts a on a.id = e.attempt_id
      join public.drill_questions q on q.id = a.drill_id
    where e.user_id = p_user and coalesce(a.pattern_id,q.pattern_id,q.skill_id) = p_pattern
    order by at, key
  loop
    if ev.observed = 0 then
      lapses := lapses + case when last_at is null and not ev.corrected then 0 else 1 end;
      next_stage := 0;
      streak := 0;
      due := ev.at + case when ev.corrected then interval '24 hours' else interval '0' end;
    elsif ev.observed = 1 and ev.independent then
      streak := streak + 1;
      next_stage := least(5, next_stage + 1);
      due := ev.at + interval '24 hours' * ladder[next_stage];
    else
      due := least(coalesce(due, ev.at + interval '24 hours'), ev.at + interval '24 hours');
    end if;
    last_at := ev.at;
  end loop;
  if last_at is null then
    delete from public.review_states where user_id = p_user and pattern_id = p_pattern;
  else
    insert into public.review_states values(p_user,p_pattern,next_stage,due,last_at,streak,lapses)
    on conflict(user_id,pattern_id) do update set stage=excluded.stage,due_at=excluded.due_at,
      last_review_at=excluded.last_review_at,consecutive_correct=excluded.consecutive_correct,lapse_count=excluded.lapse_count;
  end if;
end;
$$;

create function private.apply_writing_skill_assessment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_user uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  row_essay uuid := case when tg_op = 'DELETE' then old.essay_id else new.essay_id end;
  row_task text := case when tg_op = 'DELETE' then old.task_type else new.task_type end;
  affected text;
  version_id integer;
  question_key text;
  question_difficulty float8;
begin
  if row_essay is null or not exists (select 1 from auth.users where id = row_user) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(row_user::text || ':writing-skills', 0));

  if tg_op <> 'DELETE' then
    select max(version) into version_id from public.skill_parameter_versions;
    update public.writing_assessments set skill_parameter_version = version_id where id = new.id;
    question_key := 'prompt:' || encode(sha256(convert_to(
      lower(regexp_replace(btrim(coalesce(new.source_prompt,'')), '[[:space:]]+', ' ', 'g')), 'UTF8')), 'hex');
    select f.difficulty into question_difficulty from public.question_features f
      join public.past_paper_questions q on q.id=f.question_id and q.updated_at=f.source_updated_at
      where q.id::text=new.question_id and f.review_status='approved' order by f.reviewed_at desc limit 1;
    insert into public.skill_evidence_events (
      id,user_id,skill_id,task_type,question_key,question_type,assessment_id,performed_at,observed,
      reliability,difficulty,independent,transfer,feedback,opportunity,parameter_version,scoring_version,prompt_version,model_version)
    select new.id::text || ':' || skill,row_user,skill,row_task,question_key,coalesce(new.skill_question_type,'unknown'),
      new.id,new.occurred_at,avg(e),least(1,max(r)),coalesce(question_difficulty,.5),true,true,false,
      jsonb_agg(jsonb_build_object('start',start,'end',"end",'quote',quote,'reason',reason,'e',e) order by start,"end"),
      version_id,new.evaluation#>>'{scoring,algorithmVersion}',new.evaluation#>>'{scoring,promptVersion}',new.evaluation#>>'{scoring,modelVersion}'
    from jsonb_to_recordset(new.skill_observations)
      as x(skill text,start integer,"end" integer,"codePointStart" integer,quote text,e float8,r float8,reason text)
    join public.writing_skills s on s.id=x.skill and s.skill_group in (row_task,'language')
    where e between 0 and 1 and r between .8 and 1 and start >= 0 and "end" > start
      and "codePointStart" >= 0 and substr(new.source_essay,"codePointStart"+1,char_length(quote)) = quote
      and start = "codePointStart" + char_length(regexp_replace(left(new.source_essay,"codePointStart"), '[\u0001-\uFFFF]', '', 'g'))
      and "end" = start + char_length(quote) + char_length(regexp_replace(quote, '[\u0001-\uFFFF]', '', 'g'))
    group by skill on conflict (id) do nothing;

    insert into public.error_occurrences (
      user_id,pattern_id,assessment_id,occurred_at,source_start,source_end,paragraph,original,correction,explanation,delete_suggestion)
    select row_user,p.id,new.id,new.occurred_at,start,"end",
      cardinality(regexp_split_to_array(left(new.source_essay,"codePointStart"), E'\\n[ \t\r]*\\n+')),quote,
      case when action is distinct from 'delete' then nullif(btrim(correction),btrim(quote)) end,
      reason,coalesce(action='delete',false)
    from jsonb_to_recordset(new.skill_observations)
      as x(skill text,start integer,"end" integer,"codePointStart" integer,quote text,e float8,r float8,reason text,
        pattern text,correction text,action text)
    join public.error_patterns p on p.id = x.pattern and p.skill_id = x.skill
    join public.skill_evidence_events ev on ev.assessment_id = new.id and ev.skill_id = x.skill
    where e >= 0 and e < 1 and r between .8 and 1 and start >= 0 and "end" > start
      and "codePointStart" >= 0 and substr(new.source_essay,"codePointStart"+1,char_length(quote)) = quote
      and start = "codePointStart" + char_length(regexp_replace(left(new.source_essay,"codePointStart"), '[\u0001-\uFFFF]', '', 'g'))
      and "end" = start + char_length(quote) + char_length(regexp_replace(quote, '[\u0001-\uFFFF]', '', 'g'))
    on conflict (assessment_id, source_start,source_end,pattern_id) do nothing;

    for affected in select distinct e.skill_id from public.skill_evidence_events e join public.writing_assessments a
      on a.id=e.assessment_id where a.user_id=row_user and a.task_type=row_task
      and (a.essay_id=row_essay or (a.essay_hash=new.essay_hash and a.prompt_hash=new.prompt_hash))
    loop perform private.replay_writing_skill(row_user,affected); end loop;
    for affected in select distinct e.pattern_id from public.error_occurrences e join public.writing_assessments a
      on a.id=e.assessment_id where a.user_id=row_user and a.task_type=row_task
      and (a.essay_id=row_essay or (a.essay_hash=new.essay_hash and a.prompt_hash=new.prompt_hash))
    loop perform private.replay_writing_review(row_user,affected); end loop;
  else
    -- Cascades have removed the assessment events by this deferred stage.
    for affected in select skill_id from public.user_skill_states where user_id=row_user
    loop perform private.replay_writing_skill(row_user,affected); end loop;
    for affected in select pattern_id from public.review_states where user_id=row_user
    loop perform private.replay_writing_review(row_user,affected); end loop;
  end if;
  return null;
end;
$$;

create trigger collect_writing_skill_assessment
after update of essay_id on public.writing_assessments for each row
when (old.essay_id is null and new.essay_id is not null)
execute function private.apply_writing_skill_assessment();
create constraint trigger remove_writing_skill_assessment
after delete on public.writing_assessments deferrable initially deferred for each row
when (old.essay_id is not null) execute function private.apply_writing_skill_assessment();

create function public.read_writing_skills(p_user uuid) returns table (
  skill_id text, p double precision, n_eff double precision, confidence double precision,
  coverage jsonb, status text, due_at timestamptz
) language sql stable set search_path = '' as $$
  select s.skill_id, current_p, s.n_eff, s.confidence, s.coverage,
    case when current_p < .5 then 'weak'
      when current_p >= .8 and s.meets_mastery_requirements then 'mastered' else 'consolidating' end,
    (select min(r.due_at) from public.review_states r join public.error_patterns p on p.id=r.pattern_id
       where r.user_id=s.user_id and p.skill_id=s.skill_id)
  from public.user_skill_states s cross join lateral
    (select s.p * exp(-ln(2.0)::float8 * greatest(0,extract(epoch from statement_timestamp()-s.last_evidence_at)::float8) / 86400 / s.h)) decay(current_p)
  where s.user_id = p_user
$$;

create function public.open_writing_drill(p_user uuid, p_question jsonb, p_pattern text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  a public.drill_attempts;
  q public.drill_questions;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':writing-skills',0));
  insert into public.drill_questions(id,version,skill_id,task_type,question_key,question_type,pattern_id,format,difficulty,content)
  values (p_question->>'id',p_question->>'version',p_question->>'skill',p_question->>'task',
    p_question->>'questionKey',p_question->>'questionType',p_question->>'pattern',
    p_question->>'format',(p_question->>'difficulty')::numeric,p_question)
  on conflict(id) do nothing;
  select * into strict q from public.drill_questions where id=p_question->>'id';
  if q.content is distinct from p_question then raise exception 'DRILL_VERSION_CONFLICT'; end if;
  if p_pattern is not null and not exists (select 1 from public.error_patterns where id=p_pattern and skill_id=q.skill_id)
    then raise exception 'INVALID_PATTERN'; end if;

  insert into public.drill_attempts(user_id,drill_id,pattern_id,parameter_version)
  values (p_user,q.id,p_pattern,(select max(version) from public.skill_parameter_versions))
  on conflict(user_id,drill_id) do nothing;
  select * into strict a from public.drill_attempts where user_id=p_user and drill_id=q.id;
  return to_jsonb(a);
end;
$$;

create function public.hint_writing_drill(p_user uuid, p_attempt uuid) returns boolean
language sql set search_path = '' as $$
  with hinted as (update public.drill_attempts set hinted=true
    where id=p_attempt and user_id=p_user and answer is null returning 1)
  select exists (select 1 from hinted)
$$;

create function public.claim_writing_drill(p_user uuid, p_attempt uuid, p_answer text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  a public.drill_attempts;
begin
  select * into a from public.drill_attempts where id=p_attempt and user_id=p_user for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if a.result is not null then return jsonb_build_object('status','complete','answer',a.answer,'result',a.result); end if;
  if a.answer is not null and a.answer <> p_answer then return jsonb_build_object('status','locked'); end if;
  if a.lease_until > clock_timestamp() then return jsonb_build_object('status','pending'); end if;
  if length(btrim(p_answer)) not between 1 and 5000 then raise exception 'INVALID_ANSWER'; end if;
  update public.drill_attempts set answer=p_answer, submitted_at=coalesce(submitted_at,clock_timestamp()),
    lease_id=gen_random_uuid(), lease_until=clock_timestamp()+interval '55 seconds'
    where id=p_attempt returning * into a;
  return jsonb_build_object('status','claimed','lease',a.lease_id);
end;
$$;

create function public.finish_writing_drill(p_user uuid, p_attempt uuid, p_lease uuid, p_result jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  a public.drill_attempts;
  q public.drill_questions;
  pattern text;
  score float8 := (p_result->>'score')::float8;
  r float8;
  v_guess float8;
  is_independent boolean;
  is_repeat boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':writing-skills',0));
  select * into a from public.drill_attempts where id=p_attempt and user_id=p_user for update;
  if not found or a.answer is null then raise exception 'ATTEMPT_NOT_FOUND'; end if;
  if a.result is not null then return a.result; end if;
  if a.lease_id is distinct from p_lease or p_lease is null then raise exception 'STALE_ATTEMPT'; end if;
  if score is null or score not between 0 and 1 then raise exception 'INVALID_RESULT'; end if;

  select * into strict q from public.drill_questions where id=a.drill_id;
  pattern := coalesce(a.pattern_id,q.pattern_id,q.skill_id);
  r := case q.format when 'choice' then .45 when 'gap' then .60 when 'correction' then .70
    when 'rewrite' then .75 else .82 end;
  if a.hinted then r := r * .55; end if;
  if q.format='choice' then
    v_guess := 1.0 / jsonb_array_length(q.content->'options');
  end if;
  is_repeat := exists (
    select 1 from public.drill_attempts previous join public.drill_questions item on item.id=previous.drill_id
    where previous.user_id=p_user and previous.id<>p_attempt and previous.result is not null
      and item.skill_id=q.skill_id and item.question_key=q.question_key
      and item.content->>'sequence' is not distinct from q.content->>'sequence'
  );
  is_independent := not a.hinted and not is_repeat;
  if is_repeat or p_result->>'observable' = 'false' then r := 0; end if;

  update public.drill_attempts set result=p_result, lease_id=null, lease_until=null where id=p_attempt;
  if r > 0 then
    insert into public.skill_evidence_events(id,user_id,skill_id,task_type,question_key,question_type,attempt_id,
      performed_at,observed,reliability,guess,difficulty,hinted,independent,transfer,feedback,opportunity,
      parameter_version,scoring_version,prompt_version,model_version)
    values(p_attempt::text || ':' || q.skill_id,p_user,q.skill_id,q.task_type,q.question_key,q.question_type,a.id,
      a.submitted_at,score,r,v_guess,q.difficulty,a.hinted,is_independent,q.format in ('rewrite','paragraph'),true,
      jsonb_build_object('rubric',q.content->'rubric','reason',p_result->'feedback','quote',p_result->'quote','modelVersion',p_result->'modelVersion','format',q.format),
      a.parameter_version,p_result->>'scoringVersion',q.version,p_result->>'modelVersion');
    perform private.replay_writing_skill(p_user,q.skill_id);
    perform private.replay_writing_review(p_user,pattern);
  end if;
  if score < 1 and p_result->>'observable' is distinct from 'false' then
    insert into public.error_occurrences(user_id,pattern_id,attempt_id,occurred_at,original,correction,explanation)
    values(p_user,pattern,a.id,a.submitted_at,a.answer,nullif(p_result->>'example',a.answer),p_result->>'feedback');
  end if;
  return p_result;
end;
$$;

create function public.release_writing_drill(p_user uuid, p_attempt uuid, p_lease uuid) returns void
language sql set search_path = '' as $$
  update public.drill_attempts set lease_id=null,lease_until=null
    where id=p_attempt and user_id=p_user and lease_id=p_lease and result is null
$$;

-- Keep the existing privacy erasure operation atomic when that migration is installed.
do $$
begin
  if to_regprocedure('public.delete_user_learning_data(uuid,text[])') is not null then
    execute 'alter function public.delete_user_learning_data(uuid,text[]) set schema private';
    execute 'create function public.delete_user_learning_data(p_user_id uuid, p_removed_paths text[])
      returns void language plpgsql security invoker set search_path = '''' as $fn$
      begin
        perform private.delete_user_learning_data(p_user_id,p_removed_paths);
        perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || '':writing-skills'',0));
        delete from public.drill_attempts where user_id=p_user_id;
        delete from public.user_skill_states where user_id=p_user_id;
        delete from public.review_states where user_id=p_user_id;
        delete from public.writing_assessments where user_id=p_user_id and essay_id is null;
      end;
      $fn$';
    execute 'revoke all on function public.delete_user_learning_data(uuid,text[]) from public,anon,authenticated';
    execute 'grant execute on function public.delete_user_learning_data(uuid,text[]) to service_role';
  end if;
end;
$$;

revoke insert, update, delete on public.writing_skills,public.skill_criterion_weights,public.error_patterns from service_role;
revoke update, delete on public.skill_parameter_versions,public.drill_questions from service_role;
grant usage on schema private to service_role;
revoke all on function private.apply_writing_skill_assessment() from public,anon,authenticated;
revoke all on function private.writing_bkt_step(float8,float8,float8,float8,float8,float8,boolean),
  private.replay_writing_skill(uuid,text), private.replay_writing_review(uuid,text) from public,anon,authenticated;
grant execute on function private.writing_bkt_step(float8,float8,float8,float8,float8,float8,boolean),
  private.replay_writing_skill(uuid,text), private.replay_writing_review(uuid,text) to service_role;

revoke all on function public.read_writing_skills(uuid), public.open_writing_drill(uuid,jsonb,text),
  public.hint_writing_drill(uuid,uuid),public.claim_writing_drill(uuid,uuid,text), public.finish_writing_drill(uuid,uuid,uuid,jsonb),
  public.release_writing_drill(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_writing_skills(uuid), public.open_writing_drill(uuid,jsonb,text),
  public.hint_writing_drill(uuid,uuid),public.claim_writing_drill(uuid,uuid,text), public.finish_writing_drill(uuid,uuid,uuid,jsonb),
  public.release_writing_drill(uuid,uuid,uuid) to service_role;


create function public.read_writing_error_groups(p_user uuid, p_record uuid)
returns table(pattern_id text, skill_id text, label text, occurrences bigint, last_seen timestamptz, due_at timestamptz, task_type text)
language sql stable set search_path = '' as $$
  select p.id,p.skill_id,p.label,count(*),max(e.occurred_at),r.due_at,
    (array_agg(coalesce(e.task_type,q.task_type) order by e.occurred_at desc,e.id desc))[1]
  from public.active_skill_errors e
  join public.error_patterns p on p.id=e.pattern_id
  left join public.review_states r on r.user_id=e.user_id and r.pattern_id=p.id
  left join public.drill_attempts a on a.id=e.attempt_id
  left join public.drill_questions q on q.id=a.drill_id
  where e.user_id=p_user and (p_record is null or e.essay_id=p_record)
  group by p.id,p.skill_id,p.label,r.due_at
  order by max(e.occurred_at) desc,p.id
$$;

create function public.recommend_writing_questions(p_skill text, p_version text, p_limit integer)
returns table(question_id uuid, difficulty numeric, source_hash text, item jsonb)
language sql stable set search_path = '' as $$
  select q.id,f.difficulty,f.source_hash,to_jsonb(q) - 'ai_analysis' - 'source_image_path' - 'created_by'
  from public.question_features f join public.past_paper_questions q on q.id=f.question_id
    and q.updated_at=f.source_updated_at
  where f.review_status='approved' and f.version=p_version and f.supports_drill
    and q.status='published' and q.is_visible and (f.vector->>p_skill)::numeric > 0
  order by (f.vector->>p_skill)::numeric desc,abs(f.difficulty-.5),q.id
  limit greatest(1,least(p_limit,80))
$$;

revoke all on function public.read_writing_error_groups(uuid,uuid),public.recommend_writing_questions(text,text,integer)
  from public,anon,authenticated;
grant execute on function public.read_writing_error_groups(uuid,uuid),public.recommend_writing_questions(text,text,integer)
  to service_role;

commit;
