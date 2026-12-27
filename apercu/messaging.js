// =====================================================
// GEBA - Vraie messagerie entre amis (Firestore, temps réel)
// À charger APRÈS members.js (module).
// Le SDK Firestore complet n'est téléchargé qu'une fois connecté, en tâche de fond.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const auth = getAuth(getApp());
const PAGE = 20;           // messages chargés à la fois (les photos sont lourdes)
const MAX_TEXT = 500;
const PHOTO_MAX = 120000;  // taille maximale d'une photo (caractères) après réduction
const AUDIO_MAX = 190000;  // taille maximale d'un vocal
const AUDIO_SECONDS = 60;  // durée maximale d'un vocal

let fs = null;             // SDK Firestore complet
let db = null;
let me = null;             // mon identifiant
let ready = false;
let starting = null;
let friends = [];          // [{ uid, name }]
let friendsAt = 0;
let chats = new Map();     // chatId -> { id, other, lastText, lastFrom, lastAt, seen }
const names = new Map();   // uid -> nom
let unsubChats = null;
let unsubMessages = null;
let openUid = null;
let openLimit = PAGE;
let opening = 0;           // pour ignorer les anciennes réponses
let session = 0;           // change à chaque connexion / déconnexion
let myVisible = true;      // mes amis voient-ils mon activité ?
const presence = new Map();// uid -> dernière activité (ms)
let presenceTimer = null;
let beatAt = 0;

// ---------- Outils ----------
const chatIdOf = (a, b) => [a, b].sort().join("_");
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : 0);

function timeLabel(t) {
  const d = t && typeof t.toDate === "function" ? t.toDate() : null;
  if (!d) return "…";
  const hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? hm
    : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) + " " + hm;
}

async function nameOf(uid) {
  if (names.has(uid)) return names.get(uid);
  let name = "Membre";
  try {
    const snap = await fs.getDoc(fs.doc(db, "users", uid));
    if (snap.exists()) name = String(snap.data().name || "Membre");
  } catch (error) {
    console.warn(error);
  }
  names.set(uid, name);
  return name;
}

function unreadCount() {
  let n = 0;
  const ids = new Set(friends.map((f) => f.uid));
  chats.forEach((c) => {
    if (ids.has(c.other) && c.lastFrom && c.lastFrom !== me && ms(c.lastAt) > (ms(c.seen && c.seen[me]) || 0)) n++;
  });
  return n;
}

// Pastille sur l'onglet Messages
const navButton = document.querySelector('.nav button[data-view="messages"]');
const badge = el("em");
badge.hidden = true;
navButton.append(badge);
function updateBadge() {
  const n = unreadCount();
  badge.textContent = n;
  badge.hidden = n === 0;
}

// ---------- Activité des amis ----------
function presenceInfo(uid) {
  const last = presence.get(uid);
  if (!last) return null;
  const diff = Date.now() - last;
  if (diff < 4 * 60000) return { text: "● En ligne", online: true };
  const d = new Date(last);
  const mins = Math.max(1, Math.round(diff / 60000));
  if (mins < 60) return { text: "Vu il y a " + mins + " min" };
  if (d.toDateString() === new Date().toDateString()) {
    return { text: "Vu aujourd'hui à " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) };
  }
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(d)) / 86400000);
  return { text: days <= 1 ? "Vu hier" : "Vu il y a " + days + " j" };
}

function statusNode(uid) {
  const info = presenceInfo(uid);
  if (!info) return null;
  const node = el("div", "muted", info.text);
  node.style.fontSize = ".8rem";
  if (info.online) node.style.cssText += ";color:#16a34a;font-weight:700";
  return node;
}

// J'enregistre « actif maintenant » (au plus toutes les 3 minutes)
async function beat(force) {
  if (!ready || !me) return;
  if (!force && Date.now() - beatAt < 60000) return;
  beatAt = Date.now();
  try {
    await fs.setDoc(fs.doc(db, "presence", me), { lastActive: fs.serverTimestamp(), visible: myVisible });
  } catch (error) {
    console.warn("Activité :", error.code || error.message);
  }
}

