// =====================================================
// GEBA - Groupes avec Supabase
//  - tous les membres voient la liste des groupes et peuvent les rejoindre
//  - on publie dans un groupe seulement si on en est membre
//  - le créateur est ajouté comme membre par la base (déclencheur)
// =====================================================
import { sb } from "./supabase-auth.js";

function fail(error) { if (error) throw error; }
const cut = (s, n) => String(s == null ? "" : s).trim().slice(0, n);

// Liste des groupes avec le nombre de membres et mon appartenance
export async function listGroups(me) {
  const g = await sb.from("groups").select("id,owner_id,owner_name,name,about,created_at").order("created_at", { ascending: false }).limit(50);
  fail(g.error);
  const groups = g.data || [];
  const ids = groups.map((x) => x.id);
  const count = {}, mine = {};
  if (ids.length) {
    const m = await sb.from("group_members").select("group_id,user_id").in("group_id", ids);
    fail(m.error);
    (m.data || []).forEach((x) => { count[x.group_id] = (count[x.group_id] || 0) + 1; if (x.user_id === me) mine[x.group_id] = true; });
  }
  return groups.map((x) => ({ ...x, members: count[x.id] || 0, joined: !!mine[x.id] }));
}

export async function createGroup(me, ownerName, f) {
  const row = { owner_id: me, owner_name: cut(ownerName, 50) || "Membre", name: cut(f.name, 60), about: cut(f.about, 150) };
  if (!row.name || !row.about) throw new Error("Donnez un nom et une courte description au groupe.");
  const r = await sb.from("groups").insert(row).select().single();
  fail(r.error);
  return r.data;
}

export async function joinGroup(me, groupId) {
  const r = await sb.from("group_members").insert({ group_id: groupId, user_id: me });
  if (r.error && r.error.code !== "23505") throw r.error;
}

export async function leaveGroup(me, groupId) {
  const r = await sb.from("group_members").delete().eq("group_id", groupId).eq("user_id", me);
  fail(r.error);
}

export async function deleteGroup(groupId) {
  const r = await sb.from("groups").delete().eq("id", groupId);
  fail(r.error);
}

export async function loadMembers(groupId) {
  const m = await sb.from("group_members").select("user_id").eq("group_id", groupId);
  fail(m.error);
  const ids = (m.data || []).map((x) => x.user_id);
  const names = {};
  if (ids.length) {
    const p = await sb.from("profiles").select("id,name").in("id", ids);
    fail(p.error);
    (p.data || []).forEach((x) => { names[x.id] = x.name; });
  }
  return ids.map((id) => ({ id, name: names[id] || "Membre" }));
}

export async function kickMember(groupId, userId) {
  const r = await sb.from("group_members").delete().eq("group_id", groupId).eq("user_id", userId);
  fail(r.error);
}

export async function loadGroupPosts(groupId, limit = 40) {
  const r = await sb.from("group_posts").select("id,from_id,name,text,created_at").eq("group_id", groupId)
    .order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return r.data || [];
}

export async function postInGroup(me, name, groupId, text) {
  const clean = cut(text, 500);
  if (!clean) throw new Error("Écrivez un message.");
  const r = await sb.from("group_posts").insert({ group_id: groupId, from_id: me, name: cut(name, 50) || "Membre", text: clean })
    .select("id,from_id,name,text,created_at").single();
  fail(r.error);
  return r.data;
}

export async function deleteGroupPost(id) {
  const r = await sb.from("group_posts").delete().eq("id", id);
  fail(r.error);
}
