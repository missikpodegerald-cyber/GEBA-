// =====================================================
// GEBA - Inscription et connexion avec Supabase
// (remplacera firebase.js quand la migration sera décidée)
// =====================================================
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.86.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./supabase-config.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const ERRORS = {
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  email_not_confirmed: "Confirmez d'abord votre e-mail : ouvrez le lien reçu (regardez aussi les spams).",
  user_already_exists: "Cet e-mail a déjà un compte. Utilisez « Connexion ».",
  email_exists: "Cet e-mail a déjà un compte. Utilisez « Connexion ».",
  weak_password: "Mot de passe trop faible (6 caractères minimum).",
  validation_failed: "Adresse e-mail non valide.",
  email_address_invalid: "Adresse e-mail non valide.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Réessayez dans une heure.",
  over_request_rate_limit: "Trop d'essais. Réessayez plus tard.",
  signup_disabled: "Les inscriptions sont fermées pour le moment.",
  same_password: "Choisissez un mot de passe différent de l'ancien."
};

export function errorText(error) {
  if (!error) return "";
  if (error.message && /failed to fetch|network/i.test(error.message)) return "Pas de connexion Internet.";
  return ERRORS[error.code] || "Erreur : " + (error.code || error.message || "inconnue");
}

// Date de naissance tapée par le membre : JJ/MM/AAAA (les / peuvent être remplacés par - ou .)
export function parseBirthDate(text) {
  const m = String(text || "").trim().match(/^(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{4})$/);
  if (!m) throw new Error("Écrivez votre date de naissance ainsi : JJ/MM/AAAA (par exemple 25/03/2008).");
  const d = +m[1], mo = +m[2], y = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new Error("Cette date n'existe pas. Vérifiez le jour et le mois.");
  const now = new Date();
  const limit = new Date(Date.UTC(now.getUTCFullYear() - 13, now.getUTCMonth(), now.getUTCDate()));
  if (y < 1900) throw new Error("Vérifiez l'année de naissance.");
  if (dt > limit) throw new Error("Il faut avoir au moins 13 ans pour utiliser GEBA.");
  return dt.toISOString().slice(0, 10);
}

export const GENDERS = ["", "femme", "homme", "autre"];

// Inscription : nom, date de naissance et genre sont gardés dans les métadonnées ;
// le profil et les données privées sont créés à la première connexion
export async function signUp(name, email, password, redirectTo, extra = {}) {
  const meta = { name: String(name || "").slice(0, 50) };
  if (extra.birth !== undefined) { // la page d'essai de connexion n'envoie pas ces champs
    meta.birth = parseBirthDate(extra.birth);
    meta.gender = GENDERS.includes(extra.gender) ? extra.gender : "";
  }
  const { data, error } = await sb.auth.signUp({ email, password, options: { data: meta, emailRedirectTo: redirectTo } });
  if (error) throw error;
  // Avec la confirmation d'e-mail, un e-mail déjà inscrit renvoie un utilisateur sans identité
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    const e = new Error("exists"); e.code = "user_already_exists"; throw e;
  }
  return data;
}

export async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function resetPassword(email, redirectTo) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function setNewPassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}

// Crée la ligne "profiles" si elle n'existe pas encore (nom pris à l'inscription)
export async function ensureProfile(user) {
  const found = await sb.from("profiles").select("id,name,country").eq("id", user.id).maybeSingle();
  if (found.error) throw found.error;
  if (found.data) return found.data;
  const meta = user.user_metadata || {};
  const name = String(meta.name || (user.email || "Membre").split("@")[0]).trim().slice(0, 50) || "Membre";
  const made = await sb.from("profiles").insert({ id: user.id, name, country: "" }).select("id,name,country").single();
  if (made.error) throw made.error;
  return made.data;
}

// Données privées (visibles par le membre seul) : créées une fois, depuis l'inscription
export async function ensurePrivate(user) {
  try {
    const found = await sb.from("profiles_private").select("id").eq("id", user.id).maybeSingle();
    if (found.error || found.data) return;
    const meta = user.user_metadata || {};
    if (!meta.birth) return; // compte créé avant l'ajout de ces champs : rien à enregistrer
    const birth = parseBirthDate(String(meta.birth).split("-").reverse().join("/"));
    const gender = GENDERS.includes(meta.gender) ? meta.gender : "";
    await sb.from("profiles_private").insert({ id: user.id, birth, gender });
  } catch (_) { /* ne bloque jamais la connexion */ }
}

export function onAuth(callback) {
  return sb.auth.onAuthStateChange((event, session) => callback(event, session));
}
