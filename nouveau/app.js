// =====================================================
// GEBA - Nouvelle version en essai (Supabase)
// Chaque texte venant d'un membre passe par esc() avant d'être affiché.
// =====================================================
import { sb, errorText, signUp, signIn, signOut, resetPassword, setNewPassword, ensureProfile, ensurePrivate } from "../supabase-auth.js";
import * as P from "../supabase-profils.js";
import * as F from "../supabase-posts.js";
import { initEmplois, openEmplois } from "./emplois.js";
import { initSocial, openChatWith, openMessages, openAlerts, refreshMessageBadge, refreshAlertBadge, stopSocial } from "./social.js";
import * as C from "../supabase-chat.js";
import { initVendre, openVendre, checkAdmin } from "./vendre.js";
import { initGroupes, openGroupes } from "./groupes.js";
import { initStatuts, refreshStatuts } from "./statuts.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const okImg = (s) => typeof s === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s);

let me = null, profile = null, photos = {}, basic = false, view = "home", lastView = "home";
let feed = [], pendingPhoto = "", timers = [];

// ---------- Mémoire du téléphone (mode basique) ----------
function loadBasic() { try { return localStorage.getItem("geba_basic") === "1"; } catch (e) { return false; } }
function saveBasic(v) { try { localStorage.setItem("geba_basic", v ? "1" : "0"); } catch (e) { /* ignoré */ } }

// ---------- Messages ----------
const say = (t) => { $("status").textContent = t || ""; };
const oops = (e) => { $("error").textContent = e ? (e.message && !e.code ? e.message : errorText(e)) : ""; };
async function safe(fn) { oops(null); try { await fn(); } catch (e) { oops(e); } }

function when(iso) {
  const d = new Date(iso); if (isNaN(d)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

function ava(id, name, online, cls) {
  const ph = photos[id];
  const style = okImg(ph) ? ' style="background-image:url(' + ph + ')"' : "";
  return '<div class="ava ' + (cls || "") + '"' + style + ">" + (okImg(ph) ? "" : esc((name || "?").charAt(0).toUpperCase())) + (online ? '<span class="dot" title="En ligne"></span>' : "") + "</div>";
}

// Photo cliquable : ouvre le profil du membre
function avaLink(id, name, online, cls) {
  return ava(id, name, online, cls).replace('<div class="ava', '<div data-member="' + esc(id) + '" role="button" class="ava');
}

// ---------- Navigation ----------
function go(name) {
  if (name !== "member") lastView = name;
  view = name;
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "v-" + name; });
  document.querySelectorAll(".tabs-bar button").forEach((b) => b.classList.toggle("on", b.dataset.go === name));
  window.scrollTo(0, 0);
  oops(null);
  if (name === "friends") safe(refreshFriends);
  if (name === "profile") showProfile();
  if (name === "menu") showMenu();
  if (name !== "messages") stopSocial();
  if (name === "jobs") openEmplois();
  if (name === "messages") safe(openMessages);
  if (name === "alerts") safe(openAlerts);
  if (name === "market") safe(openVendre);
  if (name === "groups") safe(openGroupes);
}

function setBasic(v) {
  basic = v; saveBasic(v);
  $("basic-bar").hidden = !basic;
  $("m-basic").textContent = "Mode basique : " + (basic ? "oui" : "non");
  say(basic ? "Mode basique activé : les photos se chargent seulement quand vous les touchez." : "Mode normal.");
  if (me) safe(loadHome);
}

// ---------- Connexion ----------
let signupMode = false;
function setSignup(on) {
  signupMode = on;
  $("tab-login").classList.toggle("on", !on); $("tab-signup").classList.toggle("on", on);
  $("a-name").hidden = !on; $("a-name").required = on;
  $("a-birth").hidden = !on; $("a-birth").required = on; $("a-gender").hidden = !on;
  $("a-submit").textContent = on ? "Créer mon compte" : "Se connecter";
  $("a-pass").autocomplete = on ? "new-password" : "current-password";
  $("a-forgot").hidden = on; $("a-error").textContent = ""; $("a-info").textContent = "";
}
// Met les / tout seul pendant la frappe : 25032008 devient 25/03/2008
$("a-birth").addEventListener("input", () => {
  const d = $("a-birth").value.replace(/\D/g, "").slice(0, 8);
  $("a-birth").value = d.length > 4 ? d.slice(0, 2) + "/" + d.slice(2, 4) + "/" + d.slice(4) : d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
});
$("tab-login").onclick = () => setSignup(false);
$("tab-signup").onclick = () => setSignup(true);

