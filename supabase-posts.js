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
  const likes = {}, mine = {}, comments = {};
  if (ids.length) {
    const l = await sb.from("post_likes").select("post_id,user_id").in("post_id", ids);
    fail(l.error);
    (l.data || []).forEach((x) => { likes[x.post_id] = (likes[x.post_id] || 0) + 1; if (x.user_id === me) mine[x.post_id] = true; });
    const c = await sb.from("comments").select("post_id").in("post_id", ids);
    fail(c.error);
    (c.data || []).forEach((x) => { comments[x.post_id] = (comments[x.post_id] || 0) + 1; });
  }
  return posts.map((p) => ({ ...p, likes: likes[p.id] || 0, liked: !!mine[p.id], comments: comments[p.id] || 0 }));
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
  return { ...r.data, photo: photo || undefined, likes: 0, liked: false, comments: 0 };
}

export async function deletePost(id) {
  const r = await sb.from("posts").delete().eq("id", id);
  fail(r.error);
}

export async function setLike(me, postId, on) {
  if (on) {
    const r = await sb.from("post_likes").insert({ post_id: postId, user_id: me });
    if (r.error && r.error.code !== "23505") throw r.error; // déjà aimé : pas une erreur
  } else {
    const r = await sb.from("post_likes").delete().eq("post_id", postId).eq("user_id", me);
    fail(r.error);
  }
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
