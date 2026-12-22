-- Private Feed editorial workspace, worker handoff, and published reader catalog.
begin;

-- Schemas and executor roles
create schema libremiles_feed;
revoke all on schema libremiles_feed from public, anon, authenticated, service_role;

create role libremiles_feed_rpc
  noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole noreplication;
comment on role libremiles_feed_rpc is 'Least-privileged owner of the fixed Feed RPCs; not granted to app users.';

create role libremiles_feed_submit_rpc
  noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole noreplication;

-- Editorial tables and inbox
create table libremiles_feed.editors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);

create table libremiles_feed.stories (
  id uuid primary key default gen_random_uuid(),
  story_key text not null unique check (story_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(story_key) <= 120),
  topic text not null check (topic in ('transfers', 'hotels', 'cards', 'guides')),
  provider_ids text[] not null check (
    cardinality(provider_ids) between 1 and 8 and array_ndims(provider_ids) = 1
    and provider_ids <@ array['air-india','indigo','marriott','singapore-airlines','qatar-airways',
      'virgin-atlantic','hdfc','axis','emirates','accor','amex']::text[]
  ),
  title text not null check (length(btrim(title)) between 1 and 160),
  summary text not null check (length(btrim(summary)) between 1 and 600),
  details text check (length(btrim(details)) between 1 and 6000),
  tags text[] not null default '{}' check (cardinality(tags) <= 12 and (cardinality(tags) = 0 or array_ndims(tags) = 1)),
  image_id text check (image_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(image_id) <= 80),
  source_name text not null check (length(btrim(source_name)) between 1 and 120),
  -- Do not allow userinfo, IP literals, non-HTTPS, whitespace, or arbitrary ports.
  -- The editor must check that the public URL is the official source; no backend fetch.
  source_url text not null check (
    length(source_url) <= 2048 and source_url !~ '[[:space:][:cntrl:]\\]'
    and source_url ~ '^https://([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}([/?#][^[:space:]]*)?$'
  ),
  source_verified_at timestamptz,
  locale text not null default 'en-IN' check (locale = 'en-IN'),
  published_at timestamptz,
  updated_at timestamptz not null default statement_timestamp(),
  deadline_kind text check (deadline_kind in ('registration', 'transfer', 'booking', 'travel', 'other')),
  deadline_on date,
  deadline_at timestamptz,
  deadline_zone text,
  revision integer not null default 1 check (revision > 0),
  check ((published_at is null and source_verified_at is null)
      or (published_at is not null and source_verified_at is not null)),
  check (
    (deadline_kind is null and deadline_on is null and deadline_at is null and deadline_zone is null)
    or (deadline_kind is not null and deadline_on is not null and deadline_at is null and deadline_zone is null)
    or (deadline_kind is not null and deadline_on is null and deadline_at is not null and deadline_zone is not null)
  )
);

create index feed_published_list_order
on libremiles_feed.stories (locale, published_at desc, id desc) where published_at is not null;
create index feed_draft_list_order
on libremiles_feed.stories (updated_at desc, id desc) where published_at is null;

create table libremiles_feed.editorial_events (
  id bigint generated always as identity primary key,
  story_id uuid not null references libremiles_feed.stories(id),
  actor_id uuid not null,
  action text not null constraint editorial_events_action_check check (action in ('draft_created', 'draft_edited', 'published')),
  revision integer not null,
  occurred_at timestamptz not null default statement_timestamp(),
  unique(story_id, revision)
);

create table libremiles_feed.draft_submitters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);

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

-- Row security and executor privileges
revoke all on all tables in schema libremiles_feed from public, anon, authenticated, service_role;
revoke all on all sequences in schema libremiles_feed from public, anon, authenticated, service_role;