$("auth-form").onsubmit = async (e) => {
  e.preventDefault();
  $("a-error").textContent = ""; $("a-info").textContent = "";
  const email = $("a-email").value.trim(), pass = $("a-pass").value;
  try {
    if (signupMode) {
      await signUp($("a-name").value, email, pass, location.origin + location.pathname, { birth: $("a-birth").value, gender: $("a-gender").value });
      setSignup(false);
      $("a-info").textContent = "Compte créé. Ouvrez le lien reçu par e-mail (regardez aussi les spams), puis connectez-vous.";
    } else {
      await signIn(email, pass);
    }
  } catch (err) { $("a-error").textContent = errorText(err); }
};
$("a-forgot").onclick = async () => {
  const email = $("a-email").value.trim();
  if (!email) { $("a-error").textContent = "Écrivez d'abord votre e-mail."; return; }
  try { await resetPassword(email, location.origin + location.pathname); $("a-error").textContent = ""; $("a-info").textContent = "Si cette adresse a un compte, un lien vient d'être envoyé."; }
  catch (err) { $("a-error").textContent = errorText(err); }
};
$("recovery-form").onsubmit = async (e) => {
  e.preventDefault();
  try { await setNewPassword($("r-pass").value); $("recovery-form").hidden = true; $("auth-form").hidden = false; $("a-info").textContent = "Mot de passe changé. Connectez-vous."; await signOut(); }
  catch (err) { $("r-error").textContent = errorText(err); }
};

// ---------- Accueil : publier et lire ----------
async function loadHome() {
  const posts = await F.loadFeed(me.id, { basic, limit: 20 });
  feed = posts;
  if (!basic) {
    const ids = [...new Set(posts.map((p) => p.author_id))];
    Object.assign(photos, await P.getPhotos(ids));
  }
  renderFeed();
  $("more").hidden = posts.length < 20;
  safe(refreshStatuts);
}

async function loadMore() {
  const last = feed[feed.length - 1]; if (!last) return;
  const posts = await F.loadFeed(me.id, { basic, limit: 20, before: last.created_at });
  feed = feed.concat(posts);
  renderFeed();
  $("more").hidden = posts.length < 20;
}

const RX = F.REACTIONS;
function rxLabel(k) { const r = RX.find((x) => x.k === k); return r ? r.e + " " + esc(r.l) : "🤍 J'aime"; }
function rxSummary(p) {
  if (!p.likes) return "";
  const top = Object.entries(p.counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => (RX.find((x) => x.k === k) || {}).e || "👍").join("");
  return '<div class="rx-sum">' + top + " " + p.likes + "</div>";
}

function postHtml(p) {
  let pic = "";
  if (p.has_photo) {
    pic = ((!basic || p.shown) && okImg(p.photo))
      ? '<img class="pic" alt="Photo" src="' + p.photo + '">'
      : '<button type="button" class="nophoto" data-act="show-photo">📷 Touchez pour voir la photo</button>';
  }
  const mine = p.author_id === me.id;
  return '<article class="card post" data-id="' + esc(p.id) + '">' +
    '<header>' + avaLink(p.author_id, p.name) + '<div><b data-member="' + esc(p.author_id) + '">' + esc(p.name) + '</b><div class="meta">' + when(p.created_at) + (p.audience === "friends" ? " · 👥 Amis" : " · 🌍 Public") + "</div></div></header>" +
    (p.text ? "<p>" + esc(p.text) + "</p>" : "") + pic +
    rxSummary(p) +
    '<footer><button type="button" class="chip react-btn' + (p.mine ? " liked" : "") + '" data-act="like">' + rxLabel(p.mine) + "</button>" +
    '<button type="button" class="chip" data-act="comments">💬 Commentaires (' + p.comments + ")</button>" +
    (mine ? '<button type="button" class="chip" data-act="del-post">Supprimer</button>' : "") + "</footer>" +
    '<div class="comments" hidden></div></article>';
}

function renderFeed() {
  $("feed").innerHTML = feed.length ? feed.map(postHtml).join("") : '<p class="muted center">Aucune publication pour le moment. Soyez le premier à publier !</p>';
}

$("c-photo").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  await safe(async () => {
    pendingPhoto = await P.shrinkImage(f, 900, 120000);
    $("c-preview").innerHTML = '<img alt="Aperçu" src="' + pendingPhoto + '">'; $("c-preview").hidden = false;
  });
  e.target.value = "";
};

$("composer").onsubmit = (e) => {
  e.preventDefault();
  safe(async () => {
    const post = await F.createPost(me.id, profile.name, $("c-text").value, $("c-aud").value, pendingPhoto);
    $("c-text").value = ""; pendingPhoto = ""; $("c-preview").hidden = true; $("c-preview").innerHTML = "";
    feed.unshift(post); renderFeed(); say("Publié.");
  });
};


// ---------- Réactions : toucher = J'aime / retirer, appui long = choisir ----------
async function react(post, card, type) {
  const before = post.mine;
  await F.setReaction(me.id, post.id, type);
  post.counts = post.counts || {};
  if (before) { post.counts[before] = Math.max(0, (post.counts[before] || 1) - 1); post.likes = Math.max(0, post.likes - 1); }
  if (type) { post.counts[type] = (post.counts[type] || 0) + 1; post.likes += 1; }
  post.mine = type; post.liked = !!type;
  card.outerHTML = postHtml(post);
  if (type && !before) C.notify(me.id, profile.name, { to: post.author_id, kind: "like", postId: post.id, text: post.text, id: "like_" + post.id + "_" + me.id }).catch(() => {});
}

