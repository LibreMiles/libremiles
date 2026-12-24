begin;

create table libremiles_private.partner_sync_monitor (
  partner text primary key,
  status text not null check (status in ('unknown', 'operational', 'degraded', 'down')),
  checked_at timestamptz not null
);

alter table libremiles_private.partner_sync_monitor enable row level security;
revoke all on libremiles_private.partner_sync_monitor from public, anon, authenticated, service_role;

-- Preserve the previous decision when the rolling sample becomes too small.
-- Degraded is evidence of recovery from Down, while Unknown is not.
create function libremiles_private.refresh_partner_sync_monitor()
returns void language sql set search_path = '' as $$
  insert into libremiles_private.partner_sync_monitor as monitor (partner, status, checked_at)
  select partner, status, pg_catalog.now()
  from public.sync_status_v1()
  on conflict (partner) do update
  set status = case when excluded.status = 'unknown' then monitor.status else excluded.status end,
      checked_at = excluded.checked_at;
$$;

revoke all on function libremiles_private.refresh_partner_sync_monitor() from public, anon, authenticated, service_role;

create function public.partner_sync_monitor_v1(p_partner text)
returns text language sql stable security definer set search_path = '' as $$
  select case when checked_at >= pg_catalog.now() - interval '15 minutes' then status end
  from libremiles_private.partner_sync_monitor
  where partner = p_partner;
$$;

revoke all on function public.partner_sync_monitor_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.partner_sync_monitor_v1(text) to service_role;

select libremiles_private.refresh_partner_sync_monitor();
select cron.schedule(
  'libremiles-partner-sync-monitor',
  '*/5 * * * *',
  'select libremiles_private.refresh_partner_sync_monitor();'
);

commit;
