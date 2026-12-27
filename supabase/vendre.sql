-- GEBA : espace vendeurs (Vendre)
-- Seuls les membres vérifiés par l'administrateur publient. Tous les membres connectés lisent.
-- Si l'administrateur retire la vérification d'un vendeur, ses annonces disparaissent des listes.

create or replace function public.is_verified(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.verified where user_id = u)
$$;
revoke execute on function public.is_verified(uuid) from public, anon;
grant execute on function public.is_verified(uuid) to authenticated;

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  seller_name text not null check (char_length(seller_name) between 1 and 50),
  title text not null check (char_length(title) between 1 and 100),
  price numeric(12,0) check (price is null or (price >= 0 and price <= 1000000000)),
  category text not null default 'Autre' check (char_length(category) between 1 and 30),
  place text not null check (char_length(place) between 1 and 100),
  text text not null check (char_length(text) between 1 and 1000),
  contact text check (contact is null or contact ~ '^[0-9]{8,15}$'),
  photo text check (photo is null or (char_length(photo) <= 130000 and photo like 'data:image/jpeg;base64,%')),
  has_photo boolean generated always as (photo is not null) stored,
  created_at timestamptz not null default now()
);
create index listings_created_idx on public.listings (created_at desc);
alter table public.listings enable row level security;

create policy listings_read on public.listings for select
  using (public.is_verified(seller_id) or seller_id = auth.uid() or public.is_admin());
create policy listings_insert on public.listings for insert
  with check (seller_id = auth.uid() and public.is_verified(auth.uid()));
create policy listings_delete on public.listings for delete
  using (seller_id = auth.uid() or public.is_admin());

create table public.listing_reports (
  listing_id uuid not null references public.listings(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (listing_id, reporter_id)
);
alter table public.listing_reports enable row level security;
create policy lreports_insert on public.listing_reports for insert with check (reporter_id = auth.uid());
create policy lreports_read on public.listing_reports for select using (public.is_admin());
create policy lreports_delete on public.listing_reports for delete using (public.is_admin());

grant select, insert, delete on public.listings to authenticated;
grant select, insert, delete on public.listing_reports to authenticated;
