// =====================================================
// GEBA - Page Paramètres (ouverte depuis Profil)
// À charger APRÈS jobsnet.js (module).
// Compte, mot de passe, confidentialité, apparence, suppression du compte, à propos.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, EmailAuthProvider, reauthenticateWithCredential, updatePassword, deleteUser
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const THEME_KEY = "geba_theme";

// ---------- Apparence (clair / sombre / automatique) ----------
const themeStyle = document.createElement("style");
themeStyle.textContent = `
  :root[data-theme="light"] { --primary:#0f766e; --bg:#f3f5f4; --card:#ffffff; --text:#17211f; --muted:#64736f; --border:#dde4e2; --danger:#b91c1c; color-scheme: light; }
  :root[data-theme="dark"] { --primary:#14b8a6; --bg:#0e1413; --card:#18211f; --text:#e8efed; --muted:#94a5a0; --border:#2b3835; --danger:#ef4444; color-scheme: dark; }
  #view-settings .choice.on { border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary) inset; font-weight: 700; }
  #view-settings input { margin-bottom: 8px; }
  #view-settings .btn { max-width: 100%; white-space: normal; text-align: center; }
  #view-settings .row { flex-wrap: wrap; }
  #view-settings .card { overflow: hidden; }
`;
document.head.append(themeStyle);

function readTheme() {
  try { return localStorage.getItem(THEME_KEY) || "auto"; } catch (error) { return "auto"; }
}
function applyTheme(mode) {
  if (mode === "light" || mode === "dark") document.documentElement.dataset.theme = mode;
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem(THEME_KEY, mode); } catch (error) { /* ignoré */ }
}
applyTheme(readTheme());

// ---------- Écran et bouton d'accès ----------
const view = el("section", "view");
view.id = "view-settings";
view.hidden = true;
document.querySelector(".content").append(view);

const open = el("button", "btn light", "⚙️ Paramètres");
open.type = "button";
open.style.cssText = "width:100%;margin-bottom:12px";
open.onclick = () => openSettings();
$("view-profile").prepend(open);

function openSettings() {
  show("settings");
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === "profile"));
  renderSettings();
}

const ERRORS = {
  "auth/invalid-credential": "Mot de passe actuel incorrect.",
  "auth/wrong-password": "Mot de passe actuel incorrect.",
  "auth/weak-password": "Nouveau mot de passe trop faible (6 caractères minimum).",
  "auth/too-many-requests": "Trop d'essais. Réessayez plus tard.",
  "auth/network-request-failed": "Pas de connexion Internet.",
  "auth/requires-recent-login": "Reconnectez-vous puis réessayez."
};
const why = (error) => ERRORS[error.code] || error.code || error.message || "erreur inconnue";

function card(title, ...nodes) {
  const c = el("div", "card");
  c.append(el("h3", "", title), ...nodes);
  return c;
}
function action(text, className, fn) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function passwordInput(label) {
  const input = el("input");
  input.type = "password";
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.autocomplete = "off";
  input.minLength = 6;
  input.required = true;
  return input;
}

