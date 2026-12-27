// =====================================================
// GEBA - Signaler une publication, bloquer un membre, espace de l'administrateur
// Chargé par posts.js. Signalements : reports/{id}. Blocages : blocks/{moi}/items/{membre}.
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const ADMIN = "NFEK4QcXL6bYoqbMEbwUvPBDyof2";
const REASONS = [
  ["spam", "Spam ou publicité"],
  ["insulte", "Insulte ou harcèlement"],
  ["choquant", "Contenu choquant"],
  ["autre", "Autre"]
];
const REASON_LABEL = Object.fromEntries(REASONS);

let fs = null;
let db = null;
let me = null;
let session = 0;
let blocked = new Map(); // membre -> nom

const ready = async () => { if (!fs) ({ fs, db } = await getDb()); };
const redraw = () => {
  try { if (!$("view-home").hidden && typeof renderFeed === "function") renderFeed(); } catch (error) { /* ignoré */ }
};

async function loadBlocks() {
  const mine = session;
  try {
    await ready();
    const snap = await fs.getDocs(fs.query(fs.collection(db, "blocks", me, "items"), fs.limit(200)));
    if (mine !== session) return;
    blocked = new Map(snap.docs.map((d) => [d.id, String(d.data().name || "Membre")]));
  } catch (error) {
    console.warn("Blocages indisponibles :", error.code || error.message);
  }
  redraw();
}

// ---------- Signaler ----------
function reportDialog(p) {
  const overlay = el("div");
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:80;display:flex;align-items:flex-end;justify-content:center";
  const sheet = el("div", "card");
  sheet.style.cssText = "width:100%;max-width:520px;border-radius:16px 16px 0 0;margin:0";
  const close = () => overlay.remove();
  overlay.onclick = (event) => { if (event.target === overlay) close(); };
  const col = el("div");
  col.style.cssText = "display:flex;flex-direction:column;gap:8px";
  REASONS.forEach(([code, label]) => {
    const b = el("button", "btn light", label);
    b.type = "button";
    b.onclick = async () => {
      col.querySelectorAll("button").forEach((x) => { x.disabled = true; });
      try {
        await ready();
        const doc = {
          reporter: me, postUid: p.uid, postId: p.id, reason: code,
          name: String(p.name || "").slice(0, 50), parts: p.video ? Math.min(5, Number(p.video.parts) || 0) : 0,
          createdAt: fs.serverTimestamp()
        };
        const excerpt = String(p.text || "").slice(0, 150);
        if (excerpt) doc.excerpt = excerpt;
        await fs.setDoc(fs.doc(db, "reports", me + "_" + p.uid + "_" + p.id), doc);
        toast("Merci. Le signalement a été envoyé à l'administrateur.");
      } catch (error) {
        toast(error.code === "permission-denied"
          ? "Déjà signalé, ou règles de sécurité à mettre à jour."
          : "Signalement impossible : " + (error.code || error.message));
      }
      close();
    };
    col.append(b);
  });
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = close;
  col.append(cancel);
  sheet.append(el("h3", "", "Pourquoi signaler cette publication ?"), col);
  overlay.append(sheet);
  document.body.append(overlay);
}

// ---------- Bloquer ----------
async function blockMember(p) {
  if (!confirm("Bloquer " + p.name + " ? Vous ne verrez plus ses publications. Vous pourrez le débloquer dans Paramètres.")) return;
  try {
    await ready();
    await fs.setDoc(fs.doc(db, "blocks", me, "items", p.uid), { name: String(p.name || "Membre").slice(0, 50), createdAt: fs.serverTimestamp() });
    blocked.set(p.uid, String(p.name || "Membre"));
    toast(p.name + " est bloqué.");
    redraw();
  } catch (error) {
    toast("Blocage impossible : " + (error.code || error.message));
  }
}

// Boutons ajoutés sous chaque publication d'un autre membre (appelé par posts.js)
window.gebaMod = {
  isBlocked: (uid) => blocked.has(uid),
  buttons(p) {
    const report = el("button", "btn light", "⚑ Signaler");
    report.type = "button";
    report.onclick = () => reportDialog(p);
    const block = el("button", "btn light", "🚫 Bloquer");
    block.type = "button";
    block.onclick = () => blockMember(p);
    return [report, block];
  }
};

