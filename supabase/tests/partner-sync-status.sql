-- Run as a database administrator against a disposable migrated database.
begin;

insert into auth.users (id)
select ('83400000-0000-4000-8000-00000000000' || n)::uuid
from pg_catalog.generate_series(1, 5) n;

do $$
begin
  if not exists (
    select 1 from cron.job
    where jobname = 'libremiles-sync-events-prune' and active
      and schedule = '17 * * * *'
      and command = 'select public.sync_events_prune_v1();'
      and pg_catalog.has_function_privilege(username, 'public.sync_events_prune_v1()', 'EXECUTE')
  ) then
    raise exception 'No authorized retention job';
  end if;

  if pg_catalog.has_schema_privilege('libremiles_sync_rpc', 'public', 'CREATE')
     or pg_catalog.pg_has_role('postgres', 'libremiles_sync_rpc', 'SET') then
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

  for n in 1..7 loop
    perform public.sync_event_ingest_v1('accor', 'failure', 'timeout', 'sync', '0.1.3');
  end loop;
  perform public.sync_event_ingest_v1('accor', 'failure', 'network_error', 'sync', '0.1.3');
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'unknown' or status_row.events_24h <> 0
     or status_row.last_event_at is not null then
    raise exception 'One account produced a public verdict or sparse aggregate';
  end if;

  for n in 2..5 loop
    perform pg_catalog.set_config('request.jwt.claims',
      jsonb_build_object('sub', '83400000-0000-4000-8000-00000000000' || n)::text, true);
    perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3');
  end loop;
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'degraded' or status_row.events_24h <> 5
     or status_row.successes_24h <> 4 then
    raise exception 'Status did not count one vote per account';
  end if;

  perform pg_catalog.set_config('request.jwt.claims',
    jsonb_build_object('sub', first_reporter)::text, true);
  perform public.sync_event_ingest_v1('accor', 'success', null, 'save', '0.1.3');
  select * into strict status_row from public.sync_status_v1() where partner = 'accor';
  if status_row.status <> 'operational' or status_row.events_24h <> 5
     or status_row.successes_24h <> 5 then
    raise exception 'A newer outcome did not replace the previous vote';
  end if;
end;
$$;

reset role;
do $$
begin
  if (select count(*) from libremiles_private.sync_events
      where partner = 'accor' and error_code = 'timeout') <> 1 then
    raise exception 'Identical retries were stored';
  end if;
end;
$$;

insert into libremiles_private.sync_events (reporter_id, partner, outcome, app_version, created_at)
values ('83400000-0000-4000-8000-000000000001', 'qatar-airways', 'success', '0.1.3',
        pg_catalog.now() - interval '91 days');

set local role postgres;
do $$
begin
  if public.sync_events_prune_v1() <> 1 then
    raise exception 'Retention did not remove exactly the expired report';
  end if;
end;
$$;
reset role;

delete from auth.users where id = '83400000-0000-4000-8000-000000000001';
do $$
begin
  if exists (
    select 1 from libremiles_private.sync_events
    where reporter_id = '83400000-0000-4000-8000-000000000001'
  ) then
    raise exception 'Account deletion left sync reports behind';
  end if;
end;
$$;

rollback;