// Lit l'activité de mes amis (refusé par les règles si l'ami masque son activité)
async function loadPresence(uids) {
  const mine = session;
  await Promise.all(uids.map(async (uid) => {
    try {
      const snap = await fs.getDoc(fs.doc(db, "presence", uid));
      if (mine !== session) return;
      const t = snap.exists() ? ms(snap.data({ serverTimestamps: "estimate" }).lastActive) : 0;
      if (t) presence.set(uid, t);
      else presence.delete(uid);
    } catch (error) {
      presence.delete(uid);
    }
  }));
}

async function refreshPresence() {
  if (!ready || !me || document.visibilityState !== "visible") return;
  if ($("view-messages").hidden) return;
  const uids = openUid ? [openUid] : friends.slice(0, 30).map((f) => f.uid);
  await loadPresence(uids);
  if (openUid) paintStatus();
  else if (!$("view-messages").hidden) drawList();
}

async function startPresence() {
  const mine = session;
  try {
    const own = await fs.getDoc(fs.doc(db, "presence", me));
    if (own.exists()) myVisible = own.data().visible !== false;
  } catch (error) {
    console.warn("Activité :", error.code || error.message);
  }
  if (mine !== session) return;
  beat(true);
  clearInterval(presenceTimer);
  presenceTimer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - beatAt >= 170000) beat(true);
    refreshPresence();
  }, 90000);
}

async function setVisible(value) {
  myVisible = value;
  await beat(true);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  beat(false);
  refreshPresence();
});

// ---------- Démarrage (SDK complet + écoute des conversations) ----------
async function start() {
  if (ready) return;
  if (starting) return starting;
  const mine = session;
  starting = (async () => {
    if (!db) {
      fs = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js");
      db = fs.initializeFirestore(getApp(), { experimentalAutoDetectLongPolling: true });
    }
    await loadFriends(true);
    if (mine !== session) return; // un autre compte s'est connecté entre-temps
    unsubChats = fs.onSnapshot(
      fs.query(fs.collection(db, "chats"), fs.where("members", "array-contains", me)),
      async (snap) => {
        const next = new Map();
        for (const d of snap.docs) {
          const c = d.data({ serverTimestamps: "estimate" });
          const other = c.members.find((u) => u !== me);
          await nameOf(other);
          next.set(d.id, { id: d.id, other, lastText: c.lastText, lastFrom: c.lastFrom, lastAt: c.lastAt, seen: c.seen || {} });
        }
        chats = next;
                if (window.gebaAlerts) next.forEach((c) => { if (c.lastFrom && c.lastFrom !== me && ms(c.lastAt) > (ms(c.seen && c.seen[me]) || 0) && !(openUid === c.other && !$("view-messages").hidden)) window.gebaAlerts.message(c.id, c.other, names.get(c.other) || "Un membre", ms(c.lastAt)); });
        updateBadge();
        if (!openUid && !$("view-messages").hidden) drawList();
        if (openUid) markSeen();
      },
      (error) => console.warn("Conversations :", error.code || error.message)
    );
    if (mine === session) {
      ready = true;
      startPresence();
    }
  })();
  try {
    await starting;
  } finally {
    if (mine === session) starting = null;
  }
}

// Mes amis = demandes acceptées dans les deux sens
async function loadFriends(force) {
  if (!force && Date.now() - friendsAt < 5000) return;
  const mine = session;
  const lists = await Promise.all(["from", "to"].map((side) =>
    fs.getDocs(fs.query(fs.collection(db, "requests"), fs.where(side, "==", me)))));
  const relations = new Map();
  lists.flatMap((l) => l.docs)
    .filter((d) => d.data().status === "accepted")
    .forEach((d) => relations.set(d.data().from === me ? d.data().to : d.data().from, d.id));
  const found = [];
  for (const [uid, requestId] of relations) found.push({ uid, requestId, name: await nameOf(uid) });
  if (mine !== session) return;
  friends = found;
  friendsAt = Date.now();
}

