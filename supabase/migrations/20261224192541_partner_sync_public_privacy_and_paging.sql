begin;

-- The established RPC keeps its signature, owner, search path and grants.
grant libremiles_sync_rpc to current_user;

create or replace function public.sync_status_v1()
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

revoke libremiles_sync_rpc from current_user;

alter table libremiles_private.partner_sync_monitor
  add column paging_candidate text check (paging_candidate in ('down', 'degraded', 'operational')),
  add column paging_since timestamptz;

create or replace function libremiles_private.refresh_partner_sync_monitor()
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
        'paging_ready', coalesce(paging_candidate = status and raw_status = status
          and checked_at >= paging_since + interval '4 minutes', false),
        'last_success_at', pg_catalog.date_trunc('hour', last_success_at, 'UTC'),
        'success_rate_24h', success_rate_24h
      )
  end
  from libremiles_private.partner_sync_monitor
  where partner = p_partner;
$$;

-- Old rows have no paging evidence. Never bootstrap them as ready.
commit;
