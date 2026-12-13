// =====================================================
// GEBA - Vrais groupes (publics) : créés et partagés via Firestore
// Remplace l'écran « Groupes » local de groups.js (qui reste dans le projet, masqué).
// Données : groups/{id} (membres dans memberIds) et groups/{id}/posts/{id} (texte et/ou photo).
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const ADMIN = "NFEK4QcXL6bYoqbMEbwUvPBDyof2";
const MAX_MEMBERS = 500;

let fs = null;
let db = null;
let me = null;
let session = 0;
let groups = [];
let loadedAt = 0;
let loading = false;
let problem = "";
let current = null;
let posts = [];
let postsProblem = "";
let showMembers = false;
let memberNames = new Map();
const names = new Map();

const PHOTO_MAX = 125000; // caractères (règle Firebase : 130000)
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

const ready = async () => { if (!fs) ({ fs, db } = await getDb()); };
const myName = () => String((typeof data !== "undefined" && data.user && data.user.name) || "Membre").slice(0, 50);
const members = (g) => (Array.isArray(g.memberIds) ? g.memberIds : []);
const dateText = (t) => (t && typeof t.toDate === "function" ? t.toDate().toLocaleString("fr-FR") : "");
const err = (error) => (error && (error.code || error.message)) || "erreur";

// ---------- Ancien écran local : masqué ----------
if (typeof groupList !== "undefined") groupList.hidden = true;
const realList = el("div");
if (typeof groupList !== "undefined") groupList.after(realList);
else $("search-results").after(realList);
$("search-input").placeholder = "Nom, pays ou groupe…";

function btn(text, cls, action) {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try { await action(); } catch (error) { toast("Action impossible : " + err(error)); }
    b.disabled = false;
  };
  return b;
}

function field(label, max) {
  const input = el("input");
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.maxLength = max;
  input.required = true;
  return input;
}

// ---------- Formulaire de création ----------
const form = el("form", "card");
const nameInput = field("Nom du nouveau groupe", 60);
const aboutInput = field("Description du groupe", 150);
form.append(
  el("h3", "", "Créer un groupe"),
  nameInput,
  aboutInput,
  el("p", "muted", "Les groupes sont publics : tous les membres les voient et peuvent les rejoindre."),
  el("button", "btn", "Créer")
);
form.onsubmit = async (event) => {
  event.preventDefault();
  const name = nameInput.value.trim().slice(0, 60);
  const about = aboutInput.value.trim().slice(0, 150);
  if (!name || !about) return toast("Remplissez les deux cases.");
  try {
    await ready();
    const ref = fs.doc(fs.collection(db, "groups"));
    await fs.setDoc(ref, { name, about, owner: me, ownerName: myName(), createdAt: fs.serverTimestamp(), memberIds: [me] });
    form.reset();
    await loadGroups(true);
    openGroup(ref.id);
  } catch (error) {
    toast("Groupe non créé : " + err(error));
  }
};

// ---------- Liste ----------
async function loadGroups(force) {
  if (!me || loading) return;
  if (!force && Date.now() - loadedAt < 60000) return;
  const mine = session;
  loading = true;
  try {
    await ready();
    const snap = await fs.getDocs(fs.query(fs.collection(db, "groups"), fs.orderBy("createdAt", "desc"), fs.limit(30)));
    if (mine !== session) return;
    groups = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    problem = "";
    loadedAt = Date.now();
  } catch (error) {
    if (mine === session) problem = "Groupes indisponibles : " + err(error);
  } finally {
    loading = false;
  }
}

function drawList() {
  const q = $("search-input").value.trim().toLowerCase();
  const cards = groups
    .filter((g) => (String(g.name) + " " + String(g.about)).toLowerCase().includes(q))
    .map((g) => {
      const card = el("div", "card");
      const n = members(g).length;
      card.append(
        el("strong", "", "👥 " + g.name),
        el("div", "muted", g.about),
        el("div", "muted", n + (n > 1 ? " membres" : " membre") + " · créé par " + (g.ownerName || "un membre"))
      );
      const mineIn = members(g).includes(me);
      card.append(mineIn
        ? btn("Ouvrir le groupe", "btn", async () => openGroup(g.id))
        : btn("Rejoindre", "btn", async () => { await join(g); openGroup(g.id); }));
      return card;
    });
  const empty = el("p", "muted", loading ? "Chargement…" : (problem || "Aucun groupe trouvé."));
  realList.replaceChildren(el("h2", "", "Groupes"), ...(cards.length ? cards : [empty]), form);
}

