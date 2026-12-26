-- ---------- Publications du mur ----------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  text text check (char_length(text) <= 500),
  photo text check (char_length(photo) <= 130000 and photo like 'data:image/jpeg;base64,%'),
  audience text not null default 'public' check (audience in ('public', 'friends')),
  video jsonb,
  poster text,
  created_at timestamptz not null default now()
);
create index on public.posts (author_id, created_at desc);

create table public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (post_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  from_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);

create function public.can_see_post(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts
    where id = p
      and (audience = 'public' or author_id = auth.uid() or public.is_friend(author_id, auth.uid()))
  );
$$;

-- ---------- Statuts de 24 h ----------
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  kind text not null check (kind in ('text', 'photo', 'video')),
  text text check (char_length(text) between 1 and 150),
  bg text check (bg ~ '^#[0-9a-fA-F]{6}$'),
  photo text check (char_length(photo) <= 130000 and photo like 'data:image/jpeg;base64,%'),
  video jsonb,
  created_at timestamptz not null default now()
);
create index on public.stories (author_id, created_at desc);

-- ---------- Groupes ----------
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_name text not null,
  name text not null check (char_length(name) between 1 and 60),
  about text not null check (char_length(about) between 1 and 150),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (group_id, user_id)
);

create table public.group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  text text check (char_length(text) between 1 and 500),
  photo text check (char_length(photo) <= 130000 and photo like 'data:image/jpeg;base64,%'),
  created_at timestamptz not null default now(),
  check (text is not null or photo is not null)
);

create function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid());
$$;

create function public.is_group_owner(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.groups where id = g and owner_id = auth.uid());
$$;

-- Le créateur devient automatiquement le premier membre
create function public.add_owner_as_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.group_members (group_id, user_id) values (new.id, new.owner_id);
  return new;
end $$;
create trigger groups_owner_member after insert on public.groups
  for each row execute function public.add_owner_as_member();

-- ---------- Emplois ----------
create table public.pros (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('recruteur', 'candidat')),
  headline text not null default '' check (char_length(headline) <= 80),
  skills text not null default '' check (char_length(skills) <= 300)
);

create table public.seekers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  headline text not null default '' check (char_length(headline) <= 80),
  skills text not null default '' check (char_length(skills) <= 300),
  place text not null default '' check (char_length(place) <= 60),
  text text not null default '' check (char_length(text) <= 300),
  created_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  company text not null check (char_length(company) between 1 and 100),
  place text not null check (char_length(place) between 1 and 100),
  type text not null,
  text text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table public.applications (
  job_id uuid not null references public.jobs (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  job_owner uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  headline text not null default '',
  skills text not null default '',
  message text not null check (char_length(message) between 1 and 1000),
  status text not null default 'Envoyée' check (status in ('Envoyée', 'Acceptée', 'Refusée')),
  created_at timestamptz not null default now(),
  primary key (job_id, candidate_id)
);

-- Le propriétaire de l'offre est toujours celui de l'offre (pas de fausse valeur)
create function public.fill_application_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select author_id into new.job_owner from public.jobs where id = new.job_id;
  if new.job_owner is null then raise exception 'offre introuvable'; end if;
  if new.job_owner = new.candidate_id then raise exception 'on ne postule pas à sa propre offre'; end if;
  return new;
end $$;
create trigger applications_owner before insert on public.applications
  for each row execute function public.fill_application_owner();
