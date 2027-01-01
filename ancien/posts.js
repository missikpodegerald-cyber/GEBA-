// =====================================================
// GEBA - Vraies publications (Firestore) : publiques ou réservées aux amis
// À charger APRÈS messaging.js (module).
// Chaque publication : wall/{auteur}/posts/{id}  (audience : "public" ou "friends")
// J'aime : liste likedBy dans la publication. Commentaires : sous-collection.
// Vidéos courtes : réduites dans le navigateur (15 s max, 2,5 Mo max), découpées en
// parties wall/{auteur}/posts/{id}/parts/{0..4}, lues seulement quand on appuie sur « Lire ».
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const MAX_TEXT = 1000;
const MAX_COMMENT = 300;
const PHOTO_MAX = 120000;
const MAX_FRIENDS = 40;     // murs lus à chaque actualisation (limite les lectures)
const CACHE_MS = 60000;     // pas de nouvelle lecture avant 60 s sauf demande
const MAX_SEC = 15;         // durée maximale d'une vidéo
const MAX_BYTES = 2500000;  // taille maximale après réduction
const PART = 700000;        // caractères par partie (multiple de 4)
const MAX_VIDEOS = 5;       // vidéos conservées par membre (protège le quota gratuit)

let fs = null;
let db = null;
let me = null;
let myName = "";
let session = 0;
let posts = new Map();      // "auteur/id" -> publication
let comments = new Map();   // "auteur/id" -> commentaires déjà chargés
let loadedAt = 0;
let loading = false;
let perWall = 5;            // publications lues par mur
let shown = 20;             // publications affichées
let more = false;
let photo = "";             // photo en préparation
const videoUrls = new Map(); // "auteur/id" -> adresse locale de la vidéo déjà chargée

const key = (p) => p.uid + "/" + p.id;
const when = (t) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const msOf = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.now());

async function ready() {
  if (!fs) ({ fs, db } = await getDb());
}

async function myDisplayName() {
  if (myName) return myName;
  await ready();
  try {
    const snap = await fs.getDoc(fs.doc(db, "users", me));
    if (snap.exists()) myName = String(snap.data().name || "");
  } catch (error) {
    console.warn(error);
  }
  return myName || "Membre";
}

// Mes amis = demandes acceptées dans les deux sens
async function friendList() {
  const lists = await Promise.all(["from", "to"].map((side) =>
    fs.getDocs(fs.query(fs.collection(db, "requests"), fs.where(side, "==", me)))));
  const ids = new Set();
  lists.flatMap((l) => l.docs)
    .filter((d) => d.data().status === "accepted")
    .forEach((d) => ids.add(d.data().from === me ? d.data().to : d.data().from));
  return [...ids].slice(0, MAX_FRIENDS);
}

function toPost(uid, d) {
  const x = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id, uid, name: String(x.name || "Membre"), text: x.text || "", photo: x.photo || "",
    createdAt: msOf(x.createdAt), likedBy: Array.isArray(x.likedBy) ? x.likedBy : [],
    video: x.video && typeof x.video === "object" ? x.video : null,
    poster: typeof x.poster === "string" ? x.poster : "",
    audience: x.audience === "public" ? "public" : "friends"
  };
}

// Publications publiques de tous les membres (même non amis)
let publicProblem = false;
async function readPublic(n) {
  try {
    const snap = await fs.getDocs(fs.query(fs.collectionGroup(db, "posts"),
      fs.where("audience", "==", "public"), fs.orderBy("createdAt", "desc"), fs.limit(n)));
    publicProblem = false;
    return snap.docs.map((d) => toPost(String(d.data().authorId || ""), d)).filter((p) => p.uid);
  } catch (error) {
    console.warn("Publications publiques indisponibles :", error.code || error.message);
        publicProblem = String(error.code || error.message || "erreur");
    return [];
  }
}

// Choix « Public / Amis » pour les nouvelles publications (Public par défaut)
const audienceSel = document.createElement("select");
audienceSel.setAttribute("aria-label", "Qui peut voir cette publication");
[["public", "🌍 Public"], ["friends", "👥 Amis"]].forEach(([v, t]) => audienceSel.append(new Option(t, v)));
try { audienceSel.value = localStorage.getItem("geba_audience") === "friends" ? "friends" : "public"; } catch (error) { /* ignoré */ }
audienceSel.onchange = () => { try { localStorage.setItem("geba_audience", audienceSel.value); } catch (error) { /* ignoré */ } };
const audience = () => (audienceSel.value === "friends" ? "friends" : "public");