let rxBar = null;
function closeRxBar() { if (rxBar) { rxBar.remove(); rxBar = null; } }
function openRxBar(btn, post, card) {
  closeRxBar();
  rxBar = document.createElement("div"); rxBar.className = "rx-bar"; rxBar.setAttribute("role", "menu");
  rxBar.innerHTML = RX.map((r) => '<button type="button" data-r="' + r.k + '" aria-label="' + esc(r.l) + '"><span>' + r.e + "</span><small>" + esc(r.l) + "</small></button>").join("");
  document.body.appendChild(rxBar);
  const b = btn.getBoundingClientRect(), w = rxBar.offsetWidth;
  rxBar.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, b.left)) + "px";
  rxBar.style.top = Math.max(6, b.top - rxBar.offsetHeight - 8) + "px";
  rxBar.addEventListener("click", (ev) => {
    const x = ev.target.closest("[data-r]"); if (!x) return;
    const type = post.mine === x.dataset.r ? null : x.dataset.r;
    closeRxBar(); safe(() => react(post, document.querySelector('.post[data-id="' + post.id + '"]') || card, type));
  });
}
document.addEventListener("pointerdown", (ev) => { if (rxBar && !ev.target.closest(".rx-bar")) closeRxBar(); });
let rxTimer = null;
$("feed").addEventListener("pointerdown", (ev) => {
  const btn = ev.target.closest(".react-btn"); if (!btn) return;
  const card = btn.closest(".post"), post = feed.find((p) => p.id === card.dataset.id); if (!post) return;
  btn._long = false; clearTimeout(rxTimer);
  rxTimer = setTimeout(() => { btn._long = true; openRxBar(btn, post, card); }, 450);
});
["pointerup", "pointerleave", "pointercancel"].forEach((t) => $("feed").addEventListener(t, () => clearTimeout(rxTimer)));
$("feed").addEventListener("contextmenu", (ev) => {
  const btn = ev.target.closest(".react-btn"); if (!btn) return;
  ev.preventDefault(); const card = btn.closest(".post"), post = feed.find((p) => p.id === card.dataset.id); if (post) { btn._long = true; openRxBar(btn, post, card); }
});

$("feed").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-act]"); if (!btn) return;
  const card = btn.closest(".post"); const id = card.dataset.id;
  const post = feed.find((p) => p.id === id); if (!post) return;
  const act = btn.dataset.act;
  if (act === "like") { if (btn._long) { btn._long = false; return; } safe(() => react(post, card, post.mine ? null : "like")); }
  if (act === "show-photo") safe(async () => {
    btn.textContent = "Chargement...";
    post.photo = await F.getPostPhoto(id);
    if (!okImg(post.photo)) throw new Error("Photo introuvable.");
    post.shown = true; card.outerHTML = postHtml(post);
  });
  if (act === "del-post") { if (confirm("Supprimer cette publication ?")) safe(async () => { await F.deletePost(id); feed = feed.filter((p) => p.id !== id); renderFeed(); say("Publication supprimée."); }); }
  if (act === "comments") safe(() => toggleComments(card, post));
  if (act === "del-comment") safe(async () => { await F.deleteComment(btn.dataset.cid); post.comments = Math.max(0, post.comments - 1); await openComments(card, post, true); });
});

async function openComments(card, post, keepOpen) {
  const box = card.querySelector(".comments");
  const list = await F.loadComments(post.id);
  box.innerHTML = list.map((c) => '<div class="comment"><b>' + esc(c.name) + '</b> <small>' + when(c.created_at) + "</small><br>" + esc(c.text) +
    ((c.from_id === me.id || post.author_id === me.id) ? ' <button type="button" class="chip" data-act="del-comment" data-cid="' + esc(c.id) + '">Supprimer</button>' : "") + "</div>").join("") +
    '<form class="comment-form"><input type="text" maxlength="500" placeholder="Écrire un commentaire" required><button class="btn small" type="submit">Envoyer</button></form>';
  box.hidden = false;
  card.querySelector('[data-act="comments"]').textContent = "💬 Commentaires (" + list.length + ")";
  post.comments = list.length;
  box.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const input = e.target.querySelector("input");
    safe(async () => {
      const made = await F.addComment(me.id, profile.name, post.id, input.value);
      C.notify(me.id, profile.name, { to: post.author_id, kind: "comment", postId: post.id, text: made.text, id: "comment_" + made.id }).catch(() => {});
      await openComments(card, post, true);
    });
  };
  void keepOpen;
}
async function toggleComments(card, post) {
  const box = card.querySelector(".comments");
  if (!box.hidden) { box.hidden = true; return; }
  await openComments(card, post);
}

// ---------- Amis ----------
function personRow(person, buttons, online) {
  const div = document.createElement("div");
  div.className = "row";
  div.innerHTML = avaLink(person.id, person.name, online) + '<div class="grow"><b data-member="' + esc(person.id) + '">' + esc(person.name) + '</b><span class="muted">' + esc(person.country || "") + (person.message ? " · " + esc(person.message) : "") + "</span></div>";
  buttons.forEach(([label, fn, cls]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip " + (cls || ""); b.textContent = label;
    b.onclick = () => safe(fn);
    div.appendChild(b);
  });
  return div;
}
function fill(id, items, empty) {
  const el = $(id); el.innerHTML = "";
  if (!items.length) { el.innerHTML = '<p class="muted">' + empty + "</p>"; return; }
  items.forEach((x) => el.appendChild(x));
}

