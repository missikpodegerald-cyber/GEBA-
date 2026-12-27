// GEBA - Vérification par SMS : PRÊT MAIS NON ACTIVÉ
// - Demande le forfait Firebase Blaze (carte bancaire) : ne PAS charger ce fichier avant.
// - Testé seulement avec un Firebase simulé, jamais avec de vrais SMS.
// À charger en dernier, après members.js. Voir les étapes d'activation dans la conversation.

import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, RecaptchaVerifier, linkWithPhoneNumber } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const auth = getAuth(getApp());
const DOMAIN = "@tel.geba-app.pages.dev";

// Les comptes créés avec un numéro doivent le vérifier ; les anciens comptes e-mail sont laissés tranquilles
const phoneOf = (user) => (user && user.email && user.email.endsWith(DOMAIN) ? "+" + user.email.split("@")[0] : "");
const needsSms = (user) => Boolean(phoneOf(user)) && !user.phoneNumber;

const box = el("main", "auth");
box.id = "sms-box";
box.hidden = true;
const card = el("div", "auth-card");
const number = el("p", "muted");
const code = el("input");
code.id = "sms-code";
code.inputMode = "numeric";
code.maxLength = 6;
code.placeholder = "Code à 6 chiffres";
code.hidden = true;
const error = el("p", "error");
const send = el("button", "btn", "Envoyer le code");
const check = el("button", "btn", "Vérifier");
check.hidden = true;
check.style.marginTop = "10px";
const captcha = el("div");
captcha.id = "sms-captcha";
card.append(el("h2", "", "Vérifiez votre numéro"), number, code, error, send, check, captcha);
box.append(card);
document.body.append(box);

let verifier = null;
let confirmation = null;

function resetCaptcha() {
  if (verifier) { try { verifier.clear(); } catch (e) {} }
  verifier = null;
}

send.onclick = async () => {
  error.textContent = "";
  send.disabled = true;
  try {
    verifier = verifier || new RecaptchaVerifier(auth, "sms-captcha", { size: "invisible" });
    confirmation = await linkWithPhoneNumber(auth.currentUser, phoneOf(auth.currentUser), verifier);
    code.hidden = false;
    check.hidden = false;
    send.textContent = "Renvoyer le code";
    toast("Code envoyé par SMS.");
  } catch (e) {
    resetCaptcha();
    error.textContent = e.code === "auth/billing-not-enabled"
      ? "Les SMS ne sont pas activés (forfait Blaze requis)."
      : "Envoi impossible : " + (e.code || e.message);
  }
  send.disabled = false;
};

check.onclick = async () => {
  error.textContent = "";
  try {
    await confirmation.confirm(code.value.trim());
    code.value = "";
    start();
  } catch (e) {
    error.textContent = e.code === "auth/invalid-verification-code" ? "Code incorrect." : "Vérification impossible : " + (e.code || e.message);
  }
};

const startBefore = start;
start = function () {
  const user = auth.currentUser;
  if (needsSms(user)) {
    $("auth").hidden = true;
    $("app").hidden = true;
    number.textContent = "Un code sera envoyé au " + phoneOf(user);
    box.hidden = false;
    return;
  }
  box.hidden = true;
  startBefore();
};
