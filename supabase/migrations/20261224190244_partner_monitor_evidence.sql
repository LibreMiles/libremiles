begin;

-- Keep the stabilized status for known samples, but do not mistake a carried
-- result from an old sample for evidence that the current partner is healthy.
create or replace function public.partner_sync_monitor_v1(p_partner text)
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
        'last_success_at', last_success_at,
        'success_rate_24h', success_rate_24h
      )
  end
  from libremiles_private.partner_sync_monitor
  where partner = p_partner;
$$;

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

commit;
