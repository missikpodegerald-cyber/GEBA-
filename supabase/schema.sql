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

-- ---------- Notifications, blocages, signalements, validation ----------
create table public.notifs (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,  -- destinataire
  from_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  kind text not null check (kind in ('like', 'comment')),
  post_id uuid,
  text text check (char_length(text) <= 100),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  name text not null default 'Membre' check (char_length(name) <= 50),
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table public.reports (
  reporter_id uuid not null references auth.users (id) on delete cascade,
  post_id uuid not null,
  post_author uuid not null,
  reason text not null check (reason in ('spam', 'insulte', 'choquant', 'autre')),
  name text not null default '' check (char_length(name) <= 50),
  excerpt text check (char_length(excerpt) <= 150),
  created_at timestamptz not null default now(),
  primary key (reporter_id, post_id)
);

create table public.verified (
  user_id uuid primary key references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  by uuid
);

create table public.verifreq (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 50),
  phone text not null check (char_length(phone) <= 20),
  code text not null check (code ~ '^[0-9]{6}$'),
  created_at timestamptz not null default now()
);

-- =====================================================================
-- SÉCURITÉ : on active RLS partout, puis on ouvre au cas par cas
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.profiles_private enable row level security;
alter table public.avatars enable row level security;
alter table public.presence enable row level security;
alter table public.friend_requests enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.stories enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_posts enable row level security;
alter table public.pros enable row level security;
alter table public.seekers enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.notifs enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.verified enable row level security;
alter table public.verifreq enable row level security;

-- Profils : tout membre connecté les lit, sauf les profils masqués
-- (visibles seulement pour moi-même ou quelqu'un avec qui j'ai une demande d'ami)
create policy profiles_read on public.profiles for select to authenticated
  using (not hidden or id = auth.uid() or public.has_request(id, auth.uid()) or public.is_admin());
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_delete on public.profiles for delete to authenticated
  using (id = auth.uid() or public.is_admin());

create policy private_all on public.profiles_private for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy avatars_read on public.avatars for select to authenticated using (true);
create policy avatars_write on public.avatars for insert to authenticated with check (user_id = auth.uid());
create policy avatars_update on public.avatars for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy avatars_delete on public.avatars for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Présence : moi, ou mes amis si j'ai laissé "visible"
create policy presence_read on public.presence for select to authenticated
  using (user_id = auth.uid() or (visible and public.is_friend(user_id, auth.uid())));
create policy presence_insert on public.presence for insert to authenticated with check (user_id = auth.uid());
create policy presence_update on public.presence for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy presence_delete on public.presence for delete to authenticated using (user_id = auth.uid());

-- Demandes d'ami
create policy fr_read on public.friend_requests for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());
create policy fr_insert on public.friend_requests for insert to authenticated
  with check (
    from_id = auth.uid() and status = 'pending'
    and public.profile_exists(to_id)
    and not exists (select 1 from public.friend_requests r where r.from_id = to_id and r.to_id = from_id)
  );
create policy fr_accept on public.friend_requests for update to authenticated
  using (to_id = auth.uid() and status = 'pending')
  with check (to_id = auth.uid() and status = 'accepted');
create policy fr_delete on public.friend_requests for delete to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or public.is_admin());

-- Messagerie
create policy chats_read on public.chats for select to authenticated
  using (auth.uid() in (user_a, user_b));
create policy chats_insert on public.chats for insert to authenticated
  with check (auth.uid() in (user_a, user_b) and public.is_friend(user_a, user_b) and last_from = auth.uid());
create policy chats_update on public.chats for update to authenticated
  using (auth.uid() in (user_a, user_b) and public.is_friend(user_a, user_b))
  with check (auth.uid() in (user_a, user_b));

