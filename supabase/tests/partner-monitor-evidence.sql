-- Run after the partner-monitor migrations against a disposable Supabase database.
begin;

do $$
begin
  if not public.partner_sync_monitor_health_v1() then
    raise exception 'New monitor snapshots should report healthy infrastructure even with sparse evidence';
  end if;
  if pg_catalog.has_function_privilege('anon', 'public.partner_sync_monitor_health_v1()', 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', 'public.partner_sync_monitor_health_v1()', 'EXECUTE')
     or not pg_catalog.has_function_privilege('service_role', 'public.partner_sync_monitor_health_v1()', 'EXECUTE')
  then
    raise exception 'Monitor health RPC must remain service-only';
  end if;
  if pg_catalog.has_function_privilege('anon', 'public.partner_sync_monitor_v1(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', 'public.partner_sync_monitor_v1(text)', 'EXECUTE')
     or not pg_catalog.has_function_privilege('service_role', 'public.partner_sync_monitor_v1(text)', 'EXECUTE')
  then
    raise exception 'Monitor snapshot RPC must remain service-only';
  end if;
end;
$$;

-- A 24h quorum must not expose a small hourly sample. Deliberately use a
-- non-whole-hour timestamp to test both public timestamp fields.
insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at, hour_started_at, hour_count
)
select lpad(n::text, 64, '0'), 'accor', 'success', '0.1.3', now(),
       case when n = 5 then now() - interval '1 minute' else now() - interval '2 hours' end,
       now() + interval '20 hours', now(), 1 from generate_series(1, 5) n;
insert into libremiles_private.sync_events (partner, outcome, app_version, created_at)
values ('accor', 'success', '0.1.3', now() - interval '1 minute');
set local role anon;
do $$
declare r record;
begin
  select * into strict r from public.sync_status_v1() where partner = 'accor';
  if r.status <> 'operational' or r.events_24h <> 5 or r.events_1h <> 0 or r.successes_1h <> 0
     or r.success_rate_1h is not null
     or r.last_event_at is distinct from date_trunc('hour', now() - interval '1 minute', 'UTC')
     or r.last_success_at is distinct from r.last_event_at then
    raise exception 'Sparse hourly data or timestamp precision leaked in the public RPC';
  end if;
end;
$$;
reset role;

create function pg_temp.expect_paging(expected boolean) returns void language plpgsql as $$
begin
  if (public.partner_sync_monitor_v1('accor')->>'paging_ready')::boolean is distinct from expected then
    raise exception 'Expected paging readiness %', expected;
  end if;
end;
$$;

-- A public sample of five may neither page nor close an incident.
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
update libremiles_private.partner_sync_monitor
set checked_at = now() - interval '5 minutes', paging_since = now() - interval '5 minutes'
where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);

-- Ten distinct current account votes can support a decision, not on their first
-- refresh or a replay. Simulate a later cron tick without sleeping in CI.
insert into libremiles_private.sync_account_votes (
  scope_key, partner, outcome, app_version, last_identical_at, voted_at, expires_at, hour_started_at, hour_count
)
select lpad(n::text, 64, '0'), 'accor', 'success', '0.1.3',
       now(), now(), now() + interval '24 hours', now(), 1 from generate_series(6, 10) n;
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
update libremiles_private.partner_sync_monitor
set checked_at = now() - interval '5 minutes', paging_since = now() - interval '5 minutes'
where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(true);

-- Unknown resets the evidence clock even when the public verdict is carried.
update libremiles_private.sync_account_votes set expires_at = now() - interval '1 second' where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
update libremiles_private.sync_account_votes set expires_at = now() + interval '20 hours' where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);

-- Two failed votes suffice for the community advisory, not incident mutation.
update libremiles_private.sync_account_votes set outcome = 'failure', error_code = 'timeout', sync_step = 'sync'
where partner = 'accor' and scope_key in (lpad('9',64,'0'), lpad('10',64,'0'));
select libremiles_private.refresh_partner_sync_monitor();
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
do $$ begin
  if public.partner_sync_monitor_v1('accor')->>'status' <> 'degraded' then
    raise exception 'Sparse negative votes should still produce a community advisory';
  end if;
end; $$;

-- An actual Down transition needs agreement and a second separated refresh.
update libremiles_private.sync_account_votes set outcome = 'failure', error_code = 'timeout', sync_step = 'sync'
where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);
update libremiles_private.partner_sync_monitor
set checked_at = now() - interval '5 minutes', paging_since = now() - interval '5 minutes'
where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(true);
update libremiles_private.partner_sync_monitor set checked_at = now() - interval '16 minutes' where partner = 'accor';
select libremiles_private.refresh_partner_sync_monitor();
select pg_temp.expect_paging(false);

update libremiles_private.partner_sync_monitor
set status = 'down', raw_status = 'unknown', checked_at = pg_catalog.now()
where partner = 'marriott';

set local role service_role;
do $$
declare
  snapshot jsonb := public.partner_sync_monitor_v1('marriott');
begin
  if snapshot ->> 'status' is distinct from 'down'
     or snapshot ->> 'raw_status' is distinct from 'unknown'
     or not public.partner_sync_monitor_health_v1()
  then
    raise exception 'RPC must distinguish a stabilized verdict from current evidence';
  end if;
end;
$$;
reset role;

update libremiles_private.partner_sync_monitor
set checked_at = pg_catalog.now() - interval '16 minutes'
where partner = 'marriott';

do $$
begin
  if public.partner_sync_monitor_health_v1() or public.partner_sync_monitor_v1('marriott') is not null then
    raise exception 'A stale row for any partner must make the pipeline unavailable';
  end if;
end;
$$;

delete from libremiles_private.partner_sync_monitor where partner = 'marriott';

do $$
begin
  if public.partner_sync_monitor_health_v1() then
    raise exception 'A missing row for any partner must make the pipeline unavailable';
  end if;
end;
$$;

rollback;