// ---------- Liste des conversations ----------
function drawList() {
  const items = [];

  // Confidentialité : mes amis voient-ils mon activité ?
  const toggle = el("label", "muted");
  toggle.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:12px";
  const check = el("input");
  check.type = "checkbox";
  check.checked = myVisible;
  check.style.cssText = "width:auto;margin:0";
  check.onchange = () => {
    setVisible(check.checked);
    toast(check.checked ? "Vos amis voient votre activité." : "Vos amis ne voient plus votre activité.");
  };
  toggle.append(check, "Afficher mon activité à mes amis");
  items.push(toggle);

  const friendIds = new Set(friends.map((f) => f.uid));
  const withChat = [...chats.values()]
    .filter((c) => friendIds.has(c.other))
    .sort((a, b) => ms(b.lastAt) - ms(a.lastAt));
  const talked = new Set(withChat.map((c) => c.other));

  withChat.forEach((c) => {
    const unread = c.lastFrom !== me && ms(c.lastAt) > (ms(c.seen[me]) || 0);
    const item = el("button", "card row item");
    item.type = "button";
    const info = el("div", "grow");
    const title = el("strong", "", names.get(c.other) || "Membre");
    const last = el("div", "muted", (c.lastFrom === me ? "Vous : " : "") + c.lastText);
    if (unread) last.style.fontWeight = "700";
    last.style.cssText += ";white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    info.style.minWidth = "0";
    const status = statusNode(c.other);
    info.append(title, ...(status ? [status] : []), last);
    const when = el("div", "muted", timeLabel(c.lastAt));
    item.append(avatar({ name: names.get(c.other) || "Membre" }), info, when);
    item.onclick = () => openConversation(c.other);
    items.push(item);
  });

  const fresh = friends.filter((f) => !talked.has(f.uid));
  if (fresh.length) {
    items.push(el("h3", "", "Démarrer une discussion"));
    fresh.forEach((f) => {
      const item = el("button", "card row item");
      item.type = "button";
      const info = el("div", "grow");
      const status = statusNode(f.uid);
      info.append(el("strong", "", f.name), ...(status ? [status] : []), el("div", "muted", "Écrire à cet ami"));
      item.append(avatar({ name: f.name }), info);
      item.onclick = () => openConversation(f.uid);
      items.push(item);
    });
  }

  if (!items.length) {
    items.push(el("p", "muted", "Aucun ami pour l'instant. Ajoutez des amis dans Recherche : quand une demande est acceptée, vous pouvez leur écrire ici."));
  }

  const download = el("button", "btn light", "⬇ Télécharger mes conversations");
  download.type = "button";
  download.style.marginTop = "12px";
  download.onclick = () => downloadAll(download);
  items.push(download);

  $("contacts").replaceChildren(...items);
}

// ---------- Conversation ouverte ----------
const headerRow = $("chat-name").parentElement; // la ligne : ← nom ... Retirer
const statusEl = el("div", "muted");
statusEl.style.cssText = "font-size:.8rem;white-space:nowrap";
const who = el("div", "grow");
who.style.cssText = "min-width:0;flex:1 1 0";
headerRow.style.flexWrap = "nowrap";
$("chat-name").before(who);
$("chat-name").style.cssText += ";display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
who.append($("chat-name"), statusEl);

function paintStatus() {
  const info = openUid ? presenceInfo(openUid) : null;
  statusEl.textContent = info ? info.text : "";
  statusEl.style.color = info && info.online ? "#16a34a" : "";
  statusEl.style.fontWeight = info && info.online ? "700" : "";
}

const unfriendButton = el("button", "btn light", "Retirer");
unfriendButton.type = "button";
unfriendButton.style.cssText = "margin-left:auto;white-space:nowrap;padding:10px 12px";
unfriendButton.setAttribute("aria-label", "Retirer cet ami");
headerRow.append(unfriendButton);
unfriendButton.onclick = async () => {
  const friend = friends.find((f) => f.uid === openUid);
  if (!friend) return;
  if (!confirm("Retirer " + friend.name + " de vos amis ? L'historique de vos messages est conservé, mais vous ne pourrez plus le lire ni écrire tant que vous n'êtes pas de nouveau amis.")) return;
  try {
    await fs.deleteDoc(fs.doc(db, "requests", friend.requestId));
    presence.delete(friend.uid);
    toast(friend.name + " a été retiré de vos amis.");
    friendsAt = 0;
    await loadFriends(true);
    closeChat();
  } catch (error) {
    toast("Action impossible : " + (error.code || error.message));
  }
};

