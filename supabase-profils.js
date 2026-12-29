// =====================================================
// GEBA - Profils, amis et présence avec Supabase
// (module d'essai : n'est pas encore utilisé par l'application)
// =====================================================
import { sb } from "./supabase-auth.js";

const ONLINE_MS = 2 * 60 * 1000; // en ligne = actif depuis moins de 2 minutes

function fail(error) { if (error) throw error; }
function like(text) { return String(text || "").replace(/[\\%_]/g, (c) => "\\" + c); }

// ---------- Profil ----------
const PUBLIC_COLS = "id,name,first_name,last_name,country,hidden,bio_private";

// La biographie n'est plus lisible directement dans la base : elle passe par la
// fonction get_bio, qui applique « amis seulement » et « profil masqué ».
export async function getProfile(id) {
  const r = await sb.from("profiles").select(PUBLIC_COLS).eq("id", id).maybeSingle();
  fail(r.error);
  if (!r.data) return null;
  const b = await sb.rpc("get_bio", { uid: id });
  fail(b.error);
  return { ...r.data, bio: b.data || "" };
}

export async function updateMyProfile(me, fields) {
  const clean = {};
  if ("first_name" in fields) clean.first_name = String(fields.first_name || "").trim().slice(0, 50);
  if ("last_name" in fields) clean.last_name = String(fields.last_name || "").trim().slice(0, 50);
  if ("country" in fields) clean.country = String(fields.country || "").trim().slice(0, 50);
  if ("bio" in fields) clean.bio = String(fields.bio || "").trim().slice(0, 200);
  if ("hidden" in fields) clean.hidden = !!fields.hidden;
  if ("bio_private" in fields) clean.bio_private = !!fields.bio_private;
  if ("first_name" in clean || "last_name" in clean) {
    const full = ((clean.first_name || "") + " " + (clean.last_name || "")).trim();
    if (full) clean.name = full.slice(0, 50);
  }
  const r = await sb.from("profiles").update(clean).eq("id", me).select(PUBLIC_COLS).single();
  fail(r.error);
  const bio = "bio" in clean ? clean.bio : ((await sb.rpc("get_bio", { uid: me })).data || "");
  return { ...r.data, bio };
}

// ---------- Photo de profil : redimensionnée en JPEG de moins de 30 000 caractères ----------
export function shrinkImage(file, maxSide = 200, limit = 30000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      for (let q = 0.8; q >= 0.3; q -= 0.1) {
        const data = c.toDataURL("image/jpeg", q);
        if (data.length <= limit) return resolve(data);
      }
      reject(new Error("Photo trop lourde, choisissez-en une autre."));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Photo illisible.")); };
    img.src = url;
  });
}

// Pleine qualité : copie en JPEG (jusqu'à 1600 px) dans l'espace de stockage privé « photos ».
// La petite version (dans la table avatars) sert aux listes ; la grande sert au profil et à l'agrandissement.
export function resizeJpegBlob(file, maxSide = 1600, quality = 0.88) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Photo illisible."))), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Photo illisible.")); };
    img.src = url;
  });
}
const hdPath = (id, kind) => "avatars/" + id + "/" + (kind === "cover" ? "cover.jpg" : "photo.jpg");
export async function uploadHD(me, kind, blob) {
  const r = await sb.storage.from("photos").upload(hdPath(me, kind), blob, { upsert: true, contentType: "image/jpeg", cacheControl: "60" });
  fail(r.error);
}
// Adresse temporaire (1 h) de la version pleine qualité, ou "" s'il n'y en a pas
export async function hdUrl(id, kind) {
  try {
    const col = kind === "cover" ? "hd_cover_at" : "hd_photo_at";
    const r = await sb.from("avatars").select(col).eq("user_id", id).maybeSingle();
    if (r.error || !r.data || !r.data[col]) return "";
    const u = await sb.storage.from("photos").createSignedUrl(hdPath(id, kind), 3600);
    if (u.error || !u.data || !u.data.signedUrl) return "";
    return u.data.signedUrl + (u.data.signedUrl.includes("?") ? "&" : "?") + "v=" + Date.parse(r.data[col]);
  } catch (e) { return ""; }
}

export async function savePhoto(me, dataUrl, hdAt) {
  const r = await sb.from("avatars").upsert({ user_id: me, photo: dataUrl, hd_photo_at: hdAt || null }, { onConflict: "user_id" });
  fail(r.error);
}

export async function getPhotos(ids) {
  if (!ids.length) return {};
  const r = await sb.from("avatars").select("user_id,photo").in("user_id", ids);
  fail(r.error);
  const out = {};
  (r.data || []).forEach((a) => { if (a.photo) out[a.user_id] = a.photo; });
  return out;
}

// ---------- Recherche ----------
export async function searchMembers(me, text) {
  const q = String(text || "").trim();
  if (q.length < 2) return [];
  const r = await sb.from("profiles").select("id,name,country")
    .ilike("name", "%" + like(q) + "%").neq("id", me).order("name").limit(20);
  fail(r.error);
  return r.data || [];
}

