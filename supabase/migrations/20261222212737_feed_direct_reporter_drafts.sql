begin;

-- Reporters submit verified briefs directly. Existing inbox records, stories
-- and audit entries are retained, with the legacy inbox closed to app users.
create function public.feed_submit_reporter_draft_v1(
  p_story_key text, p_topic text, p_provider_ids text[], p_title text, p_summary text,
  p_source_name text, p_source_url text, p_details text default null, p_tags text[] default '{}',
  p_image_id text default null, p_deadline_kind text default null,
  p_deadline_on date default null, p_deadline_at timestamptz default null, p_deadline_zone text default null
)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from libremiles_feed.reporters r
    where r.user_id = libremiles_feed.request_user_id() and r.enabled
  ) then
    raise exception 'Feed Reporter access required' using errcode = '42501';
  end if;
  return query select d.id, d.revision from libremiles_feed.insert_reported_draft(
    p_story_key, p_topic, p_provider_ids, p_title, p_summary, p_source_name, p_source_url,
    p_details, p_tags, p_image_id, p_deadline_kind, p_deadline_on, p_deadline_at, p_deadline_zone
  ) d;
end
$$;

revoke all on function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  to authenticated;

grant libremiles_feed_rpc, libremiles_feed_submit_rpc to current_user;
grant create on schema public to libremiles_feed_submit_rpc;
alter function public.feed_submit_reporter_draft_v1(text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text)
  owner to libremiles_feed_submit_rpc;
revoke create on schema public from libremiles_feed_submit_rpc;

drop function public.feed_enqueue_source_v1(text), public.feed_list_sources_v1(uuid),
  public.feed_claim_source_v1(), public.feed_fail_source_v1(uuid,uuid,text),
  public.feed_submit_source_draft_v1(uuid,uuid,text,text,text[],text,text,text,text,text,text[],text,text,date,timestamptz,text);
drop function libremiles_feed.source_claim_for_update(uuid,uuid);
revoke select, insert (discovery_url, submitted_by) on libremiles_feed.source_inbox from libremiles_feed_rpc;
revoke select, update (status, attempts, claimed_by, claim_token, lease_expires_at, updated_at, draft_id, reason)
  on libremiles_feed.source_inbox from libremiles_feed_submit_rpc;

revoke libremiles_feed_rpc, libremiles_feed_submit_rpc from current_user;

commit;
