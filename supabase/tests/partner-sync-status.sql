-- Run as a database administrator against a disposable migrated database.
begin;

insert into auth.users (id)
select ('83400000-0000-4000-8000-00000000000' || n)::uuid
from pg_catalog.generate_series(1, 5) n;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'libremiles_private'
      and table_name in ('sync_events', 'sync_account_votes')
      and column_name in ('reporter_id', 'user_id', 'account_id')
  ) then
    raise exception 'A raw Auth account ID is still stored';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'libremiles_private'
      and t.relname in ('sync_events', 'sync_account_votes')
      and c.contype = 'f'
  ) then
    raise exception 'Telemetry or votes still have a foreign key';
  end if;

  if not exists (
    select 1 from cron.job
    where jobname = 'libremiles-sync-events-prune' and active
      and schedule = '17 * * * *'
      and command = 'select public.sync_events_prune_v1();'
      and pg_catalog.has_function_privilege(username, 'public.sync_events_prune_v1()', 'EXECUTE')
  ) then
    raise exception 'No authorized retention job';
  end if;
  if not exists (
    select 1 from cron.job
    where jobname = 'libremiles-partner-sync-monitor' and active
      and schedule = '*/5 * * * *'
  ) then
    raise exception 'No authorized monitor refresh job';
  end if;

  if pg_catalog.has_schema_privilege('libremiles_sync_rpc', 'public', 'CREATE') then
    raise exception 'Temporary ownership-transfer privileges remain';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if (select count(*) from public.sync_status_v1()) <> 7 then
    raise exception 'Anonymous status read failed';
  end if;
  begin
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3');
    raise exception 'Anonymous ingest was permitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
do $$
declare
  first_reporter constant text := '83400000-0000-4000-8000-000000000001';
  status_row record;
  n integer;
  varied text[] := array['timeout', 'network_error', 'sync_failed', 'session_changed', 'not_signed_in'];
begin
  perform pg_catalog.set_config('request.jwt.claims',
    jsonb_build_object('sub', first_reporter, 'is_anonymous', true)::text, true);
  begin
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3');
    raise exception 'Anonymous Auth account was allowed to report';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.sync_events_prune_v1();
    raise exception 'Client was allowed to prune reports';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from libremiles_private.sync_events;
    raise exception 'Client was allowed to read private reports';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from libremiles_private.sync_account_votes;
    raise exception 'Client was allowed to read private votes';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claims',
    jsonb_build_object('sub', first_reporter, 'is_anonymous', false)::text, true);
  begin
    perform public.sync_event_ingest_v1('accor', 'failure', 'member_1234', 'sync', '0.1.3');
    raise exception 'Unknown error code was stored';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_event_ingest_v1('accor', 'failure', 'timeout', 'member_1234', '0.1.3');
    raise exception 'Unknown sync step was stored';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.12345');
    raise exception 'Oversized version was stored';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3-member1234');
    raise exception 'Version suffix was stored';
  exception when check_violation then null;
  end;
  begin
    perform public.sync_event_ingest_v1(repeat('a', 40), 'success', null, 'save', '0.1.3');
    raise exception 'Oversized partner was stored';
  exception when sqlstate '22001' then null;
  end;

  for n in 1..7 loop
    perform public.sync_event_ingest_v1('accor', 'failure', 'timeout', 'sync', '0.1.3');
  end loop;
  foreach n in array array[1, 2, 3, 4, 5] loop
    perform public.sync_event_ingest_v1('accor', 'failure', varied[n], 'sync', '0.1.3');
  end loop;
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'unknown' or status_row.events_24h <> 0
     or status_row.last_event_at is not null then
    raise exception 'One identity created a public verdict';
  end if;

  for n in 2..5 loop
    perform pg_catalog.set_config('request.jwt.claims',
      jsonb_build_object('sub', '83400000-0000-4000-8000-00000000000' || n)::text, true);
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3');
  end loop;
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'operational' or status_row.events_24h <> 5
     or status_row.successes_24h <> 4
     or status_row.success_rate_24h <> 0.8000
     or status_row.success_rate_1h <> 0.8000 then
    raise exception 'One failure among five degraded the partner';
  end if;

  perform pg_catalog.set_config('request.jwt.claims',
    jsonb_build_object('sub', first_reporter)::text, true);
  foreach n in array array[1, 2, 3, 4, 5] loop
    perform public.sync_event_ingest_v1('accor', 'failure', varied[n], 'save', '0.1.4');
  end loop;
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'operational' or status_row.events_24h <> 5
     or status_row.successes_24h <> 4 then
    raise exception 'Repeated varied failures from one identity flipped the verdict';
  end if;
