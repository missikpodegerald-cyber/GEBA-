-- Les statuts ne sont lisibles que pendant 24 h, par leur auteur et ses amis.
-- (Déjà appliqué sur le projet Supabase de GEBA.)
drop policy if exists stories_read on public.stories;
create policy stories_read on public.stories for select to authenticated
  using ((author_id = auth.uid() or public.is_friend(author_id, auth.uid())) and created_at > now() - interval '24 hours');
create index if not exists stories_created_at_idx on public.stories (created_at desc);
