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

// Inscription : le nom est gardé dans les métadonnées, le profil est créé à la première connexion
export async function signUp(name, email, password, redirectTo) {
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { name: String(name || "").slice(0, 50) }, emailRedirectTo: redirectTo }
  });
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

export function onAuth(callback) {
  return sb.auth.onAuthStateChange((event, session) => callback(event, session));
}
