-- Keep candidates and worker leases behind the Feed RPC boundary.
begin;

create table libremiles_feed.source_submitters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);

create table libremiles_feed.source_inbox (
  id uuid primary key default gen_random_uuid(),
  discovery_url text not null unique check (length(discovery_url) <= 2048),
  submitted_by uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  status text not null default 'queued' check (status in ('queued', 'processing', 'in_review', 'needs_attention')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  claimed_by uuid,
  claim_token uuid,
  lease_expires_at timestamptz,
  draft_id uuid unique references libremiles_feed.stories(id),
  reason text,
  check ((status = 'queued' and attempts = 0 and claimed_by is null and claim_token is null)
      or (status <> 'queued' and attempts > 0 and claimed_by is not null and claim_token is not null)),
  check ((status = 'processing') = (lease_expires_at is not null)),
  check ((status = 'in_review') = (draft_id is not null)),
  check ((status = 'needs_attention') = (reason is not null))
);

create index feed_inbox_created_order on libremiles_feed.source_inbox (created_at, id);
create index feed_inbox_claim_order on libremiles_feed.source_inbox (created_at, id)
  where status in ('queued', 'processing') and attempts < 3;

revoke all on libremiles_feed.source_submitters, libremiles_feed.source_inbox
  from public, anon, authenticated, service_role;
alter table libremiles_feed.source_submitters enable row level security;
alter table libremiles_feed.source_inbox enable row level security;

grant select on libremiles_feed.source_submitters to libremiles_feed_rpc;
create policy feed_rpc_reads_own_source_submitter on libremiles_feed.source_submitters
  for select to libremiles_feed_rpc using (user_id = (select libremiles_feed.request_user_id()));

create or replace function public.feed_is_editor_v1()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from libremiles_feed.editors e
      where e.user_id = libremiles_feed.request_user_id() and e.enabled)
    and not exists (select 1 from libremiles_feed.draft_submitters w
      where w.user_id = libremiles_feed.request_user_id())
    and not exists (select 1 from libremiles_feed.source_submitters s
      where s.user_id = libremiles_feed.request_user_id());
$$;

grant select, insert (discovery_url, submitted_by)
  on libremiles_feed.source_inbox to libremiles_feed_rpc;
create policy feed_editor_reads_inbox on libremiles_feed.source_inbox
  for select to libremiles_feed_rpc using ((select public.feed_is_editor_v1()));
create policy feed_submitter_enqueues_source on libremiles_feed.source_inbox
  for insert to libremiles_feed_rpc with check (
    submitted_by = (select libremiles_feed.request_user_id())
    and ((select public.feed_is_editor_v1()) or (
      exists (select 1 from libremiles_feed.source_submitters where enabled)
      and not exists (select 1 from libremiles_feed.draft_submitters)
    ))
  );

grant select, update (status, attempts, claimed_by, claim_token, lease_expires_at, updated_at, draft_id, reason)
  on libremiles_feed.source_inbox to libremiles_feed_submit_rpc;
create policy feed_worker_reads_candidates on libremiles_feed.source_inbox
  for select to libremiles_feed_submit_rpc using (
    (status in ('queued', 'processing') or claimed_by = (select libremiles_feed.request_user_id()))
    and exists (select 1 from libremiles_feed.draft_submitters where enabled)
  );
create policy feed_worker_updates_candidates on libremiles_feed.source_inbox
  for update to libremiles_feed_submit_rpc
  using (status in ('queued', 'processing') and exists (select 1 from libremiles_feed.draft_submitters where enabled))
  with check (claimed_by = (select libremiles_feed.request_user_id())
    and exists (select 1 from libremiles_feed.draft_submitters where enabled));

