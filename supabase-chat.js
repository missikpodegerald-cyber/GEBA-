// =====================================================
// GEBA - Messagerie et alertes avec Supabase
//  - on ne discute qu'avec ses amis (règle de sécurité)
//  - "vu" : chaque discussion garde l'heure de dernière lecture de chacun
//  - alertes : gardées jusqu'à ce que le membre les supprime
// =====================================================
import { sb } from "./supabase-auth.js";

function fail(error) { if (error) throw error; }
const cut = (s, n) => String(s == null ? "" : s).trim().slice(0, n);

// user_a < user_b : la base impose cet ordre
export const pair = (x, y) => (x < y ? { user_a: x, user_b: y } : { user_a: y, user_b: x });
const mySide = (chat, me) => (chat.user_a === me ? "a" : "b");

// ---------- Discussions ----------
export async function listChats(me) {
  const r = await sb.from("chats").select("id,user_a,user_b,last_text,last_from,last_at,seen_a,seen_b")
    .or("user_a.eq." + me + ",user_b.eq." + me).order("last_at", { ascending: false });
  fail(r.error);
  return (r.data || []).map((c) => {
    const other = c.user_a === me ? c.user_b : c.user_a;
    const mine = c[c.user_a === me ? "seen_a" : "seen_b"];
    const unread = !!c.last_text && c.last_from !== me && (!mine || new Date(c.last_at) > new Date(mine));
    return { ...c, other, unread };
  });
}

export async function findChat(me, other) {
  const k = pair(me, other);
  const r = await sb.from("chats").select("id,user_a,user_b,last_text,last_from,last_at,seen_a,seen_b")
    .eq("user_a", k.user_a).eq("user_b", k.user_b).maybeSingle();
  fail(r.error);
  return r.data;
}

export async function loadMessages(chatId, limit = 60) {
  const r = await sb.from("messages").select("id,from_id,text,photo,audio,created_at")
    .eq("chat_id", chatId).order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return (r.data || []).reverse();
}

export async function sendMessage(me, other, text) {
  const clean = cut(text, 500);
  if (!clean) throw new Error("Écrivez un message.");
  const now = new Date().toISOString();
  const k = pair(me, other);
  const meta = { last_text: cut(clean, 100), last_from: me, last_at: now };
  const seen = mySide({ user_a: k.user_a }, me) === "a" ? { seen_a: now } : { seen_b: now };
  let chat = await findChat(me, other), fresh = false;
  if (!chat) {
    const made = await sb.from("chats").insert({ ...k, ...meta, ...seen }).select().single();
    if (made.error && made.error.code === "23505") chat = await findChat(me, other); // l'autre l'a créée en même temps
    else { fail(made.error); chat = made.data; fresh = true; }
  }
  const m = await sb.from("messages").insert({ chat_id: chat.id, from_id: me, text: clean }).select("id,from_id,text,photo,audio,created_at").single();
  fail(m.error);
  if (!fresh) {
    const u = await sb.from("chats").update({ ...meta, ...seen }).eq("id", chat.id);
    fail(u.error);
  }
  return { chat, message: m.data };
}

export async function markSeen(chat, me) {
  const col = chat.user_a === me ? "seen_a" : "seen_b";
  const r = await sb.from("chats").update({ [col]: new Date().toISOString() }).eq("id", chat.id);
  fail(r.error);
}

// L'autre personne a-t-elle lu mon message ?
export function seenByOther(chat, me, message) {
  const t = chat[chat.user_a === me ? "seen_b" : "seen_a"];
  return !!t && new Date(t) >= new Date(message.created_at);
}

// ---------- Alertes ----------
export async function notify(me, name, { to, kind, postId, text, id }) {
  if (!to || to === me) return;
  const row = { id: String(id).slice(0, 80), user_id: to, from_id: me, name: cut(name, 50), kind, post_id: postId || null, text: cut(text, 100) };
  const r = await sb.from("notifs").insert(row);
  if (r.error && r.error.code !== "23505") throw r.error; // déjà envoyée : pas une erreur
}

export async function loadNotifs(me) {
  const r = await sb.from("notifs").select("id,from_id,name,kind,post_id,text,created_at")
    .eq("user_id", me).order("created_at", { ascending: false }).limit(100);
  fail(r.error);
  return r.data || [];
}

export async function deleteNotif(me, id) {
  const r = await sb.from("notifs").delete().eq("user_id", me).eq("id", id);
  fail(r.error);
}

export async function clearNotifs(me) {
  const r = await sb.from("notifs").delete().eq("user_id", me);
  fail(r.error);
}
