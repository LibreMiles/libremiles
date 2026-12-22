-- Partner sync status (issue #39): anonymous aggregate sync events.
-- Stores ONLY partner slug, outcome, stable error code, sync step, app
-- version and server timestamp. No user id, balance, member id, email,
-- IP address, device id, or raw payload. Direct client access is revoked;
-- ingest/aggregate go through security-definer RPCs owned by a NOLOGIN
-- NOBYPASSRLS role subject to RLS policies scoped to that role.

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

create schema if not exists libremiles_private;
revoke all on schema libremiles_private from public;
grant usage on schema libremiles_private to libremiles_sync_rpc;

create table public.sync_events (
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
    error_code is null or error_code ~ '^[a-z][a-z0-9_]{0,63}$'
  ),
  constraint sync_events_sync_step_chk check (
    sync_step is null or sync_step ~ '^[a-z][a-z0-9_]{0,63}$'
  ),
  constraint sync_events_app_version_chk check (
    app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+([-.+][0-9A-Za-z.-]+)?$'
  ),
  constraint sync_events_outcome_error_chk check (
    (outcome = 'success' and error_code is null)
    or (outcome = 'failure' and error_code is not null)
  )
);

create index sync_events_partner_created_idx
  on public.sync_events (partner, created_at desc);
create index sync_events_created_idx
  on public.sync_events (created_at);

comment on table public.sync_events is
  'Anonymous partner sync outcomes for public sync status (issue #39). No user, balance, member, email, IP or device data. Retain 90 days.';

alter table public.sync_events enable row level security;
revoke all on table public.sync_events from public, anon, authenticated;
grant select, insert, delete on table public.sync_events to libremiles_sync_rpc;

create policy sync_events_rpc_all on public.sync_events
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
  recent_count bigint;
begin
  if p_app_version is null then
    raise exception 'app_version is required' using errcode = '22023';
  end if;
  -- Global flood guard: anonymous ingest must not become a write amplifier.
  select pg_catalog.count(*) into recent_count
  from public.sync_events
  where created_at > pg_catalog.now() - interval '1 minute';
  if recent_count >= 600 then
    raise exception 'sync event rate limit' using errcode = '54000';
  end if;
  insert into public.sync_events (partner, outcome, error_code, sync_step, app_version)
  values (p_partner, p_outcome, p_error_code, p_sync_step, p_app_version);
end;
$$;

alter function public.sync_event_ingest_v1(text, text, text, text, text)
  owner to libremiles_sync_rpc;
revoke all on function public.sync_event_ingest_v1(text, text, text, text, text) from public;
grant execute on function public.sync_event_ingest_v1(text, text, text, text, text)
  to anon, authenticated;

-- Aggregate status per partner. Minimum sample: fewer than 5 events in 24h
-- reports 'unknown' so one failure never flips a partner to Down.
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
  agg as (
    select
      p.partner,
      pg_catalog.count(e.id) filter (
        where e.created_at > pg_catalog.now() - interval '1 hour') as events_1h,
      pg_catalog.count(e.id) filter (
        where e.created_at > pg_catalog.now() - interval '1 hour'
          and e.outcome = 'success') as successes_1h,
      pg_catalog.count(e.id) filter (
        where e.created_at > pg_catalog.now() - interval '24 hours') as events_24h,
      pg_catalog.count(e.id) filter (
        where e.created_at > pg_catalog.now() - interval '24 hours'
          and e.outcome = 'success') as successes_24h,
      pg_catalog.max(e.created_at) filter (where e.outcome = 'success') as last_success_at,
      pg_catalog.max(e.created_at) as last_event_at
    from partners p
    left join public.sync_events e
      on e.partner = p.partner
     and e.created_at > pg_catalog.now() - interval '90 days'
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
    events_1h,
    successes_1h,
    events_24h,
    successes_24h,
    case when events_24h = 0 then null
         else pg_catalog.round(successes_24h::numeric / events_24h, 4) end,
    last_success_at,
    last_event_at
  from agg
  order by partner;
$$;

alter function public.sync_status_v1() owner to libremiles_sync_rpc;
revoke all on function public.sync_status_v1() from public;
grant execute on function public.sync_status_v1() to anon, authenticated;

-- 90-day retention. Run from pg_cron when enabled, or manually:
--   select public.sync_events_prune_v1();
create function public.sync_events_prune_v1()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted bigint;
begin
  delete from public.sync_events
  where created_at < pg_catalog.now() - interval '90 days';
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

alter function public.sync_events_prune_v1() owner to libremiles_sync_rpc;
revoke all on function public.sync_events_prune_v1() from public, anon, authenticated;