alter table libremiles_feed.editors enable row level security;
alter table libremiles_feed.stories enable row level security;
alter table libremiles_feed.editorial_events enable row level security;
alter table libremiles_feed.draft_submitters enable row level security;
alter table libremiles_feed.source_submitters enable row level security;
alter table libremiles_feed.source_inbox enable row level security;

-- PostgREST sets these claims after authenticating the request. The migration
-- role does not own Supabase's auth schema and cannot grant access to it.
create function libremiles_feed.request_user_id()
returns uuid language sql stable set search_path = ''
as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
$$;

revoke all on function libremiles_feed.request_user_id() from public, anon, authenticated, service_role;
grant usage on schema libremiles_feed to libremiles_feed_rpc;
grant execute on function libremiles_feed.request_user_id() to libremiles_feed_rpc;
grant select on libremiles_feed.editors to libremiles_feed_rpc;
grant select, insert on libremiles_feed.stories to libremiles_feed_rpc;
grant update (published_at, source_verified_at, updated_at, revision) on libremiles_feed.stories to libremiles_feed_rpc;
grant insert on libremiles_feed.editorial_events to libremiles_feed_rpc;
grant usage on sequence libremiles_feed.editorial_events_id_seq to libremiles_feed_rpc;

create policy feed_rpc_reads_active_editor on libremiles_feed.editors for select to libremiles_feed_rpc
using (enabled and user_id = (select libremiles_feed.request_user_id()));
create policy feed_rpc_read_catalog_or_editor on libremiles_feed.stories for select to libremiles_feed_rpc
using (
  published_at <= statement_timestamp()
  or exists (select 1 from libremiles_feed.editors where user_id = (select libremiles_feed.request_user_id()) and enabled)
);
create policy feed_rpc_creates_draft on libremiles_feed.stories for insert to libremiles_feed_rpc
with check (
  published_at is null and source_verified_at is null and revision = 1
  and exists (select 1 from libremiles_feed.editors where user_id = (select libremiles_feed.request_user_id()) and enabled)
);
create policy feed_rpc_approves_draft on libremiles_feed.stories for update to libremiles_feed_rpc
using (
  published_at is null
  and exists (select 1 from libremiles_feed.editors where user_id = (select libremiles_feed.request_user_id()) and enabled)
)
with check (
  published_at = statement_timestamp() and source_verified_at = published_at
  and updated_at = published_at and revision > 1
  and exists (select 1 from libremiles_feed.editors where user_id = (select libremiles_feed.request_user_id()) and enabled)
);
create policy feed_rpc_records_audit on libremiles_feed.editorial_events for insert to libremiles_feed_rpc
with check (
  actor_id = (select libremiles_feed.request_user_id())
  and exists (select 1 from libremiles_feed.editors where user_id = (select libremiles_feed.request_user_id()) and enabled)
);

grant usage on schema libremiles_feed to libremiles_feed_submit_rpc;
grant execute on function libremiles_feed.request_user_id() to libremiles_feed_submit_rpc;
grant select on libremiles_feed.draft_submitters to libremiles_feed_submit_rpc, libremiles_feed_rpc;
create policy feed_rpc_reads_own_submitter on libremiles_feed.draft_submitters
for select to libremiles_feed_submit_rpc, libremiles_feed_rpc
using (user_id = (select libremiles_feed.request_user_id()));

grant insert (id, story_key, topic, provider_ids, title, summary, details, tags, image_id,
  source_name, source_url, deadline_kind, deadline_on, deadline_at, deadline_zone)
on libremiles_feed.stories to libremiles_feed_submit_rpc;
grant insert (story_id, actor_id, action, revision)
on libremiles_feed.editorial_events to libremiles_feed_submit_rpc;
grant usage on sequence libremiles_feed.editorial_events_id_seq to libremiles_feed_submit_rpc;

