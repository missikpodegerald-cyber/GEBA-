// =====================================================
// GEBA - Version 1 (démonstration, sans Firebase)
// Les données restent uniquement dans VOTRE navigateur.
// =====================================================

const STORAGE_KEY = "geba_v1";

// Personnes fictives pour tester l'application
const PEOPLE = [
  { id: "u1", name: "Amina (démo)", country: "Bénin", bio: "J'aime la photographie." },
  { id: "u2", name: "Lucas (démo)", country: "France", bio: "Passionné de musique." },
  { id: "u3", name: "Kwame (démo)", country: "Ghana", bio: "Développeur web." },
  { id: "u4", name: "Sofia (démo)", country: "Brésil", bio: "Voyageuse." }
];

function defaultData() {
  return {
    user: null,
    loggedIn: false,
    posts: [
      { id: "p1", authorId: "u1", text: "Bienvenue sur GEBA ! 🌍", photo: "", liked: false, likes: 3, comments: [], date: Date.now() - 3600000 },
      { id: "p2", authorId: "u3", text: "Bonjour depuis Accra 👋", photo: "", liked: false, likes: 1, comments: [], date: Date.now() - 7200000 }
    ],
    chats: {},
    notifications: []
  };
}

// ---------- Sauvegarde ----------
function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || defaultData();
  } catch (e) {
    return defaultData();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    toast("Mémoire pleine : la sauvegarde a échoué.");
  }
}

let data = load();
let authMode = "login";
let currentChat = null;
let pendingPhoto = "";

// ---------- Outils ----------
const $ = (id) => document.getElementById(id);

// Crée un élément. Le texte est inséré avec textContent (protège contre le code malveillant).
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function person(id) {
  if (id === "me") return data.user;
  return PEOPLE.find((p) => p.id === id);
}

function avatar(p, big) {
  const cls = big ? "avatar big" : "avatar";
  if (p.photo) {
    const img = el("img", cls);
    img.src = p.photo;
    img.alt = p.name;
    return img;
  }
  return el("div", cls, p.name.charAt(0).toUpperCase());
}

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 2500);
}

// Réduit la taille d'une photo avant de l'enregistrer
function readPhoto(file, maxSize, done) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * ratio);
    canvas.height = Math.round(img.height * ratio);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    done(canvas.toDataURL("image/jpeg", 0.75));
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    toast("Image non reconnue.");
  };
  img.src = url;
}

function notify(text) {
  data.notifications.unshift({ text, date: Date.now(), read: false });
  save();
  renderBadge();
}

// ---------- Connexion / Inscription ----------
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  $("auth-name").hidden = !signup;
  $("auth-name").required = signup;
  $("tab-signup").classList.toggle("active", signup);
  $("tab-login").classList.toggle("active", !signup);
  $("auth-submit").textContent = signup ? "Créer mon compte" : "Se connecter";
  $("auth-error").textContent = "";
}

$("tab-login").onclick = () => setAuthMode("login");
$("tab-signup").onclick = () => setAuthMode("signup");

$("auth-form").onsubmit = (event) => {
  event.preventDefault();
  const email = $("auth-email").value.trim().toLowerCase();

  // Démo : le mot de passe n'est ni enregistré ni vérifié.
  // Firebase Authentication fera la vraie vérification.
  if (authMode === "signup") {
    const name = $("auth-name").value.trim();
    if (!name) return ($("auth-error").textContent = "Entrez votre nom.");
    data = defaultData();
    data.user = { name, email, country: "", bio: "", photo: "" };
    data.notifications.push({ text: "Bienvenue sur GEBA, " + name + " !", date: Date.now(), read: false });
  } else if (!data.user || data.user.email !== email) {
    return ($("auth-error").textContent = "Compte introuvable. Utilisez « Inscription ».");
  }

  data.loggedIn = true;
  save();
  $("auth-form").reset();
  start();
};

$("logout").onclick = () => {
  data.loggedIn = false;
  save();
  start();
};

// ---------- Navigation ----------
function show(view) {
  document.querySelectorAll(".view").forEach((s) => (s.hidden = s.id !== "view-" + view));
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));

  if (view === "home") renderFeed();
  if (view === "search") renderSearch();
  if (view === "messages") closeChat();
  if (view === "notifications") renderNotifications();
  if (view === "profile") renderProfile();
  window.scrollTo(0, 0);
}