// ---------- Amis ----------
// Renvoie { friends, incoming, outgoing } avec le nom de chaque personne
export async function loadRelations(me) {
  const r = await sb.from("friend_requests").select("from_id,to_id,status,message,created_at")
    .or("from_id.eq." + me + ",to_id.eq." + me);
  fail(r.error);
  const rows = r.data || [];
  const otherOf = (x) => (x.from_id === me ? x.to_id : x.from_id);
  const ids = [...new Set(rows.map(otherOf))];
  let names = {};
  if (ids.length) {
    const p = await sb.from("profiles").select("id,name,country").in("id", ids);
    fail(p.error);
    (p.data || []).forEach((x) => { names[x.id] = x; });
  }
  const view = (x) => {
    const id = otherOf(x);
    return { id, name: (names[id] && names[id].name) || "Membre", country: (names[id] && names[id].country) || "", message: x.message, status: x.status };
  };
  return {
    friends: rows.filter((x) => x.status === "accepted").map(view),
    incoming: rows.filter((x) => x.status === "pending" && x.to_id === me).map(view),
    outgoing: rows.filter((x) => x.status === "pending" && x.from_id === me).map(view)
  };
}

export async function sendFriendRequest(me, toId, message) {
  if (me === toId) throw new Error("Vous ne pouvez pas vous ajouter vous-même.");
  const msg = String(message || "Bonjour, ajoutons-nous sur GEBA !").trim().slice(0, 150) || "Bonjour !";
  const existing = await sb.from("friend_requests").select("from_id,to_id,status")
    .or("and(from_id.eq." + me + ",to_id.eq." + toId + "),and(from_id.eq." + toId + ",to_id.eq." + me + ")");
  fail(existing.error);
  const rows = existing.data || [];
  if (rows.some((x) => x.status === "accepted")) return "already-friends";
  if (rows.some((x) => x.from_id === me)) return "already-sent";
  // l'autre personne vous a déjà écrit : on accepte sa demande au lieu d'en créer une deuxième
  if (rows.some((x) => x.from_id === toId)) { await acceptRequest(me, toId); return "accepted"; }
  const r = await sb.from("friend_requests").insert({ from_id: me, to_id: toId, status: "pending", message: msg });
  fail(r.error);
  return "sent";
}

export async function acceptRequest(me, fromId) {
  const r = await sb.from("friend_requests").update({ status: "accepted" })
    .eq("from_id", fromId).eq("to_id", me).eq("status", "pending");
  fail(r.error);
}

// Refuser, annuler une demande envoyée ou retirer un ami : on supprime la ligne
export async function removeRelation(me, otherId) {
  const r = await sb.from("friend_requests").delete()
    .or("and(from_id.eq." + me + ",to_id.eq." + otherId + "),and(from_id.eq." + otherId + ",to_id.eq." + me + ")");
  fail(r.error);
}

// ---------- Présence (point vert) ----------
export async function pingPresence(me, visible = true) {
  const r = await sb.from("presence").upsert(
    { user_id: me, last_active: new Date().toISOString(), visible }, { onConflict: "user_id" });
  fail(r.error);
}

export async function onlineFriends(friendIds) {
  if (!friendIds.length) return new Set();
  const r = await sb.from("presence").select("user_id,last_active,visible").in("user_id", friendIds);
  fail(r.error);
  const now = Date.now();
  return new Set((r.data || [])
    .filter((x) => x.visible && now - new Date(x.last_active).getTime() < ONLINE_MS)
    .map((x) => x.user_id));
}

// Membres que l'on pourrait connaître : profils visibles, sans soi-même ni les personnes déjà liées.
// (Les amis en commun ne sont pas calculés : les listes d'amis des autres sont privées.)
export async function suggestMembers(me, excludeIds = [], limit = 30) {
  const r = await sb.from("profiles").select("id,name,country").neq("id", me).order("created_at", { ascending: false }).limit(80);
  fail(r.error);
  const skip = new Set(excludeIds);
  const list = (r.data || []).filter((x) => !skip.has(x.id));
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list.slice(0, limit);
}

// Photo de couverture : lisible par tous les membres connectés (comme la photo de profil)
export async function saveCover(me, dataUrl, hdAt) {
  const r = await sb.from("avatars").upsert({ user_id: me, cover: dataUrl, hd_cover_at: hdAt || null }, { onConflict: "user_id" });
  fail(r.error);
}
export async function getCover(id) {
  const r = await sb.from("avatars").select("cover").eq("user_id", id).maybeSingle();
  fail(r.error);
  return r.data && r.data.cover ? r.data.cover : "";
}

// Dernière activité des amis (en millisecondes depuis le dernier signe de vie), seulement s'ils sont visibles
export async function lastActive(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const r = await sb.from("presence").select("user_id,last_active,visible").in("user_id", ids);
  fail(r.error);
  const now = Date.now();
  (r.data || []).forEach((x) => { if (x.visible) out.set(x.user_id, Math.max(0, now - new Date(x.last_active).getTime())); });
  return out;
}

export async function getMyBirth(me) {
  const r = await sb.from("profiles_private").select("birth").eq("id", me).maybeSingle();
  fail(r.error);
  return r.data && r.data.birth ? r.data.birth : "";
}