async function readWall(uid, n) {
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "wall", uid, "posts"), fs.orderBy("createdAt", "desc"), fs.limit(n)));
    return snap.docs.map((d) => toPost(uid, d));
  } catch (error) {
    return []; // plus amis, ou règles non publiées
  }
}

async function loadFeed() {
  if (!me || loading) return;
  const mine = session;
  loading = true;
  try {
    await ready();
    const friends = await friendList();
    const [lists, pub] = await Promise.all([
      Promise.all([me, ...friends].map((uid) => readWall(uid, perWall))),
      readPublic(Math.min(50, shown))
    ]);
    if (mine !== session) return;
    posts = new Map();
    lists.flat().forEach((p) => posts.set(key(p), p));
    pub.forEach((p) => posts.set(key(p), p));
    more = lists.some((l) => l.length >= perWall) || pub.length >= shown;
    loadedAt = Date.now();
  } catch (error) {
    toast("Publications indisponibles : " + (error.code || error.message));
  } finally {
    loading = false;
  }
}

// ---------- Affichage ----------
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

async function removePost(p) {
  if (!confirm("Supprimer cette publication et ses commentaires ?")) return;
  try {
    await ready();
    const snap = await fs.getDocs(fs.query(fs.collection(db, "wall", me, "posts", p.id, "comments"), fs.limit(400)));
    const batch = fs.writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref || fs.doc(db, "wall", me, "posts", p.id, "comments", d.id)));
    if (p.video) for (let i = 0; i < p.video.parts; i++) batch.delete(fs.doc(db, "wall", me, "posts", p.id, "parts", String(i)));
    if (snap.docs.length || p.video) await batch.commit();
    await fs.deleteDoc(fs.doc(db, "wall", me, "posts", p.id));
    posts.delete(key(p));
    comments.delete(key(p));
    if (videoUrls.has(key(p))) { URL.revokeObjectURL(videoUrls.get(key(p))); videoUrls.delete(key(p)); }
    toast("Publication supprimée.");
    refreshViews();
  } catch (error) {
    toast("Suppression impossible : " + (error.code || error.message));
  }
}

async function toggleLike(p, button) {
  const had = p.likedBy.includes(me);
  const paint = () => {
    const liked = p.likedBy.includes(me);
    button.textContent = "❤️ J'aime (" + p.likedBy.length + ")";
    button.classList.toggle("liked", liked);
  };
  p.likedBy = had ? p.likedBy.filter((u) => u !== me) : [...p.likedBy, me];
  paint();
  try {
    await ready();
    await fs.updateDoc(fs.doc(db, "wall", p.uid, "posts", p.id), { likedBy: had ? fs.arrayRemove(me) : fs.arrayUnion(me) });
        if (!had && window.gebaNotifs) window.gebaNotifs.like(p);
  } catch (error) {
    p.likedBy = had ? [...p.likedBy, me] : p.likedBy.filter((u) => u !== me);
    paint();
    toast("J'aime impossible : " + (error.code || error.message));
  }
}

