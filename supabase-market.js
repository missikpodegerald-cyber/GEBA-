// =====================================================
// GEBA - Espace vendeurs (Vendre) avec Supabase
//  - seuls les membres vérifiés par l'administrateur publient
//  - tous les membres connectés voient les annonces
//  - mode basique : la photo ne se télécharge qu'au toucher
// =====================================================
import { sb } from "./supabase-auth.js";

function fail(error) { if (error) throw error; }
const cut = (s, n) => String(s == null ? "" : s).trim().slice(0, n);

export const CATEGORIES = ["Téléphones", "Vêtements", "Maison", "Électronique", "Véhicules", "Nourriture", "Services", "Autre"];

const BASE = "id,seller_id,seller_name,title,price,category,place,text,contact,has_photo,created_at";

export async function isVerified(me) {
  const r = await sb.rpc("is_verified", { u: me });
  fail(r.error);
  return !!r.data;
}
export async function isAdmin() {
  const r = await sb.rpc("is_admin");
  fail(r.error);
  return !!r.data;
}

// ---------- Annonces ----------
export async function loadListings({ basic = false, limit = 20, before = null, category = "" } = {}) {
  let q = sb.from("listings").select(basic ? BASE : BASE + ",photo").order("created_at", { ascending: false }).limit(limit);
  if (before) q = q.lt("created_at", before);
  if (category) q = q.eq("category", category);
  const r = await q;
  fail(r.error);
  return r.data || [];
}

export async function getListingPhoto(id) {
  const r = await sb.from("listings").select("photo").eq("id", id).maybeSingle();
  fail(r.error);
  return r.data && r.data.photo ? r.data.photo : "";
}

export function cleanPhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  return d;
}

export async function createListing(me, sellerName, f) {
  const price = f.price === "" || f.price == null ? null : Math.round(Number(f.price));
  if (price !== null && (!isFinite(price) || price < 0)) throw new Error("Prix non valide.");
  const contact = cleanPhone(f.contact);
  if (contact && !/^[0-9]{8,15}$/.test(contact)) throw new Error("Numéro de contact non valide : indiquez l'indicatif du pays, par exemple 22961000000.");
  const row = { seller_id: me, seller_name: cut(sellerName, 50) || "Vendeur", title: cut(f.title, 100), price, category: CATEGORIES.includes(f.category) ? f.category : "Autre",
    place: cut(f.place, 100), text: cut(f.text, 1000), contact: contact || null, photo: f.photo || null };
  if (!row.title || !row.place || !row.text) throw new Error("Remplissez le titre, la ville et la description.");
  const r = await sb.from("listings").insert(row).select(BASE).single();
  fail(r.error);
  return r.data;
}

export async function deleteListing(id) {
  const r = await sb.from("listings").delete().eq("id", id);
  fail(r.error);
}

export async function reportListing(me, id, reason) {
  const text = cut(reason, 200);
  if (!text) throw new Error("Indiquez la raison du signalement.");
  const r = await sb.from("listing_reports").insert({ listing_id: id, reporter_id: me, reason: text });
  if (r.error && r.error.code === "23505") return "already";
  fail(r.error);
  return "sent";
}

// ---------- Vérification du vendeur ----------
export async function myVerifRequest(me) {
  const r = await sb.from("verifreq").select("user_id,phone,code,created_at").eq("user_id", me).maybeSingle();
  fail(r.error);
  return r.data;
}

function randomCode() {
  const a = new Uint32Array(1); crypto.getRandomValues(a);
  return String(a[0] % 1000000).padStart(6, "0");
}

export async function requestVerification(me, name, phone) {
  const p = cleanPhone(phone);
  if (!/^[0-9]{8,15}$/.test(p)) throw new Error("Numéro non valide : indiquez l'indicatif du pays, par exemple 22961000000.");
  const row = { user_id: me, name: cut(name, 50), phone: p, code: randomCode() };
  const r = await sb.from("verifreq").upsert(row, { onConflict: "user_id" }).select("user_id,phone,code,created_at").single();
  fail(r.error);
  return r.data;
}

// ---------- Administration ----------
export async function loadVerifRequests() {
  const r = await sb.from("verifreq").select("user_id,name,phone,code,created_at").order("created_at", { ascending: true });
  fail(r.error);
  return r.data || [];
}

export async function verifyMember(adminId, userId) {
  const a = await sb.from("verified").insert({ user_id: userId, by: adminId });
  if (a.error && a.error.code !== "23505") throw a.error;
  const d = await sb.from("verifreq").delete().eq("user_id", userId);
  fail(d.error);
}

export async function rejectVerification(userId) {
  const d = await sb.from("verifreq").delete().eq("user_id", userId);
  fail(d.error);
}

export async function loadListingReports() {
  const r = await sb.from("listing_reports").select("listing_id,reporter_id,reason,created_at").order("created_at", { ascending: false }).limit(50);
  fail(r.error);
  const rows = r.data || [];
  const ids = [...new Set(rows.map((x) => x.listing_id))];
  const titles = {};
  if (ids.length) {
    const l = await sb.from("listings").select("id,title,seller_name").in("id", ids);
    fail(l.error);
    (l.data || []).forEach((x) => { titles[x.id] = x; });
  }
  return rows.map((x) => ({ ...x, listing: titles[x.listing_id] || { title: "Annonce supprimée", seller_name: "" } }));
}

export async function dismissReport(listingId, reporterId) {
  const r = await sb.from("listing_reports").delete().eq("listing_id", listingId).eq("reporter_id", reporterId);
  fail(r.error);
}