function renderSettings() {
  const nodes = [];

  const back = action("← Profil", "btn light", () => show("profile"));
  back.style.marginBottom = "8px";
  nodes.push(back, el("h2", "", "Paramètres"));

  // 1. Compte
  const id = typeof showNumber === "function" ? showNumber(data.user.email) : data.user.email;
  const accountBox = [
    el("div", "", data.user.name),
    el("div", "muted", "Identifiant : " + id),
    action("Modifier mon nom, mon pays et ma biographie", "btn light", () => show("profile"))
  ];
  accountBox[2].style.marginTop = "10px";
  nodes.push(card("Compte", ...accountBox));

  const form = el("form");
  const oldPw = passwordInput("Mot de passe actuel");
  const newPw = passwordInput("Nouveau mot de passe (6 caractères min.)");
  const again = passwordInput("Répétez le nouveau mot de passe");
  const send = el("button", "btn", "Changer le mot de passe");
  form.append(oldPw, newPw, again, send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (newPw.value !== again.value) return toast("Les deux nouveaux mots de passe sont différents.");
    if (newPw.value === oldPw.value) return toast("Choisissez un mot de passe différent de l'ancien.");
    const user = auth.currentUser;
    if (!user) return toast("Reconnectez-vous puis réessayez.");
    send.disabled = true;
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, oldPw.value));
      await updatePassword(user, newPw.value);
      form.reset();
      toast("Mot de passe changé.");
    } catch (error) {
      toast(why(error));
    }
    send.disabled = false;
  };
  nodes.push(card("Mot de passe", form));

  // 2. Confidentialité
  const privacy = [
    el("p", "", "Vos publications sont visibles par vous et vos amis acceptés."),
    el("p", "", "Les offres d'emploi sont visibles par tous les membres connectés. Vos candidatures ne sont visibles que par vous et le recruteur."),
    el("p", "", "Vos messages sont visibles par vous et votre ami. Ils ne sont pas chiffrés de bout en bout."),
    action("Gérer mon statut « En ligne » (dans Messages)", "btn light", () => show("messages"))
  ];
  privacy[3].style.marginTop = "6px";
  nodes.push(card("Confidentialité", ...privacy));

  // 2b. Mes réglages de confidentialité
  const pick = (label, current, options, onChange) => {
    const wrap = el("label", "");
    wrap.style.cssText = "display:block;margin-top:12px";
    wrap.append(el("div", "", label));
    const sel = el("select");
    sel.setAttribute("aria-label", label);
    options.forEach(([v, t]) => sel.append(new Option(t, v)));
    sel.value = current;
    sel.onchange = () => onChange(sel.value);
    wrap.append(sel);
    return wrap;
  };
  const saved = () => {
    save();
    if (window.gebaPublish) window.gebaPublish();
    toast("Réglage enregistré.");
  };
  let audienceNow = "public";
  try { audienceNow = localStorage.getItem("geba_audience") === "friends" ? "friends" : "public"; } catch (error) { /* ignoré */ }
  nodes.push(card("Mes réglages de confidentialité",
    pick("Ma biographie est visible par", data.user.bioPrivate ? "me" : "all",
      [["all", "Tous les membres"], ["me", "Moi seul"]], (v) => { data.user.bioPrivate = v === "me"; saved(); }),
    el("p", "muted", "« Moi seul » : la biographie n'est plus publiée sur le serveur. Elle reste enregistrée seulement sur cet appareil."),
    pick("Apparaître dans la recherche", data.user.hidden ? "no" : "yes",
      [["yes", "Oui"], ["no", "Non"]], (v) => { data.user.hidden = v === "no"; saved(); }),
    el("p", "muted", "« Non » : les autres membres ne vous voient plus dans la liste Recherche. Vos amis et vos demandes en cours ne changent pas."),
    pick("Mes nouvelles publications sont", audienceNow,
      [["public", "🌍 Publiques"], ["friends", "👥 Pour mes amis"]], (v) => {
        try { localStorage.setItem("geba_audience", v); } catch (error) { /* ignoré */ }
        const composer = document.querySelector('select[aria-label="Qui peut voir cette publication"]');
        if (composer) composer.value = v;
        toast("Réglage enregistré.");
      })
  ));

  // 3. Apparence
  const row = el("div", "row");
  const current = readTheme();
  [["auto", "Automatique"], ["light", "Clair"], ["dark", "Sombre"]].forEach(([mode, label]) => {
    const b = action(label, "btn light choice" + (mode === current ? " on" : ""), () => {
      applyTheme(mode);
      renderSettings();
    });
    row.append(b);
  });
  nodes.push(card("Apparence", row, el("p", "muted", "« Automatique » suit le réglage de votre téléphone. Le choix est mémorisé sur cet appareil.")));

  // 4. Mes données
  const data1 = [
    el("p", "muted", "Pour télécharger vos conversations, ouvrez Messages : le bouton se trouve en bas de la liste."),
    action("Ouvrir Messages", "btn light", () => show("messages"))
  ];
  nodes.push(card("Mes données", ...data1));

  const del = el("form");
  del.append(el("p", "", "Cette action est définitive. Elle supprime votre compte, votre profil, vos données privées, vos publications et commentaires, vos amitiés, vos offres et candidatures."));
  del.append(el("p", "muted", "Les messages déjà envoyés ne peuvent pas être effacés : ils restent stockés mais personne ne peut plus les lire."));
  const pw = passwordInput("Votre mot de passe");
  const go = el("button", "btn danger", "Supprimer définitivement mon compte");
  del.append(pw, go);
  del.onsubmit = async (event) => {
    event.preventDefault();
    if (!confirm("Supprimer définitivement votre compte GEBA ? Cette action ne peut pas être annulée.")) return;
    go.disabled = true;
    try {
      await removeAccount(pw.value);
    } catch (error) {
      go.disabled = false;
      toast("Suppression interrompue : " + why(error));
    }
  };
  nodes.push(card("Supprimer mon compte", del));
