-- Every applied partner observation records a balance-history row, including
-- resyncs whose balance is unchanged. Retries with an older or equal timestamp
-- stay idempotent and do not insert another row.

create or replace function libremiles_private.wallet_apply_partner_balance(
  p_owner_id uuid,
  p_account jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_existing public.wallet_accounts%rowtype;
  v_balance bigint;
  v_balance_text text;
  v_observed timestamptz;
  v_reason text;
  v_applied boolean := false;
begin
  if p_owner_id is null or p_owner_id is distinct from libremiles_private.current_auth_uid() then
    raise exception 'wallet owner mismatch'
      using errcode = '42501';
  end if;
  begin
    v_account_id := (p_account->>'id')::uuid;
  exception
    when invalid_text_representation then
      raise exception 'wallet account id is invalid'
        using errcode = '22023';
  end;
  if v_account_id is null then
    raise exception 'wallet account id is invalid'
      using errcode = '22023';
  end if;

  v_balance_text := p_account->>'balance';
  if v_balance_text is null or v_balance_text !~ '^[0-9]+$' then
    raise exception 'wallet balance is invalid'
      using errcode = '22023';
  end if;
  begin
    v_balance := v_balance_text::bigint;
  exception
    when numeric_value_out_of_range then
      raise exception 'wallet balance is invalid'
        using errcode = '22023';
  end;
  if v_balance > 9999999999 then
    raise exception 'wallet balance is invalid'
      using errcode = '22023';
  end if;

  if not pg_catalog.jsonb_exists(p_account, 'observed_at')
    or p_account->>'observed_at' is null
    or pg_catalog.btrim(p_account->>'observed_at') = '' then
    raise exception 'wallet observation timestamp is invalid'
      using errcode = '22023';
  end if;
  v_observed := libremiles_private.wallet_parse_observation_time(p_account->>'observed_at');

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wallet_account:' || v_account_id::text, 0)
  );

  select *
  into v_existing
  from public.wallet_accounts
  where id = v_account_id
    and owner_id = p_owner_id
  for update;

  if not found then
    raise exception 'wallet account not found'
      using errcode = 'P0002';
  end if;

  if v_existing.tombstone_at is not null then
    v_reason := 'tombstone';
  elsif v_existing.balance_origin is distinct from 'partner'
    or v_existing.source is distinct from 'synced' then
    v_reason := 'manual_ambiguous';
  elsif v_existing.last_airline_sync_at is not null
    and v_observed <= v_existing.last_airline_sync_at then
    v_reason := 'older_or_equal';
  else
    v_reason := 'newer';
    v_applied := true;
    update public.wallet_accounts
    set balance = v_balance,
        last_airline_sync_at = v_observed,
        balance_origin = 'partner',
        revision = revision + 1,
        updated_at = pg_catalog.now()
    where id = v_account_id
      and owner_id = p_owner_id
      and tombstone_at is null;

    insert into public.wallet_balance_history (
      id,
      owner_id,
      account_id,
      balance,
      balance_date,
      ordinal,
      revision,
      tombstone_at,
      updated_at
    ) values (
      pg_catalog.gen_random_uuid(),
      p_owner_id,
      v_account_id,
      v_balance,
      (v_observed at time zone 'utc')::date,
      coalesce((
        select max(h.ordinal) + 1
        from public.wallet_balance_history as h
        where h.owner_id = p_owner_id
          and h.account_id = v_account_id
          and h.tombstone_at is null
      ), 0),
      1,
      null,
      pg_catalog.now()
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'balance_observation',
    pg_catalog.jsonb_build_object(
      'applied', v_applied,
      'idempotent', not v_applied,
      'reason', v_reason,
      'observed_at', v_observed
    )
  ) || libremiles_private.wallet_account_snapshot(p_owner_id, v_account_id);
end;
$$;

revoke all on function libremiles_private.wallet_apply_partner_balance(uuid, jsonb) from public;
grant execute on function libremiles_private.wallet_apply_partner_balance(uuid, jsonb) to libremiles_wallet_rpc;