// ---------- Adhésion ----------
async function join(g) {
  if (members(g).length >= MAX_MEMBERS) throw new Error("groupe complet");
  await ready();
  await fs.updateDoc(fs.doc(db, "groups", g.id), { memberIds: fs.arrayUnion(me) });
  await loadGroups(true);
}
async function leave(g) {
  await ready();
  await fs.updateDoc(fs.doc(db, "groups", g.id), { memberIds: fs.arrayRemove(me) });
  await loadGroups(true);
}
async function removeMember(g, uid) {
  await ready();
  await fs.updateDoc(fs.doc(db, "groups", g.id), { memberIds: fs.arrayRemove(uid) });
  await loadGroups(true);
}

// ---------- Page d'un groupe ----------
async function loadPosts(id) {
  posts = [];
  postsProblem = "";
  try {
    await ready();
    const snap = await fs.getDocs(fs.query(fs.collection(db, "groups", id, "posts"), fs.orderBy("createdAt", "desc"), fs.limit(30)));
    posts = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
  } catch (error) {
    postsProblem = "Publications indisponibles : " + err(error);
  }
}

async function nameOf(uid) {
  if (names.has(uid)) return names.get(uid);
  let name = "Membre";
  try {
    await ready();
    const snap = await fs.getDoc(fs.doc(db, "users", uid));
    if (snap.exists()) name = String(snap.data().name || "Membre");
  } catch (error) { /* nom par défaut */ }
  names.set(uid, name);
  return name;
}

async function openGroup(id) {
  current = id;
  showMembers = false;
  memberNames = new Map();
  show("group");
  const g = groups.find((x) => x.id === id);
  if (!g) return show("search");
  groupView.replaceChildren(el("p", "muted", "Chargement…"));
  await loadPosts(id);
  drawGroup();
}

async function deleteGroup(g) {
  if (!confirm("Supprimer définitivement ce groupe et ses publications ?")) return;
  await ready();
  for (let round = 0; round < 10; round++) {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "groups", g.id, "posts"), fs.limit(50)));
    if (!snap.docs.length) break;
    const batch = fs.writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref || fs.doc(db, "groups", g.id, "posts", d.id)));
    await batch.commit();
  }
  await fs.deleteDoc(fs.doc(db, "groups", g.id));
  await loadGroups(true);
  current = null;
  show("search");
}

