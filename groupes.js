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
  realList.replaceC