function stopMessages() {
  if (unsubMessages) unsubMessages();
  unsubMessages = null;
}

function drawMessages(snap) {
  const box = $("chat-messages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const first = !box.childElementCount;
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).reverse();
  const nodes = [];

  if (snap.size >= openLimit) {
    const more = el("button", "btn light", "Voir les messages plus anciens");
    more.type = "button";
    more.onclick = () => {
      openLimit += PAGE;
      listenMessages();
    };
    nodes.push(more);
  }
  if (!docs.length) nodes.push(el("p", "muted", "Aucun message. Écrivez le premier !"));

  docs.forEach((m) => {
    const bubble = el("div", "bubble" + (m.from === me ? " me" : ""));
    if (typeof m.photo === "string" && m.photo.startsWith("data:image/")) {
      const img = el("img");
      img.src = m.photo;
      img.alt = "Photo";
      img.loading = "lazy";
      img.style.cssText = "max-width:100%;border-radius:10px;display:block;cursor:pointer;margin-bottom:4px";
      img.onclick = () => showPhoto(m.photo);
      bubble.append(img);
    }
    if (typeof m.audio === "string" && m.audio.startsWith("data:audio/")) {
      const audio = el("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = m.audio;
      audio.style.cssText = "width:210px;max-width:100%";
      bubble.append(audio, el("div", "", "🎤 " + (m.audioSec || "") + " s"));
    }
    if (m.text) {
      const body = el("div", "", m.text);
      body.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere";
      bubble.append(body);
    }
    const time = el("div", "", timeLabel(m.createdAt));
    time.style.cssText = "font-size:.7rem;opacity:.7;text-align:right";
    bubble.append(time);
    nodes.push(bubble);
  });

  box.replaceChildren(...nodes);
  if (first || nearBottom) box.scrollTop = box.scrollHeight;
  markSeen(docs);
}

// Marque la conversation comme lue (une écriture seulement si nécessaire)
const marked = new Map(); // conversation -> dernier message déjà marqué lu
async function markSeen(docs) {
  const c = chats.get(chatIdOf(me, openUid));
  if (!c || c.lastFrom === me || ms(c.lastAt) <= (ms(c.seen[me]) || 0)) return;
  if (marked.get(c.id) === ms(c.lastAt)) return; // déjà demandé
  marked.set(c.id, ms(c.lastAt));
  try {
    await fs.updateDoc(fs.doc(db, "chats", c.id), new fs.FieldPath("seen", me), fs.serverTimestamp());
  } catch (error) {
    console.warn("Lu :", error.code || error.message);
  }
}

function listenMessages() {
  stopMessages();
  const id = chatIdOf(me, openUid);
  unsubMessages = fs.onSnapshot(
    fs.query(fs.collection(db, "chats", id, "messages"), fs.orderBy("createdAt", "desc"), fs.limit(openLimit)),
    drawMessages,
    (error) => {
      $("chat-messages").replaceChildren(el("p", "muted",
        error.code === "permission-denied"
          ? "Conversation indisponible : il faut être amis pour écrire et lire des messages."
          : "Messages indisponibles : " + (error.code || error.message)));
    }
  );
}

async function openConversation(uid) {
  const token = ++opening;
  try {
    await start();
  } catch (error) {
    toast("Messagerie indisponible : " + (error.code || error.message));
    return;
  }
  if (token !== opening) return;
  openUid = uid;
  openLimit = PAGE;
  $("contacts").hidden = true;
  $("chat").hidden = false;
  $("chat-name").textContent = await nameOf(uid);
  paintStatus();
  $("chat-messages").replaceChildren(el("p", "muted", "Chargement…"));
  $("chat-input").maxLength = MAX_TEXT;
  listenMessages();
  refreshPresence();
  $("chat-input").focus();
}

function closeChat() {
  opening++;
  clearPanel();
  stopMessages();
  openUid = null;
  $("chat").hidden = true;
  $("contacts").hidden = false;
  if (!me) return $("contacts").replaceChildren(el("p", "muted", "Connectez-vous pour écrire à vos amis."));
  if (!ready) {
    $("contacts").replaceChildren(el("p", "muted", "Chargement de la messagerie…"));
    start()
      .then(() => { drawList(); return refreshPresence(); })
      .catch((error) => $("contacts").replaceChildren(el("p", "muted", "Messagerie indisponible : " + (error.code || error.message))));
    return;
  }
  drawList();
  loadFriends(false)
    .then(() => { if (!openUid) drawList(); return refreshPresence(); })
    .catch(() => {});
}
renderContacts = () => closeChat();

$("chat-back").onclick = closeChat;

// ---------- Envoi ----------
// payload : { text?, photo?, audio?, audioSec? } — au moins un des trois contenus
async function sendMessage(payload) {
  if (!openUid || !ready) return false;
  const other = openUid;
  const id = chatIdOf(me, other);
  const message = { from: me, createdAt: fs.serverTimestamp() };
  if (payload.text) message.text = payload.text;
  if (payload.photo) message.photo = payload.photo;
  if (payload.audio) {
    message.audio = payload.audio;
    message.audioSec = payload.audioSec;
  }
  const summary = payload.photo
    ? "📷 " + (payload.text || "Photo").slice(0, 90)
    : payload.audio ? "🎤 Message vocal" : payload.text;
  try {
    const batch = fs.writeBatch(db);
    batch.set(fs.doc(fs.collection(db, "chats", id, "messages")), message);
    batch.set(fs.doc(db, "chats", id), {
      members: [me, other].sort(),
      lastText: summary.slice(0, 100),
      lastFrom: me,
      lastAt: fs.serverTimestamp(),
      seen: { [me]: fs.serverTimestamp() }
    }, { merge: true });
    await batch.commit();
    return true;
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "Message non envoyé : il faut être amis, et les règles de sécurité doivent être à jour."
      : "Message non envoyé : " + (error.code || error.message));
    return false;
  }
}