create policy feed_submitter_inserts_private_draft on libremiles_feed.stories
for insert to libremiles_feed_submit_rpc
with check (
  published_at is null and source_verified_at is null and revision = 1
  and exists (select 1 from libremiles_feed.draft_submitters where enabled)
);
create policy feed_submitter_records_creation on libremiles_feed.editorial_events
for insert to libremiles_feed_submit_rpc
with check (
  actor_id = (select libremiles_feed.request_user_id()) and action = 'draft_created' and revision = 1
  and exists (select 1 from libremiles_feed.draft_submitters where enabled)
);

grant select on libremiles_feed.source_submitters to libremiles_feed_rpc;
create policy feed_rpc_reads_own_source_submitter on libremiles_feed.source_submitters
  for select to libremiles_feed_rpc using (user_id = (select libremiles_feed.request_user_id()));

-- Keep both kinds of automation identities out of editor actions, even when disabled.
create function public.feed_is_editor_v1()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from libremiles_feed.editors e
      where e.user_id = libremiles_feed.request_user_id() and e.enabled)
    and not exists (select 1 from libremiles_feed.draft_submitters w
      where w.user_id = libremiles_feed.request_user_id())
    and not exists (select 1 from libremiles_feed.source_submitters s
      where s.user_id = libremiles_feed.request_user_id());
$$;

grant update (topic, provider_ids, title, summary, details, tags, image_id,
  source_name, source_url, deadline_kind, deadline_on, deadline_at, deadline_zone)
on libremiles_feed.stories to libremiles_feed_rpc;
create policy feed_editor_revises_private_draft on libremiles_feed.stories
for update to libremiles_feed_rpc
using (published_at is null and (select public.feed_is_editor_v1()))
with check (
  published_at is null and source_verified_at is null and revision > 1
  and updated_at = statement_timestamp() and (select public.feed_is_editor_v1())
);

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

-- Shared draft validation
create function libremiles_feed.validate_draft_metadata(
  tags text[], deadline_on date, deadline_at timestamptz, deadline_zone text
)
returns void language plpgsql stable set search_path = ''
as $$
begin
  if cardinality(tags) > 12 or exists (
    select 1 from unnest(tags) t(tag)
    where t.tag is null or t.tag !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(t.tag) > 48
  ) then
    raise exception 'Use up to 12 Feed tags, each a lowercase slug of 1–48 characters' using errcode = '22023';
  end if;
  if (deadline_on is not null and not isfinite(deadline_on))
    or (deadline_at is not null and not isfinite(deadline_at)) then
    raise exception 'Invalid Feed deadline' using errcode = '22023';
  end if;
  if deadline_zone is not null and (
    length(deadline_zone) > 80 or deadline_zone !~ '^(UTC|[[:alpha:]_]+(/[[:alnum:]_+-]+)+)$'
    or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = deadline_zone)
  ) then
    raise exception 'Invalid Feed deadline time zone' using errcode = '22023';
  end if;
end
$$;
revoke all on function libremiles_feed.validate_draft_metadata(text[],date,timestamptz,text)
from public, anon, authenticated, service_role;
grant execute on function libremiles_feed.validate_draft_metadata(text[],date,timestamptz,text)
to libremiles_feed_submit_rpc, libremiles_feed_rpc;

-- Reader and editor RPCs
-- Keep public catalog fields separate from private draft and audit state.
create function public.feed_list_published_v1(p_locale text default 'en-IN', p_limit integer default 50)
returns table (
  id uuid, topic text, provider_ids text[], title text, summary text, details text,
  tags text[], image_id text, source_name text, source_url text, source_verified_at timestamptz,
  locale text, published_at timestamptz, updated_at timestamptz, deadline_kind text,
  deadline_on date, deadline_at timestamptz, deadline_zone text
)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.topic, s.provider_ids, s.title, s.summary, s.details, s.tags, s.image_id,
    s.source_name, s.source_url, s.source_verified_at, s.locale, s.published_at, s.updated_at,
    s.deadline_kind, s.deadline_on, s.deadline_at, s.deadline_zone
  from libremiles_feed.stories s
  where s.locale = p_locale and s.published_at <= statement_timestamp()
  order by s.published_at desc, s.id desc
  limit least(100, greatest(1, coalesce(p_limit, 50)));
