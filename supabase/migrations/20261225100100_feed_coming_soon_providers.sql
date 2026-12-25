-- Allow Feed stories to reference the expanded Wallet catalog, including
-- programs that are listed as coming soon. Bank programs are not supported.

do $feed_provider_ids$
declare
  cname text;
begin
  select con.conname
    into cname
  from pg_catalog.pg_constraint as con
  join pg_catalog.pg_class as rel on rel.oid = con.conrelid
  join pg_catalog.pg_namespace as nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'libremiles_feed'
    and rel.relname = 'stories'
    and con.contype = 'c'
    and pg_catalog.pg_get_constraintdef(con.oid) like '%provider_ids%';

  if cname is null then
    raise exception 'feed stories provider_ids check was not found';
  end if;

  execute format('alter table libremiles_feed.stories drop constraint %I', cname);
end
$feed_provider_ids$;

update libremiles_feed.stories
set provider_ids = array(
  select pid
  from pg_catalog.unnest(provider_ids) as pid
  where pid <> all (array['hdfc','axis','amex','sbi','icici','hsbc']::text[])
)
where provider_ids && array['hdfc','axis','amex','sbi','icici','hsbc']::text[];

do $feed_provider_ids_remaining$
begin
  if exists (
    select 1
    from libremiles_feed.stories
    where cardinality(provider_ids) < 1
  ) then
    raise exception 'feed story provider_ids became empty after removing bank programs';
  end if;
end
$feed_provider_ids_remaining$;

alter table libremiles_feed.stories
  add constraint stories_provider_ids_check check (
    cardinality(provider_ids) between 1 and 8 and array_ndims(provider_ids) = 1
    and provider_ids <@ array['air-india','indigo','marriott','singapore-airlines','qatar-airways','virgin-atlantic','british-airways','cathay-pacific','united','flying-blue','aeroplan','etihad','turkish-airlines','vietnam-airlines','ihg','hilton','itc','wyndham','radisson','emirates','accor']::text[]
  );