function commentBox(p) {
  const box = el("div");
  const list = el("div");
  const draw = () => {
    const items = comments.get(key(p)) || [];
    list.replaceChildren(...(items.length ? items.map((c) => {
      const line = el("div", "comment");
      line.append(el("strong", "", c.name + " : "), document.createTextNode(c.text));
      if (c.from === me || p.uid === me) {
        const del = el("button", "btn light", "🗑️");
        del.type = "button";
        del.style.cssText = "padding:2px 8px;margin-left:8px";
        del.setAttribute("aria-label", "Supprimer le commentaire");
        del.onclick = async () => {
          try {
            await fs.deleteDoc(fs.doc(db, "wall", p.uid, "posts", p.id, "comments", c.id));
            comments.set(key(p), (comments.get(key(p)) || []).filter((x) => x.id !== c.id));
            draw();
          } catch (error) {
            toast("Suppression impossible : " + (error.code || error.message));
          }
        };
        line.append(del);
      }
      return line;
    }) : [el("p", "muted", "Aucun commentaire.")]));
  };

  const form = el("form", "row comment-form");
  const input = el("input", "grow");
  input.placeholder = "Commenter…";
  input.maxLength = MAX_COMMENT;
  const send = el("button", "btn", "OK");
  form.append(input, send);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim().slice(0, MAX_COMMENT);
    if (!text) return;
    send.disabled = true;
    try {
      const name = await myDisplayName();
      const ref = fs.doc(fs.collection(db, "wall", p.uid, "posts", p.id, "comments"));
      await fs.setDoc(ref, { from: me, name, text, createdAt: fs.serverTimestamp() });
      comments.set(key(p), [...(comments.get(key(p)) || []), { id: ref.id, from: me, name, text }]);
            if (window.gebaNotifs) window.gebaNotifs.comment(p, text);
      input.value = "";
      draw();
    } catch (error) {
      toast(error.code === "permission-denied" ? "Commentaire refusé (règles Firebase à mettre à jour)." : "Commentaire impossible : " + (error.code || error.message));
    }
    send.disabled = false;
  };

  box.append(list, form);
  box.load = async () => {
    list.replaceChildren(el("p", "muted", "Chargement…"));
    try {
      await ready();
      const snap = await fs.getDocs(fs.query(fs.collection(db, "wall", p.uid, "posts", p.id, "comments"), fs.orderBy("createdAt", "asc"), fs.limit(50)));
      comments.set(key(p), snap.docs.map((d) => {
        const x = d.data({ serverTimestamps: "estimate" });
        return { id: d.id, from: x.from, name: String(x.name || "Membre"), text: String(x.text || "") };
      }));
    } catch (error) {
      comments.set(key(p), []);
      toast("Commentaires indisponibles : " + (error.code || error.message));
    }
    draw();
  };
  return box;
}

// ---------- Lecture d'une vidéo (chargée seulement quand on appuie sur Lire) ----------
const sizeLabel = (n) => (n >= 1000000 ? (n / 1000000).toFixed(1) + " Mo" : Math.max(1, Math.round(n / 1000)) + " Ko");

function bytesOf(base64) {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function videoUrl(p) {
  if (videoUrls.has(key(p))) return videoUrls.get(key(p));
  await ready();
  const docs = await Promise.all(Array.from({ length: p.video.parts }, (_, i) =>
    fs.getDoc(fs.doc(db, "wall", p.uid, "posts", p.id, "parts", String(i)))));
  const pieces = docs.map((d) => {
    if (!d.exists()) throw new Error("vidéo incomplète");
    return bytesOf(String(d.data().data));
  });
  const url = URL.createObjectURL(new Blob(pieces, { type: p.video.mime }));
  videoUrls.set(key(p), url);
  return url;
}

function showVideo(url, holder) {
  const v = document.createElement("video");
  v.controls = true;
  v.playsInline = true;
  v.preload = "metadata";
  v.src = url;
  v.style.cssText = "width:100%;max-height:70vh;border-radius:10px;background:#000;display:block";
  // Les vidéos enregistrées par le navigateur n'indiquent pas leur durée : on la fait calculer
  v.addEventListener("loadedmetadata", () => {
    if (v.duration === Infinity) {
      v.currentTime = 1e101;
      v.addEventListener("timeupdate", function reset() {
        v.removeEventListener("timeupdate", reset);
        v.currentTime = 0;
      });
    }
  });
  holder.replaceChildren(v);
}

function videoBlock(p) {
  const holder = el("div");
  holder.style.cssText = "position:relative;margin:8px 0;border-radius:10px;overflow:hidden;background:#000;min-height:140px";
  if (p.poster) {
    const img = el("img");
    img.src = p.poster;
    img.alt = "Aperçu de la vidéo";
    img.style.cssText = "width:100%;display:block;opacity:.8";
    holder.append(img);
  }
  const play = el("button", "btn", "▶ Lire la vidéo (" + p.video.sec + " s · " + sizeLabel(p.video.size) + ")");
  play.type = "button";
  play.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);white-space:normal;max-width:90%";
  play.onclick = async () => {
    play.disabled = true;
    play.textContent = "Chargement…";
    try {
      showVideo(await videoUrl(p), holder);
    } catch (error) {
      play.disabled = false;
      play.textContent = "▶ Réessayer";
      toast(error.code === "permission-denied" ? "Vidéo indisponible (publication réservée aux amis ou règles à mettre à jour)." : "Vidéo indisponible : " + (error.code || error.message));
    }
  };
  holder.append(play);
  return holder;
}

