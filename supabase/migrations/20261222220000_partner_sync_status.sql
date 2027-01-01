-- Community partner sync status. The 90-day event table is anonymous.
-- One private pseudonymous vote per account and partner lasts 24 hours and is
-- the only input to the public aggregate. No raw Auth UUID is stored.
begin;

-- Local CLI images preload pg_cron, so CREATE EXTENSION is the supported
-- local bootstrap. Hosted projects must enable Cron first; their migration
-- role cannot install it.
do $cron_prepare$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    begin
      create extension pg_cron with schema pg_catalog;
    exception
      when insufficient_privilege or undefined_file or feature_not_supported then
        raise exception 'Enable Supabase Cron (pg_cron) before running this migration';
    end;
  end if;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise exception 'Enable Supabase Cron (pg_cron) before running this migration';
  end if;
end
$cron_prepare$;

do $sync_role$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'libremiles_sync_rpc') then
    create role libremiles_sync_rpc
      noinherit nologin nobypassrls nosuperuser nocreatedb nocreaterole
      noreplication connection limit 0;
  end if;
end
$sync_role$;

comment on role libremiles_sync_rpc is
  'NOLOGIN NOBYPASSRLS owner of partner sync-status RPCs. Not granted to client roles.';

grant usage on schema libremiles_private to libremiles_sync_rpc;

create function libremiles_private.sync_scope_key(reporter uuid, partner text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(reporter::text || ':' || partner, 'UTF8')),
    'hex'
  );
$$;

revoke all on function libremiles_private.sync_scope_key(uuid, text)
  from public, anon, authenticated, service_role;

create table libremiles_private.sync_events (
  id bigint generated always as identity primary key,
  partner text not null,
  outcome text not null,
  error_code text,
  sync_step text,
  app_version text not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint sync_events_partner_chk check (partner in (
    'air-india', 'indigo', 'accor', 'marriott',
    'singapore-airlines', 'qatar-airways', 'virgin-atlantic'
  )),
  constraint sync_events_outcome_chk check (outcome in ('success', 'failure')),
  constraint sync_events_error_code_chk check (
    error_code is null or error_code in (
      'timeout', 'not_signed_in', 'account_mismatch', 'session_changed',
      'network_error', 'sync_failed'
    )
  ),
  constraint sync_events_sync_step_chk check (
    sync_step is null or sync_step in ('sync', 'save')
  ),
  constraint sync_events_app_version_chk check (
    app_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
  ),
  constraint sync_events_outcome_error_chk check (
    (outcome = 'success' and error_code is null)
    or (outcome = 'failure' and error_code is not null)
  ),
  constraint sync_events_partner_len_chk check (pg_catalog.octet_length(partner) <= 32),
  constraint sync_events_outcome_len_chk check (pg_catalog.octet_length(outcome) <= 16),
  constraint sync_events_error_code_len_chk check (
    error_code is null or pg_catalog.octet_length(error_code) <= 32
  ),
  constraint sync_events_sync_step_len_chk check (
    sync_step is null or pg_catalog.octet_length(sync_step) <= 16
  ),
  constraint sync_events_app_version_len_chk check (pg_catalog.octet_length(app_version) <= 16)
);

create index sync_events_partner_created_idx
  on libremiles_private.sync_events (partner, created_at desc);
create index sync_events_created_idx
  on libremiles_private.sync_events (created_at);

comment on table libremiles_private.sync_events is
  'Anonymous partner sync reports. No Auth account ID or vote key. Retain 90 days.';

alter table libremiles_private.sync_events enable row level security;
revoke all on table libremiles_private.sync_events from public, anon, authenticated, service_role;
grant select, insert, delete on table libremiles_private.sync_events to libremiles_sync_rpc;

create policy sync_events_rpc_all on libremiles_private.sync_events
  for all to libremiles_sync_rpc using (true) with check (true);

