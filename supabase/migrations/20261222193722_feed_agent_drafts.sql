-- Agent submission is deliberately separate from editorial mutation.
begin;

create role libremiles_feed_submit_rpc
  noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole noreplication;

create table libremiles_feed.draft_submitters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);
revoke all on libremiles_feed.draft_submitters from public, anon, authenticated, service_role;
alter table libremiles_feed.draft_submitters enable row level security;
grant usage on schema libremiles_feed to libremiles_feed_submit_rpc;
grant execute on function libremiles_feed.request_user_id() to libremiles_feed_submit_rpc;
grant select on libremiles_feed.draft_submitters to libremiles_feed_submit_rpc, libremiles_feed_rpc;
create policy feed_rpc_reads_own_submitter on libremiles_feed.draft_submitters
for select to libremiles_feed_submit_rpc, libremiles_feed_rpc
using (user_id = (select libremiles_feed.request_user_id()));

grant libremiles_feed_rpc, libremiles_feed_submit_rpc to current_user;

-- Even an accidentally dual-listed identity must never pass the editor check.
-- Disabled submitters remain excluded; use separate Auth identities.
create or replace function public.feed_is_editor_v1()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from libremiles_feed.editors e
      where e.user_id = libremiles_feed.request_user_id() and e.enabled)
    and not exists (select 1 from libremiles_feed.draft_submitters a
      where a.user_id = libremiles_feed.request_user_id());
$$;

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

alter table libremiles_feed.editorial_events drop constraint editorial_events_action_check;
alter table libremiles_feed.editorial_events add constraint editorial_events_action_check
  check (action in ('draft_created', 'draft_edited', 'published'));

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

revoke all on function
  public.feed_submit_agent_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text),
  public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
from public, anon, authenticated, service_role;
grant execute on function
  public.feed_submit_agent_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text),
  public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
to authenticated;

grant usage, create on schema public to libremiles_feed_rpc, libremiles_feed_submit_rpc;
alter function public.feed_submit_agent_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
alter function public.feed_revise_draft_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_rpc;
revoke create on schema public from libremiles_feed_rpc, libremiles_feed_submit_rpc;
revoke libremiles_feed_rpc, libremiles_feed_submit_rpc from current_user;

commit;