async function share(p) {
  const data = { title: "GEBA", text: (p.text || "Une publication de " + p.name).slice(0, 100), url: location.origin + "/" };
  try {
    if (navigator.share) await navigator.share(data);
    else {
      await navigator.clipboard.writeText(data.url);
      toast("Lien de GEBA copié.");
    }
  } catch (error) {
    if (error && error.name !== "AbortError") toast("Partage impossible sur cet appareil.");
  }
}

function postCard(p) {
  const card = el("article", "card");
  const head = el("div", "row");
  const info = el("div", "grow");
  info.append(el("strong", "", p.name), el("div", "muted", when(p.createdAt)));
  head.append(window.gebaAvatar ? window.gebaAvatar(p.uid, p.name) : avatar({ name: p.name }), info);
  if (p.uid === me) {
    const del = el("button", "btn light", "🗑️");
    del.type = "button";
    del.setAttribute("aria-label", "Supprimer la publication");
    del.onclick = () => removePost(p);
    head.append(del);
  }
  card.append(head);

  if (p.text) {
    const text = el("p", "post-text", p.text);
    text.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere";
    card.append(text);
  }
  if (p.photo && p.photo.startsWith("data:image/")) {
    const img = el("img", "post-img");
    img.src = p.photo;
    img.alt = "Photo publiée";
    img.loading = "lazy";
    img.style.cursor = "pointer";
    img.onclick = () => showPhoto(p.photo);
    card.append(img);
  }

  if (p.video) card.append(videoBlock(p));

  const actions = el("div", "actions");
  const like = el("button", "btn light" + (p.likedBy.includes(me) ? " liked" : ""), "❤️ J'aime (" + p.likedBy.length + ")");
  like.type = "button";
  like.onclick = () => toggleLike(p, like);
  const talk = el("button", "btn light", "💬 Commentaires");
  talk.type = "button";
  const send = el("button", "btn light", "↗ Partager");
  send.type = "button";
  send.onclick = () => share(p);
  actions.style.flexWrap = "wrap";
    actions.append(like, talk, send);
  if (window.gebaMod && p.uid !== me) actions.append(...window.gebaMod.buttons(p));
  card.append(actions);

  let box = null;
  talk.onclick = () => {
    if (box) {
      box.remove();
      box = null;
      return;
    }
    box = commentBox(p);
    card.append(box);
    box.load();
  };
  return card;
}

function drawFeed() {
  const feed = $("feed");
  if (!me) return feed.replaceChildren(el("p", "muted", "Connexion en cours…"));
    const sorted = [...posts.values()].filter((p) => !(window.gebaMod && window.gebaMod.isBlocked(p.uid))).sort((a, b) => b.createdAt - a.createdAt);
  const nodes = [];
  const refresh = el("button", "btn light", loading ? "Actualisation…" : "↻ Actualiser");
  refresh.type = "button";
  refresh.disabled = loading;
  refresh.onclick = () => reload(true);
  nodes.push(refresh);
  if (!sorted.length) {
    nodes.push(el("p", "muted", loading
      ? "Chargement des publications…"
      : "Aucune publication pour l'instant. Publiez la première !"));
  }
  if (publicProblem && !loading) {
        nodes.push(el("p", "muted", "Les publications des autres membres ne sont pas encore disponibles (réglage Firebase à terminer). Code : " + publicProblem));
  }
  sorted.slice(0, shown).forEach((p) => nodes.push(postCard(p)));
  if (sorted.length > shown || more) {
    const next = el("button", "btn light", "Voir plus de publications");
    next.type = "button";
    next.onclick = async () => {
      shown += 10;
      perWall += 5;
      await reload(true);
    };
    nodes.push(next);
  }
  feed.replaceChildren(...nodes);
}

