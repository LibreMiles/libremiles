-- Owner-private wallet. Cloud tables hold the owner profile, account name,
-- provider, category, unit, balance, tier, source, last_partner_sync_at,
-- exact date or month/year, confirmed vs estimated expiry, and per-account
-- balance history with the partner observation timestamp.
-- Profile theme defaults to the system appearance. Hide-balance is not stored.
-- No membership ids, notes, tokens, credentials, provider match keys, or raw payloads.
-- Clients may select their own rows. Direct writes are revoked. Mutations go through
-- security-definer RPCs owned by libremiles_wallet_rpc (NOLOGIN, NOBYPASSRLS), which
-- remains subject to owner row level security.

do $wallet_role$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'libremiles_wallet_rpc') then
    create role libremiles_wallet_rpc
      noinherit
      nologin
      nobypassrls
      nosuperuser
      nocreatedb
      nocreaterole
      noreplication
      connection limit 0;
  end if;
end
$wallet_role$;

comment on role libremiles_wallet_rpc is
  'NOLOGIN NOBYPASSRLS owner of wallet RPCs. Subject to wallet owner RLS. Not granted to client roles.';

create schema if not exists libremiles_private;

revoke all on schema libremiles_private from public;

create table public.wallet_profile (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  theme text not null default 'system',
  expiry_reminders boolean not null default true,
  sync_issues boolean not null default true,
  monthly_summary boolean not null default false,
  revision bigint not null default 1,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint wallet_profile_theme_chk check (theme in ('light', 'dark', 'system')),
  constraint wallet_profile_revision_chk check (revision >= 1)
);

comment on table public.wallet_profile is
  'Owner wallet profile. Theme defaults to the system appearance. Hide-balance is not stored.';

comment on column public.wallet_profile.revision is
  'Optimistic concurrency counter. Starts at 1 and increments on each successful write. A write whose expected revision does not match is rejected.';

create table public.wallet_accounts (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  account_name text not null,
  provider text not null,
  category text not null,
  unit text not null,
  balance bigint not null,
  tier text,
  source text not null,
  balance_origin text not null default 'manual',
  last_partner_sync_at timestamptz,
  revision bigint not null default 1,
  tombstone_at timestamptz,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint wallet_accounts_owner_id_id_key unique (owner_id, id),
  constraint wallet_accounts_name_chk check (char_length(pg_catalog.btrim(account_name)) between 1 and 200),
  constraint wallet_accounts_provider_chk check (provider in (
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
  )),
  constraint wallet_accounts_category_chk check (category in ('airline', 'hotel', 'card', 'other')),
  constraint wallet_accounts_unit_chk check (char_length(pg_catalog.btrim(unit)) between 1 and 64),
  constraint wallet_accounts_balance_chk check (balance >= 0 and balance <= 9999999999),
  constraint wallet_accounts_tier_chk check (
    tier is null or char_length(pg_catalog.btrim(tier)) between 1 and 80
  ),
  constraint wallet_accounts_source_chk check (source in ('manual', 'synced', 'demo')),
  constraint wallet_accounts_balance_origin_chk check (balance_origin in ('partner', 'manual')),
  constraint wallet_accounts_revision_chk check (revision >= 1)
);

create index wallet_accounts_owner_id_idx
  on public.wallet_accounts (owner_id);

-- Different devices can assign different row IDs before either restores.
-- Serialize the provider slot via uniqueness, never by mixing unknown memberships.
create unique index wallet_accounts_active_synced_provider_uq
  on public.wallet_accounts (owner_id, provider)
  where source = 'synced' and tombstone_at is null and provider in (
    'air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines',
    'qatar-airways', 'virgin-atlantic', 'emirates', 'british-airways'
  );

comment on column public.wallet_accounts.last_partner_sync_at is
  'Timestamp of the latest successful partner observation for this account. Applies to any partner, not only airlines.';

comment on column public.wallet_accounts.revision is
  'Optimistic concurrency counter. Starts at 1 and increments on each successful write. A write whose expected revision does not match is rejected.';