// ---------- Paramètres : membres bloqués + signalements (administrateur) ----------
let settingsView = null; // créé par settings.js, qui se charge un peu après

function blockedCard() {
  const c = el("div", "card");
  c.append(el("h3", "", "Membres bloqués"));
  const draw = () => {
    const rows = [...blocked.entries()].map(([uid, name]) => {
      const row = el("div", "row");
      row.append(el("strong", "grow", name));
      const un = el("button", "btn light", "Débloquer");
      un.type = "button";
      un.onclick = async () => {
        un.disabled = true;
        try {
          await ready();
          await fs.deleteDoc(fs.doc(db, "blocks", me, "items", uid));
          blocked.delete(uid);
          toast(name + " est débloqué.");
          draw();
        } catch (error) {
          un.disabled = false;
          toast("Impossible : " + (error.code || error.message));
        }
      };
      row.append(un);
      return row;
    });
    c.replaceChildren(el("h3", "", "Membres bloqués"),
      ...(rows.length ? rows : [el("p", "muted", "Vous n'avez bloqué personne.")]));
  };
  draw();
  return c;
}

function reportsCard() {
  const c = el("div", "card");
  c.append(el("h3", "", "Signalements (administrateur)"), el("p", "muted", "Chargement…"));
  (async () => {
    try {
      await ready();
      const snap = await fs.getDocs(fs.query(fs.collection(db, "reports"), fs.orderBy("createdAt", "desc"), fs.limit(30)));
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
      const draw = () => {
        const rows = items.map((r) => {
          const box = el("div");
          box.style.cssText = "border-top:1px solid var(--border);padding:8px 0";
          box.append(
            el("strong", "", (r.name || "Membre") + " : " + (REASON_LABEL[r.reason] || r.reason)),
            el("p", "muted", r.excerpt ? "« " + r.excerpt + " »" : "(publication sans texte)")
          );
          const bar = el("div", "row");
          const del = el("button", "btn danger", "Supprimer la publication");
          del.type = "button";
          del.onclick = async () => {
            if (!confirm("Supprimer cette publication ?")) return;
            del.disabled = true;
            try {
              const batch = fs.writeBatch(db);
              for (let i = 0; i < (r.parts || 0); i++) batch.delete(fs.doc(db, "wall", r.postUid, "posts", r.postId, "parts", String(i)));
              batch.delete(fs.doc(db, "wall", r.postUid, "posts", r.postId));
              batch.delete(fs.doc(db, "reports", r.id));
              await batch.commit();
              items.splice(items.indexOf(r), 1);
              toast("Publication supprimée.");
              draw();
            } catch (error) {
              del.disabled = false;
              toast("Suppression impossible : " + (error.code || error.message));
            }
          };
          const ignore = el("button", "btn light", "Ignorer");
          ignore.type = "button";
          ignore.onclick = async () => {
            ignore.disabled = true;
            try {
              await fs.deleteDoc(fs.doc(db, "reports", r.id));
              items.splice(items.indexOf(r), 1);
              draw();
            } catch (error) {
              ignore.disabled = false;
              toast("Impossible : " + (error.code || error.message));
            }
          };
          bar.append(del, ignore);
          box.append(bar);
          return box;
        });
        c.replaceChildren(el("h3", "", "Signalements (administrateur)"),
          ...(rows.length ? rows : [el("p", "muted", "Aucun signalement.")]));
      };
      draw();
    } catch (error) {
      c.replaceChildren(el("h3", "", "Signalements (administrateur)"), el("p", "muted", "Indisponible : " + (error.code || error.message)));
    }
  })();
  return c;
}

function injectCards() {
  if (!settingsView || !me || settingsView.hidden || settingsView.querySelector("#mod-cards")) return;
  const wrap = el("div");
  wrap.id = "mod-cards";
  wrap.append(blockedCard());
  if (me === ADMIN) wrap.append(reportsCard());
  settingsView.append(wrap);
}
let tries = 0;
(function hook() {
  settingsView = document.getElementById("view-settings");
  if (settingsView) {
    new MutationObserver(injectCards).observe(settingsView, { childList: true });
    return;
  }
  if (++tries < 60) setTimeout(hook, 500);
})();

onAuthStateChanged(auth, (user) => {
  session++;
  blocked = new Map();
  me = user ? user.uid : null;
  if (me) loadBlocks();
});
