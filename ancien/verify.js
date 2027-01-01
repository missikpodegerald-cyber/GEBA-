// =====================================================
// GEBA - Validation des comptes
//  - compte créé avec une adresse e-mail : lien de confirmation envoyé par Firebase
//  - compte créé avec un numéro : code envoyé sur WhatsApp à l'administrateur, qui valide
// Tant que VERIF_ACTIVE vaut false, rien ne change pour les membres (seul l'outil
// administrateur de Paramètres est disponible).
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, sendEmailVerification, signOut }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const VERIF_ACTIVE = false;          // passer à true pour imposer la validation
const ADMIN_WHATSAPP = "";           // numéro WhatsApp de l'administrateur, sans « + » (ex. 22901XXXXXXXX)
const ADMIN = "NFEK4QcXL6bYoqbMEbwUvPBDyof2";
const PHONE_DOMAIN = "@tel.geba-app.pages.dev";

const auth = getAuth(getApp());
let fs = null;
let db = null;
let session = 0;
let me = null;
let overlay = null;
const mailSent = new Set();
const codes = new Map();

const ready = async () => { if (!fs) ({ fs, db } = await getDb()); };
const err = (error) => (error && (error.code || error.message)) || "erreur";
const isPhone = (u) => String(u.email || "").endsWith(PHONE_DOMAIN);
const phoneOf = (u) => "+" + String(u.email).split("@")[0];
const label = (u) => String(u.displayName || "Membre").slice(0, 50);

function codeFor(uid) {
  if (codes.has(uid)) return codes.get(uid);
  let c = "";
  try { c = localStorage.getItem("geba_vcode_" + uid) || ""; } catch (error) { /* ignoré */ }
  if (!/^\d{6}$/.test(c)) {
    c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    try { localStorage.setItem("geba_vcode_" + uid, c); } catch (error) { /* ignoré */ }
  }
  codes.set(uid, c);
  return c;
}

// "ok" = validé · "pending" = en attente · "off" = fonction éteinte · "unknown" = lecture impossible
async function status(user) {
  if (!VERIF_ACTIVE) return "off";
  if (user.uid === ADMIN) return "ok";
  if (!isPhone(user) && user.emailVerified) return "ok";
  try {
    await ready();
    const snap = await fs.getDoc(fs.doc(db, "verified", user.uid));
    return snap.exists() ? "ok" : "pending";
  } catch (error) {
    return "unknown";
  }
}

// ---------- Écran d'attente ----------
function closeOverlay() {
  if (overlay) overlay.remove();
  overlay = null;
}

function button(text, cls, action) {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try { await action(); } catch (error) { toast("Impossible : " + err(error)); }
    b.disabled = false;
  };
  return b;
}

async function recheck(user) {
  if (typeof user.reload === "function") await user.reload().catch(() => {});
  if (typeof user.getIdToken === "function") await user.getIdToken(true).catch(() => {});
  const st = await status(auth.currentUser || user);
  if (st === "ok") {
    closeOverlay();
    toast("Compte validé. Bienvenue sur GEBA !");
    try {
      await ready();
      await fs.deleteDoc(fs.doc(db, "verifreq", user.uid)).catch(() => {});
    } catch (error) { /* ignoré */ }
    if (window.gebaPublish) window.gebaPublish();
  } else {
    toast("Pas encore validé. Réessayez dans quelques minutes.");
  }
}