$$;

create function public.feed_list_drafts_v1(p_limit integer default 25)
returns table (
  id uuid, story_key text, revision integer, topic text, provider_ids text[], title text,
  summary text, details text, tags text[], image_id text, source_name text, source_url text,
  source_verified_at timestamptz, locale text, published_at timestamptz, updated_at timestamptz,
  deadline_kind text, deadline_on date, deadline_at timestamptz, deadline_zone text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  return query
    select s.id, s.story_key, s.revision, s.topic, s.provider_ids, s.title, s.summary, s.details,
      s.tags, s.image_id, s.source_name, s.source_url, s.source_verified_at, s.locale, s.published_at,
      s.updated_at, s.deadline_kind, s.deadline_on, s.deadline_at, s.deadline_zone
    from libremiles_feed.stories s where s.published_at is null
    order by s.updated_at desc, s.id desc
    limit least(100, greatest(1, coalesce(p_limit, 25)));
end
$$;

create function public.feed_create_draft_v1(
  p_story_key text, p_topic text, p_provider_ids text[], p_title text, p_summary text,
  p_source_name text, p_source_url text, p_details text default null, p_tags text[] default '{}',
  p_image_id text default null, p_locale text default 'en-IN', p_deadline_kind text default null,
  p_deadline_on date default null, p_deadline_at timestamptz default null, p_deadline_zone text default null
)
returns table (
  id uuid, story_key text, revision integer, topic text, provider_ids text[], title text,
  summary text, details text, tags text[], image_id text, source_name text, source_url text,
  source_verified_at timestamptz, locale text, published_at timestamptz, updated_at timestamptz,
  deadline_kind text, deadline_on date, deadline_at timestamptz, deadline_zone text
)
language plpgsql security definer set search_path = ''
as $$
declare
  draft libremiles_feed.stories;
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  if cardinality(p_tags) > 12 then
    raise exception 'At most 12 Feed tags are allowed' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_tags) t(tag)
    where t.tag is null or t.tag !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(t.tag) > 48
  ) then
    raise exception 'Feed tags must be lowercase slugs of 1–48 characters' using errcode = '22023';
  end if;
  if p_deadline_zone is not null and (
    length(p_deadline_zone) > 80 or p_deadline_zone !~ '^(UTC|[[:alpha:]_]+(/[[:alnum:]_+-]+)+)$'
    or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_deadline_zone)
  ) then
    raise exception 'Invalid Feed deadline time zone' using errcode = '22023';
  end if;
  if (p_deadline_on is not null and not isfinite(p_deadline_on))
     or (p_deadline_at is not null and not isfinite(p_deadline_at)) then
    raise exception 'Invalid Feed deadline' using errcode = '22023';
  end if;
  insert into libremiles_feed.stories as s (
    story_key, topic, provider_ids, title, summary, details, tags, image_id, source_name, source_url,
    locale, deadline_kind, deadline_on, deadline_at, deadline_zone
  ) values (
    p_story_key, p_topic, p_provider_ids, btrim(p_title), btrim(p_summary), nullif(btrim(p_details), ''),
    coalesce(p_tags, '{}'::text[]), nullif(p_image_id, ''), btrim(p_source_name), btrim(p_source_url),
    p_locale, p_deadline_kind, p_deadline_on, p_deadline_at, p_deadline_zone
  ) returning s.* into draft;
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision)
  values (draft.id, libremiles_feed.request_user_id(), 'draft_created', draft.revision);
  return query
    select draft.id, draft.story_key, draft.revision, draft.topic, draft.provider_ids, draft.title,
      draft.summary, draft.details, draft.tags, draft.image_id, draft.source_name, draft.source_url,
      draft.source_verified_at, draft.locale, draft.published_at, draft.updated_at,
      draft.deadline_kind, draft.deadline_on, draft.deadline_at, draft.deadline_zone;