$("chat-form").onsubmit = async (event) => {
  event.preventDefault();
  const text = $("chat-input").value.trim().slice(0, MAX_TEXT);
  if (!text) return;
  const submit = $("chat-form").querySelector('button[type="submit"], button:not([type])');
  if (submit) submit.disabled = true;
  if (await sendMessage({ text })) {
    $("chat-input").value = "";
    $("chat-input").dispatchEvent(new Event("input"));
  }
  if (submit) submit.disabled = false;
  $("chat-input").focus();
};

// Champ de message : grandit avec le texte (jusqu'à 5 lignes) pour tout relire
{
  const old = $("chat-input");
  const input = document.createElement("textarea");
  input.id = "chat-input";
  input.rows = 1;
  input.placeholder = old.placeholder;
  input.maxLength = MAX_TEXT;
  input.autocomplete = "off";
  input.setAttribute("autocapitalize", "sentences");
  input.style.cssText = "margin:0;flex:1;min-width:0;resize:none;overflow-y:auto;line-height:1.35;max-height:130px;font:inherit";
  old.replaceWith(input);
  $("chat-form").style.alignItems = "flex-end";
  const send = $("chat-form").querySelector('button[type="submit"], button:not([type])');
  send.textContent = "➤";
  send.setAttribute("aria-label", "Envoyer");
  send.style.cssText += ";padding:10px 14px;min-width:0;flex:none";
  const grow = () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight + 2, 130) + "px";
  };
  input.addEventListener("input", grow);
  // Ordinateur : Entrée envoie, Maj+Entrée = nouvelle ligne. Téléphone : Entrée = nouvelle ligne.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && window.matchMedia("(pointer:fine)").matches) {
      event.preventDefault();
      $("chat-form").requestSubmit();
    }
  });
}

