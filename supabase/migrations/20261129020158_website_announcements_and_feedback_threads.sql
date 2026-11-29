begin;

create table public.site_announcements (
  id uuid not null default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  title text not null check (length(btrim(title)) between 1 and 100),
  content text not null check (length(btrim(content)) between 1 and 6000),
  audience text not null check (audience in ('all', 'members', 'non_members')),
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  published_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (id, version),
  check (status <> 'published' or published_at is not null)
);

create table public.site_announcement_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  announcement_id uuid not null,
  version integer not null,
  displayed_at timestamptz not null default clock_timestamp(),
  dismissed_at timestamptz,
  read_at timestamptz,
  primary key (user_id, announcement_id, version),
  foreign key (announcement_id, version) references public.site_announcements(id, version)
);

create index site_announcement_receipts_version_idx
  on public.site_announcement_receipts(announcement_id, version);

create index site_announcements_published_idx
  on public.site_announcements(published_at, id, version) where status = 'published';

alter table public.site_announcements enable row level security;
alter table public.site_announcement_receipts enable row level security;

revoke all on public.site_announcements, public.site_announcement_receipts from public, anon, authenticated;
grant select, insert, update on public.site_announcements, public.site_announcement_receipts to service_role;

create function public.claim_site_announcement(p_user uuid, p_session uuid, p_member boolean)
returns table(id uuid, version integer, title text, content text)
language sql security definer set search_path = '' as $$
  with candidate as (
    select a.id, a.version
    from public.site_announcements a
    join auth.sessions s on s.id = p_session and s.user_id = p_user
    where a.status = 'published'
      and a.published_at <= s.created_at
      and a.published_at <= clock_timestamp()
      and (a.expires_at is null or a.expires_at > clock_timestamp())
      and (a.audience = 'all' or a.audience = case when p_member then 'members' else 'non_members' end)
      and not exists (
        select 1 from public.site_announcement_receipts r
        where r.user_id = p_user and r.announcement_id = a.id and r.version = a.version
      )
    order by a.published_at, a.id, a.version
    limit 1
  ), claimed as (
    insert into public.site_announcement_receipts(user_id, announcement_id, version)
    select p_user, c.id, c.version from candidate c
    on conflict on constraint site_announcement_receipts_pkey do nothing
    returning announcement_id, site_announcement_receipts.version
  )
  select a.id, a.version, a.title, a.content
  from claimed c join public.site_announcements a on (a.id, a.version) = (c.announcement_id, c.version);
$$;

create function public.ack_site_announcement(p_user uuid, p_id uuid, p_version integer, p_read boolean)
returns boolean language sql set search_path = '' as $$
  with acknowledged as (
    update public.site_announcement_receipts
    set dismissed_at = coalesce(dismissed_at, clock_timestamp()),
        read_at = case when p_read then coalesce(read_at, clock_timestamp()) else read_at end
    where user_id = p_user and announcement_id = p_id and version = p_version
    returning 1
  )
  select exists(select from acknowledged);
$$;

create function public.admin_site_announcement(
  p_admin uuid, p_action text, p_id uuid, p_version integer, p_title text,
  p_content text, p_audience text, p_expires timestamptz
) returns public.site_announcements language plpgsql set search_path = '' as $$
declare
  current_row public.site_announcements;
  next_row public.site_announcements;
begin
  if not exists(select 1 from public.profiles where id = p_admin and role = 'admin') then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  if p_action = 'create' then
    insert into public.site_announcements(title, content, audience, expires_at, created_by)
    values(p_title, p_content, p_audience, p_expires, p_admin) returning * into next_row;
  else
    perform pg_advisory_xact_lock(hashtextextended(p_id::text, 98363));
    select * into current_row from public.site_announcements
    where id = p_id and version = p_version for update;
    if not found then raise exception 'announcement missing' using errcode = 'P0002'; end if;

    if p_action = 'revise' and current_row.status = 'published' then
      if exists(select 1 from public.site_announcements where id = p_id and version > p_version) then
        raise exception 'a newer version exists' using errcode = '23514';
      end if;
      insert into public.site_announcements(id, version, title, content, audience, expires_at, created_by)
      values(p_id, p_version + 1, p_title, p_content, p_audience, p_expires, p_admin) returning * into next_row;
    elsif p_action = 'save' and current_row.status in ('draft', 'published') then
      update public.site_announcements
      set title = p_title, content = p_content,
          audience = case when current_row.status = 'draft' then p_audience else current_row.audience end,
          expires_at = p_expires, updated_at = clock_timestamp()
      where id = p_id and version = p_version returning * into next_row;
    elsif p_action = 'publish' and current_row.status = 'draft'
      and (current_row.expires_at is null or current_row.expires_at > clock_timestamp()) then
      update public.site_announcements set status = 'retired', updated_at = clock_timestamp()
      where id = p_id and version < p_version and status = 'published';
      update public.site_announcements set status = 'published', published_at = clock_timestamp(),
        updated_at = clock_timestamp()
      where id = p_id and version = p_version returning * into next_row;
    elsif p_action = 'retire' and current_row.status = 'published' then
      update public.site_announcements set status = 'retired', updated_at = clock_timestamp()
      where id = p_id and version = p_version returning * into next_row;
    else
      raise exception 'unsupported announcement transition' using errcode = '23514';
    end if;
  end if;

  insert into public.admin_audit_logs(admin_user_id, action, resource_type, resource_id, result, changed_fields)
  values(p_admin, 'site_announcement_' || p_action, 'announcement', next_row.id::text, 'success',
    jsonb_build_object('version', next_row.version, 'audience', next_row.audience, 'status', next_row.status));
  return next_row;