create function public.feed_enqueue_source_v1(p_url text)
returns table (duplicate boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := libremiles_feed.request_user_id();
  link text := btrim(p_url);
  url_parts text[];
  host text;
  path_and_query text;
begin
  if actor is null or not (public.feed_is_editor_v1() or (
    exists (select 1 from libremiles_feed.source_submitters where enabled)
    and not exists (select 1 from libremiles_feed.draft_submitters)
  )) then
    raise exception 'Feed source submission access required' using errcode = '42501';
  end if;

  url_parts := regexp_match(link, '^https://((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63})([/?#].*)?$');
  host := lower(url_parts[1]);
  if url_parts is null or length(link) > 2048 or length(host) > 253
    or link ~ '[[:space:][:cntrl:]\\]'
    or host ~ '\.(localhost|local|internal|intranet|lan|corp|home|arpa|onion|test|invalid)$' then
    raise exception 'A public HTTPS discovery link is required' using errcode = '22023';
  end if;

  path_and_query := split_part(coalesce(url_parts[2], ''), '#', 1);
  if path_and_query = '' or left(path_and_query, 1) = '?' then
    path_and_query := '/' || path_and_query;
  end if;

  insert into libremiles_feed.source_inbox (discovery_url, submitted_by)
  values ('https://' || host || path_and_query, actor)
  on conflict do nothing;
  return query select not found;
end
$$;

create function public.feed_list_sources_v1(p_before uuid default null)
returns table (
  id uuid, discovery_url text, status text, reason text, draft_id uuid, draft_title text,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;

  return query
    select i.id, i.discovery_url,
      case when s.published_at is not null then 'published'
           when i.status = 'processing' and i.lease_expires_at <= statement_timestamp()
             then case when i.attempts = 3 then 'needs_attention' else 'queued' end
           else i.status end,
      case when i.status = 'processing' and i.lease_expires_at <= statement_timestamp() and i.attempts = 3
           then 'Worker lease expired after three attempts.'
           else i.reason end,
      i.draft_id, s.title, i.created_at, greatest(i.updated_at, s.published_at)
    from libremiles_feed.source_inbox i
    left join libremiles_feed.stories s on s.id = i.draft_id
    where p_before is null or (i.created_at, i.id) < (
      select c.created_at, c.id from libremiles_feed.source_inbox c where c.id = p_before
    )
    order by i.created_at desc, i.id desc
    limit 25;
end
$$;

create function libremiles_feed.require_source_worker()
returns uuid language plpgsql stable set search_path = ''
as $$
declare
  actor uuid := libremiles_feed.request_user_id();
begin
  if actor is null or not exists (select 1 from libremiles_feed.draft_submitters where enabled) then
    raise exception 'Feed source worker access required' using errcode = '42501';
  end if;
  return actor;
end
$$;

create function public.feed_claim_source_v1()
returns table (id uuid, discovery_url text, claim_token uuid, lease_expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := libremiles_feed.require_source_worker();
  candidate libremiles_feed.source_inbox;
begin
  -- Serialize claims by this worker so a lost receipt returns the same live lease.
  perform pg_advisory_xact_lock(hashtextextended('libremiles-feed-source:' || actor::text, 0));
  select i.* into candidate
  from libremiles_feed.source_inbox i
  where i.claimed_by = actor and i.status = 'processing' and i.lease_expires_at > clock_timestamp()
  for update;

  if not found then
    select i.* into candidate
    from libremiles_feed.source_inbox i
    where i.attempts < 3 and (i.status = 'queued' or
      (i.status = 'processing' and i.lease_expires_at <= clock_timestamp()))
    order by i.created_at, i.id
    limit 1 for update skip locked;

    if not found then
      return;
    end if;

    update libremiles_feed.source_inbox i set
      status = 'processing', attempts = i.attempts + 1, claimed_by = actor,
      claim_token = gen_random_uuid(), lease_expires_at = clock_timestamp() + interval '15 minutes',
      updated_at = clock_timestamp()
    where i.id = candidate.id
    returning i.* into candidate;
  end if;

  return query select candidate.id, candidate.discovery_url, candidate.claim_token, candidate.lease_expires_at;
end
$$;

create function libremiles_feed.source_claim_for_update(p_id uuid, p_claim_token uuid)
returns libremiles_feed.source_inbox
language plpgsql set search_path = ''
as $$
declare
  actor uuid := libremiles_feed.require_source_worker();
  candidate libremiles_feed.source_inbox;
begin
  -- Terminal receipts remain readable by this claim holder. Lock live rows to
  -- serialize finishing against reclaiming, then check the current lease clock.
  select i.* into candidate from libremiles_feed.source_inbox i
    where i.id = p_id and i.claimed_by = actor and i.claim_token = p_claim_token;
  if candidate.status = 'processing' then
    select i.* into candidate from libremiles_feed.source_inbox i
      where i.id = p_id and i.claimed_by = actor and i.claim_token = p_claim_token
        and i.status = 'processing'
      for update;

    if not found then
      select i.* into candidate from libremiles_feed.source_inbox i
        where i.id = p_id and i.claimed_by = actor and i.claim_token = p_claim_token;
    end if;
  end if;
  if candidate.id is null or (candidate.status = 'processing' and candidate.lease_expires_at <= clock_timestamp()) then
    raise exception 'Feed source claim is unavailable or expired' using errcode = 'P0001';
  end if;
  return candidate;
end
$$;

create function public.feed_fail_source_v1(p_id uuid, p_claim_token uuid, p_reason text)
returns table (id uuid, status text)
language plpgsql security definer set search_path = ''
as $$
declare
  candidate libremiles_feed.source_inbox := libremiles_feed.source_claim_for_update(p_id, p_claim_token);
  note text := btrim(p_reason);
begin
  if candidate.status = 'in_review' then
    raise exception 'Feed source already has a review draft' using errcode = 'P0001';
  end if;
  if candidate.status = 'processing' then
    if note is null or length(note) not between 1 and 300 or note ~ '[[:cntrl:]]' then
      raise exception 'A short reason is required' using errcode = '22023';
    end if;
    update libremiles_feed.source_inbox i
      set status = 'needs_attention', reason = note, lease_expires_at = null, updated_at = clock_timestamp()
      where i.id = candidate.id;
  end if;
  return query select candidate.id, 'needs_attention'::text;
end
$$;

create function public.feed_submit_source_draft_v1(
  p_id uuid, p_claim_token uuid,
  p_story_key text, p_topic text, p_provider_ids text[], p_title text, p_summary text,
  p_source_name text, p_source_url text, p_details text default null, p_tags text[] default '{}',
  p_image_id text default null, p_deadline_kind text default null,
  p_deadline_on date default null, p_deadline_at timestamptz default null, p_deadline_zone text default null
)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
declare
  candidate libremiles_feed.source_inbox := libremiles_feed.source_claim_for_update(p_id, p_claim_token);
  new_id uuid;
begin
  if candidate.status = 'needs_attention' then
    raise exception 'Feed source already needs attention' using errcode = 'P0001';
  end if;
  if candidate.status = 'in_review' then
    return query select candidate.draft_id, 1;
    return;
  end if;

  -- The existing draft validator, private insert and audit run in this transaction.
  select d.id into strict new_id from public.feed_submit_agent_draft_v1(
    p_story_key, p_topic, p_provider_ids, p_title, p_summary, p_source_name,
    p_source_url, p_details, p_tags, p_image_id, p_deadline_kind, p_deadline_on, p_deadline_at, p_deadline_zone
  ) d;

  update libremiles_feed.source_inbox i
    set status = 'in_review', draft_id = new_id, lease_expires_at = null, updated_at = clock_timestamp()
    where i.id = candidate.id;
  return query select new_id, 1;
end
$$;

-- The prior direct submission remains an implementation detail, with no app-role entry point.
revoke all on function public.feed_submit_agent_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;

revoke all on function libremiles_feed.require_source_worker(),
  libremiles_feed.source_claim_for_update(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function libremiles_feed.require_source_worker(),
  libremiles_feed.source_claim_for_update(uuid,uuid) to libremiles_feed_submit_rpc;

revoke all on function public.feed_enqueue_source_v1(text), public.feed_list_sources_v1(uuid),
  public.feed_claim_source_v1(), public.feed_fail_source_v1(uuid,uuid,text),
  public.feed_submit_source_draft_v1(uuid,uuid,text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_enqueue_source_v1(text), public.feed_list_sources_v1(uuid),
  public.feed_claim_source_v1(), public.feed_fail_source_v1(uuid,uuid,text),
  public.feed_submit_source_draft_v1(uuid,uuid,text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

grant libremiles_feed_rpc, libremiles_feed_submit_rpc to current_user;
grant create on schema public to libremiles_feed_rpc, libremiles_feed_submit_rpc;
alter function public.feed_enqueue_source_v1(text) owner to libremiles_feed_rpc;
alter function public.feed_list_sources_v1(uuid) owner to libremiles_feed_rpc;
alter function public.feed_claim_source_v1() owner to libremiles_feed_submit_rpc;
alter function public.feed_fail_source_v1(uuid,uuid,text) owner to libremiles_feed_submit_rpc;
alter function public.feed_submit_source_draft_v1(uuid,uuid,text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
revoke create on schema public from libremiles_feed_rpc, libremiles_feed_submit_rpc;
revoke libremiles_feed_rpc, libremiles_feed_submit_rpc from current_user;

commit;
