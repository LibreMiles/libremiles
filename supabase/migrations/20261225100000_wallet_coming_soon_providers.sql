-- Expand Wallet provider IDs for catalog programs that are not yet sync-ready.
-- Coming-soon programs stay manual. Automatic partner sync remains limited to
-- the existing adapter allowlist.

alter table public.wallet_accounts
  drop constraint wallet_accounts_provider_chk;

alter table public.wallet_accounts
  add constraint wallet_accounts_provider_chk check (provider in (
    'air-india',
    'indigo',
    'marriott',
    'singapore-airlines',
    'qatar-airways',
    'virgin-atlantic',
    'british-airways',
    'cathay-pacific',
    'united',
    'flying-blue',
    'aeroplan',
    'etihad',
    'turkish-airlines',
    'vietnam-airlines',
    'ihg',
    'hilton',
    'itc',
    'wyndham',
    'radisson',
    'accor',
    'emirates',
    'hdfc', 'axis', 'amex',
    'custom'
  ));

grant libremiles_wallet_rpc to current_user;
grant usage, create on schema public to libremiles_wallet_rpc;
set role libremiles_wallet_rpc;

create or replace function public.wallet_write_account(
  p_owner_id uuid,
  p_expected_revision bigint,
  p_account jsonb,
  p_expiries jsonb,
  p_balance_history jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
  v_account_id uuid;
  v_existing public.wallet_accounts%rowtype;
  v_name text;
  v_provider text;
  v_category text;
  v_unit text;
  v_balance bigint;
  v_tier text;
  v_source text;
  v_balance_origin text;
  v_synced_at timestamptz;
  v_balance_text text;
  v_expiry jsonb;
  v_history jsonb;
  v_expiry_id uuid;
  v_history_id uuid;
  v_expiry_ids uuid[] := '{}';
  v_history_ids uuid[] := '{}';
  v_amount bigint;
  v_amount_text text;
  v_exp_unit text;
  v_expires_on date;
  v_month smallint;
  v_year smallint;
  v_confirmed boolean;
  v_hist_balance bigint;
  v_hist_balance_text text;
  v_hist_date date;
  v_hist_observed timestamptz;
  v_ordinal smallint := 0;
  v_row_account_id uuid;
begin
  v_uid := libremiles_private.current_auth_uid();
  if v_uid is null then
    raise exception 'wallet authentication required'
      using errcode = '28000';
  end if;
  if p_owner_id is null or p_owner_id is distinct from v_uid then
    raise exception 'wallet owner mismatch'
      using errcode = '42501';
  end if;
  if p_account is null or pg_catalog.jsonb_typeof(p_account) <> 'object' then
    raise exception 'wallet account payload is invalid'
      using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(p_account->'partner_balance_observation') = 'boolean'
    and (p_account->>'partner_balance_observation')::boolean then
    return libremiles_private.wallet_apply_partner_balance(v_uid, p_account);
  end if;
  if p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'wallet revision conflict'
      using errcode = '40001';
  end if;
  if p_expiries is null or pg_catalog.jsonb_typeof(p_expiries) <> 'array' then
    raise exception 'wallet expiries payload is invalid'
      using errcode = '22023';
  end if;
  if p_balance_history is null or pg_catalog.jsonb_typeof(p_balance_history) <> 'array' then
    raise exception 'wallet balance history payload is invalid'
      using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_expiries) > 100
    or pg_catalog.jsonb_array_length(p_balance_history) > 64 then
    raise exception 'wallet child payload is too large'
      using errcode = '22023';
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

  v_name := pg_catalog.btrim(coalesce(p_account->>'account_name', ''));
  v_provider := pg_catalog.btrim(coalesce(p_account->>'provider', ''));
  v_category := pg_catalog.btrim(coalesce(p_account->>'category', ''));
  v_unit := pg_catalog.btrim(coalesce(p_account->>'unit', ''));
  v_source := pg_catalog.btrim(coalesce(p_account->>'source', ''));
  if char_length(v_name) < 1 or char_length(v_name) > 200
    or char_length(v_unit) < 1 or char_length(v_unit) > 64 then
    raise exception 'wallet account payload is invalid'
      using errcode = '22023';
  end if;
  if v_provider not in (
    'air-india', 'indigo', 'marriott', 'singapore-airlines',
    'qatar-airways', 'virgin-atlantic',
    'british-airways', 'cathay-pacific', 'united', 'flying-blue',
    'aeroplan', 'etihad', 'turkish-airlines', 'vietnam-airlines',
    'ihg', 'hilton', 'itc', 'wyndham', 'radisson',
    'accor',
    'emirates', 'hdfc', 'axis', 'amex', 'custom'
  ) or v_category not in ('airline', 'hotel', 'card', 'other')
    or v_source not in ('manual', 'synced', 'demo') then
    raise exception 'wallet account payload is invalid'
      using errcode = '22023';
  end if;
  if pg_catalog.jsonb_exists(p_account, 'tier')
    and p_account->>'tier' is not null
    and pg_catalog.btrim(p_account->>'tier') <> '' then
    v_tier := pg_catalog.btrim(p_account->>'tier');
    if char_length(v_tier) > 80 then
      raise exception 'wallet account payload is invalid'
        using errcode = '22023';
    end if;
  else
    v_tier := null;
  end if;
  if pg_catalog.jsonb_exists(p_account, 'last_partner_sync_at')
    and p_account->>'last_partner_sync_at' is not null
    and pg_catalog.btrim(p_account->>'last_partner_sync_at') <> '' then
    begin
      v_synced_at := (p_account->>'last_partner_sync_at')::timestamptz;
    exception
      when others then
        raise exception 'wallet last_partner_sync_at is invalid'
          using errcode = '22023';
    end;
  else
    v_synced_at := null;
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

  for v_expiry in
    select elem.value
    from pg_catalog.jsonb_array_elements(p_expiries) as elem(value)
  loop
    if pg_catalog.jsonb_typeof(v_expiry) <> 'object' then
      raise exception 'wallet expiry payload is invalid'
        using errcode = '22023';
    end if;
    begin
      v_expiry_id := (v_expiry->>'id')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'wallet expiry id is invalid'
          using errcode = '22023';
    end;
    if v_expiry_id is null or v_expiry_id = any (v_expiry_ids) then
      raise exception 'wallet expiry id is invalid'
        using errcode = '22023';
    end if;
    v_expiry_ids := v_expiry_ids || v_expiry_id;
    v_amount_text := v_expiry->>'amount';
    if v_amount_text is null or v_amount_text !~ '^[0-9]+$' then
      raise exception 'wallet expiry amount is invalid'
        using errcode = '22023';
    end if;
    begin
      v_amount := v_amount_text::bigint;
    exception
      when numeric_value_out_of_range then
        raise exception 'wallet expiry amount is invalid'
          using errcode = '22023';
    end;
    if v_amount > 9999999999 then
      raise exception 'wallet expiry amount is invalid'
        using errcode = '22023';
    end if;
    if pg_catalog.jsonb_exists(v_expiry, 'unit')
      and pg_catalog.btrim(coalesce(v_expiry->>'unit', '')) <> '' then
      if char_length(pg_catalog.btrim(v_expiry->>'unit')) > 64 then
        raise exception 'wallet expiry payload is invalid'
          using errcode = '22023';
      end if;
    end if;
    if pg_catalog.jsonb_typeof(v_expiry->'confirmed') is distinct from 'boolean' then
      raise exception 'wallet expiry confirmed flag is invalid'
        using errcode = '22023';
    end if;
    if pg_catalog.jsonb_exists(v_expiry, 'expires_on')
      and v_expiry->>'expires_on' is not null
      and pg_catalog.btrim(v_expiry->>'expires_on') <> '' then
      if (pg_catalog.jsonb_exists(v_expiry, 'expiry_month') and v_expiry->>'expiry_month' is not null)
        or (pg_catalog.jsonb_exists(v_expiry, 'expiry_year') and v_expiry->>'expiry_year' is not null) then
        raise exception 'wallet expiry must be an exact date or a month and year'
          using errcode = '22023';
      end if;
      begin
        perform (v_expiry->>'expires_on')::date;
      exception
        when others then
          raise exception 'wallet expiry date is invalid'
            using errcode = '22023';
      end;
    else
      if v_expiry->>'expiry_month' is null
        or v_expiry->>'expiry_year' is null
        or v_expiry->>'expiry_month' !~ '^[0-9]+$'
        or v_expiry->>'expiry_year' !~ '^[0-9]+$' then
        raise exception 'wallet expiry must be an exact date or a month and year'
          using errcode = '22023';
      end if;
      v_month := (v_expiry->>'expiry_month')::smallint;
      v_year := (v_expiry->>'expiry_year')::smallint;
      if v_month < 1 or v_month > 12 or v_year < 2000 or v_year > 2100 then
        raise exception 'wallet expiry must be an exact date or a month and year'
          using errcode = '22023';
      end if;
    end if;
  end loop;

  for v_history in
    select elem.value
    from pg_catalog.jsonb_array_elements(p_balance_history) as elem(value)
  loop
    if pg_catalog.jsonb_typeof(v_history) <> 'object' then
      raise exception 'wallet balance history payload is invalid'
        using errcode = '22023';
    end if;
    if pg_catalog.jsonb_exists(v_history, 'id')
      and v_history->>'id' is not null
      and pg_catalog.btrim(v_history->>'id') <> '' then
      begin
        v_history_id := (v_history->>'id')::uuid;
      exception
        when invalid_text_representation then
          raise exception 'wallet balance history id is invalid'
            using errcode = '22023';
      end;
      if v_history_id is null or v_history_id = any (v_history_ids) then
        raise exception 'wallet balance history id is invalid'
          using errcode = '22023';
      end if;
      v_history_ids := v_history_ids || v_history_id;
    end if;
    v_hist_balance_text := v_history->>'balance';
    if v_hist_balance_text is null or v_hist_balance_text !~ '^[0-9]+$' then
      raise exception 'wallet balance history balance is invalid'
        using errcode = '22023';
    end if;
    begin
      v_hist_balance := v_hist_balance_text::bigint;
    exception
      when numeric_value_out_of_range then
        raise exception 'wallet balance history balance is invalid'
          using errcode = '22023';
    end;
    if v_hist_balance > 9999999999 then
      raise exception 'wallet balance history balance is invalid'
        using errcode = '22023';
    end if;
    if v_history->>'balance_date' is null or pg_catalog.btrim(v_history->>'balance_date') = '' then
      raise exception 'wallet balance history date is invalid'
        using errcode = '22023';
    end if;
    begin
      perform (v_history->>'balance_date')::date;
    exception
      when others then
        raise exception 'wallet balance history date is invalid'
          using errcode = '22023';
    end;
    if pg_catalog.jsonb_exists(v_history, 'observed_at')
      and v_history->>'observed_at' is not null
      and pg_catalog.btrim(v_history->>'observed_at') <> '' then
      begin
        perform (v_history->>'observed_at')::timestamptz;
      exception
        when others then
          raise exception 'wallet balance history timestamp is invalid'
            using errcode = '22023';
      end;
    end if;
  end loop;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wallet_account:' || v_account_id::text, 0)
  );

  select *
  into v_existing
  from public.wallet_accounts
  where id = v_account_id
  for update;

  if not found then
    if p_expected_revision <> 0 then
      raise exception 'wallet revision conflict'
        using errcode = '40001';
    end if;
    begin
      insert into public.wallet_accounts (
        id,
        owner_id,
        account_name,
        provider,
        category,
        unit,
        balance,
        tier,
        source,
        balance_origin,
        last_partner_sync_at,
        revision,
        tombstone_at,
        updated_at
      ) values (
        v_account_id,
        v_uid,
        v_name,
        v_provider,
        v_category,
        v_unit,
        v_balance,
        v_tier,
        v_source,
        case when v_source = 'synced' then 'partner' else 'manual' end,
        v_synced_at,
        1,
        null,
        pg_catalog.now()
      );
    exception
      when unique_violation then
        raise exception 'wallet account id is not available'
          using errcode = '42501';
    end;
  else
    if v_existing.owner_id is distinct from v_uid then
      raise exception 'wallet owner mismatch'
        using errcode = '42501';
    end if;
    if v_existing.tombstone_at is not null then
      raise exception 'wallet account deleted'
        using errcode = '40001';
    end if;
    if v_existing.revision <> p_expected_revision then
      raise exception 'wallet revision conflict'
        using errcode = '40001';
    end if;
    v_balance_origin := case
      when v_balance is distinct from v_existing.balance then 'manual'
      else v_existing.balance_origin
    end;
    update public.wallet_accounts
    set account_name = v_name,
        -- Older clients restore unfamiliar catalog programs as custom.
        provider = case
          when v_provider = 'custom' and v_existing.provider in (
            'british-airways', 'cathay-pacific', 'united', 'flying-blue',
            'aeroplan', 'etihad', 'turkish-airlines', 'vietnam-airlines',
            'ihg', 'hilton', 'itc', 'wyndham', 'radisson'
          ) then v_existing.provider
          else v_provider
        end,
        category = v_category,
        unit = v_unit,
        balance = v_balance,
        tier = v_tier,
        source = v_source,
        balance_origin = v_balance_origin,
        last_partner_sync_at = case
          when v_balance is distinct from v_existing.balance then v_existing.last_partner_sync_at
          else greatest(v_existing.last_partner_sync_at, v_synced_at)
        end,
        revision = v_existing.revision + 1,
        tombstone_at = null,
        updated_at = pg_catalog.now()
    where id = v_account_id
      and owner_id = v_uid;
  end if;

  update public.wallet_expiries as e
  set tombstone_at = coalesce(e.tombstone_at, pg_catalog.now()),
      revision = e.revision + 1,
      updated_at = pg_catalog.now()
  where e.owner_id = v_uid
    and e.account_id = v_account_id
    and e.tombstone_at is null
    and not (e.id = any (v_expiry_ids));

  for v_expiry in
    select elem.value
    from pg_catalog.jsonb_array_elements(p_expiries) as elem(value)
  loop
    v_expiry_id := (v_expiry->>'id')::uuid;
    v_amount := (v_expiry->>'amount')::bigint;
    if pg_catalog.jsonb_exists(v_expiry, 'unit')
      and pg_catalog.btrim(coalesce(v_expiry->>'unit', '')) <> '' then
      v_exp_unit := pg_catalog.btrim(v_expiry->>'unit');
    else
      v_exp_unit := v_unit;
    end if;
    v_confirmed := (v_expiry->>'confirmed')::boolean;
    if pg_catalog.jsonb_exists(v_expiry, 'expires_on')
      and v_expiry->>'expires_on' is not null
      and pg_catalog.btrim(v_expiry->>'expires_on') <> '' then
      v_expires_on := (v_expiry->>'expires_on')::date;
      v_month := null;
      v_year := null;
    else
      v_expires_on := null;
      v_month := (v_expiry->>'expiry_month')::smallint;
      v_year := (v_expiry->>'expiry_year')::smallint;
    end if;

    v_row_account_id := null;
    select e.account_id
    into v_row_account_id
    from public.wallet_expiries as e
    where e.id = v_expiry_id
    for update;

    if found then
      if v_row_account_id is distinct from v_account_id then
        raise exception 'wallet expiry id is not available'
          using errcode = '42501';
      end if;
      update public.wallet_expiries
      set amount = v_amount,
          unit = v_exp_unit,
          expires_on = v_expires_on,
          expiry_month = v_month,
          expiry_year = v_year,
          confirmed = v_confirmed,
          revision = revision + 1,
          tombstone_at = null,
          updated_at = pg_catalog.now()
      where id = v_expiry_id
        and owner_id = v_uid
        and account_id = v_account_id;
    else
      begin
        insert into public.wallet_expiries (
          id,
          owner_id,
          account_id,
          amount,
          unit,
          expires_on,
          expiry_month,
          expiry_year,
          confirmed,
          revision,
          tombstone_at,
          updated_at
        ) values (
          v_expiry_id,
          v_uid,
          v_account_id,
          v_amount,
          v_exp_unit,
          v_expires_on,
          v_month,
          v_year,
          v_confirmed,
          1,
          null,
          pg_catalog.now()
        );
      exception
        when unique_violation then
          raise exception 'wallet expiry id is not available'
            using errcode = '42501';
      end;
    end if;
  end loop;

  v_history_ids := '{}';
  for v_history in
    select elem.value
    from pg_catalog.jsonb_array_elements(p_balance_history) as elem(value)
  loop
    if pg_catalog.jsonb_exists(v_history, 'id')
      and v_history->>'id' is not null
      and pg_catalog.btrim(v_history->>'id') <> '' then
      v_history_ids := v_history_ids || (v_history->>'id')::uuid;
    end if;
  end loop;

  update public.wallet_account_balance_history as h
  set tombstone_at = coalesce(h.tombstone_at, pg_catalog.now()),
      revision = h.revision + 1,
      updated_at = pg_catalog.now()
  where h.owner_id = v_uid
    and h.account_id = v_account_id
    and h.tombstone_at is null
    and not (h.id = any (v_history_ids));

  v_ordinal := 0;
  for v_history in
    select elem.value
    from pg_catalog.jsonb_array_elements(p_balance_history) as elem(value)
  loop
    v_hist_balance := (v_history->>'balance')::bigint;
    v_hist_date := (v_history->>'balance_date')::date;
    if pg_catalog.jsonb_exists(v_history, 'observed_at')
      and v_history->>'observed_at' is not null
      and pg_catalog.btrim(v_history->>'observed_at') <> '' then
      v_hist_observed := (v_history->>'observed_at')::timestamptz;
    else
      v_hist_observed := (v_hist_date::timestamp at time zone 'utc');
    end if;
    if pg_catalog.jsonb_exists(v_history, 'id')
      and v_history->>'id' is not null
      and pg_catalog.btrim(v_history->>'id') <> '' then
      v_history_id := (v_history->>'id')::uuid;
    else
      v_history_id := pg_catalog.gen_random_uuid();
    end if;

    v_row_account_id := null;
    select h.account_id
    into v_row_account_id
    from public.wallet_account_balance_history as h
    where h.id = v_history_id
    for update;

    if found then
      if v_row_account_id is distinct from v_account_id then
        raise exception 'wallet balance history id is not available'
          using errcode = '42501';
      end if;
      update public.wallet_account_balance_history
      set balance = v_hist_balance,
          balance_date = v_hist_date,
          observed_at = v_hist_observed,
          ordinal = v_ordinal,
          revision = revision + 1,
          tombstone_at = null,
          updated_at = pg_catalog.now()
      where id = v_history_id
        and owner_id = v_uid
        and account_id = v_account_id;
    else
      begin
        insert into public.wallet_account_balance_history (
          id,
          owner_id,
          account_id,
          balance,
          balance_date,
          observed_at,
          ordinal,
          revision,
          tombstone_at,
          updated_at
        ) values (
          v_history_id,
          v_uid,
          v_account_id,
          v_hist_balance,
          v_hist_date,
          v_hist_observed,
          v_ordinal,
          1,
          null,
          pg_catalog.now()
        );
      exception
        when unique_violation then
          raise exception 'wallet balance history id is not available'
            using errcode = '42501';
      end;
    end if;
    v_ordinal := v_ordinal + 1;
  end loop;

  return libremiles_private.wallet_account_snapshot(v_uid, v_account_id);
end;
$$;

revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from public;
revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from anon;
revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from authenticated;
grant execute on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) to authenticated;

do $wallet_fn_grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from service_role';
  end if;
end
$wallet_fn_grants$;

reset role;
revoke create on schema public from libremiles_wallet_rpc;
revoke libremiles_wallet_rpc from current_user;
