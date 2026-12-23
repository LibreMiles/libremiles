-- Community partner sync status. A private Auth account ID deduplicates
-- signed-in reports. The public RPC exposes aggregate results only.
begin;

-- Supabase enables pg_cron through the Cron integration. The regular
-- migration role cannot install it on instances that require a superuser.
do $cron_check$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise exception 'Enable Supabase Cron (pg_cron) before running this migration';
  end if;
end
$cron_check$;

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

create table libremiles_private.sync_events (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references auth.users(id) on delete cascade,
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
  )
);

create index sync_events_partner_created_idx
  on libremiles_private.sync_events (partner, created_at desc);
create index sync_events_reporter_latest_idx
  on libremiles_private.sync_events (reporter_id, partner, created_at desc, id desc);
create index sync_events_created_idx
  on libremiles_private.sync_events (created_at);

comment on table libremiles_private.sync_events is
  'Private partner sync reports. Auth account ID is used for deduplication only. Retain 90 days.';

alter table libremiles_private.sync_events enable row level security;
revoke all on table libremiles_private.sync_events from public, anon, authenticated, service_role;
grant select, insert, delete on table libremiles_private.sync_events to libremiles_sync_rpc;

create policy sync_events_rpc_all on libremiles_private.sync_events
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
  previous_event libremiles_private.sync_events%rowtype;
  received_at timestamptz;
begin
  -- PostgREST supplies the verified claims. Anonymous Auth users also have
  -- the authenticated role, so reject them explicitly.
  if reporter is null or (claims ->> 'is_anonymous') = 'true' then
    raise exception 'signed-in account required' using errcode = '42501';
  end if;

  -- Serialize reports from this account for this partner so concurrent
  -- retries cannot bypass the duplicate check.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('partner-sync:' || reporter::text || ':' || p_partner, 0)
  );
  received_at := pg_catalog.clock_timestamp();
  select * into previous_event
  from libremiles_private.sync_events
  where reporter_id = reporter and partner = p_partner
  order by created_at desc, id desc
  limit 1;
  if previous_event.created_at > received_at - interval '1 minute'
     and previous_event.outcome = p_outcome
     and previous_event.error_code is not distinct from p_error_code
     and previous_event.sync_step is not distinct from p_sync_step
     and previous_event.app_version = p_app_version then
    return;
  end if;

  -- Keep the global write guard in addition to per-account deduplication.
  if (select pg_catalog.count(*) from libremiles_private.sync_events
      where created_at > received_at - interval '1 minute') >= 600 then
    raise exception 'sync event rate limit' using errcode = '54000';
  end if;

  insert into libremiles_private.sync_events (
    reporter_id, partner, outcome, error_code, sync_step, app_version, created_at
  ) values (reporter, p_partner, p_outcome, p_error_code, p_sync_step, p_app_version, received_at);
end;
$$;

revoke all on function public.sync_event_ingest_v1(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sync_event_ingest_v1(text, text, text, text, text)
  to authenticated;

-- Use each account's latest report as its single vote per partner.
-- Withhold sparse aggregates until five accounts have reported in 24h.
create function public.sync_status_v1()
returns table (
  partner text,
  status text,
  events_1h bigint,
  successes_1h bigint,
  events_24h bigint,
  successes_24h bigint,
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
  ),
  latest as (
    select distinct on (e.partner, e.reporter_id)
      e.partner, e.reporter_id, e.outcome, e.created_at
    from libremiles_private.sync_events e
    where e.created_at > pg_catalog.now() - interval '24 hours'
    order by e.partner, e.reporter_id, e.created_at desc, e.id desc
  ), agg as (
    select
      p.partner,
      pg_catalog.count(e.reporter_id) filter (
        where e.created_at > pg_catalog.now() - interval '1 hour') as events_1h,
      pg_catalog.count(e.reporter_id) filter (
        where e.created_at > pg_catalog.now() - interval '1 hour'
          and e.outcome = 'success') as successes_1h,
      pg_catalog.count(e.reporter_id) filter (
        where e.created_at > pg_catalog.now() - interval '24 hours') as events_24h,
      pg_catalog.count(e.reporter_id) filter (
        where e.created_at > pg_catalog.now() - interval '24 hours'
          and e.outcome = 'success') as successes_24h,
      pg_catalog.max(e.created_at) as last_event_at
    from partners p
    left join latest e on e.partner = p.partner
    group by p.partner
  )
  select
    partner,
    case
      when events_24h < 5 then 'unknown'
      when successes_24h::numeric / events_24h >= 0.90 then 'operational'
      when successes_24h::numeric / events_24h >= 0.50 then 'degraded'
      else 'down'
    end,
    case when events_24h >= 5 then events_1h else 0 end,
    case when events_24h >= 5 then successes_1h else 0 end,
    case when events_24h >= 5 then events_24h else 0 end,
    case when events_24h >= 5 then successes_24h else 0 end,
    case when events_24h >= 5 then
      pg_catalog.round(successes_24h::numeric / events_24h, 4)
    end,
    case when events_24h >= 5 then (
      select e.created_at
      from libremiles_private.sync_events e
      where e.partner = agg.partner and e.outcome = 'success'
        and e.created_at > pg_catalog.now() - interval '90 days'
      order by e.created_at desc
      limit 1
    ) end,
    case when events_24h >= 5 then last_event_at end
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
begin
  delete from libremiles_private.sync_events
  where created_at < pg_catalog.now() - interval '90 days';
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.sync_events_prune_v1() from public, anon, authenticated, service_role;

-- Transfer ownership using the same temporary privileges as the Feed baseline.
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

commit;