create policy messages_read on public.messages for select to authenticated using (public.in_chat(chat_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (from_id = auth.uid() and public.in_chat(chat_id));
-- les messages ne sont ni modifiables ni supprimables (aucune politique update/delete)

-- Publications
create policy posts_read on public.posts for select to authenticated
  using (audience = 'public' or author_id = auth.uid() or public.is_friend(author_id, auth.uid()));
create policy posts_insert on public.posts for insert to authenticated with check (author_id = auth.uid());
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());

create policy likes_read on public.post_likes for select to authenticated using (public.can_see_post(post_id));
create policy likes_insert on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy likes_delete on public.post_likes for delete to authenticated using (user_id = auth.uid());

create policy comments_read on public.comments for select to authenticated using (public.can_see_post(post_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (from_id = auth.uid() and public.can_see_post(post_id));
create policy comments_delete on public.comments for delete to authenticated
  using (from_id = auth.uid()
         or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
         or public.is_admin());

-- Statuts : moi et mes amis
create policy stories_read on public.stories for select to authenticated
  using (author_id = auth.uid() or public.is_friend(author_id, auth.uid()));
create policy stories_insert on public.stories for insert to authenticated with check (author_id = auth.uid());
create policy stories_delete on public.stories for delete to authenticated using (author_id = auth.uid());

-- Groupes publics
create policy groups_read on public.groups for select to authenticated using (true);
create policy groups_insert on public.groups for insert to authenticated with check (owner_id = auth.uid());
create policy groups_delete on public.groups for delete to authenticated
  using (owner_id = auth.uid() or public.is_admin());

create policy gm_read on public.group_members for select to authenticated using (true);
create policy gm_join on public.group_members for insert to authenticated with check (user_id = auth.uid());
create policy gm_leave_or_kick on public.group_members for delete to authenticated
  using (user_id = auth.uid() or public.is_group_owner(group_id));

create policy gp_read on public.group_posts for select to authenticated using (true);
create policy gp_insert on public.group_posts for insert to authenticated
  with check (from_id = auth.uid() and public.is_group_member(group_id));
create policy gp_delete on public.group_posts for delete to authenticated
  using (from_id = auth.uid() or public.is_group_owner(group_id) or public.is_admin());

-- Emplois
create policy pros_read on public.pros for select to authenticated using (true);
create policy pros_write on public.pros for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy seekers_read on public.seekers for select to authenticated using (true);
create policy seekers_write on public.seekers for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy jobs_read on public.jobs for select to authenticated using (true);
create policy jobs_insert on public.jobs for insert to authenticated with check (author_id = auth.uid());
create policy jobs_delete on public.jobs for delete to authenticated using (author_id = auth.uid());

create policy apps_read on public.applications for select to authenticated
  using (candidate_id = auth.uid() or job_owner = auth.uid());
create policy apps_insert on public.applications for insert to authenticated
  with check (candidate_id = auth.uid() and status = 'Envoyée');
create policy apps_decide on public.applications for update to authenticated
  using (job_owner = auth.uid()) with check (job_owner = auth.uid());
create policy apps_delete on public.applications for delete to authenticated
  using (candidate_id = auth.uid() or job_owner = auth.uid());

-- Notifications : je lis les miennes ; j'en envoie en mon nom seulement
create policy notifs_read on public.notifs for select to authenticated using (user_id = auth.uid());
create policy notifs_insert on public.notifs for insert to authenticated
  with check (from_id = auth.uid() and user_id <> auth.uid());
create policy notifs_delete on public.notifs for delete to authenticated using (user_id = auth.uid());

create policy blocks_all on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

-- Signalements : tout membre en crée ; seul l'administrateur les lit et les traite
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy reports_read on public.reports for select to authenticated using (public.is_admin());
create policy reports_delete on public.reports for delete to authenticated using (public.is_admin());

-- Validation des comptes
create policy verified_read on public.verified for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy verified_insert on public.verified for insert to authenticated with check (public.is_admin());
create policy verified_delete on public.verified for delete to authenticated using (public.is_admin());

create policy verifreq_read on public.verifreq for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy verifreq_insert on public.verifreq for insert to authenticated with check (user_id = auth.uid());
create policy verifreq_update on public.verifreq for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy verifreq_delete on public.verifreq for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- =====================================================================
-- Droits d'accès : seuls les membres connectés ("authenticated") utilisent l'API.
-- (Utile car l'option "Grant API access to new tables automatically" est décochée.)
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on public.admins from authenticated;   -- personne ne lit la liste des administrateurs
