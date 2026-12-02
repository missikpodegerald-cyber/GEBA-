// =====================================================
// GEBA - Vraies publications (Firestore) : vous et vos amis acceptés
// À charger APRÈS messaging.js (module).
// Chaque publication : wall/{auteur}/posts/{id}
// J'aime : liste likedBy dans la publication. Commentaires : sous-collection.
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
    createdAt: msOf(x.createdAt), likedBy: Array.isArray(x.likedBy) ? x.likedBy : []
  };
}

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
    const lists = await Promise.all([me, ...friends].map((uid) => readWall(uid, perWall)));
    if (mine !== session) return;
    posts = new Map();
    lists.flat().forEach((p) => posts.set(key(p), p));
    more = lists.some((l) => l.length >= perWall);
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
    if (snap.docs.length) {
      const batch = fs.writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref || fs.doc(db, "wall", me, "posts", p.id, "comments", d.id)));
      await batch.commit();
    }
    await fs.deleteDoc(fs.doc(db, "wall", me, "posts", p.id));
    posts.delete(key(p));
    comments.delete(key(p));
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
      input.value = "";
      draw();
    } catch (error) {
      toast(error.code === "permission-denied" ? "Commentaire refusé : il faut être ami avec l'auteur." : "Commentaire impossible : " + (error.code || error.message));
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

function postCard(p) {
  const card = el("article", "card");
  const head = el("div", "row");
  const info = el("div", "grow");
  info.append(el("strong", "", p.name), el("div", "muted", when(p.createdAt)));
  head.append(avatar({ name: p.name }), info);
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

  const actions = el("div", "actions");
  const like = el("button", "btn light" + (p.likedBy.includes(me) ? " liked" : ""), "❤️ J'aime (" + p.likedBy.length + ")");
  like.type = "button";
  like.onclick = () => toggleLike(p, like);
  const talk = el("button", "btn light", "💬 Commentaires");
  talk.type = "button";
  actions.append(like, talk);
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
  const sorted = [...posts.values()].sort((a, b) => b.createdAt - a.createdAt);
  const nodes = [];
  const refresh = el("button", "btn light", loading ? "Actualisation…" : "↻ Actualiser");
  refresh.type = "button";
  refresh.disabled = loading;
  refresh.onclick = () => reload(true);
  nodes.push(refresh);
  if (!sorted.length) {
    nodes.push(el("p", "muted", loading
      ? "Chargement des publications…"
      : "Aucune publication pour l'instant. Publiez la première, ou ajoutez des amis dans Recherche : vous verrez ici leurs publications."));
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
    await fs.setDoc(ref, doc);
    posts.set(me + "/" + ref.id, { id: ref.id, uid: me, name, text, photo, createdAt: Date.now(), likedBy: [] });
    photo = "";
    $("post-form").reset();
    $("post-preview").hidden = true;
    $("post-preview").removeAttribute("src");
    toast("Publié. Vos amis peuvent le voir.");
    refreshViews();
  } catch (error) {
    toast(error.code === "permission-denied"
      ? "Publication refusée : les règles de sécurité doivent être à jour."
      : "Publication impossible : " + (error.code || error.message));
  }
  if (submit) submit.disabled = false;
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
  me = user ? user.uid : null;
  if (me && !$("view-home").hidden) renderFeed();
  else if (!$("view-home").hidden && typeof data !== "undefined" && data.loggedIn) drawFeed();
});

if (typeof data !== "undefined" && data.loggedIn) drawFeed();
