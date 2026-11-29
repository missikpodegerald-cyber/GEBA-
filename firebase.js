// =====================================================
// GEBA - Vraies inscriptions et connexions (Firebase)
// =====================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  updateProfile, onAuthStateChanged, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAEfyZ3634Vj9cquny0m3bNaTjXgk_ltsI",
  authDomain: "geba-3584a.firebaseapp.com",
  projectId: "geba-3584a",
  storageBucket: "geba-3584a.firebasestorage.app",
  messagingSenderId: "912209725639",
  appId: "1:912209725639:web:471a641cd0569b74eb56e2"
};

const auth = getAuth(initializeApp(firebaseConfig));
auth.languageCode = "fr";
let signingUp = false;

const ERRORS = {
  "auth/email-already-in-use": "Cet e-mail a déjà un compte. Utilisez « Connexion ».",
  "auth/invalid-email": "Adresse e-mail non valide.",
  "auth/weak-password": "Mot de passe trop faible (6 caractères minimum).",
  "auth/password-does-not-meet-requirements": "Mot de passe trop faible.",
  "auth/invalid-credential": "E-mail ou mot de passe incorrect.",
  "auth/too-many-requests": "Trop d'essais. Réessayez plus tard.",
  "auth/network-request-failed": "Pas de connexion Internet.",
  "auth/operation-not-allowed": "La connexion par e-mail n'est pas activée dans Firebase.",
  "auth/configuration-not-found": "Authentication n'est pas activé dans Firebase."
};

function showError(error) {
  $("auth-error").textContent = ERRORS[error.code] || "Erreur : " + error.code;
}

// Chaque compte garde ses propres données de démonstration sur ce téléphone
function useAccount(user) {
  if (data.uid !== user.uid) {
    const sameDemo = !data.uid && data.user && data.user.email === user.email;
    if (!sameDemo) {
      if (data.uid) localStorage.setItem("geba_user_" + data.uid, JSON.stringify(data));
      const saved = localStorage.getItem("geba_user_" + user.uid);
      data = saved ? JSON.parse(saved) : defaultData();
    }
    data.uid = user.uid;
  }
  const name = user.displayName || user.email.split("@")[0];
  if (!data.user) data.user = { name, email: user.email, country: "", bio: "", photo: "" };
  data.user.email = user.email;
  data.loggedIn = true;
  save();
  start();
}

// Firebase décide qui est connecté
data.loggedIn = false;
start();

onAuthStateChanged(auth, (user) => {
  if (signingUp) return;
  if (user) return useAccount(user);
  data.loggedIn = false;
  save();
  start();
});

// Inscription et connexion (remplace la version de démonstration)
$("auth-form").onsubmit = async (event) => {
  event.preventDefault();
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const name = $("auth-name").value.trim();
  $("auth-error").textContent = "";
  $("auth-submit").disabled = true;

  try {
    if (authMode === "signup") {
      if (!name) {
        $("auth-error").textContent = "Entrez votre nom.";
        return;
      }
      signingUp = true;
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(user, { displayName: name }).catch(() => {});
      useAccount(user);
      notify("Bienvenue sur GEBA, " + name + " !");
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
    $("auth-form").reset();
  } catch (error) {
    showError(error);
  } finally {
    signingUp = false;
    $("auth-submit").disabled = false;
  }
};

$("logout").onclick = () => signOut(auth);

// Mot de passe oublié
const forgot = el("button", "btn light", "Mot de passe oublié ?");
forgot.type = "button";
forgot.style.marginTop = "10px";
forgot.onclick = async () => {
  const email = $("auth-email").value.trim();
  if (!email) {
    $("auth-error").textContent = "Écrivez d'abord votre e-mail.";
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    toast("Si un compte existe, un e-mail a été envoyé.");
  } catch (error) {
    showError(error);
  }
};
$("auth-form").append(forgot);

document.querySelector(".demo").textContent =
  "Les comptes sont réels. Les publications, amis et messages sont encore en démonstration.";