// Onglets de l'écran Amis (comme sur Facebook) : Suggestions, En ligne, Invitations, Vos ami(e)s
let frTab = "sugg", suggCache = null;
function setFrTab(t) {
  frTab = t;
  document.querySelectorAll("[data-frtab]").forEach((b) => b.classList.toggle("on", b.dataset.frtab === t));
  document.querySelectorAll("[data-frpane]").forEach((d) => { d.hidden = d.dataset.frpane !== t; });
}
document.querySelectorAll("[data-frtab]").forEach((b) => { b.onclick = () => setFrTab(b.dataset.frtab); });
$("fr-search-btn").onclick = () => {
  const f = $("search-form"); f.hidden = !f.hidden;
  if (!f.hidden) $("search-q").focus();
};
const hiddenKey = () => "geba_sugg_hidden_" + me.id;
function hiddenSugg() { try { return JSON.parse(localStorage.getItem(hiddenKey()) || "[]"); } catch (e) { return []; } }
function hideSugg(id) { try { localStorage.setItem(hiddenKey(), JSON.stringify([...new Set([...hiddenSugg(), id])].slice(-200))); } catch (e) { /* ignoré */ } }

async function refreshFriends() {
  const rel = await P.loadRelations(me.id);
  const linked = new Set([...rel.friends, ...rel.incoming, ...rel.outgoing].map((x) => x.id));
  if (!suggCache) suggCache = await P.suggestMembers(me.id, [...linked, ...hiddenSugg()]);
  const gone = new Set(hiddenSugg());
  const sugg = suggCache.filter((x) => !linked.has(x.id) && !gone.has(x.id));
  const ids = [...linked, ...sugg.map((x) => x.id)];
  if (!basic) Object.assign(photos, await P.getPhotos(ids));
  const online = await P.onlineFriends(rel.friends.map((f) => f.id));
  fill("incoming", rel.incoming.map((p) => personRow(p, [
    ["Accepter", async () => { await P.acceptRequest(me.id, p.id); await refreshFriends(); }, "ok"],
    ["Refuser", async () => { await P.removeRelation(me.id, p.id); await refreshFriends(); }]])), "Aucune demande.");
  const friendBtns = (p) => [
    ["Voir", () => showMember(p.id)],
    ["Retirer", async () => { if (confirm("Retirer " + p.name + " de vos amis ?")) { await P.removeRelation(me.id, p.id); await refreshFriends(); } }]];
  fill("friends", rel.friends.map((p) => personRow(p, friendBtns(p), online.has(p.id))), "Pas encore d'amis.");
  const onl = rel.friends.filter((f) => online.has(f.id));
  fill("friends-online", onl.map((p) => personRow(p, friendBtns(p), true)), "Aucun ami en ligne pour le moment.");
  fill("outgoing", rel.outgoing.map((p) => personRow(p, [
    ["Annuler", async () => { await P.removeRelation(me.id, p.id); await refreshFriends(); }]])), "Aucune demande en attente.");
  fill("sugg", sugg.slice(0, 15).map((p) => suggRow(p)), "Aucune suggestion pour le moment. Utilisez la loupe 🔍 pour chercher un membre.");
  const n = rel.incoming.length;
  $("b-friends").hidden = !n; $("b-friends").textContent = n > 9 ? "9+" : n;
  $("fr-inv-n").textContent = n ? (n > 9 ? "9+" : n) : "";
  $("fr-online-n").textContent = onl.length;
}
function suggRow(p) {
  const div = document.createElement("div");
  div.className = "row big sugg";
  div.innerHTML = ava(p.id, p.name, false) + '<div class="grow"><b>' + esc(p.name) + '</b><span class="muted">' + esc(p.country || "") + '</span><div class="acts"></div></div>';
  const acts = div.querySelector(".acts");
  const add = document.createElement("button"); add.type = "button"; add.className = "chip ok"; add.textContent = "Ajouter";
  add.onclick = () => safe(async () => {
    const r = await P.sendFriendRequest(me.id, p.id);
    say({ sent: "Demande envoyée.", "already-sent": "Demande déjà envoyée.", "already-friends": "Vous êtes déjà amis.", accepted: "Vous êtes maintenant amis." }[r]);
    await refreshFriends();
  });
  const hide = document.createElement("button"); hide.type = "button"; hide.className = "chip"; hide.textContent = "Masquer";
  hide.onclick = () => safe(async () => { hideSugg(p.id); await refreshFriends(); });
  const see = div.querySelector(".grow b"); see.style.cursor = "pointer"; see.onclick = () => safe(() => showMember(p.id));
  acts.append(add, hide);
  return div;
}

$("search-form").onsubmit = (e) => {
  e.preventDefault();
  safe(async () => {
    const found = await P.searchMembers(me.id, $("search-q").value);
    if (!basic) Object.assign(photos, await P.getPhotos(found.map((x) => x.id)));
    const box = $("results"); box.innerHTML = "";
    const card = document.createElement("div"); card.className = "card";
    const rows = found.map((p) => personRow(p, [
      ["Voir", () => showMember(p.id)],
      ["Ajouter", async () => {
        const r = await P.sendFriendRequest(me.id, p.id);
        say({ sent: "Demande envoyée.", "already-sent": "Demande déjà envoyée.", "already-friends": "Vous êtes déjà amis.", accepted: "Vous êtes maintenant amis." }[r]);
        await refreshFriends();
      }, "ok"]]));
    if (!rows.length) card.innerHTML = '<p class="muted">Aucun membre trouvé (les profils cachés n\'apparaissent pas).</p>';
    rows.forEach((r) => card.appendChild(r));
    box.appendChild(card);
  });
};

