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
  chats.forEach((c) => {
    if (c.lastFrom && c.lastFrom !== me && ms(c.lastAt) > (ms(c.seen && c.seen[me]) || 0)) n++;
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
        updateBadge();
        if (!openUid && !$("view-messages").hidden) drawList();
        if (openUid) markSeen();
      },
      (error) => console.warn("Conversations :", error.code || error.message)
    );
    if (mine === session) ready = true;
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
  const ids = lists.flatMap((l) => l.docs)
    .filter((d) => d.data().status === "accepted")
    .map((d) => (d.data().from === me ? d.data().to : d.data().from));
  const found = [];
  for (const uid of [...new Set(ids)]) found.push({ uid, name: await nameOf(uid) });
  if (mine !== session) return;
  friends = found;
  friendsAt = Date.now();
}

// ---------- Liste des conversations ----------
function drawList() {
  const items = [];
  const withChat = [...chats.values()].sort((a, b) => ms(b.lastAt) - ms(a.lastAt));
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
    info.append(title, last);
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
      info.append(el("strong", "", f.name), el("div", "muted", "Écrire à cet ami"));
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
    if (m.text) bubble.append(el("div", "", m.text));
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
  $("chat-messages").replaceChildren(el("p", "muted", "Chargement…"));
  $("chat-input").maxLength = MAX_TEXT;
  listenMessages();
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
      .then(() => drawList())
      .catch((error) => $("contacts").replaceChildren(el("p", "muted", "Messagerie indisponible : " + (error.code || error.message))));
    return;
  }
  drawList();
  loadFriends(false).then(() => { if (!openUid) drawList(); }).catch(() => {});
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
  if (await sendMessage({ text })) $("chat-input").value = "";
  if (submit) submit.disabled = false;
  $("chat-input").focus();
};

// ---------- Zone de brouillon (photo ou vocal avant envoi) ----------
const panel = el("div", "card");
panel.hidden = true;
$("chat-form").before(panel);
const photoInput = el("input");
photoInput.type = "file";
photoInput.accept = "image/*";
photoInput.hidden = true;
const photoButton = el("button", "btn light", "📷");
photoButton.type = "button";
photoButton.setAttribute("aria-label", "Envoyer une photo");
photoButton.onclick = () => photoInput.click();
const micButton = el("button", "btn light", "🎤");
micButton.type = "button";
micButton.setAttribute("aria-label", "Enregistrer un message vocal");
$("chat-form").prepend(photoButton, micButton);
$("chat-form").append(photoInput);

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

// Vocal : jusqu'à 60 secondes, qualité réduite
micButton.onclick = async () => {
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
  const label = el("div", "", "● Enregistrement… 0 s");
  label.style.cssText = "font-weight:700;color:var(--danger);margin-bottom:10px";
  const started = Date.now();
  recording = { recorder, stream, timer: null };
  const stop = el("button", "btn", "■ Arrêter");
  stop.type = "button";
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = clearPanel;
  const row = el("div", "row");
  row.append(stop, cancel);
  showPanel(label, row);

  const finish = () => {
    if (!recording) return;
    clearInterval(recording.timer);
    recording.recorder.onstop = null;
    recording.recorder.stop();
  };
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(recording && recording.timer);
    recording = null;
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
  stop.onclick = () => recorder.stop();
  recorder.start();
  recording.timer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    label.textContent = "● Enregistrement… " + seconds + " s (max " + AUDIO_SECONDS + ")";
    if (seconds >= AUDIO_SECONDS) recorder.stop();
  }, 250);
};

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
  ready = false;
  starting = null;
  openUid = null;
  badge.hidden = true;
  me = user ? user.uid : null;
  if (!user) return;
  // Chargement en tâche de fond, pour ne pas ralentir le démarrage
  setTimeout(() => start().catch((error) => console.warn("Messagerie :", error.code || error.message)), 5000);
});