create table public.wallet_expiries (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null,
  amount bigint not null,
  unit text not null,
  expires_on date,
  expiry_month smallint,
  expiry_year smallint,
  confirmed boolean not null,
  revision bigint not null default 1,
  tombstone_at timestamptz,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint wallet_expiries_owner_account_fkey
    foreign key (owner_id, account_id)
    references public.wallet_accounts (owner_id, id)
    on delete cascade,
  constraint wallet_expiries_amount_chk check (amount >= 0 and amount <= 9999999999),
  constraint wallet_expiries_unit_chk check (char_length(pg_catalog.btrim(unit)) between 1 and 64),
  constraint wallet_expiries_month_chk check (expiry_month is null or expiry_month between 1 and 12),
  constraint wallet_expiries_year_chk check (expiry_year is null or expiry_year between 2000 and 2100),
  constraint wallet_expiries_shape_chk check (
    (
      expires_on is not null
      and expiry_month is null
      and expiry_year is null
    )
    or (
      expires_on is null
      and expiry_month is not null
      and expiry_year is not null
    )
  ),
  constraint wallet_expiries_revision_chk check (revision >= 1)
);

create index wallet_expiries_owner_account_idx
  on public.wallet_expiries (owner_id, account_id);

comment on column public.wallet_expiries.expires_on is
  'Exact calendar expiry date. Null when the expiry is month/year only.';

comment on column public.wallet_expiries.confirmed is
  'True when the expiry is confirmed. False when it is estimated.';

create table public.wallet_account_balance_history (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null,
  balance bigint not null,
  balance_date date not null,
  observed_at timestamptz not null,
  ordinal smallint not null default 0,
  revision bigint not null default 1,
  tombstone_at timestamptz,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint wallet_account_balance_history_owner_account_fkey
    foreign key (owner_id, account_id)
    references public.wallet_accounts (owner_id, id)
    on delete cascade,
  constraint wallet_account_balance_history_balance_chk check (balance >= 0 and balance <= 9999999999),
  constraint wallet_account_balance_history_ordinal_chk check (ordinal >= 0 and ordinal < 1000),
  constraint wallet_account_balance_history_revision_chk check (revision >= 1)
);

create index wallet_account_balance_history_owner_account_idx
  on public.wallet_account_balance_history (owner_id, account_id);

create index wallet_account_balance_history_owner_account_observed_idx
  on public.wallet_account_balance_history (owner_id, account_id, observed_at);

comment on table public.wallet_account_balance_history is
  'Per-account balance observations. Home uses the latest observed_at; the partner page lists every row by that timestamp.';

comment on column public.wallet_account_balance_history.balance_date is
  'Original calendar date from the client. Stored as a date so it is not shifted to a timestamp.';

comment on column public.wallet_account_balance_history.observed_at is
  'Timestamp when this balance was observed from the partner website or recorded locally.';

create function libremiles_private.wallet_reject_direct_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user is distinct from 'libremiles_wallet_rpc' then
    if tg_op = 'DELETE'
      and pg_catalog.pg_trigger_depth() > 1
      and not exists (select from auth.users as owner_user where owner_user.id = old.owner_id)
    then
      return old;
    end if;
    raise exception 'direct wallet writes are not permitted'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function libremiles_private.wallet_reject_direct_write() from public;

create function libremiles_private.current_auth_uid()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid();
$$;

revoke all on function libremiles_private.current_auth_uid() from public;

grant usage on schema libremiles_private to libremiles_wallet_rpc;

grant execute on function libremiles_private.wallet_reject_direct_write() to libremiles_wallet_rpc;
grant execute on function libremiles_private.current_auth_uid() to libremiles_wallet_rpc;


create trigger wallet_profile_reject_direct_write
  before insert or update or delete on public.wallet_profile
  for each row
  execute function libremiles_private.wallet_reject_direct_write();

create trigger wallet_accounts_reject_direct_write
  before insert or update or delete on public.wallet_accounts
  for each row
  execute function libremiles_private.wallet_reject_direct_write();

create trigger wallet_expiries_reject_direct_write
  before insert or update or delete on public.wallet_expiries
  for each row
  execute function libremiles_private.wallet_reject_direct_write();

create trigger wallet_account_balance_history_reject_direct_write
  before insert or update or delete on public.wallet_account_balance_history
  for each row
  execute function libremiles_private.wallet_reject_direct_write();

alter table public.wallet_profile enable row level security;
alter table public.wallet_profile force row level security;
alter table public.wallet_accounts enable row level security;
alter table public.wallet_accounts force row level security;
alter table public.wallet_expiries enable row level security;
alter table public.wallet_expiries force row level security;
alter table public.wallet_account_balance_history enable row level security;
alter table public.wallet_account_balance_history force row level security;

