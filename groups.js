// =====================================================
// GEBA - Publications des amis et groupes (démonstration)
// Ce fichier doit être chargé APRÈS app.js et friends.js
// =====================================================

// ---------- Publications des amis ----------
const FRIEND_TEXTS = {
  u1: "Nouvelle photo bientôt ! 📸",
  u2: "Quelle musique écoutez-vous aujourd'hui ? 🎵",
  u3: "Je travaille sur un nouveau site web 💻",
  u4: "Bonjour mes amis ! ✈️"
};

const baseFeed = renderFeed;
renderFeed = function () {
  const isFriend = (id) => friends()[id] === "ami";
  // Retire les publications des personnes qui ne sont plus amies
  data.posts = data.posts.filter((p) => !p.id.startsWith("friend-") || isFriend(p.authorId));
  PEOPLE.forEach((p) => {
    if (isFriend(p.id) && !data.posts.some((post) => post.id === "friend-" + p.id)) {
      data.posts.unshift({ id: "friend-" + p.id, authorId: p.id, text: FRIEND_TEXTS[p.id], photo: "", liked: false, likes: 0, comments: [], date: Date.now() });
    }
  });
  save();
  baseFeed();
};

// ---------- Groupes ----------
function groups() {
  if (!data.groups) {
    data.groups = [
      { id: "g1", name: "Emplois au Bénin (démo)", about: "Offres et conseils.", joined: false, posts: [{ name: "Amina (démo)", text: "Bienvenue dans le groupe !" }] },
      { id: "g2", name: "Développeurs web (démo)", about: "Apprendre le code ensemble.", joined: false, posts: [{ name: "Kwame (démo)", text: "Qui apprend JavaScript ?" }] },
      { id: "g3", name: "Musique du monde (démo)", about: "Partagez vos découvertes.", joined: false, posts: [{ name: "Lucas (démo)", text: "Vos titres préférés ?" }] }
    ];
  }
  return data.groups;
}

const groupList = el("div");
$("search-results").after(groupList);
$("search-input").placeholder = "Nom, pays ou groupe…";

const groupView = el("section", "view");
groupView.id = "view-group";
groupView.hidden = true;
document.querySelector(".content").append(groupView);

function groupButton(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

function groupInput(label, max) {
  const input = el("input");
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.maxLength = max;
  input.required = true;
  return input;
}

// Formulaire de création (construit une seule fois)
const newGroup = el("form", "card");
const newName = groupInput("Nom du nouveau groupe", 60);
const newAbout = groupInput("Description du groupe", 150);
newGroup.append(el("h3", "", "Créer un groupe"), newName, newAbout, el("button", "btn", "Créer"));
newGroup.onsubmit = (event) => {
  event.preventDefault();
  const name = newName.value.trim();
  const about = newAbout.value.trim();
  if (!name || !about) return toast("Remplissez les deux cases.");
  const group = { id: "g" + Date.now(), name, about, joined:
