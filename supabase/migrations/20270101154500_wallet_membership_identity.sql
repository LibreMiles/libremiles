-- Private membership verifiers for cross-device Link on this device.
-- Restore never returns the verifier. Raw membership IDs, cookies, and partner
-- sessions stay off the cloud Wallet. Client parsing is not provider attestation.

create table libremiles_private.wallet_membership_identity (
  owner_id uuid not null,
  account_id uuid not null,
  identity_hash text not null,
  enrolled_at timestamptz not null default pg_catalog.now(),
  primary key (owner_id, account_id),
  constraint wallet_membership_identity_account_fk
    foreign key (owner_id, account_id)
    references public.wallet_accounts (owner_id, id)
    on delete cascade,
  constraint wallet_membership_identity_hash_chk
    check (identity_hash ~ '^[a-f0-9]{64}$')
);

comment on table libremiles_private.wallet_membership_identity is
  'Owner-private server-scoped membership verifiers. Never stores the client membership key, raw member IDs, or partner sessions.';

create table libremiles_private.wallet_membership_legacy (
  owner_id uuid not null,
  account_id uuid not null,
  primary key (owner_id, account_id),
  constraint wallet_membership_legacy_account_fk
    foreign key (owner_id, account_id)
    references public.wallet_accounts (owner_id, id)
    on delete cascade
);

comment on table libremiles_private.wallet_membership_legacy is
  'Synced Wallet rows that existed before a trusted membership verifier. They stay view-only.';

create table libremiles_private.wallet_membership_secret (
  singleton boolean primary key default true,
  secret text not null,
  constraint wallet_membership_secret_singleton_chk check (singleton),
  constraint wallet_membership_secret_format_chk check (secret ~ '^[a-f0-9]{64}$')
);

comment on table libremiles_private.wallet_membership_secret is
  'Server-only secret used to scope membership verifiers. Never granted to client roles.';

insert into libremiles_private.wallet_membership_secret (singleton, secret)
values (
  true,
  pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text || ':' || pg_catalog.gen_random_uuid()::text,
        'UTF8'
      )
    ),
    'hex'
  )
);

insert into libremiles_private.wallet_membership_legacy (owner_id, account_id)
select owner_id, id
  from public.wallet_accounts
 where source = 'synced';

revoke all on table libremiles_private.wallet_membership_identity from public;
revoke all on table libremiles_private.wallet_membership_identity from anon;
revoke all on table libremiles_private.wallet_membership_identity from authenticated;
revoke all on table libremiles_private.wallet_membership_legacy from public;
revoke all on table libremiles_private.wallet_membership_legacy from anon;
revoke all on table libremiles_private.wallet_membership_legacy from authenticated;
revoke all on table libremiles_private.wallet_membership_secret from public;
revoke all on table libremiles_private.wallet_membership_secret from anon;
revoke all on table libremiles_private.wallet_membership_secret from authenticated;

grant usage on schema libremiles_private to libremiles_wallet_rpc;
grant select, insert, update on table libremiles_private.wallet_membership_identity to libremiles_wallet_rpc;
grant select on table libremiles_private.wallet_membership_legacy to libremiles_wallet_rpc;
grant select on table libremiles_private.wallet_membership_secret to libremiles_wallet_rpc;

create or replace function libremiles_private.wallet_owner_snapshot(p_owner_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'owner_id', p_owner_id,
    'profile', (
      select pg_catalog.jsonb_build_object(
        'owner_id', p.owner_id,
        'theme', p.theme,
        'expiry_reminders', p.expiry_reminders,
        'sync_issues', p.sync_issues,
        'monthly_summary', p.monthly_summary,
        'revision', p.revision,
        'updated_at', p.updated_at
      )
      from public.wallet_profile as p
      where p.owner_id = p_owner_id
    ),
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
          'last_partner_sync_at', a.last_partner_sync_at,
          'revision', a.revision,
          'tombstone_at', a.tombstone_at,
          'updated_at', a.updated_at,
          'membership_enrolled', (i.identity_hash is not null)
        )
        order by a.id
      )
      from public.wallet_accounts as a
      left join libremiles_private.wallet_membership_identity as i
        on i.owner_id = a.owner_id
       and i.account_id = a.id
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
      from public.wallet_account_balance_history as h
      where h.owner_id = p_owner_id
    ), '[]'::jsonb)
  );
$$;

create function libremiles_private.wallet_lock_membership_account(
  p_owner_id uuid,
  p_account_id uuid,
  p_provider text
)
returns public.wallet_accounts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_account public.wallet_accounts%rowtype;
begin
  if p_owner_id is null or p_account_id is null or p_provider is null or pg_catalog.btrim(p_provider) = '' then
    raise exception 'wallet membership identity is invalid'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wallet_account:' || p_account_id::text, 0)
  );

  select *
    into v_account
    from public.wallet_accounts
   where id = p_account_id
     and owner_id = p_owner_id
   for update;
  if not found then
    raise exception 'wallet account not found'
      using errcode = 'P0002';
  end if;
  if v_account.tombstone_at is not null then
    raise exception 'wallet account not found'
      using errcode = 'P0002';
  end if;
  if v_account.provider is distinct from p_provider then
    raise exception 'wallet membership provider mismatch'
      using errcode = '42501';
  end if;
  if v_account.source is distinct from 'synced' then
    raise exception 'wallet membership enrollment requires a synced account'
      using errcode = '22023';
  end if;
  return v_account;
end;
$$;

revoke all on function libremiles_private.wallet_lock_membership_account(uuid, uuid, text) from public;
grant execute on function libremiles_private.wallet_lock_membership_account(uuid, uuid, text) to libremiles_wallet_rpc;