async function reload(force) {
  if (!force && Date.now() - loadedAt < CACHE_MS) return;
  drawFeed();
  await loadFeed();
  refreshViews();
}

function refreshViews() {
  if (!$("view-home").hidden) drawFeed();
  if (!$("view-profile").hidden) drawMine();
}

renderFeed = function () {
  drawFeed();
  reload(false);
};

// ---------- Mon profil : mes publications ----------
const baseProfile = renderProfile;
renderProfile = function () {
  baseProfile();
  drawMine();
};

async function drawMine() {
  const box = $("my-posts");
  if (!me) return box.replaceChildren(el("p", "muted", "Connexion en cours…"));
  const mine = [...posts.values()].filter((p) => p.uid === me).sort((a, b) => b.createdAt - a.createdAt);
  box.replaceChildren(...(mine.length ? mine.map(postCard) : [el("p", "muted", "Aucune publication.")]));
  if (!mine.length && !loading) {
    try {
      await ready();
      const list = await readWall(me, 20);
      list.forEach((p) => posts.set(key(p), p));
      if (list.length && !$("view-profile").hidden) box.replaceChildren(...list.map(postCard));
    } catch (error) {
      console.warn(error);
    }
  }
}

// ---------- Publier ----------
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

$("post-text").maxLength = MAX_TEXT;

$("post-photo").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    photo = await compressPhoto(file);
    $("post-preview").src = photo;
    $("post-preview").hidden = false;
  } catch (error) {
    photo = "";
    toast("Photo impossible à préparer (format non pris en charge ou trop lourde).");
  }
};

$("post-form").onsubmit = async (event) => {
  event.preventDefault();
  if (!me) return toast("Connexion en cours, réessayez dans un instant.");
  const text = $("post-text").value.trim().slice(0, MAX_TEXT);
  if (!text && !photo) return toast("Écrivez un texte ou ajoutez une photo.");
  const submit = $("post-form").querySelector('button[type="submit"], button:not([type])');
  if (submit) submit.disabled = true;
  try {
    await ready();
    const name = await myDisplayName();
    const ref = fs.doc(fs.collection(db, "wall", me, "posts"));
    const doc = { authorId: me, name, createdAt: fs.serverTimestamp(), likedBy: [] };
    if (text) doc.text = text;
    if (photo) doc.photo = photo;
    doc.audience = audience();
    await fs.setDoc(ref, doc);
    posts.set(me + "/" + ref.id, { id: ref.id, uid: me, name, text, photo, createdAt: Date.now(), likedBy: [], audience: doc.audience });
    photo = "";
    $("post-form").reset();
    $("post-preview").hidden = true;
    $("post-preview").removeAttribute("src");
    toast(doc.audience === "public" ? "Publié. Tous les membres peuvent le voir." : "Publié. Vos amis peuvent le voir.");
    refreshViews();
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "Publication refusée : les règles de sécurité doivent être à jour."
      : "Publication impossible : " + (error.code || error.message));
  }
  if (submit) submit.disabled = false;
};

