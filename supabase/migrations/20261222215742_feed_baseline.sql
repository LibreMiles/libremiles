-- Private Feed review queue, Reporter drafts, and published reader catalog.
begin;

-- This baseline is for a fresh Feed schema, not an in-place upgrade.
do $$
begin
  if to_regnamespace('libremiles_feed') is not null then
    raise exception 'Existing LibreMiles Feed schema must be migrated separately'
      using hint = 'Use a new database or back up and plan a data-preserving upgrade. Do not repair the migration history blindly.';
  end if;
end
$$;

-- Schemas and executor roles
create schema libremiles_feed;
revoke all on schema libremiles_feed from public, anon, authenticated, service_role;

create role libremiles_feed_rpc
  noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole noreplication;
comment on role libremiles_feed_rpc is 'Least-privileged owner of the fixed Feed RPCs; not granted to app users.';

create role libremiles_feed_submit_rpc
  noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole noreplication;

-- Editorial tables
create table libremiles_feed.editors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);

create table libremiles_feed.stories (
  id uuid primary key default gen_random_uuid(),
  story_key text not null unique check (story_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(story_key) <= 120),
  topic text not null check (topic in ('transfers', 'hotels', 'cards', 'guides')),
  provider_ids text[] not null constraint stories_provider_ids_check check (
    cardinality(provider_ids) between 1 and 8 and array_ndims(provider_ids) = 1
    and provider_ids <@ array['air-india','indigo','marriott','singapore-airlines','qatar-airways','virgin-atlantic','british-airways','cathay-pacific','united','flying-blue','aeroplan','etihad','turkish-airlines','vietnam-airlines','ihg','hilton','itc','wyndham','radisson','emirates','accor','hdfc','axis','amex']::text[]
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
  rejected_at timestamptz,
  constraint feed_rejected_story_is_private check (rejected_at is null or published_at is null),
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
  actor_id uuid references auth.users(id) on delete set null,
  action text not null constraint editorial_events_action_check
    check (action in ('draft_created', 'draft_edited', 'published', 'published_corrected', 'draft_rejected')),
  revision integer not null,
  occurred_at timestamptz not null default statement_timestamp(),
  before_story jsonb,
  after_story jsonb,
  rejection_reason text,
  constraint editorial_events_correction_snapshot_check check (
    (action = 'published_corrected' and before_story is not null and after_story is not null)
    or (action <> 'published_corrected' and before_story is null and after_story is null)
  ),
  constraint editorial_events_rejection_reason_check check (
    (action = 'draft_rejected' and rejection_reason is not null and length(btrim(rejection_reason)) between 1 and 300
      and rejection_reason !~ '[[:cntrl:]]')
    or (action <> 'draft_rejected' and rejection_reason is null)
  ),
  unique(story_id, revision)
);

create index feed_editorial_events_actor_idx
  on libremiles_feed.editorial_events (actor_id) where actor_id is not null;

create table libremiles_feed.reporters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);

revoke all on all tables in schema libremiles_feed from public, anon, authenticated, service_role;
revoke all on all sequences in schema libremiles_feed from public, anon, authenticated, service_role;

alter table libremiles_feed.editors enable row level security;
alter table libremiles_feed.stories enable row level security;
alter table libremiles_feed.editorial_events enable row level security;
alter table libremiles_feed.reporters enable row level security;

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
grant update (published_at, source_verified_at, updated_at, revision, rejected_at) on libremiles_feed.stories to libremiles_feed_rpc;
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
grant select on libremiles_feed.reporters to libremiles_feed_submit_rpc, libremiles_feed_rpc;
create policy feed_rpc_reads_own_reporter on libremiles_feed.reporters
for select to libremiles_feed_submit_rpc, libremiles_feed_rpc
using (user_id = (select libremiles_feed.request_user_id()));

grant insert (id, story_key, topic, provider_ids, title, summary, details, tags, image_id,
  source_name, source_url, deadline_kind, deadline_on, deadline_at, deadline_zone)