nodes.push(card("À propos",
  el("p", "", "GEBA · Créé par MISSIKPODE Barbara Gérald"),
    el("p", "muted", "GEBA évolue : de nouvelles fonctions arrivent régulièrement (groupes, appels). Les vidéos et les statuts vidéo sont limités à 15 secondes."),
  (() => { const p = el("p", "muted"); const a = el("a", "", "Règles, conditions d'utilisation et confidentialité"); a.href = "/conditions.html"; a.target = "_blank"; p.append(a); return p; })()
));

  view.replaceChildren(...nodes);
}

// ---------- Suppression du compte ----------
async function wipe(fs, db, refs) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = fs.writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

async function removeAccount(password) {
  const user = auth.currentUser;
  if (!user) throw { code: "auth/requires-recent-login" };
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  const { fs, db } = await getDb();
  const uid = user.uid;
  toast("Suppression en cours…");

  // Publications, leurs commentaires et leurs vidéos
  for (let round = 0; round < 10; round++) {
    const posts = await fs.getDocs(fs.query(fs.collection(db, "wall", uid, "posts"), fs.limit(100)));
    if (!posts.docs.length) break;
    for (const p of posts.docs) {
      const comments = await fs.getDocs(fs.query(fs.collection(db, "wall", uid, "posts", p.id, "comments"), fs.limit(400)));
      await wipe(fs, db, comments.docs.map((c) => fs.doc(db, "wall", uid, "posts", p.id, "comments", c.id)));
      const v = p.data().video;
      if (v && v.parts) await wipe(fs, db, Array.from({ length: Math.min(5, v.parts) }, (_, i) => fs.doc(db, "wall", uid, "posts", p.id, "parts", String(i))));
    }
    await wipe(fs, db, posts.docs.map((p) => fs.doc(db, "wall", uid, "posts", p.id)));
  }

    // Statuts de 24 h et leurs vidéos
  const stories = await fs.getDocs(fs.query(fs.collection(db, "stories", uid, "items"), fs.limit(20)));
  for (const s of stories.docs) {
    const v = s.data().video;
    if (v && v.parts) await wipe(fs, db, Array.from({ length: Math.min(5, v.parts) }, (_, i) => fs.doc(db, "stories", uid, "items", s.id, "parts", String(i))));
  }
  await wipe(fs, db, stories.docs.map((s) => fs.doc(db, "stories", uid, "items", s.id)));

  // Offres d'emploi, leurs candidatures, et mes candidatures
  const received = await fs.getDocs(fs.query(fs.collection(db, "applications"), fs.where("jobOwner", "==", uid)));
  await wipe(fs, db, received.docs.map((a) => fs.doc(db, "applications", a.id)));
  const sent = await fs.getDocs(fs.query(fs.collection(db, "applications"), fs.where("candidateId", "==", uid)));
  await wipe(fs, db, sent.docs.map((a) => fs.doc(db, "applications", a.id)));
  const offers = await fs.getDocs(fs.query(fs.collection(db, "jobs"), fs.where("authorId", "==", uid)));
  await wipe(fs, db, offers.docs.map((j) => fs.doc(db, "jobs", j.id)));

  // Amitiés et demandes
  const asked = await Promise.all(["from", "to"].map((side) =>
    fs.getDocs(fs.query(fs.collection(db, "requests"), fs.where(side, "==", uid)))));
  await wipe(fs, db, asked.flatMap((l) => l.docs).map((r) => fs.doc(db, "requests", r.id)));

  // Profil, données privées, compte pro, statut d'activité
  await wipe(fs, db, [
    fs.doc(db, "pros", uid), fs.doc(db, "seekers", uid),  fs.doc(db, "avatars", uid), fs.doc(db, "users_private", uid), fs.doc(db, "users", uid), fs.doc(db, "presence", uid)
  ]);

  await deleteUser(user);
  try {
    localStorage.removeItem("geba_user_" + uid);
    localStorage.removeItem("geba_v1");
  } catch (error) { /* ignoré */ }
  location.reload();
}

// Texte de l'écran de connexion mis à jour (les amis, messages, publications et emplois sont réels)
const demo = document.querySelector(".demo");
if (demo) demo.textContent = "Créez un compte gratuit pour retrouver vos amis, publier et trouver un emploi. Choisissez un mot de passe que vous n'utilisez nulle part ailleurs.";
