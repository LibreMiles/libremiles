-- Editors can publish corrections without unpublishing or reordering a story.
begin;

alter table libremiles_feed.editorial_events
  add column before_story jsonb,
  add column after_story jsonb,
  drop constraint editorial_events_action_check,
  add constraint editorial_events_action_check
    check (action in ('draft_created', 'draft_edited', 'published', 'published_corrected')),
  add constraint editorial_events_correction_snapshot_check check (
    (action = 'published_corrected' and before_story is not null and after_story is not null)
    or (action <> 'published_corrected' and before_story is null and after_story is null)
  );

create policy feed_editor_corrects_published on libremiles_feed.stories
for update to libremiles_feed_rpc
using (published_at <= statement_timestamp() and (select public.feed_is_editor_v1()))
with check (
  published_at <= statement_timestamp() and source_verified_at = statement_timestamp()
  and updated_at = statement_timestamp() and revision > 2 and (select public.feed_is_editor_v1())
);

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

revoke all on function public.feed_list_editor_published_v1(integer, integer),
  public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_list_editor_published_v1(integer, integer),
  public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

grant libremiles_feed_rpc to current_user;
grant create on schema public to libremiles_feed_rpc;
alter function public.feed_list_editor_published_v1(integer, integer) owner to libremiles_feed_rpc;
alter function public.feed_correct_published_v1(uuid,integer,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_rpc;
revoke create on schema public from libremiles_feed_rpc;
revoke libremiles_feed_rpc from current_user;

commit;