async function showOverlay(user) {
  closeOverlay();
  overlay = el("div");
  overlay.id = "verif-overlay";
  overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:var(--bg,#f3f5f4);overflow:auto;padding:16px;box-sizing:border-box";
  const box = el("div", "card");
  box.style.cssText = "max-width:520px;margin:20px auto";
  const parts = [el("h2", "", "Validez votre compte")];

  if (isPhone(user)) {
    const code = codeFor(user.uid);
    try {
      await ready();
      const ref = fs.doc(db, "verifreq", user.uid);
      const snap = await fs.getDoc(ref);
      if (!snap.exists() || snap.data().code !== code) {
        await fs.setDoc(ref, { name: label(user), phone: phoneOf(user).slice(0, 20), code, createdAt: fs.serverTimestamp() });
      }
    } catch (error) { /* la demande sera recréée à la prochaine ouverture */ }
    const big = el("div", "", code);
    big.style.cssText = "font-size:2rem;font-weight:700;letter-spacing:6px;margin:12px 0;text-align:center";
    parts.push(
      el("p", "", "Votre numéro " + phoneOf(user) + " doit être validé."),
      el("p", "", "Envoyez ce code sur WhatsApp à l'administrateur de GEBA. WhatsApp lui montre votre vrai numéro, c'est la preuve que ce numéro est bien le vôtre."),
      big
    );
    if (ADMIN_WHATSAPP) {
      const text = "Bonjour, je valide mon compte GEBA. Mon code : " + code + " (nom : " + label(user) + ")";
      const link = el("a", "btn", "📲 Envoyer le code sur WhatsApp");
      link.href = "https://wa.me/" + ADMIN_WHATSAPP + "?text=" + encodeURIComponent(text);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.style.cssText = "display:block;text-align:center;margin-bottom:10px";
      parts.push(link);
    } else {
      parts.push(el("p", "muted", "Le numéro WhatsApp de l'administrateur n'est pas encore configuré."));
    }
    parts.push(
      button("Vérifier ma validation", "btn light", async () => recheck(user)),
      el("p", "muted", "La validation est faite à la main : elle peut prendre un peu de temps.")
    );
  } else {
    if (!mailSent.has(user.uid)) {
      mailSent.add(user.uid);
      sendEmailVerification(user).catch(() => mailSent.delete(user.uid));
    }
    let wait = false;
    parts.push(
      el("p", "", "Un lien de confirmation a été envoyé à " + user.email + "."),
      el("p", "", "Ouvrez votre e-mail (regardez aussi les courriers indésirables), touchez le lien, puis revenez ici."),
      button("J'ai confirmé", "btn", async () => recheck(user)),
      button("Renvoyer le lien", "btn light", async () => {
        if (wait) return toast("Patientez une minute avant de renvoyer.");
        wait = true;
        setTimeout(() => { wait = false; }, 60000);
        await sendEmailVerification(user);
        toast("Lien renvoyé.");
      })
    );
  }
  parts.push(button("Se déconnecter", "btn light", async () => { closeOverlay(); await signOut(auth); }));
  parts.slice(1).forEach((n) => { if (n.tagName === "BUTTON") n.style.marginTop = "10px"; });
  box.append(...parts);
  overlay.append(box);
  document.body.append(overlay);
}

onAuthStateChanged(auth, async (user) => {
  session++;
  const mine = session;
  me = user ? user.uid : null;
  closeOverlay();
  if (!user) return;
  const st = await status(user);
  if (mine !== session) return;
  if (st === "pending") showOverlay(user);
});

// ---------- Outil administrateur (Paramètres) ----------
function adminCard() {
  const c = el("div", "card");
  c.id = "verif-admin";
  const title = "Validation des comptes (administrateur)";
  c.append(el("h3", "", title), el("p", "muted", "Chargement…"));
  (async () => {
    try {
      await ready();
      const snap = await fs.getDocs(fs.query(fs.collection(db, "verifreq"), fs.orderBy("createdAt", "desc"), fs.limit(50)));
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
      const draw = () => {
        const rows = items.map((r) => {
          const row = el("div");
          row.style.cssText = "border-top:1px solid var(--border);padding:8px 0";
          row.append(el("strong", "", (r.name || "Membre") + " · " + (r.phone || "")), el("div", "", "Code : " + (r.code || "")));
          const bar = el("div", "row");
          bar.style.gap = "8px";
          bar.append(
            button("Valider", "btn", async () => {
              await fs.setDoc(fs.doc(db, "verified", r.id), { at: fs.serverTimestamp(), by: me });
              await fs.deleteDoc(fs.doc(db, "verifreq", r.id));
              items.splice(items.indexOf(r), 1);
              toast("Compte validé.");
              draw();
            }),
            button("Refuser", "btn light", async () => {
              await fs.deleteDoc(fs.doc(db, "verifreq", r.id));
              items.splice(items.indexOf(r), 1);
              draw();
            })
          );
          row.append(bar);
          return row;
        });
        const all = button("Valider tous les membres actuels", "btn light", async () => {
          if (!confirm("Valider d'un coup tous les membres déjà inscrits ? À faire une seule fois, avant d'activer la validation obligatoire.")) return;
          const users = await fs.getDocs(fs.query(fs.collection(db, "users"), fs.limit(200)));
          const have = await fs.getDocs(fs.query(fs.collection(db, "verified"), fs.limit(500)));
          const done = new Set(have.docs.map((d) => d.id));
          const todo = users.docs.map((d) => d.id).filter((id) => !done.has(id));
          for (let i = 0; i < todo.length; i += 200) {
            const batch = fs.writeBatch(db);
            todo.slice(i, i + 200).forEach((id) => batch.set(fs.doc(db, "verified", id), { at: fs.serverTimestamp(), by: me }));
            await batch.commit();
          }
          toast(todo.length + " membre(s) validé(s).");
        });
        all.style.marginTop = "10px";
        c.replaceChildren(
          el("h3", "", title),
          el("p", "muted", VERIF_ACTIVE ? "Validation obligatoire : ACTIVE." : "Validation obligatoire : éteinte (aucun membre n'est bloqué)."),
          ...(rows.length ? rows : [el("p", "muted", "Aucune demande en attente.")]),
          all
        );
      };
      draw();
    } catch (error) {
      c.replaceChildren(el("h3", "", title), el("p", "muted", "Indisponible : " + err(error)));
    }
  })();
  return c;
}

let settingsView = null;
function injectAdmin() {
  if (!settingsView || me !== ADMIN || settingsView.hidden || settingsView.querySelector("#verif-admin")) return;
  settingsView.append(adminCard());
}
let tries = 0;
(function hook() {
  settingsView = document.getElementById("view-settings");
  if (settingsView) {
    new MutationObserver(injectAdmin).observe(settingsView, { childList: true });
    return;
  }
  if (++tries < 60) setTimeout(hook, 500);
})();