document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => show(b.dataset.view)));

// ---------- Publications ----------
function postCard(post, refresh) {
  const author = person(post.authorId);
  const card = el("article", "card");

  const head = el("div", "row");
  const info = el("div", "grow");
  info.append(el("strong", "", author.name), el("div", "muted", new Date(post.date).toLocaleString("fr-FR")));
  head.append(avatar(author), info);

  if (post.authorId === "me") {
    const del = el("button", "btn light", "🗑️");
    del.setAttribute("aria-label", "Supprimer la publication");
    del.onclick = () => {
      if (!confirm("Supprimer cette publication ?")) return;
      data.posts = data.posts.filter((p) => p.id !== post.id);
      save();
      refresh();
    };
    head.append(del);
  }
  card.append(head);

  if (post.text) card.append(el("p", "post-text", post.text));
  if (post.photo) {
    const img = el("img", "post-img");
    img.src = post.photo;
    img.alt = "Photo publiée";
    card.append(img);
  }

  const actions = el("div", "actions");
  const like = el("button", "btn light" + (post.liked ? " liked" : ""), "❤️ J'aime (" + post.likes + ")");
  like.onclick = () => {
    post.liked = !post.liked;
    post.likes += post.liked ? 1 : -1;
    if (post.liked) notify("Vous avez aimé une publication de " + author.name + ".");
    save();
    refresh();
  };
  actions.append(like, el("span", "muted", "💬 " + post.comments.length));
  card.append(actions);

  post.comments.forEach((c) => {
    const line = el("div", "comment");
    line.append(el("strong", "", c.name + " : "), document.createTextNode(c.text));
    card.append(line);
  });

  const form = el("form", "row comment-form");
  const input = el("input", "grow");
  input.placeholder = "Commenter…";
  input.maxLength = 300;
  form.append(input, el("button", "btn", "OK"));
  form.onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    post.comments.push({ name: data.user.name, text });
    notify("Votre commentaire a été ajouté.");
    save();
    refresh();
  };
  card.append(form);
  return card;
}

function renderFeed() {
  $("feed").replaceChildren(...data.posts.map((p) => postCard(p, renderFeed)));
}

$("post-photo").onchange = (event) => {
  readPhoto(event.target.files[0], 900, (photo) => {
    pendingPhoto = photo;
    $("post-preview").src = photo;
    $("post-preview").hidden = false;
  });
  event.target.value = "";
};

$("post-form").onsubmit = (event) => {
  event.preventDefault();
  const text = $("post-text").value.trim();
  if (!text && !pendingPhoto) return toast("Écrivez un texte ou ajoutez une photo.");
  data.posts.unshift({ id: "p" + Date.now(), authorId: "me", text, photo: pendingPhoto, liked: false, likes: 0, comments: [], date: Date.now() });
  resetComposer();
  save();
  renderFeed();
};

function resetComposer() {
  pendingPhoto = "";
  $("post-form").reset();
  $("post-preview").hidden = true;
  $("post-preview").removeAttribute("src");
}

// ---------- Recherche ----------
function renderSearch() {
  const q = $("search-input").value.trim().toLowerCase();
  const found = PEOPLE.filter((p) => (p.name + " " + p.country).toLowerCase().includes(q));

  const cards = found.map((p) => {
    const card = el("div", "card row");
    const info = el("div", "grow");
    info.append(el("strong", "", p.name), el("div", "muted", p.country + " · " + p.bio));
    const btn = el("button", "btn", "Écrire");
    btn.onclick = () => {
      show("messages");
      openChat(p.id);
    };
    card.append(avatar(p), info, btn);
    return card;
  });

  $("search-results").replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucun résultat.")]));
}

$("search-input").oninput = renderSearch;