// ---------- Zone de brouillon (photo ou vocal avant envoi) ----------
const panel = el("div", "card");
panel.hidden = true;
$("chat-form").before(panel);
const photoInput = el("input");
photoInput.type = "file";
photoInput.accept = "image/*";
photoInput.hidden = true;
const cameraInput = el("input");
cameraInput.type = "file";
cameraInput.accept = "image/*";
cameraInput.setAttribute("capture", "environment");
cameraInput.hidden = true;
// Bouton « + » (comme dans l'application Claude) : ouvre un petit menu de choix
const photoButton = el("button", "btn light", "+");
photoButton.type = "button";
photoButton.setAttribute("aria-label", "Ajouter une photo");
photoButton.style.cssText = "padding:0;min-width:0;flex:none;width:42px;height:42px;border-radius:50%;font-size:1.5rem;line-height:1;display:grid;place-items:center";
const plusMenu = el("div", "plus-menu");
plusMenu.hidden = true;
plusMenu.style.cssText = "background:var(--card);border:1px solid var(--border);border-radius:12px;box-shadow:0 4px 16px rgba(0,0,0,.18);position:absolute;left:0;bottom:calc(100% + 6px);z-index:5;padding:6px;display:flex;flex-direction:column;gap:6px;min-width:190px";
{
  const gallery = el("button", "btn light", "🖼️ Photo de la galerie");
  gallery.type = "button";
  gallery.onclick = () => { plusMenu.hidden = true; photoInput.click(); };
  const shoot = el("button", "btn light", "📸 Prendre une photo");
  shoot.type = "button";
  shoot.onclick = () => { plusMenu.hidden = true; cameraInput.click(); };
  plusMenu.append(gallery, shoot);
}
photoButton.onclick = () => { plusMenu.hidden = !plusMenu.hidden; };
document.addEventListener("click", (event) => {
  if (!plusMenu.hidden && !plusMenu.contains(event.target) && event.target !== photoButton) plusMenu.hidden = true;
});
const micButton = el("button", "btn light", "🎤");
micButton.type = "button";
micButton.setAttribute("aria-label", "Enregistrer un message vocal");
micButton.style.cssText = "padding:0;min-width:0;flex:none;width:42px;height:42px;border-radius:50%;display:grid;place-items:center";
$("chat-form").prepend(photoButton);
$("chat-form").insertBefore(micButton, $("chat-form").querySelector('button[type="submit"], button:not([type])'));
$("chat-form").append(photoInput, cameraInput, plusMenu);
$("chat-form").style.position = "relative";
{ // Champ vide : micro. Texte écrit : bouton Envoyer à la place du micro.
  const form = $("chat-form");
  const input = $("chat-input");
  const send = form.querySelector('button[type="submit"], button:not([type])');
  const swap = () => {
    const has = Boolean(input.value.trim());
    send.hidden = !has;
    micButton.hidden = has;
  };
  input.addEventListener("input", swap);
  input.style.borderRadius = "22px";
  send.style.borderRadius = "50%";
  send.style.cssText += ";width:42px;height:42px;padding:0";
  swap();
}

let recording = null; // enregistrement en cours

function showPanel(...nodes) {
  panel.replaceChildren(...nodes);
  panel.hidden = false;
  $("chat-form").hidden = true;
}

function clearPanel() {
  if (recording) {
    clearInterval(recording.timer);
    recording.stream.getTracks().forEach((t) => t.stop());
    recording.recorder.onstop = null;
    try { recording.recorder.stop(); } catch (error) { /* déjà arrêté */ }
    recording = null;
  }
  panel.replaceChildren();
  panel.hidden = true;
  $("chat-form").hidden = false;
}

function draftButtons(sendLabel, onSend) {
  const row = el("div", "row");
  const send = el("button", "btn", sendLabel);
  send.type = "button";
  send.onclick = async () => {
    send.disabled = true;
    if (await onSend()) clearPanel();
    else send.disabled = false;
  };
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = clearPanel;
  row.append(send, cancel);
  return row;
}

// Photo : réduite à environ 100 Ko avant l'envoi
async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file);
  for (const side of [900, 720, 560]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.7, 0.55, 0.4]) {
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= PHOTO_MAX) return url;
    }
  }
  throw new Error("Photo trop lourde");
}

cameraInput.onchange = () => {
  const file = cameraInput.files[0];
  cameraInput.value = "";
  if (!file) return;
  const list = new DataTransfer();
  list.items.add(file);
  photoInput.files = list.files;
  photoInput.onchange();
};