end
$$;

create function public.feed_approve_draft_v1(p_id uuid, p_expected_revision integer)
returns table (
  id uuid, topic text, provider_ids text[], title text, summary text, details text,
  tags text[], image_id text, source_name text, source_url text, source_verified_at timestamptz,
  locale text, published_at timestamptz, updated_at timestamptz, deadline_kind text,
  deadline_on date, deadline_at timestamptz, deadline_zone text
)
language plpgsql security definer set search_path = ''
as $$
declare
  story libremiles_feed.stories;
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  -- The update locks the matching row. A concurrent approval must recheck
  -- published_at and revision, yielding no row rather than a second publish.
  update libremiles_feed.stories s set
    published_at = statement_timestamp(),
    source_verified_at = statement_timestamp(),
    updated_at = statement_timestamp(),
    revision = s.revision + 1
  where s.id = p_id and s.published_at is null and s.revision = p_expected_revision
  returning s.* into story;
  if not found then
    raise exception 'Feed draft is unavailable or its revision has changed' using errcode = 'P0001';
  end if;
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision)
  values (story.id, libremiles_feed.request_user_id(), 'published', story.revision);
  return query
    select story.id, story.topic, story.provider_ids, story.title, story.summary, story.details,
      story.tags, story.image_id, story.source_name, story.source_url, story.source_verified_at,
      story.locale, story.published_at, story.updated_at, story.deadline_kind, story.deadline_on,
      story.deadline_at, story.deadline_zone;
end
$$;

create function public.feed_revise_draft_v1(
  p_id uuid, p_expected_revision integer, p_topic text, p_provider_ids text[], p_title text,
  p_summary text, p_source_name text, p_source_url text, p_details text default null,
  p_tags text[] default '{}', p_image_id text default null, p_deadline_kind text default null,
  p_deadline_on date default null, p_deadline_at timestamptz default null, p_deadline_zone text default null
)
returns table (
  id uuid, story_key text, revision integer, topic text, provider_ids text[], title text,
  summary text, details text, tags text[], image_id text, source_name text, source_url text,
  source_verified_at timestamptz, locale text, published_at timestamptz, updated_at timestamptz,
  deadline_kind text, deadline_on date, deadline_at timestamptz, deadline_zone text
)
language plpgsql security definer set search_path = ''
as $$
declare
  draft libremiles_feed.stories;
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  perform libremiles_feed.validate_draft_metadata(p_tags, p_deadline_on, p_deadline_at, p_deadline_zone);

  update libremiles_feed.stories s set
    topic = p_topic, provider_ids = p_provider_ids, title = btrim(p_title), summary = btrim(p_summary),
    details = nullif(btrim(p_details), ''), tags = coalesce(p_tags, '{}'), image_id = nullif(p_image_id, ''),
    source_name = btrim(p_source_name), source_url = btrim(p_source_url), deadline_kind = p_deadline_kind,
    deadline_on = p_deadline_on, deadline_at = p_deadline_at, deadline_zone = p_deadline_zone,
    updated_at = statement_timestamp(), revision = s.revision + 1
  where s.id = p_id and s.published_at is null and s.revision = p_expected_revision
  returning s.* into draft;
  if not found then
    raise exception 'Feed draft is unavailable or its revision has changed' using errcode = 'P0001';
  end if;
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision)
  values (p_id, libremiles_feed.request_user_id(), 'draft_edited', draft.revision);
  return query
    select draft.id, draft.story_key, draft.revision, draft.topic, draft.provider_ids, draft.title,
      draft.summary, draft.details, draft.tags, draft.image_id, draft.source_name, draft.source_url,
      draft.source_verified_at, draft.locale, draft.published_at, draft.updated_at,
      draft.deadline_kind, draft.deadline_on, draft.deadline_at, draft.deadline_zone;