// Couverture : chargée seulement si le mode basique est désactivé, sinon sur demande
async function paintCover(el, id) {
  el.style.backgroundImage = ""; el.innerHTML = "";
  if (basic) { el.innerHTML = '<button type="button" class="nophoto" data-act="show-cover" data-id="' + esc(id) + '">🖼️ Touchez pour voir la couverture</button>'; return; }
  const c = await P.getCover(id);
  if (okCover(c)) el.style.backgroundImage = "url(" + c + ")";
}
const okCover = (s) => typeof s === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s);

async function showMember(id) {
  if (id === me.id) { go("profile"); return; }
  $("member").innerHTML = '<p class="muted center">Chargement…</p>';
  go("member");
  await renderProfilePage($("member"), id, false);
}

// ---------- Page de profil (comme sur Facebook) ----------
const fmtBirth = (iso) => { try { return new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return iso; } };

async function renderProfilePage(box, id, isMe, mode) {
  const home = mode === "home";
  const pre = home ? "h" : isMe ? "p" : "mb";
  const [prof, rel, nPosts, ph, birth] = await Promise.all([
    P.getProfile(id), P.loadRelations(me.id), F.countPosts(id), basic ? {} : P.getPhotos([id]), isMe ? P.getMyBirth(me.id) : ""]);
  Object.assign(photos, ph);
  if (!prof) { box.innerHTML = '<p class="muted center">Profil introuvable ou masqué.</p>'; return; }
  const isFriend = rel.friends.some((f) => f.id === id), inc = rel.incoming.some((f) => f.id === id), out = rel.outgoing.some((f) => f.id === id);
  const bioOk = !prof.bio_private || isFriend || isMe;
  const nTxt = nPosts + (nPosts > 1 ? " publications" : " publication");
  let counts = nTxt;
  if (isMe) { const f = rel.friends.length; counts = f + (f > 1 ? " ami(e)s" : " ami(e)") + " · " + nTxt; }
  else if (prof.country) counts = prof.country + " · " + nTxt;
  let buttons = "";
  if (isMe) buttons = '<button type="button" class="btn" data-act="pf-story">＋ Ajouter à la story</button><button type="button" class="btn light" data-act="pf-edit">✏️ Modifier le profil</button>';
  else buttons = '<button type="button" class="btn" data-act="pf-chat">💬 Écrire</button>' +
    (isFriend ? '<button type="button" class="btn light" data-act="pf-remove">✓ Amis · Retirer</button>'
      : inc ? '<button type="button" class="btn light" data-act="pf-accept">Accepter la demande</button>'
      : out ? '<button type="button" class="btn light" data-act="pf-cancel">Annuler la demande</button>'
      : '<button type="button" class="btn light" data-act="pf-add">＋ Ajouter</button>');
  let info = "";
  if (isMe && birth) info += '<p>🎂 ' + esc(fmtBirth(birth)) + "</p>";
  info += "<p>📍 " + esc(prof.country || "Pays non indiqué") + "</p>";
  info += "<p>" + (bioOk ? esc(prof.bio || "Pas de biographie.") : "<i>La biographie est visible seulement par ses amis.</i>") + "</p>";
  let friendsHtml = "";
  if (isMe && rel.friends.length) {
    if (!basic) Object.assign(photos, await P.getPhotos(rel.friends.slice(0, 6).map((f) => f.id)));
    friendsHtml = '<div class="pfblock"><div class="pfhead"><h2>Ami(e)s</h2><button type="button" class="linkbtn" data-act="pf-allfriends">Voir tout</button></div><div class="pfgrid">' +
      rel.friends.slice(0, 6).map((f) => '<button type="button" class="pfitem" data-act="pf-open" data-id="' + esc(f.id) + '">' + ava(f.id, f.name, false) + "<small>" + esc(f.name) + "</small></button>").join("") + "</div></div>";
  }
  box.dataset.pid = id; box.dataset.name = prof.name; box.dataset.me = isMe ? "1" : ""; box.dataset.mode = home ? "home" : "";
  const cam = (target, cls) => isMe ? '<label class="cambtn ' + cls + '" for="' + target + '" aria-label="Changer la photo">📷</label>' : "";
  box.innerHTML = '<div class="coverwrap"><div id="' + pre + '-cover" class="cover"></div>' + cam("p-cover-file", "cov") + "</div>" +
    '<div class="avrow">' + ava(id, prof.name, false, "huge") + cam("p-photo", "av") + "</div>" +
    "<h1>" + esc(prof.name) + '</h1><p id="' + pre + '-counts" class="muted">' + esc(counts) + "</p>" +
    '<div class="pfbtns">' + buttons + "</div>" +
    (home ? "" : '<div class="pftabs"><button type="button" class="on" data-act="pf-tab" data-tab="all">Tous</button><button type="button" data-act="pf-tab" data-tab="photos">Photos</button></div>') +
    '<div class="pfblock"><h2>Informations personnelles</h2>' + info + "</div>" + friendsHtml +
    (home ? "" : '<div id="' + pre + '-body" class="pfbody"></div>');
  paintCover($(pre + "-cover"), id).then(() => upgradeProfileHD(box, id, pre)).catch(() => {});
  if (!home) await renderProfileBody(box, id, "all");
}

