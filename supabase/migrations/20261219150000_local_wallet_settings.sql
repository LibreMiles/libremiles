-- Wallet settings stay on the device. Theme defaults to the system appearance.
-- Cloud restore no longer returns settings, and wallet_write_settings is removed.
-- Account, expiry, and history revision counters stay: they detect conflicting
-- writes from another device.

create or replace function libremiles_private.wallet_owner_snapshot(p_owner_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'owner_id', p_owner_id,
    'accounts', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', a.id,
          'owner_id', a.owner_id,
          'account_name', a.account_name,
          'provider', a.provider,
          'category', a.category,
          'unit', a.unit,
          'balance', a.balance,
          'tier', a.tier,
          'source', a.source,
          'balance_origin', a.balance_origin,
          'last_airline_sync_at', a.last_airline_sync_at,
          'revision', a.revision,
          'tombstone_at', a.tombstone_at,
          'updated_at', a.updated_at
        )
        order by a.id
      )
      from public.wallet_accounts as a
      where a.owner_id = p_owner_id
    ), '[]'::jsonb),
    'expiries', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', e.id,
          'owner_id', e.owner_id,
          'account_id', e.account_id,
          'amount', e.amount,
          'unit', e.unit,
          'expires_on', e.expires_on,
          'expiry_month', e.expiry_month,
          'expiry_year', e.expiry_year,
          'confirmed', e.confirmed,
          'revision', e.revision,
          'tombstone_at', e.tombstone_at,
          'updated_at', e.updated_at
        )
        order by e.account_id, e.id
      )
      from public.wallet_expiries as e
      where e.owner_id = p_owner_id
    ), '[]'::jsonb),
    'balance_history', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', h.id,
          'owner_id', h.owner_id,
          'account_id', h.account_id,
          'balance', h.balance,
          'balance_date', h.balance_date,
          'observed_at', h.observed_at,
          'ordinal', h.ordinal,
          'revision', h.revision,
          'tombstone_at', h.tombstone_at,
          'updated_at', h.updated_at
        )
        order by h.account_id, h.observed_at, h.ordinal, h.balance_date, h.id
      )
      from public.wallet_balance_history as h
      where h.owner_id = p_owner_id
    ), '[]'::jsonb)
  );
$$;

revoke all on function libremiles_private.wallet_owner_snapshot(uuid) from public;
grant execute on function libremiles_private.wallet_owner_snapshot(uuid) to libremiles_wallet_rpc;

grant libremiles_wallet_rpc to current_user;
set role libremiles_wallet_rpc;
drop function if exists public.wallet_write_settings(uuid, bigint, uuid, text, boolean, boolean, boolean, boolean);
reset role;
revoke libremiles_wallet_rpc from current_user;

drop table if exists public.wallet_settings;