end;
$$;

create function public.admin_site_announcements()
returns table(id uuid, version integer, title text, content text, audience text, status text,
              published_at timestamptz, expires_at timestamptz, created_by uuid,
              displayed bigint, dismissed bigint, read_count bigint)
language sql stable set search_path = '' as $$
  select a.id, a.version, a.title, a.content, a.audience, a.status, a.published_at, a.expires_at, a.created_by,
    r.displayed, r.dismissed, r.read_count
  from public.site_announcements a
  cross join lateral (
    select count(*) displayed, count(t.dismissed_at) dismissed, count(t.read_at) read_count
    from public.site_announcement_receipts t where (t.announcement_id, t.version) = (a.id, a.version)
  ) r
  order by a.updated_at desc, a.id, a.version desc;
$$;

revoke all on function public.claim_site_announcement(uuid, uuid, boolean),
  public.ack_site_announcement(uuid, uuid, integer, boolean),
  public.admin_site_announcement(uuid, text, uuid, integer, text, text, text, timestamptz),
  public.admin_site_announcements() from public, anon, authenticated;
grant execute on function public.claim_site_announcement(uuid, uuid, boolean),
  public.ack_site_announcement(uuid, uuid, integer, boolean),
  public.admin_site_announcement(uuid, text, uuid, integer, text, text, text, timestamptz),
  public.admin_site_announcements() to service_role;

alter table public.support_feedback drop constraint if exists support_feedback_status_check;
alter table public.support_feedback add constraint support_feedback_status_check
  check (status in ('pending', 'reviewing', 'awaiting_user', 'resolved', 'closed'));

create table public.support_feedback_events (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.support_feedback(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text not null check (actor_role in ('admin', 'user')),
  message text check (message is null or length(btrim(message)) between 1 and 4000),
  status text check (status in ('pending', 'reviewing', 'awaiting_user', 'resolved', 'closed')),
  created_at timestamptz not null default clock_timestamp(),
  check (message is not null or status is not null)
);

create index support_feedback_events_thread_idx
  on public.support_feedback_events(feedback_id, created_at, id);
alter table public.support_feedback_events enable row level security;
revoke all on public.support_feedback_events from public, anon, authenticated;
grant select, insert on public.support_feedback_events to service_role;

create function public.update_support_feedback_thread(
  p_id uuid, p_actor uuid, p_admin boolean, p_event uuid, p_message text, p_status text
) returns text language plpgsql set search_path = '' as $$
declare
  ticket public.support_feedback;
  next_status text;
  prior public.support_feedback_events;
begin
  select * into ticket from public.support_feedback where id = p_id for update;
  if not found or (not p_admin and ticket.user_id is distinct from p_actor) then
    raise exception 'feedback missing' using errcode = 'P0002';
  end if;
  if p_actor is null or (p_admin and not exists(select 1 from public.profiles where id = p_actor and role = 'admin')) then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  select * into prior from public.support_feedback_events where id = p_event;
  if found then
    if prior.feedback_id <> p_id or prior.actor_id is distinct from p_actor then
      raise exception 'event conflict' using errcode = '23505';
    end if;
    return ticket.status;
  end if;

  if not p_admin and (p_message is null or ticket.status in ('closed', 'resolved')) then
    raise exception 'reply unavailable' using errcode = '23514';
  end if;
  if p_admin and p_status = 'awaiting_user' and (p_message is null or ticket.user_id is null) then
    raise exception 'request requires an account and a message' using errcode = '23514';
  end if;

  next_status := case
    when p_admin then coalesce(p_status, ticket.status)
    when ticket.status in ('pending', 'awaiting_user') then 'reviewing'
    else ticket.status
  end;

  insert into public.support_feedback_events(id, feedback_id, actor_id, actor_role, message, status)
  values(p_event, p_id, p_actor, case when p_admin then 'admin' else 'user' end, p_message,
    case when next_status <> ticket.status or p_message is null then next_status end);
  update public.support_feedback
  set status = next_status, updated_at = clock_timestamp(),
      handled_by = case when p_admin then p_actor else handled_by end,
      handled_at = case when p_admin then clock_timestamp() else handled_at end
  where id = p_id;

  if p_admin then
    insert into public.admin_audit_logs(admin_user_id, action, resource_type, resource_id, result, changed_fields)
    values(p_actor, 'reply_feedback', 'feedback', p_id::text, 'success',
      jsonb_build_object('eventId', p_event, 'status', next_status, 'hasReply', p_message is not null));
  end if;
  return next_status;
end;
$$;

revoke all on function public.update_support_feedback_thread(uuid, uuid, boolean, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.update_support_feedback_thread(uuid, uuid, boolean, uuid, text, text)
  to service_role;

commit;
