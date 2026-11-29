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
  const group = { id: "g" + Date.now(), name, about, joined: true, posts: [] };
  groups().unshift(group);
  save();
  newGroup.reset();
  openGroup(group);
};

const groupCards = el("div");
groupList.append(el("h2", "", "Groupes"), groupCards, newGroup);

function drawGroups() {
  const q = $("search-input").value.trim().toLowerCase();
  const cards = groups()
    .filter((g) => (g.name + " " + g.about).toLowerCase().includes(q))
    .map((g) => {
      const card = el("div", "card");
      card.append(el("strong", "", "👥 " + g.name), el("div", "muted", g.about));
      card.append(g.joined
        ? groupButton("Ouvrir le groupe", "btn", () => openGroup(g))
        : groupButton("Rejoindre", "btn", () => {
            g.joined = true;
            notify("Vous avez rejoint le groupe " + g.name + ".");
            openGroup(g);
          }));
      return card;
    });
  groupCards.replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucun groupe trouvé.")]));
}

function openGroup(group) {
  show("group");
  const back = groupButton("← Retour", "btn light", () => {
    show("search");
  });

  const form = el("form", "card");
  const text = groupInput("Écrire dans le groupe…", 500);
  form.append(text, el("button", "btn", "Publier"));
  form.onsubmit = (event) => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value) return;
    group.posts.unshift({ name: data.user.name, text: value });
    save();
    openGroup(group);
  };

  const posts = group.posts.map((p) => {
    const card = el("div", "card");
    card.append(el("strong", "", p.name), el("p", "post-text", p.text));
    return card;
  });

  const leave = groupButton("Quitter le groupe", "btn light", () => {
    if (!confirm("Quitter ce groupe ?")) return;
    group.joined = false;
    save();
    show("search");
  });

  groupView.replaceChildren(back, el("h2", "", group.name), el("p", "muted", group.about), form,
    ...(posts.length ? posts : [el("p", "muted", "Aucune publication.")]), leave);
}

const baseSearch = renderSearch;
renderSearch = function () {
  baseSearch();
  drawGroups();
};
$("search-input").oninput = renderSearch;

// Actualise l'accueil si app.js l'a déjà affiché
if (data.loggedIn && data.user) renderFeed();