-- One pseudonymous vote per hashed account+partner. The hash is linkable to a
-- known Auth UUID while the row exists. Expire after 24 hours.
create table libremiles_private.sync_account_votes (
  scope_key text not null,
  partner text not null,
  outcome text not null,
  error_code text,
  sync_step text,
  app_version text not null,
  last_identical_at timestamptz not null,
  voted_at timestamptz not null,
  expires_at timestamptz not null,
  hour_started_at timestamptz not null,
  hour_count integer not null,
  primary key (scope_key, partner),
  constraint sync_account_votes_scope_chk check (scope_key ~ '^[0-9a-f]{64}$'),
  constraint sync_account_votes_hour_count_chk check (hour_count >= 0),
  constraint sync_account_votes_partner_chk check (partner in (
    'air-india', 'indigo', 'accor', 'marriott',
    'singapore-airlines', 'qatar-airways', 'virgin-atlantic'
  )),
  constraint sync_account_votes_outcome_chk check (outcome in ('success', 'failure'))
);

create index sync_account_votes_partner_voted_idx
  on libremiles_private.sync_account_votes (partner, voted_at desc);
create index sync_account_votes_expires_idx
  on libremiles_private.sync_account_votes (expires_at);

comment on table libremiles_private.sync_account_votes is
  'Private 24-hour pseudonymous votes. scope_key is SHA-256 of the Auth account ID and partner. Anyone who knows that UUID can recompute the key and read the current vote. No raw UUID is stored.';

alter table libremiles_private.sync_account_votes enable row level security;
revoke all on table libremiles_private.sync_account_votes from public, anon, authenticated, service_role;
grant select, insert, update, delete on table libremiles_private.sync_account_votes to libremiles_sync_rpc;

create policy sync_account_votes_rpc_all on libremiles_private.sync_account_votes
  for all to libremiles_sync_rpc using (true) with check (true);

create function public.sync_event_ingest_v1(
  p_partner text,
  p_outcome text,
  p_error_code text default null,
  p_sync_step text default null,
  p_app_version text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  claims jsonb := nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb;
  reporter uuid := nullif(claims ->> 'sub', '')::uuid;
  scope text;
  previous_row libremiles_private.sync_account_votes%rowtype;
  received_at timestamptz;
  next_hour_count integer;
  next_hour_started timestamptz;
begin
  if reporter is null or (claims ->> 'is_anonymous') = 'true' then
    raise exception 'signed-in account required' using errcode = '42501';
  end if;

  if p_partner is null or p_outcome is null or p_app_version is null
     or pg_catalog.octet_length(p_partner) > 32
     or pg_catalog.octet_length(p_outcome) > 16
     or pg_catalog.octet_length(p_app_version) > 16
     or (p_error_code is not null and pg_catalog.octet_length(p_error_code) > 32)
     or (p_sync_step is not null and pg_catalog.octet_length(p_sync_step) > 16) then
    raise exception 'sync event payload too large' using errcode = '22001';
  end if;

  scope := libremiles_private.sync_scope_key(reporter, p_partner);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('partner-sync:' || scope, 0)
  );
  received_at := pg_catalog.clock_timestamp();

  delete from libremiles_private.sync_account_votes
  where expires_at <= received_at;

  select * into previous_row
  from libremiles_private.sync_account_votes
  where scope_key = scope and partner = p_partner;

  if previous_row.scope_key is not null
     and previous_row.last_identical_at > received_at - interval '1 minute'
     and previous_row.outcome = p_outcome
     and previous_row.error_code is not distinct from p_error_code
     and previous_row.sync_step is not distinct from p_sync_step
     and previous_row.app_version = p_app_version then
    return;
  end if;

  if previous_row.scope_key is null
     or previous_row.hour_started_at <= received_at - interval '1 hour' then
    next_hour_started := received_at;
    next_hour_count := 1;
  else
    next_hour_started := previous_row.hour_started_at;
    next_hour_count := previous_row.hour_count + 1;
  end if;

  if next_hour_count > 20 then
    raise exception 'sync event rate limit' using errcode = '54000';
  end if;

  -- Scope locks are per account and partner, so the shared 600/min cap needs
  -- its own transaction lock around the count and the following writes.
  perform pg_catalog.pg_advisory_xact_lock(87221, 600);
  received_at := pg_catalog.clock_timestamp();

  if (select pg_catalog.count(*) from libremiles_private.sync_events
      where created_at > received_at - interval '1 minute') >= 600 then
    raise exception 'sync event rate limit' using errcode = '54000';
  end if;

  insert into libremiles_private.sync_events (
    partner, outcome, error_code, sync_step, app_version, created_at
  ) values (p_partner, p_outcome, p_error_code, p_sync_step, p_app_version, received_at);

  insert into libremiles_private.sync_account_votes (
    scope_key, partner, outcome, error_code, sync_step, app_version,
    last_identical_at, voted_at, expires_at, hour_started_at, hour_count
  ) values (
    scope, p_partner, p_outcome, p_error_code, p_sync_step, p_app_version,
    received_at, received_at, received_at + interval '24 hours',
    next_hour_started, next_hour_count
  )
  on conflict (scope_key, partner) do update
    set outcome = excluded.outcome,
        error_code = excluded.error_code,
        sync_step = excluded.sync_step,
        app_version = excluded.app_version,
        last_identical_at = excluded.last_identical_at,
        voted_at = excluded.voted_at,
        expires_at = excluded.expires_at,
        hour_started_at = excluded.hour_started_at,
        hour_count = excluded.hour_count;
