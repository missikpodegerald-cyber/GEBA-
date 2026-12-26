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