// ---------- Publier une vidéo ----------
// La vidéo choisie est relue puis réenregistrée en petit (480 px, 15 s, 2,5 Mo au maximum).
async function prepareVideo(file, progress) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    throw new Error("Ce navigateur ne peut pas préparer les vidéos. Utilisez Chrome.");
  }
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  let audioCtx = null;
  let stream = null;
  try {
    await new Promise((ok, fail) => {
      v.onloadedmetadata = ok;
      v.onerror = () => fail(new Error("Format de vidéo non pris en charge par ce navigateur."));
    });
    if (!v.videoWidth) throw new Error("Format de vidéo non pris en charge par ce navigateur.");
    const total = Number.isFinite(v.duration) ? v.duration : MAX_SEC;
    const sec = Math.min(total, MAX_SEC);
    const scale = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2);
    canvas.height = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2);
    const g = canvas.getContext("2d");
    stream = canvas.captureStream(24);
    try { // le son passe seulement vers l'enregistrement, pas vers le haut-parleur
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const source = audioCtx.createMediaElementSource(v);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      if (audioCtx.resume) await audioCtx.resume();
    } catch (error) {
      console.warn("Vidéo sans son :", error.message);
    }
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
      .find((m) => MediaRecorder.isTypeSupported(m)) || "";
    const bps = Math.round(Math.min(900000, Math.max(250000, (MAX_BYTES * 8 * 0.8) / sec - 40000)));
    const recorder = new MediaRecorder(stream, mime
      ? { mimeType: mime, videoBitsPerSecond: bps, audioBitsPerSecond: 32000 }
      : { videoBitsPerSecond: bps, audioBitsPerSecond: 32000 });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const finished = new Promise((ok) => { recorder.onstop = ok; });
    let poster = "";
    recorder.start(500);
    await v.play();
    const began = Date.now();
    await new Promise((ok) => {
      const tick = () => {
        g.drawImage(v, 0, 0, canvas.width, canvas.height);
        if (!poster && v.currentTime > 0.3) {
          const small = document.createElement("canvas");
          small.width = Math.round(canvas.width / 2);
          small.height = Math.round(canvas.height / 2);
          small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
          poster = small.toDataURL("image/jpeg", 0.6);
        }
        progress(Math.min(v.currentTime, sec), sec);
        if (v.currentTime >= sec || v.ended || Date.now() - began > (sec + 10) * 1000) return ok();
        requestAnimationFrame(tick);
      };
      tick();
    });
    v.pause();
    recorder.stop();
    await finished;
    const blob = new Blob(chunks, { type: (recorder.mimeType || mime || "video/webm").split(";")[0] });
    if (!blob.size) throw new Error("La vidéo n'a pas pu être préparée.");
    if (blob.size > MAX_BYTES) throw new Error("Vidéo trop lourde après réduction (" + sizeLabel(blob.size) + "). Choisissez une vidéo plus courte.");
    if (!poster) poster = "";
    return { blob, sec: Math.max(1, Math.round(sec)), mime: blob.type === "video/mp4" ? "video/mp4" : "video/webm", poster, cut: total > MAX_SEC };
  } finally {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (audioCtx) audioCtx.close().catch(() => {});
    URL.revokeObjectURL(url);
  }
}

function toBase64(blob) {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(",")[1] || "");
    reader.onerror = () => fail(new Error("Lecture de la vidéo impossible."));
    reader.readAsDataURL(blob);
  });
}

async function publishVideo(prepared, text) {
  await ready();
  const mineVideos = await fs.getDocs(fs.query(fs.collection(db, "wall", me, "posts"), fs.where("video.parts", ">=", 1), fs.limit(MAX_VIDEOS + 1)));
  if (mineVideos.docs.length >= MAX_VIDEOS) {
    throw new Error("Vous avez déjà " + MAX_VIDEOS + " vidéos. Supprimez-en une pour en publier une nouvelle (limite du service gratuit).");
  }
  const name = await myDisplayName();
  const data64 = await toBase64(prepared.blob);
  const parts = Math.ceil(data64.length / PART);
  const ref = fs.doc(fs.collection(db, "wall", me, "posts"));
  const batch = fs.writeBatch(db);
  for (let i = 0; i < parts; i++) {
    batch.set(fs.doc(db, "wall", me, "posts", ref.id, "parts", String(i)), { i, data: data64.slice(i * PART, (i + 1) * PART) });
  }
  const post = {
    authorId: me, name, createdAt: fs.serverTimestamp(), likedBy: [], audience: audience(),
    video: { mime: prepared.mime, sec: prepared.sec, parts, size: prepared.blob.size }
  };
  if (prepared.poster) post.poster = prepared.poster;
  if (text) post.text = text;
  batch.set(ref, post);
  await batch.commit();
  posts.set(me + "/" + ref.id, {
    id: ref.id, uid: me, name, text, photo: "", createdAt: Date.now(), likedBy: [],
    video: post.video, poster: prepared.poster, audience: post.audience
  });
  videoUrls.set(me + "/" + ref.id, URL.createObjectURL(prepared.blob));
}

// Outils partagés avec status.js (statuts vidéo)
window.gebaVideo = { prepare: prepareVideo, toBase64, bytesOf, sizeLabel, MAX_SEC };

const videoInput = el("input");
videoInput.type = "file";
videoInput.accept = "video/*";
videoInput.hidden = true;
const videoLabel = el("label", "btn light", "🎬 Vidéo");
videoLabel.append(videoInput);
$("post-photo").parentElement.after(videoLabel);
videoLabel.after(audienceSel);

