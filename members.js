// GEBA - Annuaire des vrais membres (Firestore)
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, setDoc, collection, getDocs, query, limit }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore-lite.js";

const auth = getAuth(getApp());
const db = getFirestore(getApp());
let members = [];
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

function draw() {
  const q = $("search-input").value.trim().toLowerCase();
  const found = members.filter((m) => (m.name + " " + m.country).toLowerCase().includes(q));
  const cards = found.map((m) => {
    const card = el("div", "card row");
    const info = el("div", "grow");
    info.append(el("strong", "", m.name), el("div", "muted", m.country || "Membre de GEBA"));
    card.append(avatar(m), info);
    return card;
  });
  box.replaceChildren(
    el("h3", "", "Membres inscrits"),
    ...(cards.length ? cards : [el("p", "muted", message || "Aucun membre trouvé.")]),
    el("h3", "", "Personnes fictives (démonstration)")
  );
}

async function load() {
  message = "Chargement…";
  draw();
  try {
    await publish();
    const result = await getDocs(query(collection(db, "users"), limit(200)));
    members = result.docs
      .filter((d) => d.id !== auth.currentUser.uid)
      .map((d) => ({ name: String(d.data().name || "Membre"), country: String(d.data().country || "") }));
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
  if (user) setTimeout(() => publish().catch(() => {}), 3000);
});
