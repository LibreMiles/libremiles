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
