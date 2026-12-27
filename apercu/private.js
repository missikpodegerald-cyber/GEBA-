// GEBA - Données personnelles privées (date de naissance, genre, e-mail facultatif)
// Stockées dans users_private/{uid} : lisibles uniquement par leur propriétaire.
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore-lite.js";

const auth = getAuth(getApp());
const db = getFirestore(getApp());

async function syncPrivate(user) {
  if (!data.user || data.uid !== user.uid) return;
  const ref = doc(db, "users_private", user.uid);
  const local = data.user;

  // Données saisies à l'inscription sur ce téléphone : on les envoie
  if (local.birth) {
    await setDoc(ref, {
      birth: String(local.birth).slice(0, 10),
      gender: String(local.gender || ""),
      contactEmail: String(local.contactEmail || "").slice(0, 100)
    });
    return;
  }
  // Sinon (autre téléphone) : on récupère ce que le propriétaire a déjà enregistré
  const saved = await getDoc(ref);
  if (saved.exists()) {
    const d = saved.data();
    local.birth = d.birth || "";
    local.gender = d.gender || "";
    local.contactEmail = d.contactEmail || "";
    save();
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) return;
  // Laisse le temps aux autres scripts de remplir le profil local
  setTimeout(() => syncPrivate(user).catch((error) => console.warn("Données privées :", error.code || error.message)), 4000);
});