create policy wallet_profile_select_owner
  on public.wallet_profile
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy wallet_profile_rpc_owner
  on public.wallet_profile
  for all
  to libremiles_wallet_rpc
  using (owner_id = (select libremiles_private.current_auth_uid()))
  with check (owner_id = (select libremiles_private.current_auth_uid()));

create policy wallet_accounts_select_owner
  on public.wallet_accounts
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy wallet_accounts_rpc_owner
  on public.wallet_accounts
  for all
  to libremiles_wallet_rpc
  using (owner_id = (select libremiles_private.current_auth_uid()))
  with check (owner_id = (select libremiles_private.current_auth_uid()));

create policy wallet_expiries_select_owner
  on public.wallet_expiries
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy wallet_expiries_rpc_owner
  on public.wallet_expiries
  for all
  to libremiles_wallet_rpc
  using (owner_id = (select libremiles_private.current_auth_uid()))
  with check (owner_id = (select libremiles_private.current_auth_uid()));

create policy wallet_account_balance_history_select_owner
  on public.wallet_account_balance_history
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy wallet_account_balance_history_rpc_owner
  on public.wallet_account_balance_history
  for all
  to libremiles_wallet_rpc
  using (owner_id = (select libremiles_private.current_auth_uid()))
  with check (owner_id = (select libremiles_private.current_auth_uid()));

revoke all privileges on table public.wallet_profile from public;
revoke all privileges on table public.wallet_accounts from public;
revoke all privileges on table public.wallet_expiries from public;
revoke all privileges on table public.wallet_account_balance_history from public;

revoke all privileges on table public.wallet_profile from anon;
revoke all privileges on table public.wallet_accounts from anon;
revoke all privileges on table public.wallet_expiries from anon;
revoke all privileges on table public.wallet_account_balance_history from anon;

revoke all privileges on table public.wallet_profile from authenticated;
revoke all privileges on table public.wallet_accounts from authenticated;
revoke all privileges on table public.wallet_expiries from authenticated;
revoke all privileges on table public.wallet_account_balance_history from authenticated;

grant select on table public.wallet_profile to authenticated;
grant select on table public.wallet_accounts to authenticated;
grant select on table public.wallet_expiries to authenticated;
grant select on table public.wallet_account_balance_history to authenticated;

grant select, insert, update on table public.wallet_profile to libremiles_wallet_rpc;
grant select, insert, update on table public.wallet_accounts to libremiles_wallet_rpc;
grant select, insert, update on table public.wallet_expiries to libremiles_wallet_rpc;
grant select, insert, update on table public.wallet_account_balance_history to libremiles_wallet_rpc;

do $wallet_grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all privileges on table public.wallet_profile from service_role';
    execute 'revoke all privileges on table public.wallet_accounts from service_role';
    execute 'revoke all privileges on table public.wallet_expiries from service_role';
    execute 'revoke all privileges on table public.wallet_account_balance_history from service_role';
    execute 'grant select on table public.wallet_profile to service_role';
    execute 'grant select on table public.wallet_accounts to service_role';
    execute 'grant select on table public.wallet_expiries to service_role';
    execute 'grant select on table public.wallet_account_balance_history to service_role';
  end if;
end
$wallet_grants$;

create function libremiles_private.wallet_owner_snapshot(p_owner_id uuid)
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
      from public.wallet_account_balance_history as h
      where h.owner_id = p_owner_id
    ), '[]'::jsonb)
  );
$$;


create function libremiles_private.wallet_account_snapshot(p_owner_id uuid, p_account_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'account', (
      select pg_catalog.jsonb_build_object(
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
        'updated_at', a.updated_at
      )
      from public.wallet_accounts as a
      where a.owner_id = p_owner_id
        and a.id = p_account_id
    ),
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
        order by e.id
      )
      from public.wallet_expiries as e
      where e.owner_id = p_owner_id
        and e.account_id = p_account_id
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
        order by h.observed_at, h.ordinal, h.balance_date, h.id
      )
      from public.wallet_account_balance_history as h
      where h.owner_id = p_owner_id
        and h.account_id = p_account_id
    ), '[]'::jsonb)
  );
