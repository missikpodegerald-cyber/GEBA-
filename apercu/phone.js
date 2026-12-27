// GEBA - Inscription par numéro (code WhatsApp) ou par e-mail (lien) — pas de SMS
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

// Inscription : par numéro (code WhatsApp) ou par adresse e-mail (lien de confirmation)
let signupMethod = "phone";
const methodBox = el("div", "row");
methodBox.style.cssText = "gap:8px;margin-bottom:10px";
const methodPhone = el("button", "btn", "📱 Avec mon numéro");
const methodMail = el("button", "btn light", "✉️ Avec mon e-mail");
[methodPhone, methodMail].forEach((b) => { b.type = "button"; b.style.flex = "1"; });
methodBox.append(methodPhone, methodMail);
loginId.before(methodBox);
const methodNote = el("div", "muted");
methodNote.style.marginBottom = "10px";
methodBox.after(methodNote);
function pickMethod(m) {
  signupMethod = m;
  methodPhone.className = "btn" + (m === "phone" ? "" : " light");
  methodMail.className = "btn" + (m === "email" ? "" : " light");
  setAuthMode(authMode);
}
methodPhone.onclick = () => pickMethod("phone");
methodMail.onclick = () => pickMethod("email");
loginId.required = true;
loginId.autocomplete = "username";

// Firebase reçoit un identifiant technique construit à partir du numéro
function syncId() {
  if (authMode === "signup" && signupMethod === "email") { loginId.setCustomValidity(""); return; }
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
  const mail = signup && signupMethod === "email";
  $("auth-email").hidden = !mail;
  $("auth-email").required = mail;
  $("auth-email").placeholder = "Adresse e-mail (un lien de confirmation vous sera envoyé)";
  loginId.hidden = mail;
  loginId.required = !mail;
  methodBox.hidden = !signup;
  methodNote.hidden = !signup;
  methodNote.textContent = mail
    ? "(à valider avec un lien envoyé par e-mail)"
    : "(à valider avec un code de vérification sur WhatsApp)";
  contactEmail.hidden = !signup || mail;
  phoneHelp.hidden = !signup || mail;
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
  if (loginId.value.includes("@") || (authMode === "signup" && signupMethod === "email")) return;
  if (text.startsWith("Cet e-mail a déjà")) box.textContent = "Ce numéro a déjà un compte. Utilisez « Connexion ».";
  if (text.startsWith("E-mail ou mot de passe")) box.textContent = "Numéro ou mot de passe incorrect.";
}).observe($("auth-error"), { childList: true });

setAuthMode(authMode);