on libremiles_feed.stories to libremiles_feed_submit_rpc;
grant insert (story_id, actor_id, action, revision)
on libremiles_feed.editorial_events to libremiles_feed_submit_rpc;
grant usage on sequence libremiles_feed.editorial_events_id_seq to libremiles_feed_submit_rpc;

create function public.feed_is_editor_v1()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from libremiles_feed.editors e
      where e.user_id = libremiles_feed.request_user_id() and e.enabled)
    and not exists (select 1 from libremiles_feed.reporters r
      where r.user_id = libremiles_feed.request_user_id());
$$;

create function libremiles_feed.is_reporter()
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from libremiles_feed.reporters r
    where r.user_id = libremiles_feed.request_user_id() and r.enabled
  );
$$;
revoke all on function libremiles_feed.is_reporter() from public, anon, authenticated, service_role;
grant execute on function libremiles_feed.is_reporter() to libremiles_feed_submit_rpc;

create policy feed_submitter_inserts_private_draft on libremiles_feed.stories
for insert to libremiles_feed_submit_rpc
with check (
  published_at is null and source_verified_at is null and revision = 1
  and (select libremiles_feed.is_reporter())
);
create policy feed_submitter_records_creation on libremiles_feed.editorial_events
for insert to libremiles_feed_submit_rpc
with check (
  actor_id = (select libremiles_feed.request_user_id()) and action = 'draft_created' and revision = 1
  and (select libremiles_feed.is_reporter())
);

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

create policy feed_editor_corrects_published on libremiles_feed.stories
for update to libremiles_feed_rpc
using (published_at <= statement_timestamp() and (select public.feed_is_editor_v1()))
with check (
  published_at <= statement_timestamp() and source_verified_at = statement_timestamp()
  and updated_at = statement_timestamp() and revision > 2 and (select public.feed_is_editor_v1())
);

create policy feed_editor_rejects_draft on libremiles_feed.stories for update to libremiles_feed_rpc
using (published_at is null and rejected_at is null and (select public.feed_is_editor_v1()))
with check (
  published_at is null and source_verified_at is null and rejected_at = statement_timestamp()
  and updated_at = rejected_at and revision > 1 and (select public.feed_is_editor_v1())
);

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
    from libremiles_feed.stories s where s.published_at is null and s.rejected_at is null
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
  where s.id = p_id and s.published_at is null and s.rejected_at is null and s.revision = p_expected_revision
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
  where s.id = p_id and s.published_at is null and s.rejected_at is null and s.revision = p_expected_revision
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

create function public.feed_list_editor_published_v1(p_limit integer default 25, p_offset integer default 0)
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
    from libremiles_feed.stories s where s.published_at <= statement_timestamp()
    order by s.published_at desc, s.id desc
    limit least(100, greatest(1, coalesce(p_limit, 25)))
    offset greatest(0, coalesce(p_offset, 0));
end
$$;

