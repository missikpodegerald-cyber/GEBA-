// =====================================================
// GEBA - Publications, j'aime et commentaires avec Supabase
// Mode basique : on ne demande PAS la colonne "photo" (elle est lourde).
// La photo se télécharge seulement quand le membre la touche.
// =====================================================
import { sb } from "./supabase-auth.js";

function fail(error) { if (error) throw error; }

const BASE_COLS = "id,author_id,name,text,audience,created_at,has_photo";

// Fil d'actualité : les règles de sécurité ne renvoient que les publications visibles
export async function loadFeed(me, { basic = false, limit = 20, before = null } = {}) {
  let q = sb.from("posts").select(basic ? BASE_COLS : BASE_COLS + ",photo")
    .order("created_at", { ascending: false }).limit(limit);
  if (before) q = q.lt("created_at", before);
  const r = await q;
  fail(r.error);
  const posts = r.data || [];
  const ids = posts.map((p) => p.id);
  const likes = {}, mine = {}, counts = {}, comments = {};
  if (ids.length) {
    const l = await sb.from("post_likes").select("post_id,user_id,reaction").in("post_id", ids);
    fail(l.error);
    (l.data || []).forEach((x) => {
      const t = x.reaction || "like";
      likes[x.post_id] = (likes[x.post_id] || 0) + 1;
      (counts[x.post_id] = counts[x.post_id] || {})[t] = ((counts[x.post_id] || {})[t] || 0) + 1;
      if (x.user_id === me) mine[x.post_id] = t;
    });
    const c = await sb.from("comments").select("post_id").in("post_id", ids);
    fail(c.error);
    (c.data || []).forEach((x) => { comments[x.post_id] = (comments[x.post_id] || 0) + 1; });
  }
  return posts.map((p) => ({ ...p, likes: likes[p.id] || 0, liked: !!mine[p.id], mine: mine[p.id] || null, counts: counts[p.id] || {}, comments: comments[p.id] || 0 }));
}

export async function getPostPhoto(id) {
  const r = await sb.from("posts").select("photo").eq("id", id).maybeSingle();
  fail(r.error);
  return r.data && r.data.photo ? r.data.photo : "";
}

export async function createPost(me, name, text, audience, photo) {
  const clean = String(text || "").trim().slice(0, 500);
  if (!clean && !photo) throw new Error("Écrivez un texte ou ajoutez une photo.");
  const row = { author_id: me, name: String(name || "Membre").slice(0, 50), text: clean, audience: audience === "friends" ? "friends" : "public" };
  if (photo) row.photo = photo;
  const r = await sb.from("posts").insert(row).select(BASE_COLS).single();
  fail(r.error);
  return { ...r.data, photo: photo || undefined, likes: 0, liked: false, mine: null, counts: {}, comments: 0 };
}

export async function deletePost(id) {
  const r = await sb.from("posts").delete().eq("id", id);
  fail(r.error);
}

// Réactions : like, love, care, haha, wow, sad, angry
export const REACTIONS = [
  { k: "like", e: "👍", l: "J'aime" }, { k: "love", e: "❤️", l: "J'adore" }, { k: "care", e: "🥰", l: "Solidaire" },
  { k: "haha", e: "😆", l: "Haha" }, { k: "wow", e: "😮", l: "Wouah" }, { k: "sad", e: "😢", l: "Triste" }, { k: "angry", e: "😡", l: "En colère" },
];

// type = une réaction, ou null pour la retirer
export async function setReaction(me, postId, type) {
  if (type) {
    if (!REACTIONS.some((x) => x.k === type)) throw new Error("Réaction inconnue.");
    const r = await sb.from("post_likes").upsert({ post_id: postId, user_id: me, reaction: type }, { onConflict: "post_id,user_id" });
    fail(r.error);
  } else {
    const r = await sb.from("post_likes").delete().eq("post_id", postId).eq("user_id", me);
    fail(r.error);
  }
}

export const setLike = (me, postId, on) => setReaction(me, postId, on ? "like" : null);

// Réaction de chaque personne sur ces publications : { "postId|userId": "love", ... }
export async function reactionsOf(postIds) {
  if (!postIds.length) return {};
  const r = await sb.from("post_likes").select("post_id,user_id,reaction").in("post_id", postIds);
  fail(r.error);
  const out = {};
  (r.data || []).forEach((x) => { out[x.post_id + "|" + x.user_id] = x.reaction || "like"; });
  return out;
}

export async function loadComments(postId) {
  const r = await sb.from("comments").select("id,from_id,name,text,created_at")
    .eq("post_id", postId).order("created_at", { ascending: true });
  fail(r.error);
  return r.data || [];
}

export async function addComment(me, name, postId, text) {
  const clean = String(text || "").trim().slice(0, 500);
  if (!clean) throw new Error("Écrivez un commentaire.");
  const r = await sb.from("comments").insert({ post_id: postId, from_id: me, name: String(name || "Membre").slice(0, 50), text: clean })
    .select("id,from_id,name,text,created_at").single();
  fail(r.error);
  return r.data;
}

export async function deleteComment(id) {
  const r = await sb.from("comments").delete().eq("id", id);
  fail(r.error);
}

// Nombre de publications d'un membre que JE peux voir (la base filtre selon l'audience)
export async function countPosts(authorId) {
  const r = await sb.from("posts").select("id", { count: "exact", head: true }).eq("author_id", authorId);
  fail(r.error);
  return r.count || 0;
}

// Publications d'un membre que JE peux voir (la base filtre selon l'audience)
export async function loadUserPosts(authorId, { basic = false, limit = 15 } = {}) {
  const r = await sb.from("posts").select(basic ? BASE_COLS : BASE_COLS + ",photo")
    .eq("author_id", authorId).order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return r.data || [];
}
// Photos des publications d'un membre (id + image)
export async function loadUserPhotos(authorId, limit = 12) {
  const r = await sb.from("posts").select("id,photo").eq("author_id", authorId).eq("has_photo", true)
    .order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return (r.data || []).filter((x) => x.photo);
}
