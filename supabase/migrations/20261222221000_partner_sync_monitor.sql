begin;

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
  observed_at timestamptz := pg_catalog.now();
begin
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

    insert into libremiles_private.partner_sync_monitor as monitor (
      partner, status, raw_status, pending_status, pending_count,
      last_known_at, last_success_at, success_rate_24h, checked_at
    ) values (
      agg.partner, published, agg.status, next_pending, next_pending_count,
      next_last_known, next_last_success, next_rate, observed_at
    )
    on conflict (partner) do update
      set status = excluded.status,
          raw_status = excluded.raw_status,
          pending_status = excluded.pending_status,
          pending_count = excluded.pending_count,
          last_known_at = excluded.last_known_at,
          last_success_at = excluded.last_success_at,
          success_rate_24h = excluded.success_rate_24h,
          checked_at = excluded.checked_at;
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
        'last_success_at', last_success_at,
        'success_rate_24h', success_rate_24h
      )
  end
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
