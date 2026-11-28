begin;
set local timezone = 'UTC';
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000061'), ('00000000-0000-4000-8000-000000000062');
do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-000000000061';
  other_id uuid := '00000000-0000-4000-8000-000000000062';
  record_id uuid := '00000000-0000-4000-8000-000000000063';
  question_id uuid := '00000000-0000-4000-8000-000000000064';
  essay text := E'🧭 Technology has bring a significant benefits.\n\nThe scheme has helped residents.';
  old_version uuid;
  new_version uuid;
  last_version uuid;
  eval jsonb := '{"annotations":[],"criteria":{},"summary":"Observed errors","overallBand":"6","bandEstimate":"6","scoring":{"rawCriteria":[6,6,6,6],"rawOverall":6,"displayOverall":6,"promptVersion":"fixture-v1"}}';
  obs jsonb;
  exercise jsonb := '{"id":"v1:verb:one","version":"v1","skill":"lang_verb_form","task":"task2","questionKey":"verb-1","questionType":"choice","format":"choice","difficulty":0.3,"options":["taken","took","takes"]}';
  drill uuid;
  claimed jsonb;
  settled jsonb;
  expected float8;
  after_hint float8;
  initial_result jsonb := '{"score":0,"feedback":"Use the participle.","example":"taken","scoringVersion":"rules-v1"}';
  correct_result jsonb := '{"score":1,"feedback":"Correct application.","example":"taken","scoringVersion":"rules-v1"}';
  question_version timestamptz;
  i integer;
  day_offset int;
