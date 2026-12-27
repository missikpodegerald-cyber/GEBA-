// =====================================================
// GEBA - Notifications « j'aime » et commentaires (dans l'application)
// Chargé par posts.js. Écrit dans notifs/{destinataire}/items/{id}, lu puis effacé par le destinataire.
// Les notifications reçues rejoignent la liste de l'onglet Alertes.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const EVERY = 120000;   // relecture au plus toutes les 2 minutes
const MIN_GAP = 30000;  // jamais deux lectures à moins de 30 s

let fs = null;
let db = null;
let me = null;
let session = 0;
let last = 0;
let busy = false;

const ready = async () => { if (!fs) ({ fs, db } = await getDb()); };
const msOf = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.now());
const myName = () => String((typeof data !== "undefined" && data.user && data.user.name) || "Un membre").slice(0, 50);

// ---------- Envoi (appelé par posts.js) ----------
async function send(p, kind, id, text) {
  if (!me || !p || p.uid === me) return;
  try {
    await ready();
    const doc = { from: me, name: myName(), kind, postId: p.id, createdAt: fs.serverTimestamp() };
    if (text) doc.text = String(text).slice(0, 100);
    await fs.setDoc(fs.doc(db, "notifs", p.uid, "items", id), doc);
  } catch (error) {
    console.warn("Notification non envoyée :", error.code || error.message); // jamais bloquant
  }
}

window.gebaNotifs = {
  like: (p) => send(p, "like", "like_" + me + "_" + p.id),
  comment: (p, text) => send(p, "comment", "c_" + me + "_" + Date.now().toString(36), text)
};

// ---------- Réception ----------
async function fetchNotifs(force) {
  if (!me || busy) return;
  if (Date.now() - last < (force ? 5000 : MIN_GAP)) return;
  const mine = session;
  busy = true;
  last = Date.now();
  try {
    await ready();
    const snap = await fs.getDocs(fs.query(fs.collection(db, "notifs", me, "items"), fs.orderBy("createdAt", "desc"), fs.limit(30)));
    if (mine !== session || !snap.docs.length) return;
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).reverse();
    items.forEach((x) => {
      const who = String(x.name || "Un membre");
      const text = x.kind === "like"
        ? who + " a aimé votre publication."
        : who + " a commenté votre publication" + (x.text ? " : « " + x.text + " »" : ".");
      data.notifications.unshift({ text, date: msOf(x.createdAt), read: false });
    });
    save();
    renderBadge();
    const batch = fs.writeBatch(db);
    items.forEach((x) => batch.delete(fs.doc(db, "notifs", me, "items", x.id)));
    await batch.commit();
    if (!$("view-notifications").hidden) renderNotifications();
  } catch (error) {
    console.warn("Notifications indisponibles :", error.code || error.message);
  } finally {
    busy = false;
  }
}

// Relecture quand on ouvre Alertes ou Accueil
const baseNotifications = renderNotifications;
renderNotifications = function () {
  baseNotifications();
  fetchNotifs(true);
};
const baseFeed = renderFeed;
renderFeed = function () {
  baseFeed();
  fetchNotifs(false);
};

setInterval(() => { if (!document.hidden) fetchNotifs(false); }, EVERY);

onAuthStateChanged(auth, (user) => {
  session++;
  last = 0;
  busy = false;
  me = user ? user.uid : null;
  if (me) setTimeout(() => fetchNotifs(true), 1500);
});