create function public.feed_correct_published_v1(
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
  previous libremiles_feed.stories;
  corrected libremiles_feed.stories;
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  perform libremiles_feed.validate_draft_metadata(p_tags, p_deadline_on, p_deadline_at, p_deadline_zone);

  -- Lock the exact live revision; a concurrent change invalidates this preview.
  select s.* into previous from libremiles_feed.stories s
    where s.id = p_id and s.published_at <= statement_timestamp() and s.revision = p_expected_revision
    for update;
  if not found then
    raise exception 'Published story is unavailable or its revision has changed' using errcode = 'P0001';
  end if;

  update libremiles_feed.stories s set
    topic = p_topic, provider_ids = p_provider_ids, title = btrim(p_title), summary = btrim(p_summary),
    details = nullif(btrim(p_details), ''), tags = coalesce(p_tags, '{}'), image_id = nullif(p_image_id, ''),
    source_name = btrim(p_source_name), source_url = btrim(p_source_url), deadline_kind = p_deadline_kind,
    deadline_on = p_deadline_on, deadline_at = p_deadline_at, deadline_zone = p_deadline_zone,
    updated_at = statement_timestamp(), source_verified_at = statement_timestamp(), revision = s.revision + 1
  where s.id = previous.id and s.revision = previous.revision
  returning s.* into corrected;
  if not found then
    raise exception 'Published story could not be corrected' using errcode = 'P0001';
  end if;
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision, before_story, after_story)
  values (p_id, libremiles_feed.request_user_id(), 'published_corrected', corrected.revision,
    to_jsonb(previous), to_jsonb(corrected));
  return query
    select corrected.id, corrected.story_key, corrected.revision, corrected.topic, corrected.provider_ids, corrected.title,
      corrected.summary, corrected.details, corrected.tags, corrected.image_id, corrected.source_name, corrected.source_url,
      corrected.source_verified_at, corrected.locale, corrected.published_at, corrected.updated_at,
      corrected.deadline_kind, corrected.deadline_on, corrected.deadline_at, corrected.deadline_zone;
end
$$;

create function public.feed_reject_draft_v1(p_id uuid, p_expected_revision integer, p_reason text)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
declare
  rejected libremiles_feed.stories;
  reason text := btrim(p_reason);
begin
  if not public.feed_is_editor_v1() then
    raise exception 'Feed editor access required' using errcode = '42501';
  end if;
  if reason is null or length(reason) not between 1 and 300 or reason ~ '[[:cntrl:]]' then
    raise exception 'Enter a single-line reason of 1–300 characters' using errcode = '22023';
  end if;
  update libremiles_feed.stories s set
    rejected_at = statement_timestamp(),
    updated_at = statement_timestamp(),
    revision = s.revision + 1
  where s.id = p_id and s.published_at is null and s.rejected_at is null and s.revision = p_expected_revision
  returning s.* into rejected;
  if not found then
    raise exception 'Feed draft is unavailable or its revision has changed' using errcode = 'P0001';
  end if;
  insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision, rejection_reason)
  values (rejected.id, libremiles_feed.request_user_id(), 'draft_rejected', rejected.revision, reason);
  return query select rejected.id, rejected.revision;
end
$$;

-- Reporter submits straight to the private review queue.
create function public.feed_submit_reporter_draft_v1(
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
  if actor is null or not libremiles_feed.is_reporter() then
    raise exception 'Feed Reporter access required' using errcode = '42501';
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

revoke all on function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

revoke all on function public.feed_list_editor_published_v1(integer, integer),
  public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_list_editor_published_v1(integer, integer),
  public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

revoke all on function public.feed_reject_draft_v1(uuid, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_reject_draft_v1(uuid, integer, text) to authenticated;

-- Owner changes require temporary membership and CREATE on the API schema.
grant libremiles_feed_rpc, libremiles_feed_submit_rpc to current_user;
grant usage, create on schema public to libremiles_feed_rpc, libremiles_feed_submit_rpc;
alter function public.feed_list_published_v1(text, integer) owner to libremiles_feed_rpc;
alter function public.feed_is_editor_v1() owner to libremiles_feed_rpc;
alter function public.feed_list_drafts_v1(integer) owner to libremiles_feed_rpc;
alter function public.feed_create_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,text,date,timestamptz,text) owner to libremiles_feed_rpc;
alter function public.feed_approve_draft_v1(uuid, integer) owner to libremiles_feed_rpc;
alter function public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_rpc;
alter function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
alter function public.feed_list_editor_published_v1(integer, integer) owner to libremiles_feed_rpc;
alter function public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_rpc;
alter function public.feed_reject_draft_v1(uuid, integer, text) owner to libremiles_feed_rpc;
revoke create on schema public from libremiles_feed_rpc, libremiles_feed_submit_rpc;
revoke libremiles_feed_rpc, libremiles_feed_submit_rpc from current_user;

commit;
