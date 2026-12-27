// =====================================================
// GEBA - Statuts de 24 h avec Supabase
//  - visibles par leur auteur et ses amis, pendant 24 h
//  - en mode basique, la photo n'est pas téléchargée avant le toucher
// =====================================================
import { sb } from "./supabase-auth.js";

export const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#be185d", "#c2410c", "#334155"];
const DAY = 24 * 3600 * 1000;
const fail = (e) => { if (e) throw e; };

// Statuts des dernières 24 h, regroupés par auteur (le plus récent d'abord pour chacun)
export async function loadStories(me, { basic = false } = {}) {
  const since = new Date(Date.now() - DAY).toISOString();
  const cols = basic ? "id,author_id,name,kind,text,bg,created_at" : "id,author_id,name,kind,text,bg,photo,created_at";
  const r = await sb.from("stories").select(cols).gte("created_at", since).order("created_at", { ascending: true }).limit(200);
  fail(r.error);
  const by = new Map();
  (r.data || []).forEach((s) => {
    if (s.kind === "video") return; // les vidéos arrivent avec le stockage dédié
    if (!by.has(s.author_id)) by.set(s.author_id, { author_id: s.author_id, name: s.name, items: [] });
    by.get(s.author_id).items.push(s);
  });
  const list = [...by.values()];
  list.sort((a, b) => (a.author_id === me ? -1 : b.author_id === me ? 1 : b.items[b.items.length - 1].created_at.localeCompare(a.items[a.items.length - 1].created_at)));
  return list;
}

export async function getStoryPhoto(id) {
  const r = await sb.from("stories").select("photo").eq("id", id).maybeSingle();
  fail(r.error);
  return r.data ? r.data.photo : null;
}

export async function createTextStory(me, name, text, bg) {
  const t = String(text || "").trim().slice(0, 150);
  if (!t) throw new Error("Écrivez quelque chose pour votre statut.");
  const color = COLORS.includes(bg) ? bg : COLORS[0];
  const r = await sb.from("stories").insert({ author_id: me, name: String(name || "Membre").slice(0, 50), kind: "text", text: t, bg: color }).select().single();
  fail(r.error);
  return r.data;
}

export async function createPhotoStory(me, name, dataUrl, caption) {
  const t = String(caption || "").trim().slice(0, 150) || "📷";
  const r = await sb.from("stories").insert({ author_id: me, name: String(name || "Membre").slice(0, 50), kind: "photo", text: t, bg: COLORS[0], photo: dataUrl }).select().single();
  fail(r.error);
  return r.data;
}

export async function deleteStory(id) {
  const r = await sb.from("stories").delete().eq("id", id);
  fail(r.error);
}