const videoPanel = el("div", "card");
videoPanel.hidden = true;
$("feed").before(videoPanel);
let preparing = 0;

function closeVideoPanel() {
  preparing++;
  videoPanel.hidden = true;
  videoPanel.replaceChildren();
}

videoInput.onchange = async () => {
  const file = videoInput.files[0];
  videoInput.value = "";
  if (!file) return;
  if (!me) return toast("Connexion en cours, réessayez dans un instant.");
  const token = ++preparing;
  const bar = el("progress");
  bar.max = 100;
  bar.value = 0;
  bar.style.width = "100%";
  const label = el("div", "muted", "Préparation de la vidéo… ne quittez pas cette page.");
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = closeVideoPanel;
  videoPanel.replaceChildren(el("strong", "", "🎬 Nouvelle vidéo"), label, bar, cancel);
  videoPanel.hidden = false;
  try {
    const prepared = await prepareVideo(file, (now, total) => {
      bar.value = Math.round((now / total) * 100);
      label.textContent = "Préparation de la vidéo… " + Math.round(now) + " / " + Math.round(total) + " s (ne quittez pas cette page)";
    });
    if (token !== preparing) return;
    const preview = document.createElement("video");
    preview.controls = true;
    preview.playsInline = true;
    preview.preload = "metadata";
    const previewUrl = URL.createObjectURL(prepared.blob);
    preview.src = previewUrl;
    preview.style.cssText = "width:100%;max-height:50vh;border-radius:10px;background:#000;display:block;margin:8px 0";
    const note = el("div", "muted", prepared.sec + " s · " + sizeLabel(prepared.blob.size) + (prepared.cut ? " · seules les " + MAX_SEC + " premières secondes sont gardées" : ""));
    const description = el("textarea");
    description.rows = 2;
    description.maxLength = 300;
    description.placeholder = "Description de la vidéo (facultative)";
    description.style.margin = "8px 0";
    const go = el("button", "btn", "Publier la vidéo");
    go.type = "button";
    const row = el("div", "row");
    const abort = el("button", "btn light", "Annuler");
    abort.type = "button";
    abort.onclick = () => { URL.revokeObjectURL(previewUrl); closeVideoPanel(); };
    row.append(go, abort);
    go.onclick = async () => {
      go.disabled = true;
      go.textContent = "Publication…";
      try {
        await publishVideo(prepared, description.value.trim().slice(0, 300));
        URL.revokeObjectURL(previewUrl);
        closeVideoPanel();
        toast(audience() === "public" ? "Vidéo publiée. Tous les membres peuvent la regarder." : "Vidéo publiée. Vos amis peuvent la regarder.");
        refreshViews();
      } catch (error) {
        go.disabled = false;
        go.textContent = "Publier la vidéo";
        toast(error.code === "permission-denied"
          ? "Publication refusée : les règles de sécurité doivent être à jour."
          : error.message || "Publication impossible.");
      }
    };
    videoPanel.replaceChildren(el("strong", "", "🎬 Aperçu avant publication"), preview, note, description, row);
  } catch (error) {
    if (token !== preparing) return;
    closeVideoPanel();
    toast(error.message || "Vidéo impossible à préparer.");
  }
};

// ---------- Connexion / déconnexion ----------
onAuthStateChanged(auth, (user) => {
  session++;
  posts = new Map();
  comments = new Map();
  loadedAt = 0;
  loading = false;
  perWall = 5;
  shown = 20;
  more = false;
  photo = "";
  myName = "";
  closeVideoPanel();
  videoUrls.forEach((u) => URL.revokeObjectURL(u));
  videoUrls.clear();
  me = user ? user.uid : null;
  if (me && !$("view-home").hidden) renderFeed();
  else if (!$("view-home").hidden && typeof data !== "undefined" && data.loggedIn) drawFeed();
});

if (typeof data !== "undefined" && data.loggedIn) drawFeed();
import("./moderation.js").catch((error) => console.warn("Signalements indisponibles :", error.message));
import("./notifs.js").catch((error) => console.warn("Notifications indisponibles :", error.message));
