-- Correctifs de sécurité (déjà appliqués sur le projet Supabase de GEBA)

-- 1) Demandes d'amis croisées : refusées si l'autre personne m'a déjà écrit
drop policy if exists fr_insert on public.friend_requests;
create policy fr_insert on public.friend_requests for insert to authenticated
  with check (
    from_id = auth.uid() and status = 'pending' and public.profile_exists(to_id)
    and not exists (select 1 from public.friend_requests r where r.from_id = friend_requests.to_id and r.to_id = friend_requests.from_id)
  );

-- 2) Biographie vraiment privée : la colonne bio n'est lisible que par la fonction get_bio
revoke select on public.profiles from authenticated;
grant select (id, name, country, first_name, last_name, hidden, bio_private, created_at) on public.profiles to authenticated;

create or replace function public.get_bio(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.bio from public.profiles p
  where p.id = uid
    and (uid = auth.uid() or public.is_admin()
         or ((not p.hidden or public.has_request(uid, auth.uid()))
             and (not p.bio_private or public.is_friend(uid, auth.uid()))));
$$;
revoke execute on function public.get_bio(uuid) from public, anon;
grant execute on function public.get_bio(uuid) to authenticated;

-- 3) Droits inutiles retirés (TRUNCATE, REFERENCES, TRIGGER ne servent pas à l'API)
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