// Remplace la petite photo et la couverture par la version pleine qualité (hors mode basique)
async function upgradeProfileHD(box, id, pre) {
  if (basic) return;
  const load = (url) => new Promise((res) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = url; });
  const [ph, cv] = await Promise.all([P.hdUrl(id, "photo"), P.hdUrl(id, "cover")]);
  if (box.dataset.pid !== id) return;
  const a = box.querySelector(".avrow .ava.huge");
  if (okSigned(ph) && a && await load(ph)) { a.style.backgroundImage = "url(" + ph + ")"; a.textContent = ""; }
  const c = $(pre + "-cover");
  if (okSigned(cv) && c && !c.querySelector("button") && await load(cv)) c.style.backgroundImage = "url(" + cv + ")";
}

async function renderProfileBody(box, id, tab) {
  const body = box.querySelector(".pfbody"); if (!body) return;
  box.querySelectorAll("[data-act=pf-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  if (tab === "photos") {
    if (basic) { body.innerHTML = '<button type="button" class="nophoto" data-act="pf-photos">📷 Touchez pour voir les photos</button>'; return; }
    await loadPhotoGrid(body, id); return;
  }
  const list = await F.loadUserPosts(id, { basic });
  body.innerHTML = list.length ? list.map((p) => {
    let pic = "";
    if (p.has_photo) pic = basic ? '<button type="button" class="nophoto" data-act="pf-photo" data-id="' + esc(p.id) + '">📷 Touchez pour voir la photo</button>'
      : okImg(p.photo) ? '<img class="pic" alt="Photo de la publication" src="' + p.photo + '">' : "";
    return '<article class="card post mini"><div class="meta">' + when(p.created_at) + (p.audience === "friends" ? " · 👥 Amis" : " · 🌍 Public") + "</div>" + (p.text ? "<p>" + esc(p.text) + "</p>" : "") + pic + "</article>";
  }).join("") : '<p class="muted center">Aucune publication à afficher.</p>';
}
async function loadPhotoGrid(body, id) {
  const list = await F.loadUserPhotos(id);
  body.innerHTML = list.length ? '<div class="photogrid">' + list.filter((x) => okImg(x.photo)).map((x) => '<img alt="Photo" src="' + x.photo + '">').join("") + "</div>" : '<p class="muted center">Aucune photo.</p>';
}

async function profileAction(act, a) {
  const box = a.closest("[data-pid]"); if (!box && act !== "pf-open" && act !== "pf-allfriends") return;
  const id = box && box.dataset.pid, isMe = box && box.dataset.me === "1";
  const home = box && box.dataset.mode === "home";
  const again = () => renderProfilePage(box, id, isMe, home ? "home" : undefined);
  if (act === "pf-tab") return renderProfileBody(box, id, a.dataset.tab);
  if (act === "pf-photo") { const d = await F.getPostPhoto(a.dataset.id); a.outerHTML = okImg(d) ? '<img class="pic" alt="Photo de la publication" src="' + d + '">' : "<p class=\"muted\">Photo indisponible.</p>"; return; }
  if (act === "pf-photos") return loadPhotoGrid(box.querySelector(".pfbody"), id);
  if (act === "pf-open") return showMember(a.dataset.id);
  if (act === "pf-allfriends") { go("friends"); setFrTab("friends"); return; }
  if (act === "pf-edit") { if (home) { go("profile"); setTimeout(() => { const f = $("profile-form"); f.hidden = false; f.scrollIntoView({ behavior: "smooth", block: "start" }); }, 300); return; } const f = $("profile-form"); f.hidden = !f.hidden; if (!f.hidden) f.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (act === "pf-story") { if (!home) go("home"); setTimeout(() => { const b = document.querySelector('[data-st="new"]'); if (b) b.click(); else say("Touchez « Votre statut » en haut de l'Accueil."); }, 400); return; }
  if (act === "pf-chat") { go("messages"); setTimeout(() => safe(() => openChatWith(id, box.dataset.name)), 60); return; }
  if (act === "pf-add") { const r = await P.sendFriendRequest(me.id, id); say({ sent: "Demande envoyée.", "already-sent": "Demande déjà envoyée.", "already-friends": "Vous êtes déjà amis.", accepted: "Vous êtes maintenant amis." }[r]); await refreshFriends(); return again(); }
  if (act === "pf-accept") { await P.acceptRequest(me.id, id); await refreshFriends(); return again(); }
  if (act === "pf-cancel") { await P.removeRelation(me.id, id); await refreshFriends(); return again(); }
  if (act === "pf-remove") { if (!confirm("Retirer " + box.dataset.name + " de vos amis ?")) return; await P.removeRelation(me.id, id); await refreshFriends(); return again(); }
}

// ---------- Profil et menu ----------
function showMenu() {
  $("m-name").textContent = profile.name;
  $("m-ava").outerHTML = ava(me.id, profile.name, false, "big").replace('class="ava big"', 'id="m-ava" class="ava big"');
  $("s-hidden").checked = !!profile.hidden; $("s-biopriv").checked = !!profile.bio_private;
  $("m-basic").textContent = "Mode basique : " + (basic ? "oui" : "non");
}
function showProfile() {
  $("p-first").value = profile.first_name || ""; $("p-last").value = profile.last_name || "";
  $("p-country").value = profile.country || ""; $("p-bio").value = profile.bio || "";
  safe(() => renderProfilePage($("pf"), me.id, true));
}
$("profile-form").onsubmit = (e) => {
  e.preventDefault();
  safe(async () => {
    profile = await P.updateMyProfile(me.id, { first_name: $("p-first").value, last_name: $("p-last").value, country: $("p-country").value, bio: $("p-bio").value });
    showProfile(); $("c-name").textContent = profile.name; say("Profil enregistré.");
  });
};
$("p-photo").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  await safe(async () => {
    const d = await P.shrinkImage(f);
    let hdAt = null;
    try { await P.uploadHD(me.id, "photo", await P.resizeJpegBlob(f)); hdAt = new Date().toISOString(); } catch (e) { hdAt = null; }
    await P.savePhoto(me.id, d, hdAt); photos[me.id] = d; showProfile();
    say(hdAt ? "Photo enregistrée en pleine qualité." : "Photo enregistrée (version réduite : la pleine qualité n'a pas pu être envoyée).");
  });
  e.target.value = "";
};

