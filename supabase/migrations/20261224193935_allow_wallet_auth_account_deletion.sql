-- Auth hard deletion reaches the owner-private tables through their existing
-- foreign keys. Allow only a nested DELETE for an owner already removed from
-- auth.users; ordinary table writes still must use the Wallet RPC role.
create or replace function libremiles_private.wallet_reject_direct_write()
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
