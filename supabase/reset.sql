-- Efface UNIQUEMENT les tables et fonctions de GEBA (projet neuf : aucune donnée perdue).
-- À exécuter UNE fois si un essai précédent de schema.sql a laissé des morceaux ("already exists").
drop table if exists
  public.verifreq, public.verified, public.reports, public.blocks, public.notifs,
  public.applications, public.jobs, public.seekers, public.pros,
  public.group_posts, public.group_members, public.groups,
  public.stories, public.comments, public.post_likes, public.posts,
  public.messages, public.chats, public.friend_requests,
  public.presence, public.avatars, public.profiles_private, public.profiles, public.admins
cascade;
drop function if exists
  public.is_admin(), public.is_friend(uuid, uuid), public.profile_exists(uuid),
  public.has_request(uuid, uuid), public.in_chat(uuid), public.can_see_post(uuid),
  public.is_group_member(uuid), public.is_group_owner(uuid),
  public.add_owner_as_member(), public.fill_application_owner()
cascade;
