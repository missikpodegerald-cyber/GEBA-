// =====================================================
// GEBA - Alertes : demandes d'ami et nouveaux messages (dans l'application)
// Aucune écriture sur le serveur : les alertes sont calculées à partir de ce que GEBA lit déjà.
// Elles rejoignent la liste de l'onglet Alertes (🔔) et allument le point rouge.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const pending = new Set();

// Vrai seulement si la session locale appartient bien au compte connecté
const live = () =>
  typeof data !== "undefined" && data && data.loggedIn && auth.currentUser &&
  data.uid === auth.currentUser.uid && Array.isArray(data.notifications);

function push(entry) {
  if (!live()) return;
  data.notifications.unshift(entry);
  if (data.notifications.length > 100) data.notifications.length = 100;
  save();
  renderBadge();
  if (!$("view-notifications").hidden) renderNotifications();
}

// Demande d'ami reçue
async function request(id, fromUid, note) {
  if (!live()) return;
  const key = "req_" + id;
  if (pending.has(key) || data.notifications.some((n) => n.key === key)) return;
  pending.add(key);
  try {
    let name = "Un membre";
    try {
      const { fs, db } = await getDb();
      const snap = await fs.getDoc(fs.doc(db, "users", fromUid));
      if (snap.exists()) name = String(snap.data().name || name).slice(0, 50);
    } catch (error) { /* on garde « Un membre » */ }
    if (!live() || data.notifications.some((n) => n.key === key)) return;
    push({
      key,
      text: name + " vous a envoyé une demande d'ami." + (note ? " « " + String(note).slice(0, 100) + " »" : ""),
      date: Date.now(),
      read: false,
      go: "search"
    });
  } finally {
    pending.delete(key);
  }
}

// Nouveau message (une seule alerte non lue par conversation)
function message(chatId, otherUid, name, at) {
  if (!live() || !at) return;
  const key = "msg_" + chatId;
  if (data.notifications.some((n) => n.key === key && n.at === at)) return;
  const old = data.notifications.findIndex((n) => n.key === key && !n.read);
  if (old >= 0) data.notifications.splice(old, 1);
  push({
    key,
    at,
    text: "Nouveau message de " + name + ".",
    date: Date.now(),
    read: false,
    go: "chat",
    uid: otherUid,
    name
  });
}

window.gebaAlerts = { request, message };

// Un appui sur une alerte ouvre la bonne page
const baseRender = renderNotifications;
renderNotifications = function () {
  const list = data.notifications.slice();
  baseRender();
  const cards = [...$("notifications").children];
  list.forEach((n, i) => {
    const card = cards[i];
    if (!card || !n.go) return;
    card.style.cursor = "pointer";
    card.onclick = () => {
      if (n.go === "search") {
        document.querySelector('.nav button[data-view="search"]').click();
      } else if (n.go === "chat") {
        document.dispatchEvent(new CustomEvent("geba-chat", { detail: { uid: n.uid, name: n.name } }));
      }
    };
  });
};