begin
  assert (select count(*) from public.writing_skills) = 31;
  assert (select count(*) from public.skill_criterion_weights where version=1) = 31;
  assert (select count(*) from public.read_writing_skills(owner_id)) = 0;
  assert abs(private.writing_bkt_step(.5,1,1,.1,.12,.08,false)-.88/.98) < 1e-9;
  assert private.writing_bkt_step(.5,0,.9,.1,.12,.08,false)=private.writing_bkt_step(.5,0,.9,.1,.12,.08,true);
  assert private.writing_bkt_step(.5,1,.45,1.0/3,.12,.08,true) < private.writing_bkt_step(.5,1,.9,.10,.12,.08,false);

  obs := jsonb_build_array(
    jsonb_build_object('skill','lang_verb_form','quote','has bring','start',14,'end',23,'codePointStart',13,
      'e',0,'r',0.9,'pattern','present_perfect_past_participle','correction','has brought','reason','Present perfect requires the past participle.'),
    jsonb_build_object('skill','lang_article_number','quote','a significant benefits','start',24,'end',46,'codePointStart',23,
      'e',0,'r',0.9,'pattern','article_plural_conflict','correction','significant benefits','reason','Plural form'),
    jsonb_build_object('skill','lang_verb_form','quote','has helped','start',60,'end',70,'codePointStart',59,
      'e',1,'r',0.9,'reason','Correct independent response.'),
    jsonb_build_object('skill','lang_agreement','quote','not found','start',0,'end',9,'codePointStart',0,'e',0,'r',1,'reason','Wrong excerpt'),
    jsonb_build_object('skill','lang_agreement','quote','Technology','start',0,'end',10,'codePointStart',2,'e',1,'r',1,'reason','Wrong offset'),
    jsonb_build_object('skill','t1_accuracy','quote','Technology','start',3,'end',13,'codePointStart',2,'e',1,'r',1,'reason','Wrong task'),
    jsonb_build_object('skill','lang_word_accuracy','quote','Technology','start',3,'end',13,'codePointStart',2,'e',1,'r',0.2,'reason','Low reliability'));

  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type,skill_observations)
  values(owner_id,'task2',encode(sha256(convert_to(essay,'UTF8')),'hex'),encode(sha256(convert_to('Assess technology.','UTF8')),'hex'),
    eval,'agree_disagree',obs) returning id into old_version;
  assert (select count(*) from public.active_skill_evidence where user_id=owner_id) = 0;
  insert into public.writing_records(id,user_id,task_type,title,original_essay,prompt,evaluation,record_data)
  select record_id,owner_id,'task2','Assessed essay',essay,'Assess technology.',receipt,jsonb_build_object('evaluation',receipt)
  from (select jsonb_set(eval,'{scoring,assessmentId}',to_jsonb(old_version)) as receipt) r;
  assert (select count(*) from public.active_skill_evidence where user_id=owner_id) = 2;
  assert (select count(*) from public.read_writing_error_groups(owner_id,record_id)) = 2;
  assert (select count(*) from public.read_writing_error_groups(other_id,record_id)) = 0;
  assert (select abs(n_eff-.9) < 1e-8 from public.user_skill_states where user_id=owner_id and skill_id='lang_verb_form');
  update public.writing_records set title = 'Retried save' where id=record_id;
  assert (select count(*) from public.skill_evidence_events where assessment_id=old_version) = 2;

  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type,skill_observations)
  select user_id,task_type,essay_hash,prompt_hash,eval,skill_question_type,'[]' from public.writing_assessments where id=old_version
  returning id into new_version;
  update public.writing_records r set evaluation=v.receipt,record_data=jsonb_build_object('evaluation',v.receipt)
    from (select jsonb_set(eval,'{scoring,assessmentId}',to_jsonb(new_version)) as receipt) v where r.id=record_id;
  assert (select count(*) from public.active_skill_evidence where user_id=owner_id) = 0;
  assert (select count(*) from public.user_skill_states where user_id=owner_id) = 0;
  assert (select count(*) from public.active_skill_errors where user_id=owner_id) = 0;

  insert into public.writing_assessments(user_id,task_type,essay_hash,prompt_hash,evaluation,skill_question_type,skill_observations)
  select user_id,task_type,essay_hash,prompt_hash,eval,skill_question_type,obs from public.writing_assessments where id=old_version
  returning id into last_version;
  update public.writing_records r set evaluation=v.receipt,record_data=jsonb_build_object('evaluation',v.receipt)
    from (select jsonb_set(eval,'{scoring,assessmentId}',to_jsonb(last_version)) as receipt) v where r.id=record_id;
  assert (select count(*) from public.active_skill_evidence where user_id=owner_id) = 2;
  delete from public.writing_records where id=record_id;
  set constraints all immediate;
  assert (select count(*) from public.skill_evidence_events where user_id=owner_id) = 0;
  assert (select count(*) from public.user_skill_states where user_id=owner_id) = 0;
  assert (select count(*) from public.review_states where user_id=owner_id) = 0;

  drill := (public.open_writing_drill(owner_id,exercise,'present_perfect_past_participle')->>'id')::uuid;
  assert (public.open_writing_drill(owner_id,exercise,null)->>'id')::uuid=drill;
  assert public.claim_writing_drill(other_id,drill,'took')->>'status'='missing';
  claimed := public.claim_writing_drill(owner_id,drill,'took');
  assert claimed->>'status'='claimed';
  assert public.claim_writing_drill(owner_id,drill,'taken')->>'status'='locked';
  assert public.claim_writing_drill(owner_id,drill,'took')->>'status'='pending';
  assert not public.hint_writing_drill(owner_id,drill);
  settled := public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,initial_result);
  assert settled=initial_result;
  assert public.claim_writing_drill(owner_id,drill,'taken')->>'answer'='took';
  assert public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,correct_result)=initial_result;
  assert (select count(*) from public.active_skill_errors where attempt_id=drill)=1;
  assert (select stage=0 and lapse_count=1 and due_at=last_review_at+interval '1 day'
    from public.review_states where user_id=owner_id and pattern_id='present_perfect_past_participle');

  exercise := exercise || '{"id":"v1:verb:hint","questionKey":"verb-2","format":"gap"}';
  drill := (public.open_writing_drill(owner_id,exercise,'present_perfect_past_participle')->>'id')::uuid;
  assert public.hint_writing_drill(owner_id,drill);
  claimed := public.claim_writing_drill(owner_id,drill,'taken');
  perform public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,correct_result);
  assert (select reliability=.60*.55 and not independent from public.active_skill_evidence where attempt_id=drill);
  assert (select stage=0 from public.review_states where user_id=owner_id and pattern_id='present_perfect_past_participle');
  select n_eff into after_hint from public.user_skill_states where user_id=owner_id and skill_id='lang_verb_form';
  exercise := exercise || '{"id":"v2:verb:hint"}';
  drill := (public.open_writing_drill(owner_id,exercise,'present_perfect_past_participle')->>'id')::uuid;
  claimed := public.claim_writing_drill(owner_id,drill,'taken');
  perform public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,correct_result);
  assert (select n_eff=after_hint from public.user_skill_states where user_id=owner_id and skill_id='lang_verb_form');

  update public.skill_evidence_events set performed_at=performed_at-interval '10 days' where user_id=owner_id;
  update public.error_occurrences set occurred_at=occurred_at-interval '10 days' where user_id=owner_id;
  for i in 1..3 loop
    day_offset := case i when 1 then 8 when 2 then 4 else 0 end;
    exercise := exercise || jsonb_build_object('id','v1:transfer:'||i,'questionKey','transfer:'||i,'format','rewrite');
    drill := (public.open_writing_drill(owner_id,exercise,'present_perfect_past_participle')->>'id')::uuid;
    claimed := public.claim_writing_drill(owner_id,drill,'He has taken it.');
    update public.drill_attempts set submitted_at=submitted_at-make_interval(days=>day_offset) where id=drill;
    perform public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,correct_result);
  end loop;
  assert (select status from public.read_writing_skills(owner_id) where skill_id='lang_verb_form') = 'mastered';
  assert (select stage=3 and due_at=last_review_at+interval '7 days'
    from public.review_states where user_id=owner_id and pattern_id='present_perfect_past_participle');
  update public.user_skill_states set last_evidence_at=last_evidence_at-interval '60 days'
    where user_id=owner_id and skill_id='lang_verb_form' returning p/2 into expected;
  assert abs((select p from public.read_writing_skills(owner_id) where skill_id='lang_verb_form')-expected)<.0001, format('p=%s expected=%s', (select p from public.read_writing_skills(owner_id) where skill_id='lang_verb_form'), expected);
  exercise := exercise || '{"id":"v1:verb:lapse","questionKey":"verb-lapse"}';
  drill := (public.open_writing_drill(owner_id,exercise,'present_perfect_past_participle')->>'id')::uuid;
  claimed := public.claim_writing_drill(owner_id,drill,'He has take it.');
  perform public.finish_writing_drill(owner_id,drill,(claimed->>'lease')::uuid,initial_result);
  assert (select status from public.read_writing_skills(owner_id) where skill_id='lang_verb_form') <> 'mastered';

  insert into public.past_paper_questions(id,task_type,title,question_text,created_by,status,is_visible)
  values(question_id,'task2','Feature source','Assess technology.',owner_id,'published',true) returning updated_at into question_version;
  insert into public.question_features(question_id,version,source_hash,source_updated_at,task_type,question_type,topics,difficulty,
    estimated_minutes,supports_drill,source,reliability,vector)
  values(question_id,'fixture','hash',question_version,'task2','direct_question','{}',.5,40,true,'curated',.9,'{"t2_prompt_analysis":1}');
  assert (select count(*) from public.recommend_writing_questions('t2_prompt_analysis','fixture',10))=0;
  update public.question_features set review_status='approved' where source_hash='hash';
  assert (select count(*) from public.recommend_writing_questions('t2_prompt_analysis','fixture',10))=1;
  update public.past_paper_questions set is_visible=false where id=question_id;
  assert (select count(*) from public.recommend_writing_questions('t2_prompt_analysis','fixture',10))=0;
end;
$$;

set local role authenticated;
do $$
begin
  begin
    perform public.read_writing_skills('00000000-0000-4000-8000-000000000061');
    raise exception 'Client could call service RPC directly';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.drill_questions;
    raise exception 'Answer key exposed';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
