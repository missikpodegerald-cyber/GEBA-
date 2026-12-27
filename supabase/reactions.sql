-- Réactions aux publications (déjà appliqué sur le projet Supabase de GEBA)
alter table public.post_likes add column if not exists reaction text not null default 'like'
  check (reaction in ('like','love','care','haha','wow','sad','angry'));
drop policy if exists likes_update on public.post_likes;
create policy likes_update on public.post_likes for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_see_post(post_id));
