// GEBA - Numéro de téléphone obligatoire, e-mail facultatif (sans SMS)
// À charger après clean.js et avant firebase.js

const PHONE_DOMAIN = "@tel.geba-app.pages.dev";

// "+229 01 97 00 00 00" devient "+2290197000000" ("" si non valide)
function cleanPhone(value) {
  const n = value.replace(/[\s().-]/g, "").replace(/^00/, "+");
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : "";
}

function phoneInput(type, label) {
  const input = el("input");
  input.type = type;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  $("auth-email").before(input);
  return input;
}

const loginId = phoneInput("text", "Numéro de téléphone");
const phoneHelp = el("div", "muted", "Avec l'indicatif du pays. Bénin : +229 01 XX XX XX XX");
phoneHelp.style.marginBottom = "10px";
$("auth-email").before(phoneHelp);
const contactEmail = phoneInput("email", "Adresse e-mail (facultatif)");
loginId.required = true;
loginId.autocomplete = "username";

// Firebase reçoit un identifiant technique construit à partir du numéro
function syncId() {
  const value = loginId.value.trim();
  const isEmail = authMode === "login" && value.includes("@"); // anciens comptes
  const phone = cleanPhone(value);
  $("auth-email").value = isEmail ? value : phone ? phone.slice(1) + PHONE_DOMAIN : "";
  loginId.setCustomValidity(!value || isEmail || phone ? "" : "Écrivez le numéro avec l'indicatif, par exemple +229…");
}
loginId.addEventListener("input", syncId);

let pendingPhone = null;
$("auth-submit").addEventListener("click", () => {
  syncId();
  if (authMode !== "signup") return;
  const id = $("auth-email").value.toLowerCase();
  const extraEmail = contactEmail.value.trim();
  pendingPhone = { id, contactEmail: extraEmail };
  if (pending) pending.email = id; // informations gardées par clean.js
});

const modeBefore = setAuthMode;
setAuthMode = function (mode) {
  modeBefore(mode);
  const signup = mode === "signup";
  $("auth-email").hidden = true;
  $("auth-email").required = false;
  contactEmail.hidden = !signup;
  phoneHelp.hidden = !signup;
  loginId.placeholder = signup ? "Numéro de téléphone (+229…)" : "Numéro de téléphone ou e-mail";
  syncId();
};

// Affiche le numéro à la place de l'identifiant technique
const showNumber = (id) => (id.endsWith(PHONE_DOMAIN) ? "+" + id.split("@")[0] : id);

const profileBefore = renderProfile;
renderProfile = function () {
  profileBefore();
  const extraEmail = data.user.contactEmail;
  $("profile-email").textContent = showNumber(data.user.email) + (extraEmail ? " · " + extraEmail : "");
};

const startBefore = start;
start = function () {
  if (pendingPhone && data.loggedIn && data.user && data.user.email === pendingPhone.id) {
    data.user.contactEmail = pendingPhone.contactEmail;
    pendingPhone = null;
  }
  startBefore();
};

// Pas de réinitialisation automatique pour un compte créé avec un numéro
$("auth-form").addEventListener("click", (event) => {
  if (event.target.textContent !== "Mot de passe oublié ?" || loginId.value.includes("@")) return;
  event.stopPropagation();
  event.preventDefault();
  $("auth-error").textContent = "Compte avec numéro : la récupération automatique n'existe pas encore. Contactez l'administrateur de GEBA.";
}, true);

// Messages d'erreur adaptés au numéro
new MutationObserver(() => {
  const box = $("auth-error");
  const text = box.textContent;
  if (loginId.value.includes("@")) return;
  if (text.startsWith("Cet e-mail a déjà")) box.textContent = "Ce numéro a déjà un compte. Utilisez « Connexion ».";
  if (text.startsWith("E-mail ou mot de passe")) box.textContent = "Numéro ou mot de passe incorrect.";
}).observe($("auth-error"), { childList: true });

setAuthMode(authMode);
