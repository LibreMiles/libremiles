-- Disposable membership-identity checks. Never run against a developer database.
begin;

insert into auth.users (id) values
  ('84500000-0000-4000-8000-000000000001'),
  ('84500000-0000-4000-8000-000000000002');

do $$
declare
  v_owner uuid := '84500000-0000-4000-8000-000000000001';
  v_other uuid := '84500000-0000-4000-8000-000000000002';
  v_account uuid := '84500000-0000-4000-8000-000000000011';
  v_legacy uuid := '84500000-0000-4000-8000-000000000012';
  v_unobserved uuid := '84500000-0000-4000-8000-000000000013';
  v_hash text := repeat('a', 64);
  v_other_hash text := repeat('b', 64);
  v_observed timestamptz := '2026-12-25T08:00:00.000Z';
  v_snapshot jsonb;
  v_match jsonb;
  v_stored text;
  v_account_count integer;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', v_owner::text, true);

  perform public.wallet_write_account(
    v_owner,
    0,
    pg_catalog.jsonb_build_object(
      'id', v_account,
      'account_name', 'British Airways Club',
      'provider', 'british-airways',
      'category', 'airline',
      'unit', 'Avios',
      'balance', 12345,
      'source', 'synced',
      'last_partner_sync_at', '2026-12-25T08:00:00.000Z'
    ),
    '[]'::jsonb,
    '[]'::jsonb
  );

  v_snapshot := public.wallet_restore(v_owner);
  if v_snapshot::text like '%identity_hash%' or v_snapshot::text like '%syncMemberKey%' then
    raise exception 'restore exposed a membership verifier';
  end if;

  perform public.wallet_write_account(
    v_owner,
    0,
    pg_catalog.jsonb_build_object(
      'id', v_unobserved,
      'account_name', 'Qatar Airways Privilege Club',
      'provider', 'qatar-airways',
      'category', 'airline',
      'unit', 'Avios',
      'balance', 50,
      'source', 'synced'
    ),
    '[]'::jsonb,
    '[]'::jsonb
  );
  begin
    perform public.wallet_enroll_membership(v_owner, v_unobserved, 'qatar-airways', v_hash, v_observed);
    raise exception 'enrollment accepted a row with no fresh partner observation';
  exception
    when invalid_parameter_value then
      null;
    when insufficient_privilege then
      null;
  end;

  begin
    perform public.wallet_enroll_membership(v_owner, v_account, 'british-airways', v_hash, '2026-12-24T08:00:00.000Z');
    raise exception 'enrollment accepted a stale observation timestamp';
  exception
    when invalid_parameter_value then
      null;
    when insufficient_privilege then
      null;
  end;

  perform public.wallet_enroll_membership(v_owner, v_account, 'british-airways', v_hash, v_observed);
  perform public.wallet_enroll_membership(v_owner, v_account, 'british-airways', v_hash, v_observed);
  select identity_hash
    into v_stored
    from libremiles_private.wallet_membership_identity
   where owner_id = v_owner
     and account_id = v_account;
  if v_stored is null or v_stored = v_hash then
    raise exception 'the server stored the client membership key directly';
  end if;
  v_snapshot := public.wallet_restore(v_owner);
  if v_snapshot::text like '%identity_hash%' or v_snapshot::text like v_hash or v_snapshot::text like v_stored then
    raise exception 'restore exposed the enrolled membership verifier';
  end if;
  if not exists (
    select 1 from pg_catalog.jsonb_array_elements(v_snapshot->'accounts') as account(row)
    where account.row->>'id' = v_account::text and account.row->>'membership_enrolled' = 'true'
  ) then
    raise exception 'restore did not report that a membership verifier is enrolled';
  end if;
  if v_snapshot::text like '%12345678%' then
    raise exception 'restore leaked a raw membership id';
  end if;

  v_match := public.wallet_match_membership(v_owner, v_account, 'british-airways', v_hash);
  if v_match::text like v_stored then
    raise exception 'server match returned the stored membership verifier';
  end if;
  if (v_match->>'matched') is distinct from 'true' then
    raise exception 'server match rejected the enrolled membership';
  end if;
  if v_match::text like v_hash then
    raise exception 'server match returned the membership verifier';
  end if;

  v_match := public.wallet_match_membership(v_owner, v_account, 'british-airways', v_other_hash);
  if (v_match->>'matched') is distinct from 'false' then
    raise exception 'server match accepted a different membership';
  end if;

  begin
    perform public.wallet_enroll_membership(v_owner, v_account, 'british-airways', v_other_hash, v_observed);
    raise exception 'a different membership hash was accepted';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    perform public.wallet_match_membership(v_owner, v_account, 'emirates', v_hash);
    raise exception 'a provider mismatch was accepted';
  exception
    when insufficient_privilege then
      null;
    when invalid_parameter_value then
      null;
  end;

  perform public.wallet_delete_account(v_owner, v_account, 1);
  select pg_catalog.count(*)
    into v_account_count
    from public.wallet_accounts
   where owner_id = v_owner
     and id = v_account;
  if v_account_count is distinct from 1 then
    raise exception 'deletion removed the canonical wallet row instead of tombstoning it';
  end if;
  v_snapshot := public.wallet_restore(v_owner);
  if v_snapshot::text like '%identity_hash%' or v_snapshot::text like v_hash then
    raise exception 'tombstone restore exposed a membership verifier';
  end if;
  begin
    perform public.wallet_enroll_membership(v_owner, v_account, 'british-airways', v_hash, v_observed);
    raise exception 'a tombstoned row was enrolled';
  exception
    when no_data_found then
      null;
    when insufficient_privilege then
      null;
  end;
  begin
    perform public.wallet_match_membership(v_owner, v_account, 'british-airways', v_hash);
    raise exception 'a tombstoned row was matched';
  exception
    when no_data_found then
      null;
    when insufficient_privilege then
      null;
  end;
  select pg_catalog.count(*)
    into v_account_count
    from public.wallet_accounts
   where owner_id = v_owner
     and id = v_account
     and tombstone_at is null;
  if v_account_count is distinct from 0 then
    raise exception 'a refused tombstone match recreated the wallet row';
  end if;

  perform public.wallet_write_account(
    v_owner,
    0,
    pg_catalog.jsonb_build_object(
      'id', v_legacy,
      'account_name', 'British Airways Club',
      'provider', 'british-airways',
      'category', 'airline',
      'unit', 'Avios',
      'balance', 222,
      'source', 'synced',
      'last_partner_sync_at', '2026-12-25T08:00:00.000Z'
    ),
    '[]'::jsonb,
    '[]'::jsonb
  );
  insert into libremiles_private.wallet_membership_legacy (owner_id, account_id)
  values (v_owner, v_legacy);
  begin
    perform public.wallet_enroll_membership(v_owner, v_legacy, 'british-airways', v_hash, v_observed);
    raise exception 'a legacy row was enrolled from an asserted key';
  exception
    when insufficient_privilege then
      null;
  end;

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', v_other, 'role', 'authenticated')::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.wallet_match_membership(v_owner, v_legacy, 'british-airways', v_hash);
    raise exception 'an owner change during match was accepted';
  exception
    when insufficient_privilege then
      null;
    when no_data_found then
      null;
  end;
  begin
    perform public.wallet_enroll_membership(v_other, v_legacy, 'british-airways', v_hash, v_observed);
    raise exception 'another owner enrolled a foreign wallet row';
  exception
    when insufficient_privilege then
      null;
    when no_data_found then
      null;
  end;
  begin
    perform public.wallet_write_account(
      v_owner,
      0,
      pg_catalog.jsonb_build_object(
        'id', v_legacy,
        'account_name', 'British Airways Club',
        'provider', 'british-airways',
        'category', 'airline',
        'unit', 'Avios',
        'balance', 999,
        'source', 'synced',
        'last_partner_sync_at', '2026-12-25T09:00:00.000Z'
      ),
      '[]'::jsonb,
      '[]'::jsonb
    );
    raise exception 'an owner change during write was accepted';
  exception
    when insufficient_privilege then
      null;
    when no_data_found then
      null;
  end;
end
$$;

rollback;
