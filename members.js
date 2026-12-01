// GEBA - Membres et vraies demandes d'ami (Firestore)
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, limit }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore-lite.js";

const auth = getAuth(getApp());
const db = getFirestore(getApp());
let members = [];
let requests = [];
let message = "Chargement…";

const box = el("div");
$("search-input").after(box);

// Profil public : nom et pays seulement (jamais l'e-mail)
async function publish() {
  const user = auth.currentUser;
  if (!user || !data.user || data.uid !== user.uid) return;
  await setDoc(doc(db, "users", user.uid), {
    name: data.user.name.slice(0, 50),
    country: (data.user.country || "").slice(0, 50)
  });
}

// La demande entre moi et un autre membre (s'il y en a une)
const requestWith = (id) => requests.find((r) => r.from === id || r.to === id);

async function act(action) {
  try {
    await action();
  } catch (error) {
    toast("Action impossible : " + (error.code || error.message));
  }
  await load();
}

function actionButton(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = () => {
    b.disabled = true;
    act(action);
  };
  return b;
}

function memberCard(m) {
  const me = auth.currentUser.uid;
  const r = requestWith(m.id);
  const card = el("div", "card");
  const head = el("div", "row");
  const info = el("div", "grow");
  info.append(el("strong", "", m.name), el("div", "muted", m.country || "Membre de GEBA"));
  head.append(avatar(m), info);

  const actions = el("div", "row");
  actions.style.marginTop = "10px";
  actions.style.flexWrap = "wrap";
  const remove = () => deleteDoc(doc(db, "requests", r.id));

  if (!r) {
    actions.append(actionButton("➕ Ajouter", "btn", () =>
      setDoc(doc(db, "requests", me + "_" + m.id), { from: me, to: m.id, status: "pending" })));
  } else if (r.status === "accepted") {
    actions.append(el("span", "grow", "✅ Ami"), actionButton("Retirer", "btn light", remove));
  } else if (r.to === me) {
    actions.append(
      el("span", "grow", "Vous a envoyé une demande"),
      actionButton("Accepter", "btn", () => updateDoc(doc(db, "requests", r.id), { status: "accepted" })),
      actionButton("Refuser", "btn light", remove)
    );
  } else {
    actions.append(el("span", "grow", "Demande envoyée"), actionButton("Annuler", "btn light", remove));
  }
  card.append(head, actions);
  return card;
}

function draw() {
  if (!auth.currentUser) return;
  const me = auth.currentUser.uid;
  const q = $("search-input").value.trim().toLowerCase();
  const friendsCount = requests.filter((r) => r.status === "accepted").length;
  const received = requests.filter((r) => r.status === "pending" && r.to === me).length;
  const rank = (m) => {
    const r = requestWith(m.id);
    if (!r) return 3;
    if (r.status === "accepted") return 1;
    return r.to === me ? 0 : 2;
  };
  const cards = members
    .filter((m) => (m.name + " " + m.country).toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b))
    .map(memberCard);

  box.replaceChildren(
    el("h3", "", "Membres inscrits"),
    el("p", "muted", "Vrais amis : " + friendsCount + " · Demandes reçues : " + received),
    ...(cards.length ? cards : [el("p", "muted", message || "Aucun membre trouvé.")]),
    el("h3", "", "Personnes fictives (démonstration)")
  );
}

// Les demandes que j'ai envoyées et reçues
async function loadRequests() {
  const me = auth.currentUser.uid;
  const lists = await Promise.all(["from", "to"].map((side) =>
    getDocs(query(collection(db, "requests"), where(side, "==", me)))));
  requests = lists.flatMap((list) => list.docs.map((d) => ({ id: d.id, ...d.data() })));
}

async function load() {
  message = "Chargement…";
  draw();
  try {
    await publish();
    const result = await getDocs(query(collection(db, "users"), limit(200)));
    members = result.docs
      .filter((d) => d.id !== auth.currentUser.uid)
      .map((d) => ({ id: d.id, name: String(d.data().name || "Membre"), country: String(d.data().country || "") }));
    await loadRequests();
    message = "";
  } catch (error) {
    members = [];
    message = "Annuaire indisponible : " + (error.code || error.message);
  }
  draw();
}

document.querySelector('.nav button[data-view="search"]').addEventListener("click", load);
$("search-input").addEventListener("input", draw);
$("profile-form").addEventListener("submit", () => publish().catch(() => {}));
onAuthStateChanged(auth, (user) => {
  members = [];
  requests = [];
  box.replaceChildren();
  if (!user) return;
  setTimeout(async () => {
    try {
      await publish();
      await loadRequests();
      const n = requests.filter((r) => r.status === "pending" && r.to === user.uid).length;
      if (n) toast("Demandes d'ami reçues : " + n + " (voir Recherche)");
    } catch (error) {
      console.warn(error);
    }
  }, 3000);
});
