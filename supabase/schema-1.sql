-- =====================================================================
-- GEBA : structure Supabase (PostgreSQL) + règles de sécurité (RLS)
-- Équivalent des règles Firestore. À coller dans Supabase :
--   Tableau de bord > SQL Editor > New query > coller > Run
-- Les vidéos, et les photos lourdes, iront ensuite dans Supabase Storage.
-- =====================================================================

-- ---------- Outils ----------
create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
-- personne ne lit ni n'écrit "admins" depuis l'application (aucune politique)

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- Profils ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 50),
  country text not null default '' check (char_length(country) <= 50),
  first_name text check (char_length(first_name) <= 50),
  last_name text check (char_length(last_name) <= 50),
  bio text check (char_length(bio) <= 200),
  hidden boolean not null default false,
  bio_private boolean not null default false,
  created_at timestamptz not null default now()
);

-- Données privées : le propriétaire seulement (même l'administrateur n'y a pas accès)
create table public.profiles_private (
  id uuid primary key references auth.users (id) on delete cascade,
  birth date not null check (birth >= date '1900-01-01' and birth <= (current_date - interval '13 years')),
  gender text not null default '' check (gender in ('', 'femme', 'homme', 'autre')),
  contact_email text not null default '' check (char_length(contact_email) <= 100)
);

create table public.avatars (
  user_id uuid primary key references auth.users (id) on delete cascade,
  photo text check (char_length(photo) <= 30000 and photo like 'data:image/jpeg;base64,%'),
  cover text check (char_length(cover) <= 90000 and cover like 'data:image/jpeg;base64,%'),
  check (photo is not null or cover is not null)
);

create table public.presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_active timestamptz not null default now(),
  visible boolean not null default true
);

-- ---------- Amis ----------
create table public.friend_requests (
  from_id uuid not null references auth.users (id) on delete cascade,
  to_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  message text check (char_length(message) between 1 and 150),
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);

-- Deux personnes sont amies si une demande "accepted" existe dans un sens ou l'autre
create function public.is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friend_requests
    where status = 'accepted'
      and ((from_id = a and to_id = b) or (from_id = b and to_id = a))
  );
$$;

create function public.profile_exists(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = u);
$$;

create function public.has_request(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friend_requests
    where (from_id = a and to_id = b) or (from_id = b and to_id = a)
  );
$$;

-- ---------- Messagerie ----------
create table public.chats (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  last_text text not null check (char_length(last_text) between 1 and 100),
  last_from uuid not null,
  last_at timestamptz not null default now(),
  seen_a timestamptz,
  seen_b timestamptz,
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats (id) on delete cascade,
  from_id uuid not null references auth.users (id) on delete cascade,
  text text check (char_length(text) between 1 and 500),
  photo text check (char_length(photo) <= 130000 and photo like 'data:image/jpeg;base64,%'),
  audio text check (char_length(audio) <= 200000 and audio like 'data:audio/%'),
  audio_sec numeric check (audio_sec between 1 and 60),
  created_at timestamptz not null default now(),
  check (text is not null or photo is not null or audio is not null),
  check (audio_sec is null or audio is not null)
);
create index on public.messages (chat_id, created_at desc);

create function public.in_chat(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.chats
    where id = c and auth.uid() in (user_a, user_b) and public.is_friend(user_a, user_b)
  );
$$;
