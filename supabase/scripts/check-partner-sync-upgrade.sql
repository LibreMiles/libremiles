-- Read-only deployment preflight. The caller must require the 'ready' result.
select case
  when not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then 'missing_cron'
  when exists (
    select 1 from information_schema.columns
    where table_schema = 'libremiles_private' and table_name = 'sync_events'
      and column_name = 'reporter_id'
  ) or (
    pg_catalog.to_regclass('libremiles_private.partner_sync_monitor') is not null
    and not exists (
      select 1 from information_schema.columns
      where table_schema = 'libremiles_private' and table_name = 'partner_sync_monitor'
        and column_name = 'raw_status'
    )
  ) then 'legacy_preview'
  else 'ready'
end as partner_sync_preflight;
