-- Feed items: curated miles/points news, identical for every user.
-- Personalisation (For You matching) happens on-device against the local
-- wallet, so this table holds no user data and reads carry no identity
-- beyond the anon/authenticated role.
--
-- Access model:
--   * anon + authenticated may SELECT published items only (RLS).
--   * No client INSERT/UPDATE/DELETE. Publishing is done by maintainers
--     via the Supabase dashboard / SQL editor / a service-role script that
--     runs outside the app. The service-role key must never ship in a client.
--   * Drafts and archived items are invisible to clients.

create table public.feed_items (
  id text primary key,
  kind text not null,
  title text not null,
  summary text not null,
  body jsonb not null default '[]'::jsonb,
  provider_ids text[] not null,
  provider_name text not null,
  tag text not null,
  published_at date not null,
  ends_at date,
  verified_at date not null,
  source_url text not null,
  source_name text not null,
  art_type text not null default 'route',
  card_label text,
  transfer_note text,
  correction_note text,
  status text not null default 'draft',
  schema_version integer not null default 1,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),

  constraint feed_items_id_chk
    check (id ~ '^[a-z0-9][a-z0-9-]{2,80}$'),
  constraint feed_items_kind_chk
    check (kind in ('transfer-bonus', 'devaluation', 'offer', 'policy',
                    'card-benefit', 'award-note')),
  constraint feed_items_title_chk
    check (char_length(pg_catalog.btrim(title)) between 1 and 120),
  constraint feed_items_summary_chk
    check (char_length(pg_catalog.btrim(summary)) between 1 and 600),
  constraint feed_items_body_chk
    check (jsonb_typeof(body) = 'array' and jsonb_array_length(body) between 1 and 8),
  constraint feed_items_provider_ids_chk
    check (cardinality(provider_ids) between 1 and 4
           and provider_ids <@ array[
             'air-india', 'indigo', 'marriott', 'singapore-airlines',
             'hdfc', 'axis', 'accor', 'amex', 'emirates', 'custom'
           ]::text[]),
  constraint feed_items_dates_chk
    check (ends_at is null or ends_at >= published_at),
  constraint feed_items_source_url_chk
    check (source_url ~ '^https://'),
  constraint feed_items_art_type_chk
    check (art_type in ('wing', 'card-pink', 'card-blue', 'hotel', 'route')),
  constraint feed_items_status_chk
    check (status in ('draft', 'published', 'archived')),
  constraint feed_items_schema_version_chk
    check (schema_version >= 1)
);

comment on table public.feed_items is
  'Curated miles/points news. Same payload for every user; For You matching is on-device. Clients read published rows only; publishing is maintainer-only outside the app.';

create index feed_items_published_idx
  on public.feed_items (published_at desc)
  where status = 'published';

create index feed_items_ends_idx
  on public.feed_items (ends_at)
  where status = 'published' and ends_at is not null;

create index feed_items_provider_ids_idx
  on public.feed_items using gin (provider_ids)
  where status = 'published';

-- Keep updated_at honest on maintainer edits (corrections).
create or replace function public.feed_items_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

create trigger feed_items_touch_updated_at
  before update on public.feed_items
  for each row execute function public.feed_items_touch_updated_at();

alter table public.feed_items enable row level security;

revoke all on table public.feed_items from public;
revoke all on table public.feed_items from anon;
revoke all on table public.feed_items from authenticated;

grant select on table public.feed_items to anon;
grant select on table public.feed_items to authenticated;

create policy feed_items_public_read_published
  on public.feed_items
  for select
  to anon, authenticated
  using (status = 'published');

-- No insert/update/delete policies for anon/authenticated on purpose:
-- writes happen with the service role from maintainer tooling only.