$("p-cover-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  await safe(async () => {
    const d = await P.shrinkImage(f, 640, 90000);
    let hdAt = null;
    try { await P.uploadHD(me.id, "cover", await P.resizeJpegBlob(f)); hdAt = new Date().toISOString(); } catch (e) { hdAt = null; }
    await P.saveCover(me.id, d, hdAt); showProfile();
    say(hdAt ? "Couverture enregistrée en pleine qualité." : "Couverture enregistrée (version réduite : la pleine qualité n'a pas pu être envoyée).");
  });
  e.target.value = "";
};

// ---------- Zone « À quoi pensez-vous ? » : compacte, s'ouvre quand on écrit ----------
const compo = $("composer");
const openCompo = () => compo.classList.add("open");
const closeCompoIfEmpty = () => { if (!compo.contains(document.activeElement) && !$("c-text").value.trim() && $("c-preview").hidden) compo.classList.remove("open"); };
$("c-text").addEventListener("focus", openCompo);
$("c-photo").addEventListener("change", openCompo);
compo.addEventListener("focusout", () => setTimeout(closeCompoIfEmpty, 250));
compo.addEventListener("submit", () => setTimeout(closeCompoIfEmpty, 900));

// ---------- Traducteur (application externe, chargée seulement quand on le demande) ----------
$("tr-show").onclick = () => {
  const box = $("tr-box");
  if (!box.hidden) { box.hidden = true; box.innerHTML = ""; $("tr-show").textContent = "Afficher ici, dans GEBA"; return; }
  const f = document.createElement("iframe");
  f.src = "https://astounding-cupcake-3a311e.netlify.app/";
  f.title = "Traducteur vocal"; f.allow = "microphone"; f.loading = "lazy";
  f.style.cssText = "width:100%;height:70vh;border:0;border-radius:10px";
  box.innerHTML = ""; box.appendChild(f); box.hidden = false;
  $("tr-show").textContent = "Masquer le traducteur";
};

// ---------- Photo en grand ----------
const okSigned = (s) => typeof s === "string" && /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/sign\/photos\//.test(s);
function openViewer(src) {
  if (!okImg(src) && !okSigned(src)) return false;
  $("img-big").src = src; $("img-viewer").hidden = false; return true;
}
// Affiche d'abord la petite version, puis remplace par la pleine qualité dès qu'elle est chargée
async function upgradeViewer(id, kind, openIfClosed) {
  const url = await P.hdUrl(id, kind);
  if (!okSigned(url)) return false;
  await new Promise((res, rej) => { const i = new Image(); i.onload = res; i.onerror = rej; i.src = url; });
  if ($("img-viewer").hidden && !openIfClosed) return true;
  $("img-big").src = url; $("img-viewer").hidden = false; return true;
}
function closeViewer() { $("img-viewer").hidden = true; $("img-big").removeAttribute("src"); }
$("img-viewer").addEventListener("click", closeViewer);
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !$("img-viewer").hidden) closeViewer(); });

