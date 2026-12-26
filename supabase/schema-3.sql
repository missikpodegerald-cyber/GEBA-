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
