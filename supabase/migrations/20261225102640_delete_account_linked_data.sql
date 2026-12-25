-- Stories (including private drafts) belong to the shared editorial queue,
-- not to an individual Wallet. Keep their content and publication state;
-- remove the Auth user link from audit events, including historic orphans.
alter table libremiles_feed.editorial_events alter column actor_id drop not null;

update libremiles_feed.editorial_events as event
set actor_id = null
where event.actor_id is not null
  and not exists (select from auth.users as actor where actor.id = event.actor_id);

alter table libremiles_feed.editorial_events
  add constraint editorial_events_actor_id_fkey foreign key (actor_id)
  references auth.users(id) on delete set null;

create index feed_editorial_events_actor_idx
  on libremiles_feed.editorial_events (actor_id) where actor_id is not null;

-- Votes are the only account-linked part of community telemetry. This uses
-- the existing scope key, does not persist the Auth ID, and leaves anonymous
-- historical reports and shared verdict history alone.
create function libremiles_private.erase_deleted_account_votes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from libremiles_private.sync_account_votes as vote
  using (values ('air-india'), ('indigo'), ('accor'), ('marriott'),
                ('singapore-airlines'), ('qatar-airways'), ('virgin-atlantic')) as partner(id)
  where vote.partner = partner.id
    and vote.scope_key = libremiles_private.sync_scope_key(old.id, partner.id);
  return old;
end;
$$;

revoke all on function libremiles_private.erase_deleted_account_votes()
  from public, anon, authenticated, service_role;

create trigger erase_deleted_account_votes
  after delete on auth.users
  for each row execute function libremiles_private.erase_deleted_account_votes();

-- PostgREST may still recognize a deleted user's unexpired JWT. Serialize
-- the only app vote writer's INSERT (including its upsert) against account
-- deletion: either the vote is inserted first and erased by the deletion,
-- or the user no longer exists and the report transaction is rolled back.
create function libremiles_private.require_vote_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reporter uuid := auth.uid();
begin
  if reporter is null
      or new.scope_key is distinct from libremiles_private.sync_scope_key(reporter, new.partner) then
    raise exception 'signed-in account required' using errcode = '42501';
  end if;

  perform 1 from auth.users where id = reporter for key share;
  if not found then
    raise exception 'signed-in account required' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function libremiles_private.require_vote_account()
  from public, anon, authenticated, service_role;

create trigger require_vote_account
  before insert on libremiles_private.sync_account_votes
  for each row when (current_user = 'libremiles_sync_rpc')
  execute function libremiles_private.require_vote_account();