// ---------- Boutons généraux ----------
document.addEventListener("click", (ev) => {
  const big = ev.target.closest(".avrow .ava.huge");
  if (big) {
    const box = big.closest("[data-pid]"), id = box && box.dataset.pid;
    if (id) safe(async () => {
      let src = photos[id];
      if (!okImg(src)) { src = (await P.getPhotos([id]))[id]; if (okImg(src)) photos[id] = src; }
      const shown = openViewer(src);
      const hd = await upgradeViewer(id, "photo").catch(() => false);
      if (!shown && !hd) say("Pas encore de photo de profil.");
    });
    return;
  }
  const cov = ev.target.closest(".coverwrap .cover");
  if (cov && !ev.target.closest("button, label")) {
    const m = /url\("?(data:image\/jpeg;base64,[A-Za-z0-9+\/=]+)"?\)/.exec(cov.style.backgroundImage || "");
    const cb = cov.closest("[data-pid]"), cid = cb && cb.dataset.pid;
    const shown = m ? openViewer(m[1]) : false;
    if (cid && (shown || cov.style.backgroundImage)) { safe(() => upgradeViewer(cid, "cover", !shown)); return; }
  }
  const mb = ev.target.closest("[data-member]");
  if (mb && me) { ev.preventDefault(); safe(() => showMember(mb.dataset.member)); return; }
  const g = ev.target.closest("[data-go]");
  if (g) {
    go(g.dataset.go);
    const f = g.dataset.focus; if (f) setTimeout(() => $(f).focus(), 50);
    return;
  }
  const a = ev.target.closest("[data-act]"); if (!a || a.closest("#feed")) return;
  const act = a.dataset.act;
  if (act.startsWith("pf-")) return safe(() => profileAction(act, a));
  if (act === "show-cover") return safe(async () => {
    const box = a.parentElement, c = await P.getCover(a.dataset.id);
    if (okCover(c)) { box.innerHTML = ""; box.style.backgroundImage = "url(" + c + ")"; } else { box.textContent = "Pas de couverture."; }
  });
  if (act === "toggle-basic") setBasic(!basic);
  if (act === "back") go(lastView);
  if (act === "new-post") { go("home"); setTimeout(() => $("c-text").focus(), 50); }
  if (act === "logout") safe(async () => { await signOut(); });
  if (act === "save-settings") safe(async () => {
    profile = await P.updateMyProfile(me.id, { hidden: $("s-hidden").checked, bio_private: $("s-biopriv").checked });
    say("Paramètres enregistrés.");
  });
});

function setBadge(id, n) { const el = $(id); el.hidden = !n; el.textContent = n > 9 ? "9+" : n; }
initEmplois({ me: () => me, profile: () => profile, safe, say, esc, when });
// ---------- Installer GEBA sur l'écran d'accueil ----------
let installEvt = null;
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
function showInstall() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  document.querySelectorAll(".install-card").forEach((card) => {
    if (isStandalone()) { card.hidden = true; return; }
    card.hidden = false;
    const btn = card.querySelector(".install-btn"), txt = card.querySelector(".install-text");
    if (installEvt) { btn.hidden = false; txt.textContent = "GEBA s'ouvre alors comme une application, depuis votre écran d'accueil."; }
    else if (ios) { btn.hidden = true; txt.textContent = "Sur iPhone : ouvrez cette page dans Safari, touchez le bouton Partager (le carré avec la flèche), puis « Sur l'écran d'accueil »."; }
    else { btn.hidden = true; txt.textContent = "Ouvrez le menu de votre navigateur (⋮), puis touchez « Installer l'application » ou « Ajouter à l'écran d'accueil »."; }
  });
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; showInstall(); });
window.addEventListener("appinstalled", () => { installEvt = null; showInstall(); say("GEBA est installé sur votre téléphone."); });
document.querySelectorAll(".install-btn").forEach((b) => b.addEventListener("click", async () => {
  if (!installEvt) return;
  installEvt.prompt();
  try { await installEvt.userChoice; } catch (e) {}
  installEvt = null; showInstall();
}));
showInstall();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});

initVendre({ me: () => me, profile: () => profile, basic: () => basic, safe, say, esc, when, shrink: (f) => P.shrinkImage(f, 900, 120000) });
initStatuts({ me: () => me, profile: () => profile, basic: () => basic, safe, say, esc, when, ava, shrink: (f) => P.shrinkImage(f, 900, 120000) });
initGroupes({ me: () => me, profile: () => profile, safe, say, esc, when });
initSocial({ me: () => me, profile: () => profile, safe, say, esc, when, photos: () => photos, ava, setBadge });

// ---------- Démarrage ----------
async function start(session) {
  timers.forEach(clearInterval); timers = []; stopSocial();
  if (!session) { me = null; $("shell").hidden = true; $("auth").hidden = false; return; }
  me = session.user;
  try {
    profile = await ensureProfile(me);
    ensurePrivate(me);
    profile = await P.getProfile(me.id);
    photos = await P.getPhotos([me.id]);
    basic = loadBasic(); $("basic-bar").hidden = !basic;
    $("auth").hidden = true; $("shell").hidden = false;
    $("c-name").textContent = profile.name; $("c-ava").outerHTML = ava(me.id, profile.name, true).replace('class="ava "', 'id="c-ava" class="ava" data-go="profile" role="button" aria-label="Mon profil"');
    go("home");
    await loadHome();
    await refreshFriends();
    const beat = () => P.pingPresence(me.id).catch(() => {});
    beat();
    checkAdmin().catch(() => {});
    const badges = () => { refreshMessageBadge().catch(() => {}); if (view !== "alerts") refreshAlertBadge().catch(() => {}); };
    badges();
    timers.push(setInterval(beat, 60000), setInterval(() => refreshFriends().catch(() => {}), 30000), setInterval(badges, 20000));
  } catch (err) { oops(err); }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === "PASSWORD_RECOVERY") { $("auth").hidden = false; $("shell").hidden = true; $("auth-form").hidden = true; $("recovery-form").hidden = false; return; }
  if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "INITIAL_SESSION") {
    if (event === "SIGNED_IN" && me && session && session.user.id === me.id) return; // simple retour sur la page
    start(session);
  }
});