end
$$;

-- Source inbox and worker RPCs
-- Private insertion helper for the claimed-source RPC.
create function public.feed_submit_agent_draft_v1(
  p_story_key text, p_topic text, p_provider_ids text[], p_title text, p_summary text,
  p_source_name text, p_source_url text, p_details text default null, p_tags text[] default '{}',
  p_image_id text default null, p_deadline_kind text default null,
  p_deadline_on date default null, p_deadline_at timestamptz default null, p_deadline_zone text default null
)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := libremiles_feed.request_user_id();
  new_id uuid := gen_random_uuid();
begin
  if actor is null or not exists (select 1 from libremiles_feed.draft_submitters where enabled) then
    raise exception 'Feed draft submitter access required' using errcode = '42501';
  end if;
  perform libremiles_feed.validate_draft_metadata(p_tags, p_deadline_on, p_deadline_at, p_deadline_zone);

  insert into libremiles_feed.stories (
    id, story_key, topic, provider_ids, title, summary, details, tags, image_id,
    source_name, source_url, deadline_kind, deadline_on, deadline_at, deadline_zone
  ) values (
    new_id, p_story_key, p_topic, p_provider_ids, btrim(p_title), btrim(p_summary),
    nullif(btrim(p_details), ''), coalesce(p_tags, '{}'), nullif(p_image_id, ''),
    btrim(p_source_name), btrim(p_source_url), p_deadline_kind, p_deadline_on, p_deadline_at, p_deadline_zone
  );
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision)
  values (new_id, actor, 'draft_created', 1);
  return query select new_id, 1;
end
$$;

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

-- Execute grants and RPC ownership
-- No PUBLIC or service_role default execution. Grant only the intended Data API roles.
revoke all on function
  public.feed_list_published_v1(text, integer),
  public.feed_is_editor_v1(),
  public.feed_list_drafts_v1(integer),
  public.feed_create_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,text,date,timestamptz,text),
  public.feed_approve_draft_v1(uuid, integer)
from public, anon, authenticated, service_role;

grant execute on function public.feed_list_published_v1(text, integer) to anon, authenticated;
grant execute on function
  public.feed_is_editor_v1(),
  public.feed_list_drafts_v1(integer),
  public.feed_create_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,text,date,timestamptz,text),
  public.feed_approve_draft_v1(uuid, integer)
to authenticated;

revoke all on function public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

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

-- Owner changes require temporary membership and CREATE on the API schema.
grant libremiles_feed_rpc, libremiles_feed_submit_rpc to current_user;
grant usage, create on schema public to libremiles_feed_rpc, libremiles_feed_submit_rpc;
alter function public.feed_list_published_v1(text, integer) owner to libremiles_feed_rpc;
alter function public.feed_is_editor_v1() owner to libremiles_feed_rpc;
alter function public.feed_list_drafts_v1(integer) owner to libremiles_feed_rpc;
alter function public.feed_create_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,text,date,timestamptz,text) owner to libremiles_feed_rpc;
alter function public.feed_approve_draft_v1(uuid, integer) owner to libremiles_feed_rpc;
alter function public.feed_submit_agent_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
alter function public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_rpc;
alter function public.feed_enqueue_source_v1(text) owner to libremiles_feed_rpc;
alter function public.feed_list_sources_v1(uuid) owner to libremiles_feed_rpc;
alter function public.feed_claim_source_v1() owner to libremiles_feed_submit_rpc;
alter function public.feed_fail_source_v1(uuid,uuid,text) owner to libremiles_feed_submit_rpc;
alter function public.feed_submit_source_draft_v1(uuid,uuid,text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
revoke create on schema public from libremiles_feed_rpc, libremiles_feed_submit_rpc;
revoke libremiles_feed_rpc, libremiles_feed_submit_rpc from current_user;

commit;