// ---------- Messagerie ----------
function renderContacts() {
  $("contacts").replaceChildren(
    ...PEOPLE.map((p) => {
      const messages = data.chats[p.id] || [];
      const last = messages.length ? messages[messages.length - 1].text : "Démarrer la discussion";
      const item = el("button", "card row item");
      const info = el("div", "grow");
      info.append(el("strong", "", p.name), el("div", "muted", last));
      item.append(avatar(p), info);
      item.onclick = () => openChat(p.id);
      return item;
    })
  );
}

function openChat(id) {
  currentChat = id;
  $("contacts").hidden = true;
  $("chat").hidden = false;
  $("chat-name").textContent = person(id).name;
  renderChat();
}

function closeChat() {
  currentChat = null;
  $("chat").hidden = true;
  $("contacts").hidden = false;
  renderContacts();
}

function renderChat() {
  const box = $("chat-messages");
  box.replaceChildren(...(data.chats[currentChat] || []).map((m) => el("div", "bubble" + (m.me ? " me" : ""), m.text)));
  box.scrollTop = box.scrollHeight;
}

$("chat-back").onclick = closeChat;

$("chat-form").onsubmit = (event) => {
  event.preventDefault();
  const text = $("chat-input").value.trim();
  if (!text || !currentChat) return;
  const id = currentChat;
  (data.chats[id] = data.chats[id] || []).push({ me: true, text });
  $("chat-input").value = "";
  save();
  renderChat();

  // Réponse automatique simulée
  const owner = data;
  setTimeout(() => {
    if (data !== owner || !data.loggedIn) return;
    data.chats[id].push({ me: false, text: "Réponse automatique de démonstration 🙂" });
    notify("Nouveau message de " + person(id).name);
    if (currentChat === id) renderChat();
  }, 1200);
};

// ---------- Notifications ----------
function renderBadge() {
  const count = data.notifications.filter((n) => !n.read).length;
  $("badge").textContent = count;
  $("badge").hidden = count === 0;
}

function renderNotifications() {
  const cards = data.notifications.map((n) => {
    const card = el("div", "card");
    card.append(el("div", "", n.text), el("div", "muted", new Date(n.date).toLocaleString("fr-FR")));
    return card;
  });
  $("notifications").replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucune notification.")]));
  data.notifications.forEach((n) => (n.read = true));
  save();
  renderBadge();
}

// ---------- Profil ----------
function renderProfile() {
  const u = data.user;
  $("profile-avatar").replaceChildren(avatar(u, true));
  $("profile-title").textContent = u.name;
  $("profile-email").textContent = u.email;
    const parts = String(u.name || "").trim().split(/\s+/);
  const hasSplit = typeof u.firstName === "string";
  $("profile-first").value = hasSplit ? u.firstName : (parts.length > 1 ? parts[0] : "");
  $("profile-name").value = hasSplit ? (u.lastName || "") : (parts.length > 1 ? parts.slice(1).join(" ") : u.name);
  $("profile-country").value = u.country;
  $("profile-bio").value = u.bio || "";
  
  

  const mine = data.posts.filter((p) => p.authorId === "me");
  $("my-posts").replaceChildren(
    ...(mine.length ? mine.map((p) => postCard(p, renderProfile)) : [el("p", "muted", "Aucune publication.")])
  );
}

$("profile-form").onsubmit = (event) => {
  event.preventDefault();
    const first = $("profile-first").value.trim();
  const last = $("profile-name").value.trim();
  if (!last && !first) return toast("Le nom est obligatoire.");
  data.user.firstName = first;
  data.user.lastName = last;
  data.user.name = (first + " " + last).trim().slice(0, 50);
  data.user.profileSynced = true;
  data.user.country = $("profile-country").value.trim();
  data.user.bio = $("profile-bio").value.trim();
  save();
  renderProfile();
  toast("Profil enregistré.");
};

$("profile-photo").onchange = (event) => {
  readPhoto(event.target.files[0], 300, (photo) => {
    data.user.photo = photo;
    save();
    renderProfile();
  });
  event.target.value = "";
};

// ---------- Démarrage ----------
function start() {
  const connected = Boolean(data.loggedIn && data.user);
  $("auth").hidden = connected;
  $("app").hidden = !connected;
  resetComposer();
  if (connected) {
    renderBadge();
    show("home");
  } else {
    setAuthMode(data.user ? "login" : "signup");
  }
}

start();