create function libremiles_private.wallet_membership_verifier(
  p_owner_id uuid,
  p_account_id uuid,
  p_provider text,
  p_identity_hash text
)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_secret text;
begin
  if p_owner_id is null or p_account_id is null or p_provider is null or pg_catalog.btrim(p_provider) = ''
     or p_identity_hash is null or p_identity_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'wallet membership identity is invalid'
      using errcode = '22023';
  end if;

  select secret
    into v_secret
    from libremiles_private.wallet_membership_secret
   where singleton;
  if v_secret is null then
    raise exception 'wallet membership verifier is unavailable'
      using errcode = '55000';
  end if;

  return pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        v_secret || ':' || p_owner_id::text || ':' || p_provider || ':' || p_account_id::text || ':' || p_identity_hash,
        'UTF8'
      )
    ),
    'hex'
  );
end;
$$;

revoke all on function libremiles_private.wallet_membership_verifier(uuid, uuid, text, text) from public;
grant execute on function libremiles_private.wallet_membership_verifier(uuid, uuid, text, text) to libremiles_wallet_rpc;

grant libremiles_wallet_rpc to current_user;
grant usage, create on schema public to libremiles_wallet_rpc;
set role libremiles_wallet_rpc;

create function public.wallet_enroll_membership(
  p_owner_id uuid,
  p_account_id uuid,
  p_provider text,
  p_identity_hash text,
  p_observed_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
  v_account public.wallet_accounts%rowtype;
  v_existing text;
  v_verifier text;
  v_written integer;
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
  if p_identity_hash is null or p_identity_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'wallet membership identity is invalid'
      using errcode = '22023';
  end if;

  v_account := libremiles_private.wallet_lock_membership_account(v_uid, p_account_id, p_provider);
  if p_observed_at is null
     or v_account.last_partner_sync_at is null
     or v_account.last_partner_sync_at is distinct from p_observed_at then
    raise exception 'wallet membership enrollment requires the fresh original-device observation'
      using errcode = '22023';
  end if;

  v_verifier := libremiles_private.wallet_membership_verifier(
    v_uid,
    p_account_id,
    p_provider,
    p_identity_hash
  );

  select identity_hash
    into v_existing
    from libremiles_private.wallet_membership_identity
   where owner_id = v_uid
     and account_id = p_account_id;

  if v_existing is not null and v_existing is distinct from v_verifier then
    raise exception 'wallet membership identity mismatch'
      using errcode = '42501';
  end if;

  if v_existing is null then
    if exists (
      select 1
        from libremiles_private.wallet_membership_legacy
       where owner_id = v_uid
         and account_id = p_account_id
    ) then
      raise exception 'wallet membership legacy enrollment requires original-device proof'
        using errcode = '42501';
    end if;

    insert into libremiles_private.wallet_membership_identity (owner_id, account_id, identity_hash)
    values (v_uid, p_account_id, v_verifier)
    on conflict (owner_id, account_id) do nothing;
    get diagnostics v_written = row_count;
  else
    v_written := 1;
  end if;

  select identity_hash
    into v_existing
    from libremiles_private.wallet_membership_identity
   where owner_id = v_uid
     and account_id = p_account_id;
  if v_existing is distinct from v_verifier then
    raise exception 'wallet membership identity mismatch'
      using errcode = '42501';
  end if;
  if v_written is distinct from 1 and v_existing is distinct from v_verifier then
    raise exception 'wallet membership identity mismatch'
      using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'account_id', p_account_id,
    'enrolled', true
  );
end;
$$;

create function public.wallet_match_membership(
  p_owner_id uuid,
  p_account_id uuid,
  p_provider text,
  p_identity_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
  v_existing text;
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
  if p_identity_hash is null or p_identity_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'wallet membership identity is invalid'
      using errcode = '22023';
  end if;

  perform libremiles_private.wallet_lock_membership_account(v_uid, p_account_id, p_provider);

  select identity_hash
    into v_existing
    from libremiles_private.wallet_membership_identity
   where owner_id = v_uid
     and account_id = p_account_id;

  return pg_catalog.jsonb_build_object(
    'account_id', p_account_id,
    'matched', v_existing is not distinct from libremiles_private.wallet_membership_verifier(
      v_uid,
      p_account_id,
      p_provider,
      p_identity_hash
    )
  );
end;
$$;

revoke all on function public.wallet_enroll_membership(uuid, uuid, text, text, timestamptz) from public;
revoke all on function public.wallet_enroll_membership(uuid, uuid, text, text, timestamptz) from anon;
revoke all on function public.wallet_enroll_membership(uuid, uuid, text, text, timestamptz) from authenticated;
grant execute on function public.wallet_enroll_membership(uuid, uuid, text, text, timestamptz) to authenticated;
revoke all on function public.wallet_match_membership(uuid, uuid, text, text) from public;
revoke all on function public.wallet_match_membership(uuid, uuid, text, text) from anon;
revoke all on function public.wallet_match_membership(uuid, uuid, text, text) from authenticated;
grant execute on function public.wallet_match_membership(uuid, uuid, text, text) to authenticated;

do $wallet_fn_grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.wallet_enroll_membership(uuid, uuid, text, text, timestamptz) from service_role';
    execute 'revoke all on function public.wallet_match_membership(uuid, uuid, text, text) from service_role';
  end if;
end
$wallet_fn_grants$;

reset role;
revoke create on schema public from libremiles_wallet_rpc;
revoke libremiles_wallet_rpc from current_user;
