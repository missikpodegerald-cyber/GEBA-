// GEBA - Inscription complète et suppression des personnes fictives
// À charger après groups.js et avant firebase.js

PEOPLE.length = 0;

function removeDemo() {
  data.posts = (data.posts || []).filter((p) => p.authorId === "me");
  data.jobs = (data.jobs || []).filter((j) => j.id !== "j1" && j.id !== "j2");
  data.applications = data.applications || [];
  data.pro = data.pro || null;
  data.groups = (data.groups || []).filter((g) => !["g1", "g2", "g3"].includes(g.id));
  data.friends = {};
  data.chats = {};
  data.notifications = (data.notifications || []).filter((n) => !n.text.includes("(démo)"));
}

const demoDefault = defaultData;
defaultData = function () {
  const fresh = demoDefault();
  fresh.posts = [];
  fresh.jobs = [];
  fresh.groups = [];
  fresh.friends = {};
  fresh.applications = [];
  fresh.pro = null;
  return fresh;
};

friendList.hidden = true;
$("search-results").hidden = true;
$("search-input").placeholder = "Nom, pays ou groupe…";
renderContacts = function () {
  $("contacts").replaceChildren(el("p", "muted", "La messagerie entre membres arrive bientôt."));
};
new MutationObserver(() => {
  document.querySelectorAll("#view-search h3").forEach((h) => {
    if (h.textContent.startsWith("Personnes fictives")) h.remove();
  });
}).observe($("view-search"), { childList: true, subtree: true });

// ---------- Formulaire d'inscription ----------
const extra = el("div");
function addField(tag, label) {
  const input = el(tag);
  input.setAttribute("aria-label", label);
  input.style.cssText = "width:100%;padding:12px;margin-bottom:10px;border-radius:10px;" +
    "border:1px solid var(--border);background:var(--card);color:var(--text);font-size:16px";
  if (tag === "input") input.placeholder = label;
  extra.append(input);
  return input;
}

const firstName = addField("input", "Prénom");
const lastName = addField("input", "Nom de famille");
firstName.maxLength = lastName.maxLength = 24;
extra.append(el("div", "muted", "Date de naissance (13 ans minimum)"));
const birth = addField("input", "Date de naissance");
birth.type = "date";
const limitDate = new Date();
limitDate.setFullYear(limitDate.getFullYear() - 13);
birth.max = limitDate.toISOString().slice(0, 10);
birth.min = "1900-01-01";
const gender = addField("select", "Genre");
[["", "Genre"], ["femme", "Femme"], ["homme", "Homme"], ["autre", "Autre ou ne pas préciser"]]
  .forEach(([value, text]) => gender.append(new Option(text, value)));
const country = addField("input", "Pays");
country.maxLength = 50;
$("auth-email").before(extra);

const fields = [firstName, lastName, birth, gender, country];
let pending = null;

extra.addEventListener("input", () => {
  $("auth-name").value = (firstName.value.trim() + " " + lastName.value.trim()).trim();
});

$("auth-submit").addEventListener("click", () => {
  if (authMode !== "signup") return;
  $("auth-name").value = (firstName.value.trim() + " " + lastName.value.trim()).trim();
  pending = {
    email: $("auth-email").value.trim().toLowerCase(),
    birth: birth.value, gender: gender.value, country: country.value.trim()
  };
});

const demoMode = setAuthMode;
setAuthMode = function (mode) {
  demoMode(mode);
  const signup = mode === "signup";
  $("auth-name").hidden = true;
  $("auth-name").required = false;
  extra.hidden = !signup;
  fields.forEach((f) => (f.required = signup));
};
$("tab-login").onclick = () => setAuthMode("login");
$("tab-signup").onclick = () => setAuthMode("signup");

const demoStart = start;
start = function () {
  removeDemo();
  if (pending && data.loggedIn && data.user && data.user.email.toLowerCase() === pending.email) {
    data.user.birth = pending.birth;
    data.user.gender = pending.gender;
    data.user.country = pending.country;
    pending = null;
  }
  save();
  demoStart();
  document.querySelector(".demo").textContent =
    "Version d'essai : publications, groupes et emplois restent sur votre téléphone.";
};

start();
