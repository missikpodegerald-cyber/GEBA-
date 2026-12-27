// =====================================================
// GEBA - Accès commun à Firestore (SDK complet)
// Utilisé par posts.js et jobsnet.js. Une seule instance pour tout le site.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

let loading = null;

export function getDb() {
  if (!loading) {
    loading = import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js")
      .then((fs) => {
        let db;
        try {
          db = fs.initializeFirestore(getApp(), { experimentalAutoDetectLongPolling: true });
        } catch (error) {
          db = fs.getFirestore(getApp()); // déjà démarré par la messagerie
        }
        return { fs, db };
      })
      .catch((error) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}
