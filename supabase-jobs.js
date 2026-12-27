// =====================================================
// GEBA - Emplois avec Supabase
//  - offres d'emploi : visibles par tous les membres
//  - demandes d'emploi (profils de chercheurs publiés) : visibles par tous les membres
//  - candidatures : visibles seulement par le candidat et le recruteur
// =====================================================
import { sb } from "./supabase-auth.js";

function fail(error) { if (error) throw error; }
const cut = (s, n) => String(s == null ? "" : s).trim().slice(0, n);

export const JOB_TYPES = ["CDI", "CDD", "Stage", "Freelance", "Temps partiel", "Autre"];

// ---------- Offres ----------
export async function loadJobs(limit = 50) {
  const r = await sb.from("jobs").select("id,author_id,title,company,place,type,text,created_at")
    .order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return r.data || [];
}

export async function createJob(me, f) {
  const row = { author_id: me, title: cut(f.title, 100), company: cut(f.company, 100), place: cut(f.place, 100), type: cut(f.type, 30) || "Autre", text: cut(f.text, 1000) };
  if (!row.title || !row.company || !row.place || !row.text) throw new Error("Remplissez le titre, l'entreprise, le lieu et la description.");
  const r = await sb.from("jobs").insert(row).select().single();
  fail(r.error);
  return r.data;
}

export async function deleteJob(id) {
  const r = await sb.from("jobs").delete().eq("id", id);
  fail(r.error);
}

// ---------- Demandes d'emploi (chercheurs) ----------
export async function loadSeekers(limit = 50) {
  const r = await sb.from("seekers").select("user_id,name,headline,skills,place,text,created_at")
    .order("created_at", { ascending: false }).limit(limit);
  fail(r.error);
  return r.data || [];
}

export async function saveSeeker(me, name, f) {
  const row = { user_id: me, name: cut(name, 50), headline: cut(f.headline, 80), skills: cut(f.skills, 300), place: cut(f.place, 60), text: cut(f.text, 300) };
  if (!row.headline) throw new Error("Indiquez votre métier.");
  const r = await sb.from("seekers").upsert(row, { onConflict: "user_id" }).select().single();
  fail(r.error);
  return r.data;
}

export async function removeSeeker(me) {
  const r = await sb.from("seekers").delete().eq("user_id", me);
  fail(r.error);
}

// ---------- Candidatures ----------
export async function apply(me, name, jobId, f) {
  const message = cut(f.message, 1000);
  if (!message) throw new Error("Écrivez un message au recruteur.");
  const r = await sb.from("applications").insert({
    job_id: jobId, candidate_id: me, name: cut(name, 50), headline: cut(f.headline, 80), skills: cut(f.skills, 300), message, status: "Envoyée"
  });
  if (r.error && r.error.code === "23505") return "already";
  fail(r.error);
  return "sent";
}

// Mes candidatures, avec le titre de l'offre
export async function loadMyApplications(me) {
  const r = await sb.from("applications").select("job_id,status,message,created_at").eq("candidate_id", me)
    .order("created_at", { ascending: false });
  fail(r.error);
  const rows = r.data || [];
  const ids = rows.map((x) => x.job_id);
  const titles = {};
  if (ids.length) {
    const j = await sb.from("jobs").select("id,title,company").in("id", ids);
    fail(j.error);
    (j.data || []).forEach((x) => { titles[x.id] = x; });
  }
  return rows.map((x) => ({ ...x, job: titles[x.job_id] || { title: "Offre supprimée", company: "" } }));
}

export async function withdraw(me, jobId) {
  const r = await sb.from("applications").delete().eq("job_id", jobId).eq("candidate_id", me);
  fail(r.error);
}

// Candidatures reçues sur mes offres
export async function loadReceived(me) {
  const r = await sb.from("applications").select("job_id,candidate_id,name,headline,skills,message,status,created_at")
    .eq("job_owner", me).order("created_at", { ascending: false });
  fail(r.error);
  return r.data || [];
}

export async function decide(jobId, candidateId, status) {
  if (status !== "Acceptée" && status !== "Refusée") throw new Error("Décision inconnue.");
  const r = await sb.from("applications").update({ status }).eq("job_id", jobId).eq("candidate_id", candidateId);
  fail(r.error);
}