photoInput.onchange = async () => {
  const file = photoInput.files[0];
  photoInput.value = "";
  if (!file || !openUid) return;
  let photo;
  try {
    photo = await compressPhoto(file);
  } catch (error) {
    return toast("Photo impossible à préparer (format non pris en charge ou trop lourde).");
  }
  const preview = el("img");
  preview.src = photo;
  preview.alt = "Aperçu de la photo";
  preview.style.cssText = "max-width:100%;max-height:40vh;border-radius:10px;display:block;margin:0 auto 10px";
  const caption = el("input");
  caption.placeholder = "Ajouter un texte (facultatif)";
  caption.maxLength = MAX_TEXT;
  caption.style.marginBottom = "10px";
  showPanel(preview, caption, draftButtons("Envoyer la photo", () =>
    sendMessage({ photo, text: caption.value.trim().slice(0, MAX_TEXT) })));
};

// Vocal façon WhatsApp : maintenir le micro, glisser vers le haut pour verrouiller,
// vers la gauche pour annuler. Le vocal s'écoute avant l'envoi.
micButton.style.cssText += ";touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none";
micButton.addEventListener("contextmenu", (event) => event.preventDefault());
$("chat-form").style.position = "relative";
const recBar = el("div", "card");
recBar.hidden = true;
recBar.style.cssText = "position:absolute;left:0;right:0;bottom:100%;margin:0 0 6px;z-index:5;box-shadow:0 2px 10px rgba(0,0,0,.25)";
$("chat-form").append(recBar);

let hold = null; // geste en cours { x, y, ended }
const buzz = () => { try { navigator.vibrate && navigator.vibrate(25); } catch (error) { /* ignoré */ } };
const clock = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");

function hideBar() {
  recBar.hidden = true;
  recBar.replaceChildren();
}
const baseClear = clearPanel;
clearPanel = function () { // eslint-disable-line no-func-assign
  baseClear();
  hideBar();
};

function lockRecording() {
  if (!recording || recording.locked) return;
  recording.locked = true;
  buzz();
  const stop = el("button", "btn", "■ Arrêter");
  stop.type = "button";
  stop.onclick = () => recording && recording.recorder.stop();
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = () => clearPanel();
  const row = el("div", "row");
  row.append(stop, cancel);
  recording.hint.replaceChildren(row);
}

async function beginRecording(gesture) {
  if (!openUid) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
    return toast("Les messages vocaux ne sont pas pris en charge par ce navigateur.");
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    return toast("Micro refusé ou indisponible. Autorisez le micro pour GEBA dans votre navigateur.");
  }
  if (gesture.ended || recording) { // doigt déjà levé : on n'enregistre pas
    stream.getTracks().forEach((t) => t.stop());
    return toast("Maintenez le bouton micro enfoncé pour enregistrer.");
  }
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
    .find((type) => MediaRecorder.isTypeSupported(type)) || "";
  let recorder;
  try {
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 });
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop());
    return toast("Enregistrement vocal impossible sur cet appareil.");
  }
  const chunks = [];
  const started = Date.now();
  const label = el("div", "", "● 0:00");
  label.style.cssText = "font-weight:700;color:var(--danger);margin-bottom:4px";
  const hint = el("div", "muted", "← glissez pour annuler · ↑ glissez pour verrouiller");
  hint.style.fontSize = ".85rem";
  recBar.replaceChildren(label, hint);
  recBar.hidden = false;
  recording = { recorder, stream, timer: null, locked: false, hint, started };
  buzz();

  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(recording && recording.timer);
    recording = null;
    hideBar();
    const seconds = Math.max(1, Math.min(AUDIO_SECONDS, Math.round((Date.now() - started) / 1000)));
    const blob = new Blob(chunks, { type: recorder.mimeType || mime || "audio/webm" });
    const reader = new FileReader();
    reader.onload = () => {
      const audio = String(reader.result);
      if (audio.length > AUDIO_MAX) {
        clearPanel();
        return toast("Vocal trop lourd. Enregistrez un message plus court.");
      }
      const player = el("audio");
      player.controls = true;
      player.src = audio;
      player.style.cssText = "width:100%;margin-bottom:10px";
      showPanel(el("div", "muted", "Écoutez votre vocal (" + seconds + " s) avant de l'envoyer."), player,
        draftButtons("Envoyer le vocal", () => sendMessage({ audio, audioSec: seconds })));
    };
    reader.readAsDataURL(blob);
  };
  recorder.start();
  recording.timer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    label.textContent = "● " + clock(seconds) + " / " + clock(AUDIO_SECONDS);
    if (seconds >= AUDIO_SECONDS) recorder.stop();
  }, 250);
}