$$;

create function libremiles_private.wallet_parse_observation_time(p_raw text)
returns timestamptz
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_text text := pg_catalog.btrim(coalesce(p_raw, ''));
  v_ts timestamptz;
begin
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:?[0-9]{2})$' then
    raise exception 'wallet observation timestamp is invalid'
      using errcode = '22023';
  end if;
  begin
    v_ts := v_text::timestamptz;
  exception
    when others then
      raise exception 'wallet observation timestamp is invalid'
        using errcode = '22023';
  end;
  if v_ts > pg_catalog.clock_timestamp() + interval '10 minutes' then
    raise exception 'wallet observation timestamp is implausibly future'
      using errcode = '22023';
  end if;
  return v_ts;
end;
$$;

-- Merges one successful partner balance observation onto the current account.
-- The absolute observed_at wins, not upload order or the caller's base revision.
-- Every applied observation appends a history row, including unchanged balances.
-- Only balance, last_partner_sync_at, and a new history row change. Tombstones
-- and manual balance edits are left untouched. Older and equal times are no-ops.
create function libremiles_private.wallet_apply_partner_balance(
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
  elsif v_existing.last_partner_sync_at is not null
    and v_observed <= v_existing.last_partner_sync_at then
    v_reason := 'older_or_equal';
  else
    v_reason := 'newer';
    v_applied := true;
    update public.wallet_accounts
    set balance = v_balance,
        last_partner_sync_at = v_observed,
        balance_origin = 'partner',
        revision = revision + 1,
        updated_at = pg_catalog.now()
    where id = v_account_id
      and owner_id = p_owner_id
      and tombstone_at is null;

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
      pg_catalog.gen_random_uuid(),
      p_owner_id,
      v_account_id,
      v_balance,
      (v_observed at time zone 'utc')::date,
      v_observed,
      coalesce((
        select max(h.ordinal) + 1
        from public.wallet_account_balance_history as h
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


revoke all on function libremiles_private.wallet_owner_snapshot(uuid) from public;
revoke all on function libremiles_private.wallet_account_snapshot(uuid, uuid) from public;
revoke all on function libremiles_private.wallet_parse_observation_time(text) from public;
revoke all on function libremiles_private.wallet_apply_partner_balance(uuid, jsonb) from public;
grant execute on function libremiles_private.wallet_owner_snapshot(uuid) to libremiles_wallet_rpc;
grant execute on function libremiles_private.wallet_account_snapshot(uuid, uuid) to libremiles_wallet_rpc;
grant execute on function libremiles_private.wallet_parse_observation_time(text) to libremiles_wallet_rpc;
grant execute on function libremiles_private.wallet_apply_partner_balance(uuid, jsonb) to libremiles_wallet_rpc;

grant libremiles_wallet_rpc to current_user;
grant usage, create on schema public to libremiles_wallet_rpc;
set role libremiles_wallet_rpc;

create function public.wallet_write_profile(
  p_owner_id uuid,
  p_expected_revision bigint,
  p_theme text,
  p_expiry_reminders boolean,
  p_sync_issues boolean,
  p_monthly_summary boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
  v_row public.wallet_profile%rowtype;
  v_theme text;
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
  if p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'wallet revision conflict'
      using errcode = '40001';
  end if;
  if p_expiry_reminders is null
    or p_sync_issues is null
    or p_monthly_summary is null then
    raise exception 'wallet profile payload is invalid'
      using errcode = '22023';
  end if;
  v_theme := pg_catalog.btrim(coalesce(p_theme, ''));
  if v_theme not in ('light', 'dark', 'system') then
    raise exception 'wallet theme is invalid'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wallet_profile:' || v_uid::text, 0)
  );

  select *
  into v_row
  from public.wallet_profile
  where owner_id = v_uid
  for update;

  if not found then
    if p_expected_revision <> 0 then
      raise exception 'wallet revision conflict'
        using errcode = '40001';
    end if;
    insert into public.wallet_profile (
      owner_id,
      theme,
      expiry_reminders,
      sync_issues,
      monthly_summary,
      revision,
      updated_at
    ) values (
      v_uid,
      v_theme,
      p_expiry_reminders,
      p_sync_issues,
      p_monthly_summary,
      1,
      pg_catalog.now()
    );
  else
    if v_row.revision <> p_expected_revision then
      raise exception 'wallet revision conflict'
        using errcode = '40001';
    end if;
    update public.wallet_profile
    set theme = v_theme,
        expiry_reminders = p_expiry_reminders,
        sync_issues = p_sync_issues,
        monthly_summary = p_monthly_summary,
        revision = v_row.revision + 1,
        updated_at = pg_catalog.now()
    where owner_id = v_uid;
  end if;

  return pg_catalog.jsonb_build_object(
    'profile', libremiles_private.wallet_owner_snapshot(v_uid)->'profile'
  );
end;
$$;

create function public.wallet_restore(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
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
  return libremiles_private.wallet_owner_snapshot(v_uid);
end;
$$;

create function public.wallet_write_account(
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
  v_conflicting_constraint text;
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
  v_child_prefix text;
  v_initial_expiry_id uuid;
  v_full_expiry_id uuid;
  v_existing_expiry_id uuid;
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
  v_enrichment boolean;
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
  v_enrichment := coalesce(p_account->'partner_observation_enrichment' = 'true'::jsonb, false);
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

  if v_enrichment then
    if not found or v_existing.tombstone_at is not null then
      raise exception 'wallet account unavailable for partner enrichment'
        using errcode = '40001';
    end if;
    if v_existing.owner_id is distinct from v_uid then
      raise exception 'wallet owner mismatch'
        using errcode = '42501';
    end if;
    -- Compare under the same lock used by writes and tombstones. Delayed
    -- metadata must never replace a different observation or manual balance.
    if v_existing.provider is distinct from v_provider
      or v_existing.balance_origin is distinct from 'partner'
      or v_existing.balance is distinct from v_balance
      or v_synced_at is null
      or v_existing.last_partner_sync_at is distinct from v_synced_at then
      return libremiles_private.wallet_account_snapshot(v_uid, v_account_id);
    end if;
    if v_existing.revision <> p_expected_revision then
      raise exception 'wallet revision conflict'
        using errcode = '40001';
    end if;
    update public.wallet_accounts
    set tier = coalesce(v_tier, tier),
        revision = revision + 1,
        updated_at = pg_catalog.now()
    where id = v_account_id and owner_id = v_uid;
  elsif not found then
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
        get stacked diagnostics v_conflicting_constraint = CONSTRAINT_NAME;
        if v_conflicting_constraint = 'wallet_accounts_active_synced_provider_uq' then
          raise exception 'A synced account for this partner is already in your Wallet.'
            using errcode = 'LM001';
        end if;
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
    and not v_enrichment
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

    -- BA and Qatar report one confirmed, whole-balance expiry. The initial
    -- and historical full writers used different IDs for that same first
    -- child slot. Reuse an attributable live row instead of adding a second.
    if v_enrichment and v_provider in ('british-airways', 'qatar-airways')
      and v_confirmed and v_expires_on is not null and v_amount = v_balance
      and v_exp_unit = v_existing.unit then
      v_child_prefix := pg_catalog.replace(v_account_id::text, '-', '');
      -- Mirror uuidFromSha256Hex's UUID version and variant normalization.
      v_child_prefix := pg_catalog.substr(v_child_prefix, 1, 12) || '8'
        || pg_catalog.substr(v_child_prefix, 14, 3)
        || pg_catalog.substr('89ab', (pg_catalog.strpos('0123456789abcdef',
          pg_catalog.substr(v_child_prefix, 17, 1)) - 1) % 4 + 1, 1)
        || pg_catalog.substr(v_child_prefix, 18, 11);
      v_initial_expiry_id := (v_child_prefix || '0001')::uuid;
      v_full_expiry_id := (pg_catalog.substr(v_child_prefix, 1, 27) || '00001')::uuid;
      if v_expiry_id in (v_initial_expiry_id, v_full_expiry_id) then
        select e.id into v_existing_expiry_id
        from public.wallet_expiries as e
        where e.owner_id = v_uid and e.account_id = v_account_id
          and e.id in (v_initial_expiry_id, v_full_expiry_id)
          and e.tombstone_at is null and e.confirmed
          and e.expires_on is not null and e.unit = v_exp_unit
        order by (e.id = v_full_expiry_id) desc
        limit 1;
        if found then
          v_expiry_id := v_existing_expiry_id;
          -- Only the alternate ID for this same partner slot can be retired.
          update public.wallet_expiries as e
          set tombstone_at = pg_catalog.now(),
              revision = e.revision + 1,
              updated_at = pg_catalog.now()
          where e.owner_id = v_uid and e.account_id = v_account_id
            and e.id in (v_initial_expiry_id, v_full_expiry_id)
            and e.id <> v_expiry_id
            and e.tombstone_at is null and e.confirmed
            and e.expires_on is not null and e.unit = v_exp_unit;
        end if;
      end if;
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

  if v_enrichment then
    return libremiles_private.wallet_account_snapshot(v_uid, v_account_id);
  end if;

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


create function public.wallet_delete_account(
  p_owner_id uuid,
  p_account_id uuid,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_uid uuid;
  v_existing public.wallet_accounts%rowtype;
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
  if p_account_id is null or p_expected_revision is null or p_expected_revision < 1 then
    raise exception 'wallet revision conflict'
      using errcode = '40001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wallet_account:' || p_account_id::text, 0)
  );

  select *
  into v_existing
  from public.wallet_accounts
  where id = p_account_id
    and owner_id = v_uid
  for update;

  if not found then
    raise exception 'wallet account not found'
      using errcode = 'P0002';
  end if;
  if v_existing.owner_id is distinct from v_uid then
    raise exception 'wallet owner mismatch'
      using errcode = '42501';
  end if;
  if v_existing.tombstone_at is not null then
    if v_existing.revision = p_expected_revision then
      return libremiles_private.wallet_account_snapshot(v_uid, p_account_id);
    end if;
    raise exception 'wallet revision conflict'
      using errcode = '40001';
  end if;
  if v_existing.revision <> p_expected_revision then
    raise exception 'wallet revision conflict'
      using errcode = '40001';
  end if;

  update public.wallet_expiries
  set tombstone_at = pg_catalog.now(),
      revision = revision + 1,
      updated_at = pg_catalog.now()
  where owner_id = v_uid
    and account_id = p_account_id
    and tombstone_at is null;

  update public.wallet_account_balance_history
  set tombstone_at = pg_catalog.now(),
      revision = revision + 1,
      updated_at = pg_catalog.now()
  where owner_id = v_uid
    and account_id = p_account_id
    and tombstone_at is null;

  update public.wallet_accounts
  set tombstone_at = pg_catalog.now(),
      revision = revision + 1,
      updated_at = pg_catalog.now()
  where id = p_account_id
    and owner_id = v_uid
    and tombstone_at is null;

  return libremiles_private.wallet_account_snapshot(v_uid, p_account_id);
end;
$$;


revoke all on function public.wallet_restore(uuid) from public;
revoke all on function public.wallet_write_profile(uuid, bigint, text, boolean, boolean, boolean) from public;
revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from public;
revoke all on function public.wallet_delete_account(uuid, uuid, bigint) from public;

revoke all on function public.wallet_restore(uuid) from anon;
revoke all on function public.wallet_write_profile(uuid, bigint, text, boolean, boolean, boolean) from anon;
revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from anon;
revoke all on function public.wallet_delete_account(uuid, uuid, bigint) from anon;

revoke all on function public.wallet_restore(uuid) from authenticated;
revoke all on function public.wallet_write_profile(uuid, bigint, text, boolean, boolean, boolean) from authenticated;
revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from authenticated;
revoke all on function public.wallet_delete_account(uuid, uuid, bigint) from authenticated;

grant execute on function public.wallet_restore(uuid) to authenticated;
grant execute on function public.wallet_write_profile(uuid, bigint, text, boolean, boolean, boolean) to authenticated;
grant execute on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.wallet_delete_account(uuid, uuid, bigint) to authenticated;

do $wallet_fn_grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.wallet_restore(uuid) from service_role';
    execute 'revoke all on function public.wallet_write_profile(uuid, bigint, text, boolean, boolean, boolean) from service_role';
    execute 'revoke all on function public.wallet_write_account(uuid, bigint, jsonb, jsonb, jsonb) from service_role';
    execute 'revoke all on function public.wallet_delete_account(uuid, uuid, bigint) from service_role';
  end if;
end
$wallet_fn_grants$;

reset role;
revoke create on schema public from libremiles_wallet_rpc;
revoke libremiles_wallet_rpc from current_user;