function drawGroup() {
  const g = groups.find((x) => x.id === current);
  if (!g) return show("search");
  const isMember = members(g).includes(me);
  const isOwner = g.owner === me;
  const canMod = isOwner || me === ADMIN;
  const n = members(g).length;

  const back = btn("← Retour", "btn light", async () => { current = null; show("search"); });
  const actions = el("div", "row");
  actions.style.flexWrap = "wrap";
  actions.style.gap = "8px";
  if (!isMember) actions.append(btn("Rejoindre", "btn", async () => { await join(g); drawGroup(); }));
  if (isMember && !isOwner) {
    actions.append(btn("Quitter le groupe", "btn light", async () => {
      if (!confirm("Quitter ce groupe ?")) return;
      await leave(g);
      current = null;
      show("search");
    }));
  }
  actions.append(btn(showMembers ? "Masquer les membres" : "Voir les membres", "btn light", async () => {
    showMembers = !showMembers;
    if (showMembers) {
      for (const uid of members(g).slice(0, 20)) memberNames.set(uid, await nameOf(uid));
    }
    drawGroup();
  }));
  actions.append(btn("↻ Actualiser", "btn light", async () => { await loadGroups(true); await loadPosts(g.id); drawGroup(); }));
  if (canMod) actions.append(btn("Supprimer le groupe", "btn danger", async () => deleteGroup(g)));

  const parts = [
    back,
    el("h2", "", "👥 " + g.name),
    el("p", "muted", g.about),
    el("p", "muted", n + (n > 1 ? " membres" : " membre") + " · créé par " + (g.ownerName || "un membre")),
    actions
  ];

  if (showMembers) {
    const box = el("div", "card");
    members(g).slice(0, 20).forEach((uid) => {
      const row = el("div", "row");
      row.style.marginBottom = "6px";
      const label = el("span", "grow", (memberNames.get(uid) || "Membre") + (uid === g.owner ? " (créateur)" : ""));
      row.append(label);
      if (canMod && uid !== g.owner) {
        row.append(btn("Retirer", "btn light", async () => {
          if (!confirm("Retirer ce membre du groupe ?")) return;
          await removeMember(g, uid);
          drawGroup();
        }));
      }
      box.append(row);
    });
    if (n > 20) box.append(el("p", "muted", "… et " + (n - 20) + " autres membres."));
    parts.push(box);
  }

  if (isMember) {
    const post = el("form", "card");
    const text = field("Écrire dans le groupe…", 500);
    text.required = false;
    let photo = "";
    const preview = el("img");
    preview.hidden = true;
    preview.alt = "Aperçu de la photo";
    preview.style.cssText = "max-width:100%;max-height:220px;border-radius:10px;margin:8px 0;display:block";
    const file = el("input");
    file.type = "file";
    file.accept = "image/*";
    file.hidden = true;
    file.onchange = async () => {
      const f = file.files[0];
      file.value = "";
      if (!f) return;
      try {
        photo = await compressPhoto(f);
        preview.src = photo;
        preview.hidden = false;
      } catch (error) {
        photo = "";
        preview.hidden = true;
        toast("Photo impossible : " + err(error));
      }
    };
    const pick = btn("📷 Photo", "btn light", async () => file.click());
    const row = el("div", "row");
    row.style.gap = "8px";
    row.append(pick, el("button", "btn", "Publier"));
    post.append(text, preview, file, row);
    post.onsubmit = async (event) => {
      event.preventDefault();
      const value = text.value.trim().slice(0, 500);
      if (!value && !photo) return toast("Écrivez un texte ou ajoutez une photo.");
      try {
        await ready();
        const doc = { from: me, name: myName(), createdAt: fs.serverTimestamp() };
        if (value) doc.text = value;
        if (photo) doc.photo = photo;
        await fs.setDoc(fs.doc(fs.collection(db, "groups", g.id, "posts")), doc);
        text.value = "";
        photo = "";
        await loadPosts(g.id);
        drawGroup();
      } catch (error) {
        toast("Publication refusée : " + err(error));
      }
    };
    parts.push(post);
  } else {
    parts.push(el("p", "muted", "Rejoignez le groupe pour écrire."));
  }

  const cards = posts.map((p) => {
    const card = el("div", "card");
    card.append(el("strong", "", p.name || "Membre"));
    if (p.text) card.append(el("p", "post-text", p.text));
    if (typeof p.photo === "string" && p.photo.startsWith("data:image/jpeg;base64,")) {
      const img = el("img");
      img.src = p.photo;
      img.alt = "Photo publiée dans le groupe";
      img.loading = "lazy";
      img.style.cssText = "max-width:100%;border-radius:10px;display:block;margin:6px 0";
      card.append(img);
    }
    card.append(el("div", "muted", dateText(p.createdAt)));
    if (p.from === me || canMod) {
      card.append(btn("Supprimer", "btn light", async () => {
        if (!confirm("Supprimer cette publication ?")) return;
        await ready();
        await fs.deleteDoc(fs.doc(db, "groups", g.id, "posts", p.id));
        await loadPosts(g.id);
        drawGroup();
      }));
    }
    return card;
  });
  parts.push(...(cards.length ? cards : [el("p", "muted", postsProblem || "Aucune publication.")]));
  groupView.replaceChildren(...parts);
}

// ---------- Branchement sur la recherche ----------
const baseSearch = renderSearch;
renderSearch = function () {
  baseSearch();
  drawList();
  loadGroups(false).then(() => { if (me) drawList(); });
};
$("search-input").oninput = renderSearch;

onAuthStateChanged(auth, (user) => {
  session++;
  me = user ? user.uid : null;
  groups = [];
  posts = [];
  current = null;
  loadedAt = 0;
  loading = false;
  problem = "";
  realList.replaceChildren();
});