micButton.addEventListener("pointerdown", (event) => {
  if (!openUid || (event.pointerType === "mouse" && event.button !== 0)) return;
  event.preventDefault();
  try { micButton.setPointerCapture(event.pointerId); } catch (error) { /* ignoré */ }
  hold = { x: event.clientX, y: event.clientY, ended: false };
  beginRecording(hold);
});
micButton.addEventListener("pointermove", (event) => {
  if (!hold || hold.ended || !recording || recording.locked) return;
  const dx = event.clientX - hold.x;
  const dy = event.clientY - hold.y;
  if (dy < -60) lockRecording();
  else if (dx < -90) { buzz(); clearPanel(); hold.ended = true; }
});
const release = (cancelled) => {
  if (!hold) return;
  const gesture = hold;
  hold = null;
  gesture.ended = true;
  if (!recording || recording.locked) return;
  if (cancelled) return clearPanel();
  if (Date.now() - recording.started < 1000) {
    clearPanel();
    return toast("Maintenez le bouton micro enfoncé pour enregistrer.");
  }
  recording.recorder.stop();
};
micButton.addEventListener("pointerup", () => release(false));
micButton.addEventListener("pointercancel", () => release(true));

// ---------- Agrandir une photo ----------
function showPhoto(src) {
  const overlay = el("div");
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;z-index:50;padding:8px";
  const img = el("img");
  img.src = src;
  img.alt = "Photo";
  img.style.cssText = "max-width:100%;max-height:100%";
  overlay.append(img);
  overlay.onclick = () => overlay.remove();
  document.body.append(overlay);
}

// ---------- Téléchargement de mes conversations ----------
async function downloadAll(button) {
  if (!chats.size) return toast("Aucune conversation à télécharger.");
  button.disabled = true;
  toast("Préparation du fichier…");
  try {
    const lines = ["Conversations GEBA - exportées le " + new Date().toLocaleString("fr-FR"), ""];
    for (const c of [...chats.values()].sort((a, b) => ms(a.lastAt) - ms(b.lastAt))) {
      lines.push("=== Conversation avec " + (names.get(c.other) || "Membre") + " ===");
      const snap = await fs.getDocs(fs.query(fs.collection(db, "chats", c.id, "messages"), fs.orderBy("createdAt", "asc"), fs.limit(5000)));
      snap.docs.forEach((d) => {
        const m = d.data({ serverTimestamps: "estimate" });
        const date = m.createdAt && m.createdAt.toDate ? m.createdAt.toDate().toLocaleString("fr-FR") : "";
        const content = (m.photo ? "[photo] " : "") + (m.audio ? "[message vocal " + (m.audioSec || "") + " s] " : "") + (m.text || "");
        lines.push("[" + date + "] " + (m.from === me ? "Moi" : names.get(c.other) || "Membre") + " : " + content.trim());
      });
      lines.push("");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "geba-conversations-" + new Date().toISOString().slice(0, 10) + ".txt";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  } catch (error) {
    toast("Téléchargement impossible : " + (error.code || error.message));
  } finally {
    button.disabled = false;
  }
}

// ---------- Bouton « Écrire » (depuis Recherche) ----------
document.addEventListener("geba-chat", (event) => {
  if (!me) return;
  names.set(event.detail.uid, event.detail.name);
  show("messages");
  openConversation(event.detail.uid);
});

// ---------- Connexion / déconnexion ----------
onAuthStateChanged(auth, (user) => {
  session++;
  clearPanel();
  stopMessages();
  if (unsubChats) unsubChats();
  unsubChats = null;
  chats = new Map();
  friends = [];
  friendsAt = 0;
  marked.clear();
  clearInterval(presenceTimer);
  presenceTimer = null;
  presence.clear();
  myVisible = true;
  beatAt = 0;
  ready = false;
  starting = null;
  openUid = null;
  badge.hidden = true;
  me = user ? user.uid : null;
  if (!user) return;
  // Chargement en tâche de fond, pour ne pas ralentir le démarrage
  setTimeout(() => start().catch((error) => console.warn("Messagerie :", error.code || error.message)), 5000);
});