end;
$$;

reset role;
do $$
begin
  if (select count(*) from libremiles_private.sync_account_votes where partner = 'accor') <> 5 then
    raise exception 'Votes were not limited to one row per account and partner';
  end if;
  if exists (
    select 1 from libremiles_private.sync_account_votes
    where scope_key = '83400000-0000-4000-8000-000000000001'
       or scope_key like '%83400000%'
  ) then
    raise exception 'A raw Auth account ID was stored as a vote key';
  end if;
end;
$$;

insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at,
  hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('marriott-old-' || n, 'UTF8')), 'hex'),
       'marriott', 'success', '0.1.3',
       pg_catalog.now() - interval '2 hours',
       pg_catalog.now() - interval '2 hours',
       pg_catalog.now() + interval '22 hours',
       pg_catalog.now() - interval '2 hours',
       1
from pg_catalog.generate_series(1, 90) n;
insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, error_code, sync_step, app_version,
  last_identical_at, voted_at, expires_at, hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('marriott-new-' || n, 'UTF8')), 'hex'),
       'marriott', 'failure', 'timeout', 'sync', '0.1.3',
       pg_catalog.now(), pg_catalog.now(), pg_catalog.now() + interval '24 hours',
       pg_catalog.now(), 1
from pg_catalog.generate_series(1, 10) n;
insert into libremiles_private.sync_events (partner, outcome, app_version, created_at)
select 'marriott', 'success', '0.1.3', pg_catalog.now() - interval '2 hours'
from pg_catalog.generate_series(1, 90);

do $$
declare
  status_row record;
begin
  select * into strict status_row from public.sync_status_v1() where partner = 'marriott';
  if status_row.events_24h <> 100 or status_row.successes_24h <> 90
     or status_row.success_rate_24h <> 0.9000
     or status_row.events_1h <> 10 or status_row.successes_1h <> 0
     or status_row.success_rate_1h <> 0.0000
     or status_row.status <> 'degraded' then
    raise exception 'Sharp hourly drop was not detected';
  end if;
end;
$$;

insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at,
  hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('indigo-ok-' || n, 'UTF8')), 'hex'),
       'indigo', 'success', '0.1.3', pg_catalog.now(), pg_catalog.now(),
       pg_catalog.now() + interval '24 hours', pg_catalog.now(), 1
from pg_catalog.generate_series(1, 3) n;
insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, error_code, sync_step, app_version,
  last_identical_at, voted_at, expires_at, hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('indigo-bad-' || n, 'UTF8')), 'hex'),
       'indigo', 'failure', 'timeout', 'sync', '0.1.3', pg_catalog.now(), pg_catalog.now(),
       pg_catalog.now() + interval '24 hours', pg_catalog.now(), 1
from pg_catalog.generate_series(1, 2) n;

do $$
declare
  status_row record;
begin
  select * into strict status_row from public.sync_status_v1() where partner = 'indigo';
  if status_row.status <> 'degraded' or status_row.successes_24h <> 3
     or status_row.events_24h <> 5 then
    raise exception 'Two failures among five did not degrade';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  reporter constant text := '83400000-0000-4000-8000-000000000001';
  n integer;
begin
  perform pg_catalog.set_config('request.jwt.claims',
    jsonb_build_object('sub', reporter, 'is_anonymous', false)::text, true);
  for n in 1..18 loop
    perform public.sync_event_ingest_v1(
      'qatar-airways',
      case when n % 2 = 0 then 'success' else 'failure' end,
      case when n % 2 = 0 then null else 'timeout' end,
      'sync',
      '0.1.3'
    );
  end loop;
  begin
    perform public.sync_event_ingest_v1('qatar-airways', 'success', null, 'save', '0.1.3');
    perform public.sync_event_ingest_v1('qatar-airways', 'failure', 'timeout', 'sync', '0.1.3');
    perform public.sync_event_ingest_v1('qatar-airways', 'success', null, 'save', '0.1.4');
    raise exception 'Per-account and partner hourly rate limit was not enforced';
  exception when sqlstate '54000' then null;
  end;
  perform public.sync_event_ingest_v1('indigo', 'success', null, 'save', '0.1.3');
end;
$$;

reset role;
insert into libremiles_private.sync_events (partner, outcome, app_version, created_at)
values ('virgin-atlantic', 'success', '0.1.3', pg_catalog.now() - interval '91 days');

insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at,
  hour_started_at, hour_count
) values (
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('expired-vote', 'UTF8')), 'hex'),
  'virgin-atlantic', 'success', '0.1.3',
  pg_catalog.now() - interval '25 hours',
  pg_catalog.now() - interval '25 hours',
  pg_catalog.now() - interval '1 hour',
  pg_catalog.now() - interval '25 hours',
  1
);

do $$
declare
  pruned bigint;
begin
  pruned := public.sync_events_prune_v1();
  if pruned < 2 then
    raise exception 'Retention did not remove the expired report and vote';
  end if;
  if exists (
    select 1 from libremiles_private.sync_events
    where partner = 'virgin-atlantic' and created_at < pg_catalog.now() - interval '90 days'
  ) then
    raise exception 'Expired telemetry remained after prune';
  end if;
  if exists (
    select 1 from libremiles_private.sync_account_votes
    where partner = 'virgin-atlantic'
  ) then
    raise exception 'Expired vote remained after prune';
  end if;
end;
$$;

delete from auth.users where id = '83400000-0000-4000-8000-000000000001';
do $$
begin
  if not exists (
    select 1 from libremiles_private.sync_events where partner = 'accor'
  ) then
    raise exception 'Anonymous telemetry disappeared with the Auth account';
  end if;
  if (select count(*) from libremiles_private.sync_account_votes where partner = 'accor') <> 4 then
    raise exception 'Account deletion did not erase exactly one linked vote';
  end if;
  if exists (
    select 1 from libremiles_private.sync_account_votes where partner = 'accor'
      and scope_key = libremiles_private.sync_scope_key('83400000-0000-4000-8000-000000000001', 'accor')
  ) then
    raise exception 'The deleted account retained its linked vote';
  end if;
end;
$$;

delete from libremiles_private.sync_account_votes where partner = 'air-india';
delete from libremiles_private.sync_events where partner = 'air-india';
insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at,
  hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('air-india-ok-' || n, 'UTF8')), 'hex'),
       'air-india', 'success', '0.1.3', pg_catalog.now(), pg_catalog.now(),
       pg_catalog.now() + interval '24 hours', pg_catalog.now(), 1
from pg_catalog.generate_series(1, 5) n;
insert into libremiles_private.sync_events (partner, outcome, app_version, created_at)
values ('air-india', 'success', '0.1.3', pg_catalog.now());
select libremiles_private.refresh_partner_sync_monitor();

do $$
declare
  snapshot jsonb;
begin
  snapshot := public.partner_sync_monitor_v1('air-india');
  if snapshot ->> 'status' <> 'operational'
     or snapshot ->> 'last_success_at' is null
     or (snapshot ->> 'success_rate_24h')::numeric <> 1 then
    raise exception 'Public monitor snapshot omitted last success or 24h rate';
  end if;
end;
$$;

insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, error_code, sync_step, app_version,
  last_identical_at, voted_at, expires_at, hour_started_at, hour_count
)
select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('air-india-bad-' || n, 'UTF8')), 'hex'),
       'air-india', 'failure', 'timeout', 'sync', '0.1.3', pg_catalog.now(), pg_catalog.now(),
       pg_catalog.now() + interval '24 hours', pg_catalog.now(), 1
from pg_catalog.generate_series(1, 2) n;
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'operational' then
    raise exception 'Degradation skipped hysteresis';
  end if;
end;
$$;
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'degraded' then
    raise exception 'Degradation was not published after hysteresis';
  end if;
end;
$$;

delete from libremiles_private.sync_account_votes
where partner = 'air-india' and outcome = 'failure';
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'degraded' then
    raise exception 'Recovery skipped hysteresis';
  end if;
end;
$$;
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'operational' then
    raise exception 'Recovery was not published after hysteresis';
  end if;
end;
$$;

delete from libremiles_private.sync_account_votes where partner = 'air-india';
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'operational' then
    raise exception 'Unknown sample dropped the previous status immediately';
  end if;
end;
$$;

update libremiles_private.partner_sync_monitor
set last_known_at = pg_catalog.now() - interval '16 minutes'
where partner = 'air-india';
select libremiles_private.refresh_partner_sync_monitor();
do $$
begin
  if (public.partner_sync_monitor_v1('air-india') ->> 'status') <> 'unknown' then
    raise exception 'Unknown monitor carryover was not bounded';
  end if;
end;
$$;

rollback;