end;
$$;

revoke all on function public.sync_event_ingest_v1(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sync_event_ingest_v1(text, text, text, text, text)
  to authenticated;
grant execute on function libremiles_private.sync_scope_key(uuid, text) to libremiles_sync_rpc;

-- One vote per account per partner in the 24-hour window.
create function public.sync_status_v1()
returns table (
  partner text,
  status text,
  events_1h bigint,
  successes_1h bigint,
  events_24h bigint,
  successes_24h bigint,
  success_rate_1h numeric,
  success_rate_24h numeric,
  last_success_at timestamptz,
  last_event_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with partners(partner) as (
    values ('air-india'), ('indigo'), ('accor'), ('marriott'),
           ('singapore-airlines'), ('qatar-airways'), ('virgin-atlantic')
  ), agg as (
    select
      p.partner,
      pg_catalog.count(v.scope_key) filter (
        where v.voted_at > pg_catalog.now() - interval '1 hour') as events_1h,
      pg_catalog.count(v.scope_key) filter (
        where v.voted_at > pg_catalog.now() - interval '1 hour'
          and v.outcome = 'success') as successes_1h,
      pg_catalog.count(v.scope_key) as events_24h,
      pg_catalog.count(v.scope_key) filter (where v.outcome = 'success') as successes_24h,
      pg_catalog.max(v.voted_at) as last_event_at
    from partners p
    left join libremiles_private.sync_account_votes v
      on v.partner = p.partner
     and v.expires_at > pg_catalog.now()
     and v.voted_at > pg_catalog.now() - interval '24 hours'
    group by p.partner
  )
  select
    partner,
    case
      when events_24h < 5 then 'unknown'
      when successes_24h::numeric / events_24h < 0.50 then 'down'
      when events_1h >= 5
           and successes_1h::numeric / events_1h < 0.50
           and successes_24h::numeric / events_24h >= 0.50 then 'degraded'
      when successes_24h::numeric / events_24h < 0.90
           and (events_24h - successes_24h) >= 2 then 'degraded'
      else 'operational'
    end,
    case when events_1h >= 5 then events_1h else 0 end,
    case when events_1h >= 5 then successes_1h else 0 end,
    case when events_24h >= 5 then events_24h else 0 end,
    case when events_24h >= 5 then successes_24h else 0 end,
    case when events_1h >= 5 then
      pg_catalog.round(successes_1h::numeric / events_1h, 4)
    end,
    case when events_24h >= 5 then
      pg_catalog.round(successes_24h::numeric / events_24h, 4)
    end,
    case when events_24h >= 5 then (
      select pg_catalog.date_trunc('hour', e.created_at, 'UTC')
      from libremiles_private.sync_events e
      where e.partner = agg.partner and e.outcome = 'success'
        and e.created_at > pg_catalog.now() - interval '90 days'
      order by e.created_at desc
      limit 1
    ) end,
    case when events_24h >= 5 then pg_catalog.date_trunc('hour', last_event_at, 'UTC') end
  from agg
  order by partner;
$$;

revoke all on function public.sync_status_v1() from public, anon, authenticated, service_role;
grant execute on function public.sync_status_v1() to anon, authenticated, service_role;

create function public.sync_events_prune_v1()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted bigint;
  votes_deleted bigint;
begin
  delete from libremiles_private.sync_events
  where created_at < pg_catalog.now() - interval '90 days';
  get diagnostics deleted = row_count;
  delete from libremiles_private.sync_account_votes
  where expires_at <= pg_catalog.now();
  get diagnostics votes_deleted = row_count;
  return deleted + votes_deleted;
end;
$$;

revoke all on function public.sync_events_prune_v1() from public, anon, authenticated, service_role;

grant libremiles_sync_rpc to current_user;
grant usage, create on schema public to libremiles_sync_rpc;
alter function public.sync_event_ingest_v1(text, text, text, text, text)
  owner to libremiles_sync_rpc;
alter function public.sync_status_v1() owner to libremiles_sync_rpc;
alter function public.sync_events_prune_v1() owner to libremiles_sync_rpc;
grant execute on function public.sync_events_prune_v1() to current_user;
revoke create on schema public from libremiles_sync_rpc;
revoke libremiles_sync_rpc from current_user;

select cron.schedule(
  'libremiles-sync-events-prune',
  '17 * * * *',
  'select public.sync_events_prune_v1();'
);

-- Operational monitor: private evidence, hysteresis, and service-role reads.
create table libremiles_private.partner_sync_monitor (
  partner text primary key,
  status text not null check (status in ('unknown', 'operational', 'degraded', 'down')),
  raw_status text not null check (raw_status in ('unknown', 'operational', 'degraded', 'down')),
  pending_status text check (
    pending_status is null or pending_status in ('unknown', 'operational', 'degraded', 'down')
  ),
  pending_count integer not null default 0,
  last_known_at timestamptz,
  last_success_at timestamptz,
  success_rate_24h numeric,
  checked_at timestamptz not null,
  paging_candidate text check (paging_candidate in ('down', 'degraded', 'operational')),
  paging_since timestamptz,
  constraint partner_sync_monitor_pending_count_chk check (pending_count >= 0)
);

alter table libremiles_private.partner_sync_monitor enable row level security;
revoke all on libremiles_private.partner_sync_monitor from public, anon, authenticated, service_role;

-- Apply hysteresis before publishing a new known status. Carry a previous
-- known result through a sparse window for at most 15 minutes, then Unknown.
create function libremiles_private.refresh_partner_sync_monitor()
returns void
language plpgsql
set search_path = ''
as $$
declare
  agg record;
  current_row libremiles_private.partner_sync_monitor%rowtype;
  published text;
  next_pending text;
  next_pending_count integer;
  next_last_known timestamptz;
  next_last_success timestamptz;
  next_rate numeric;
  observed_at timestamptz;
  paging_candidate text;
  paging_since timestamptz;
begin
  -- A manual refresh can overlap cron; never count two reads of the same instant.
  perform pg_catalog.pg_advisory_xact_lock(87221, 601);
  observed_at := pg_catalog.clock_timestamp();
  for agg in select * from public.sync_status_v1()
  loop
    select * into current_row
    from libremiles_private.partner_sync_monitor
    where partner = agg.partner;

    published := coalesce(current_row.status, 'unknown');
    next_pending := current_row.pending_status;
    next_pending_count := coalesce(current_row.pending_count, 0);
    next_last_known := current_row.last_known_at;
    next_last_success := current_row.last_success_at;
    next_rate := current_row.success_rate_24h;

    if agg.status = 'unknown' then
      if current_row.partner is not null
         and current_row.status <> 'unknown'
         and current_row.last_known_at is not null
         and current_row.last_known_at >= observed_at - interval '15 minutes' then
        published := current_row.status;
      else
        published := 'unknown';
        next_last_success := null;
        next_rate := null;
      end if;
      next_pending := null;
      next_pending_count := 0;
    else
      next_last_known := observed_at;
      next_last_success := agg.last_success_at;
      next_rate := agg.success_rate_24h;
      if current_row.partner is null or current_row.status = 'unknown' then
        published := agg.status;
        next_pending := null;
        next_pending_count := 0;
      elsif agg.status = current_row.status then
        published := current_row.status;
        next_pending := null;
        next_pending_count := 0;
      else
        if current_row.pending_status is not distinct from agg.status then
          next_pending_count := current_row.pending_count + 1;
        else
          next_pending_count := 1;
        end if;
        next_pending := agg.status;
        if next_pending_count >= 2 then
          published := agg.status;
          next_pending := null;
          next_pending_count := 0;
        else
          published := current_row.status;
        end if;
      end if;
    end if;

    -- Community status is descriptive; operator actions need a higher quorum
    -- in the window that actually supports the verdict. A pending transition
    -- can start the evidence window, but cannot authorize an incident action.
    paging_candidate := case
      when agg.events_24h >= 10 and (
        agg.status in ('down', 'operational')
        or (agg.status = 'degraded' and (
          (agg.successes_24h < 0.90 * agg.events_24h and agg.events_24h - agg.successes_24h >= 6)
          or (agg.events_1h >= 10 and agg.successes_1h < 0.50 * agg.events_1h
            and agg.events_1h - agg.successes_1h >= 6)
        ))
      ) then agg.status
    end;
    paging_since := case
      when paging_candidate is null then null
      when paging_candidate = current_row.paging_candidate
        and current_row.checked_at between observed_at - interval '15 minutes' and observed_at
        then coalesce(current_row.paging_since, observed_at)
      else observed_at
    end;

    insert into libremiles_private.partner_sync_monitor as monitor (
      partner, status, raw_status, pending_status, pending_count,
      last_known_at, last_success_at, success_rate_24h, checked_at, paging_candidate, paging_since
    ) values (
      agg.partner, published, agg.status, next_pending, next_pending_count,
      next_last_known, next_last_success, next_rate, observed_at, paging_candidate, paging_since
    )
    on conflict (partner) do update
      set status = excluded.status,
          raw_status = excluded.raw_status,
          pending_status = excluded.pending_status,
          pending_count = excluded.pending_count,
          last_known_at = excluded.last_known_at,
          last_success_at = excluded.last_success_at,
          success_rate_24h = excluded.success_rate_24h,
          checked_at = excluded.checked_at,
          paging_candidate = excluded.paging_candidate,
          paging_since = excluded.paging_since;
  end loop;
end;
$$;

revoke all on function libremiles_private.refresh_partner_sync_monitor() from public, anon, authenticated, service_role;

create function public.partner_sync_monitor_v1(p_partner text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when checked_at >= pg_catalog.now() - interval '15 minutes' then
      pg_catalog.jsonb_build_object(
        'partner', partner,
        'status', status,
        'raw_status', raw_status,
        'paging_ready', coalesce(paging_candidate = status and raw_status = status
          and checked_at >= paging_since + interval '4 minutes', false),
        'last_success_at', pg_catalog.date_trunc('hour', last_success_at, 'UTC'),
        'success_rate_24h', success_rate_24h
      )
  end
  from libremiles_private.partner_sync_monitor
  where partner = p_partner;
$$;

revoke all on function public.partner_sync_monitor_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.partner_sync_monitor_v1(text) to service_role;

-- An insufficient sample is not a broken pipeline. Missing or stale rows are.
create function public.partner_sync_monitor_health_v1()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with expected(partner) as (
    values ('air-india'), ('indigo'), ('accor'), ('marriott'),
           ('singapore-airlines'), ('qatar-airways'), ('virgin-atlantic')
  )
  select not exists (
    select from expected
    left join libremiles_private.partner_sync_monitor monitor using (partner)
    where monitor.checked_at is null
       or monitor.checked_at < pg_catalog.now() - interval '15 minutes'
  );
$$;

revoke all on function public.partner_sync_monitor_health_v1() from public, anon, authenticated, service_role;
grant execute on function public.partner_sync_monitor_health_v1() to service_role;

select libremiles_private.refresh_partner_sync_monitor();
select cron.schedule(
  'libremiles-partner-sync-monitor',
  '*/5 * * * *',
  'select libremiles_private.refresh_partner_sync_monitor();'
);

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

commit;
