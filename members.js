// GEBA - Membres et vraies demandes d'ami (Firestore)
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, limit }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore-lite.js";

const auth = getAuth(getApp());
const db = getFirestore(getApp());
let members = [];
let requests = [];
let message = "Chargement…";
let invitingId = null; // membre à qui j'écris une invitation
let inviteDraft = "";  // texte en cours d'écriture

const box = el("div");
$("search-input").after(box);

// Profil public : nom, prénom, pays et biographie (jamais l'e-mail ni le téléphone)
async function publish() {
  const user = auth.currentUser;
  if (!user || !data.user || data.uid !== user.uid) return;
  const u = data.user;
  // Première synchronisation sur cet appareil : on reprend d'abord ce qui est déjà sur le serveur
  if (!u.profileSynced) {
    try {
      const snap = await getDoc(doc(db, "users", user.uid));
      if (snap.exists()) {
        const s = snap.data();
        if (typeof s.firstName === "string") u.firstName = s.firstName;
        if (typeof s.lastName === "string") u.lastName = s.lastName;
        if (typeof s.bio === "string") u.bio = s.bio;
        u.hidden = s.hidden === true;
        u.bioPrivate = s.bioPrivate === true;
        if (typeof s.country === "string" && !u.country) u.country = s.country;
      }
      u.profileSynced = true;
      if (typeof save === "function") save();
    } catch (error) { /* on publie quand même */ }
  }
  const out = {
    name: String(u.name || "Membre").slice(0, 50),
    country: (u.country || "").slice(0, 50)
  };
  if (typeof u.firstName === "string") out.firstName = u.firstName.slice(0, 50);
  if (typeof u.lastName === "string") out.lastName = u.lastName.slice(0, 50);
  if (typeof u.bio === "string" && !u.bioPrivate) out.bio = u.bio.slice(0, 200);
  if (u.bioPrivate === true) out.bioPrivate = true;
  if (u.hidden === true) out.hidden = true;
  await setDoc(doc(db, "users", user.uid), out);
}

// Utilisé par Paramètres > Confidentialité pour publier tout de suite un changement
window.gebaPublish = () => publish().catch(() => {});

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
  if (m.bio) info.append(el("div", "muted", m.bio));
  head.append(avatar(m), info);

  const actions = el("div", "row");
  actions.style.marginTop = "10px";
  actions.style.flexWrap = "wrap";
  const remove = () => deleteDoc(doc(db, "requests", r.id));

  if (!r && invitingId === m.id) {
    // Zone d'invitation : message facultatif joint à la demande
    const note = el("textarea");
    note.rows = 3;
    note.maxLength = 150;
    note.placeholder = "Message d'invitation (facultatif, 150 caractères max.)";
    note.setAttribute("aria-label", "Message d'invitation");
    note.value = inviteDraft;
    note.oninput = () => { inviteDraft = note.value; };
    const send = el("button", "btn", "Envoyer la demande");
    send.type = "button";
    send.onclick = () => {
      send.disabled = true;
      const text = note.value.trim().slice(0, 150);
      invitingId = null;
      inviteDraft = "";
      const request = { from: me, to: m.id, status: "pending" };
      if (text) request.message = text;
      act(() => setDoc(doc(db, "requests", me + "_" + m.id), request));
    };
    const cancel = el("button", "btn light", "Annuler");
    cancel.type = "button";
    cancel.onclick = () => { invitingId = null; inviteDraft = ""; draw(); };
    const invite = el("div");
    invite.style.cssText = "width:100%";
    note.style.cssText = "width:100%;margin-bottom:10px";
    const buttons = el("div", "row");
    buttons.append(send, cancel);
    invite.append(note, buttons);
    actions.append(invite);
  } else if (!r) {
    const add = el("button", "btn", "➕ Ajouter");
    add.type = "button";
    add.onclick = () => { invitingId = m.id; inviteDraft = ""; draw(); };
    actions.append(add);
  } else if (r.status === "accepted") {
    const write = el("button", "btn", "💬 Écrire");
    write.type = "button";
    write.onclick = () => document.dispatchEvent(new CustomEvent("geba-chat", { detail: { uid: m.id, name: m.name } }));
    actions.append(el("span", "grow", "✅ Ami"), write, actionButton("Retirer", "btn light", remove));
  } else if (r.to === me) {
    if (r.message) {
      const note = el("div", "muted", "💬 « " + r.message + " »");
      note.style.cssText = "width:100%;margin-bottom:8px";
      actions.append(note);
    }
    actions.append(
      el("span", "grow", "Vous a envoyé une demande"),
      actionButton("Accepter", "btn", () => updateDoc(doc(db, "requests", r.id), { status: "accepted" })),
      actionButton("Refuser", "btn light", remove)
    );
  } else {
    if (r.message) {
      const note = el("div", "muted", "Votre message : « " + r.message + " »");
      note.style.cssText = "width:100%;margin-bottom:8px";
      actions.append(note);
    }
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
        .filter((m) => (requestWith(m.id) || {}).status !== "accepted")
    .filter((m) => !m.hidden || requestWith(m.id))
    .filter((m) => (m.name + " " + m.country).toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b))
    .map(memberCard);

  box.replaceChildren(
    el("h3", "", "Membres inscrits"),
        el("p", "muted", "Mes amis : " + friendsCount + " (dans Messages) · Demandes reçues : " + received),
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
    if (window.gebaAlerts) requests.filter((r) => r.status === "pending" && r.to === me).forEach((r) => window.gebaAlerts.request(r.id, r.from, r.message));
}

async function load() {
  message = "Chargement…";
  draw();
  try {
    await publish();
    const result = await getDocs(query(collection(db, "users"), limit(200)));
    members = result.docs
      .filter((d) => d.id !== auth.currentUser.uid)
      .map((d) => ({ id: d.id, name: String(d.data().name || "Membre"), country: String(d.data().country || ""), bio: String(d.data().bio || ""), hidden: d.data().hidden === true }));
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
  invitingId = null;
  inviteDraft = "";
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
