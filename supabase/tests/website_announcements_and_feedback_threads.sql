begin;

do $$
declare
  operator_id uuid := 'fc090000-0000-4000-8000-000000000001';
  owner_id uuid := 'fc090000-0000-4000-8000-000000000002';
  other_id uuid := 'fc090000-0000-4000-8000-000000000003';
  early_session uuid := gen_random_uuid();
  first_session uuid := gen_random_uuid();
  second_session uuid := gen_random_uuid();
  other_session uuid := gen_random_uuid();
  later_session uuid := gen_random_uuid();
  ticket_id uuid;
  event_id uuid := gen_random_uuid();
  initial_row public.site_announcements;
  revision public.site_announcements;
begin
  insert into auth.users(id,email) values (operator_id,'operator09@example.invalid'),
    (owner_id,'owner09@example.invalid'),(other_id,'other09@example.invalid');
  insert into public.profiles(id,role) values (operator_id,'admin') on conflict (id) do update set role='admin';

  insert into auth.sessions(id,user_id,created_at) values (early_session,owner_id,clock_timestamp()-interval '1 day');
  select * into initial_row from public.admin_site_announcement(operator_id,'create',null,null,'Launch','Read this','members',null);
  assert initial_row.status = 'draft';
  assert not exists (select from public.claim_site_announcement(owner_id,early_session,true));
  select * into initial_row from public.admin_site_announcement(operator_id,'publish',initial_row.id,1,null,null,null,null);
  assert not exists (select from public.claim_site_announcement(owner_id,early_session,true)), 'pre-publication login is ineligible';

  insert into auth.sessions(id,user_id,created_at) values (first_session,owner_id,clock_timestamp()),
    (second_session,owner_id,clock_timestamp()), (other_session,other_id,clock_timestamp());
  assert not exists (select from public.claim_site_announcement(owner_id,other_session,true)), 'session belongs to another user';
  assert not exists (select from public.claim_site_announcement(other_id,other_session,false)), 'non-member user was targeted';
  assert (select title from public.claim_site_announcement(owner_id,first_session,true)) = 'Launch';
  assert not exists (select from public.claim_site_announcement(owner_id,second_session,true)), 'repeated on another device';
  assert not public.ack_site_announcement(other_id,initial_row.id,1,true), 'other account ack';
  assert public.ack_site_announcement(owner_id,initial_row.id,1,false);
  assert (select read_count from public.admin_site_announcements() where id=initial_row.id and version=1) = 0;
  assert public.ack_site_announcement(owner_id,initial_row.id,1,true);
  assert (select read_count from public.admin_site_announcements() where id=initial_row.id and version=1) = 1;

  perform public.admin_site_announcement(operator_id,'save',initial_row.id,1,'Launch','Typo fixed','all',null);
  assert not exists (select from public.claim_site_announcement(owner_id,second_session,true));
  assert (select audience from public.site_announcements where id=initial_row.id and version=1)='members';
  select * into revision from public.admin_site_announcement(operator_id,'revise',initial_row.id,1,'Update','New version','all',null);
  assert revision.version = 2;
  perform public.admin_site_announcement(operator_id,'publish',revision.id,2,null,null,null,null);
  assert (select status from public.site_announcements where id=revision.id and version=1)='retired';
  insert into auth.sessions(id,user_id,created_at) values(later_session,owner_id,clock_timestamp());
  assert (select version from public.claim_site_announcement(owner_id,later_session,true))=2;
  perform public.admin_site_announcement(operator_id,'save',revision.id,2,'Update','Expired','all',clock_timestamp()-interval '1 minute');
  assert not exists (select from public.claim_site_announcement(other_id,other_session,true));

  insert into public.support_feedback(category,subject,message,user_id,resolution_note,admin_note)
  values('bug','Legacy ticket','Submitted text',owner_id,'Existing public note','Internal-only note') returning id into ticket_id;
  assert public.update_support_feedback_thread(ticket_id,operator_id,true,event_id,'Which browser?', 'awaiting_user') = 'awaiting_user';
  assert public.update_support_feedback_thread(ticket_id,operator_id,true,event_id,'Which browser?', 'awaiting_user') = 'awaiting_user';
  assert (select count(*) from public.support_feedback_events where feedback_id=ticket_id) = 1;
  begin
    perform public.update_support_feedback_thread(ticket_id,other_id,false,gen_random_uuid(),'Wrong user',null);
    raise exception 'cross-account reply succeeded';
  exception when no_data_found then null;
  end;
  assert public.update_support_feedback_thread(ticket_id,owner_id,false,gen_random_uuid(),'Safari',null) = 'reviewing';
  assert public.update_support_feedback_thread(ticket_id,operator_id,true,gen_random_uuid(),'Fixed','resolved') = 'resolved';
  assert public.update_support_feedback_thread(ticket_id,operator_id,true,gen_random_uuid(),null,'closed') = 'closed';
  begin
    perform public.update_support_feedback_thread(ticket_id,owner_id,false,gen_random_uuid(),'Reply after closure',null);
    raise exception 'closed reply succeeded';
  exception when check_violation then null;
  end;
  assert (select count(*) from public.support_feedback_events where feedback_id=ticket_id) = 4;
  assert (select resolution_note from public.support_feedback where id=ticket_id) = 'Existing public note';
  assert (select count(*) from public.admin_audit_logs where resource_id=ticket_id::text and action='reply_feedback')=3;
  assert not has_function_privilege('authenticated', 'public.claim_site_announcement(uuid,uuid,boolean)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.update_support_feedback_thread(uuid,uuid,boolean,uuid,text,text)', 'EXECUTE');
  assert not has_table_privilege('authenticated', 'public.support_feedback_events', 'SELECT');
  assert not has_table_privilege('anon', 'public.site_announcements', 'SELECT');
end
$$;

rollback;
