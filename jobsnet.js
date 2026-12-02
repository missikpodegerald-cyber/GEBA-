// =====================================================
// GEBA - Vrais emplois (Firestore) : offres visibles par tous les membres,
// candidatures visibles seulement par le candidat et le recruteur.
// À charger APRÈS posts.js (module).
// pros/{uid} : compte professionnel (privé)
// jobs/{id} : offres
// applications/{offre_candidat} : candidatures
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const TYPES = ["CDI", "CDD", "Stage", "Freelance", "Temps partiel"];
const CACHE_MS = 60000;

let fs = null;
let db = null;
let me = null;
let myName = "";
let session = 0;
let pro = undefined;          // undefined = pas encore lu, null = pas de compte pro
let editing = false;
let jobs = [];                // offres visibles (candidat)
let jobsAt = 0;
let mine = [];                // mes offres (recruteur)
let apps = [];                // candidatures (envoyées ou reçues)

const day = (t) => new Date(t).toLocaleDateString("fr-FR");
const msOf = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.now());

async function ready() {
  if (!fs) ({ fs, db } = await getDb());
}

async function myDisplayName() {
  if (myName) return myName;
  await ready();
  try {
    const snap = await fs.getDoc(fs.doc(db, "users", me));
    if (snap.exists()) myName = String(snap.data().name || "");
  } catch (error) {
    console.warn(error);
  }
  return myName || "Membre";
}

function toJob(d) {
  const x = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id, authorId: x.authorId, title: String(x.title || ""), company: String(x.company || ""),
    place: String(x.place || ""), type: String(x.type || ""), text: String(x.text || ""), createdAt: msOf(x.createdAt)
  };
}

function toApp(d) {
  const x = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id, jobId: x.jobId, jobOwner: x.jobOwner, candidateId: x.candidateId, name: String(x.name || "Membre"),
    headline: String(x.headline || ""), skills: String(x.skills || ""), message: String(x.message || ""), status: String(x.status || "Envoyée")
  };
}

// ---------- Lectures ----------
async function loadPro() {
  await ready();
  try {
    const snap = await fs.getDoc(fs.doc(db, "pros", me));
    pro = snap.exists() ? snap.data() : null;
  } catch (error) {
    pro = null;
    toast("Compte professionnel indisponible : " + (error.code || error.message));
  }
}

async function loadJobs(force) {
  if (!force && Date.now() - jobsAt < CACHE_MS && jobs.length) return;
  await ready();
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "jobs"), fs.orderBy("createdAt", "desc"), fs.limit(50)));
    jobs = snap.docs.map(toJob);
    jobsAt = Date.now();
  } catch (error) {
    toast("Offres indisponibles : " + (error.code || error.message));
  }
}

async function loadMyOffers() {
  await ready();
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "jobs"), fs.where("authorId", "==", me)));
    mine = snap.docs.map(toJob).sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) {
    mine = [];
    toast("Mes offres indisponibles : " + (error.code || error.message));
  }
}

async function loadApps(side) {
  await ready();
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "applications"), fs.where(side, "==", me)));
    apps = snap.docs.map(toApp);
  } catch (error) {
    apps = [];
    toast("Candidatures indisponibles : " + (error.code || error.message));
  }
}

// ---------- Outils d'écran ----------
const view = () => $("view-jobs");

function field(form, label, tag, max, value) {
  const input = el(tag || "input");
  input.maxLength = max || 80;
  input.required = true;
  input.value = value || "";
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  if (tag === "textarea") input.rows = 3;
  form.append(input);
  return input;
}

function btn(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

function jobCard(job) {
  const card = el("article", "card");
  card.append(
    el("strong", "", job.title),
    el("div", "muted", job.company + " · " + job.place + " · " + day(job.createdAt)),
    el("span", "job-tag", job.type)
  );
  const text = el("p", "post-text", job.text);
  text.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere";
  card.append(text);
  return card;
}

// ---------- Écran principal ----------
renderJobs = async function () {
  const token = session;
  view().replaceChildren(el("h2", "", "Emplois"));
  if (!me) return view().append(el("p", "muted", "Connexion en cours…"));
  if (pro === undefined) {
    view().append(el("p", "muted", "Chargement…"));
    await loadPro();
    if (token !== session) return;
    view().replaceChildren(el("h2", "", "Emplois"));
  }
  if (!pro || editing) return proForm();

  const recruiter = pro.role === "recruteur";
  const head = el("div", "card");
  head.append(
    el("strong", "", recruiter ? "Compte recruteur" : "Compte candidat"),
    el("div", "muted", pro.headline),
    btn("Modifier mon compte professionnel", "btn light", () => {
      editing = true;
      renderJobs();
    })
  );
  view().append(head, el("p", "muted", "Chargement des offres…"));
  const note = view().lastChild;
  if (recruiter) await Promise.all([loadMyOffers(), loadApps("jobOwner")]);
  else await Promise.all([loadJobs(false), loadApps("candidateId")]);
  if (token !== session || !$("view-jobs") || $("view-jobs").hidden) return;
  note.remove();
  if (recruiter) recruiterView();
  else candidateView();
};

function proForm() {
  const old = pro || {};
  const form = el("form", "card");
  form.append(el("p", "", "Créez votre compte professionnel. Il n'est visible que par vous."));
  const role = el("select");
  role.setAttribute("aria-label", "Type de compte");
  role.append(new Option("Je cherche un emploi (candidat)", "candidat"), new Option("Je recrute (recruteur)", "recruteur"));
  role.value = old.role || "candidat";
  form.append(role);
  const headline = field(form, "Votre métier ou votre entreprise", "input", 80, old.headline);
  const skills = field(form, "Vos compétences ou votre activité", "textarea", 300, old.skills);
  const save = el("button", "btn", "Enregistrer");
  form.append(save);
  form.onsubmit = async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      await ready();
      const next = { role: role.value, headline: headline.value.trim(), skills: skills.value.trim() };
      await fs.setDoc(fs.doc(db, "pros", me), next);
      pro = next;
      editing = false;
      toast("Compte professionnel enregistré.");
      renderJobs();
    } catch (error) {
      save.disabled = false;
      toast(error.code === "permission-denied" ? "Refusé : les règles de sécurité doivent être à jour." : "Enregistrement impossible : " + (error.code || error.message));
    }
  };
  view().append(form);
}

// ---------- Candidat ----------
function candidateView() {
  const refresh = btn("↻ Actualiser les offres", "btn light", async () => {
    await loadJobs(true);
    renderJobs();
  });
  const search = el("input");
  search.type = "search";
  search.placeholder = "Métier, entreprise ou lieu…";
  const list = el("div");

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const cards = jobs
      .filter((j) => (j.title + " " + j.company + " " + j.place).toLowerCase().includes(q))
      .map((job) => {
        const card = jobCard(job);
        const sent = apps.find((a) => a.jobId === job.id);
        if (sent) {
          card.append(el("div", "muted", "Ma candidature : " + sent.status));
        } else {
          const apply = btn("Postuler", "btn", () => {
            const form = el("form");
            const message = field(form, "Pourquoi ce poste vous intéresse ?", "textarea", 600);
            const submit = el("button", "btn", "Envoyer ma candidature");
            form.append(submit);
            form.onsubmit = async (event) => {
              event.preventDefault();
              const text = message.value.trim();
              if (!text) return toast("Écrivez un message.");
              submit.disabled = true;
              try {
                await ready();
                const name = await myDisplayName();
                await fs.setDoc(fs.doc(db, "applications", job.id + "_" + me), {
                  jobId: job.id, jobOwner: job.authorId, candidateId: me, name,
                  headline: pro.headline, skills: pro.skills, message: text,
                  status: "Envoyée", createdAt: fs.serverTimestamp()
                });
                apps.push({ id: job.id + "_" + me, jobId: job.id, status: "Envoyée" });
                toast("Candidature envoyée : " + job.title);
                draw();
              } catch (error) {
                submit.disabled = false;
                toast(error.code === "permission-denied" ? "Candidature refusée (déjà envoyée, ou règles à publier)." : "Envoi impossible : " + (error.code || error.message));
              }
            };
            apply.replaceWith(form);
          });
          card.append(apply);
        }
        return card;
      });
    list.replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucune offre pour l'instant.")]));
  };
  search.oninput = draw;
  view().append(refresh, search, list);
  draw();
}

// ---------- Recruteur ----------
function recruiterView() {
  const form = el("form", "card");
  form.append(el("h3", "", "Publier une offre"));
  const title = field(form, "Titre du poste");
  const company = field(form, "Entreprise");
  const place = field(form, "Lieu (ou À distance)");
  const type = el("select");
  type.setAttribute("aria-label", "Type de contrat");
  TYPES.forEach((t) => type.append(new Option(t)));
  form.append(type);
  const text = field(form, "Description du poste", "textarea", 1000);
  const publish = el("button", "btn", "Publier l'offre");
  form.append(publish);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const job = { title: title.value.trim(), company: company.value.trim(), place: place.value.trim(), type: type.value, text: text.value.trim() };
    if (!job.title || !job.company || !job.place || !job.text) return toast("Remplissez toutes les cases.");
    publish.disabled = true;
    try {
      await ready();
      await fs.setDoc(fs.doc(fs.collection(db, "jobs")), { authorId: me, ...job, createdAt: fs.serverTimestamp() });
      jobsAt = 0;
      toast("Offre publiée. Tous les membres peuvent la voir.");
      renderJobs();
    } catch (error) {
      publish.disabled = false;
      toast(error.code === "permission-denied" ? "Publication refusée : les règles de sécurité doivent être à jour." : "Publication impossible : " + (error.code || error.message));
    }
  };
  view().append(form, el("h3", "", "Mes offres"));
  if (!mine.length) view().append(el("p", "muted", "Aucune offre publiée."));

  mine.forEach((job) => {
    const card = jobCard(job);
    const received = apps.filter((a) => a.jobId === job.id);
    card.append(el("strong", "", "Candidatures reçues : " + received.length));
    received.forEach((a) => {
      const box = el("div", "comment");
      box.append(
        el("strong", "", a.name + " · " + a.headline),
        el("div", "", "Compétences : " + a.skills),
        el("p", "post-text", a.message),
        el("div", "muted", "Statut : " + a.status),
        el("div", "muted", "Pour échanger avec ce candidat, envoyez-lui une demande d'ami depuis Recherche.")
      );
      const decide = (status) => async () => {
        try {
          await fs.updateDoc(fs.doc(db, "applications", a.id), { status });
          a.status = status;
          toast("Candidature " + status.toLowerCase() + ".");
          renderJobs();
        } catch (error) {
          toast("Action impossible : " + (error.code || error.message));
        }
      };
      const actions = el("div", "actions");
      actions.append(btn("Accepter", "btn", decide("Acceptée")), btn("Refuser", "btn light", decide("Refusée")));
      box.append(actions);
      card.append(box);
    });
    card.append(btn("Supprimer l'offre", "btn light", async () => {
      if (!confirm("Supprimer cette offre et ses candidatures ?")) return;
      try {
        const batch = fs.writeBatch(db);
        received.forEach((a) => batch.delete(fs.doc(db, "applications", a.id)));
        batch.delete(fs.doc(db, "jobs", job.id));
        await batch.commit();
        jobsAt = 0;
        toast("Offre supprimée.");
        renderJobs();
      } catch (error) {
        toast("Suppression impossible : " + (error.code || error.message));
      }
    }));
    view().append(card);
  });
}

// ---------- Connexion / déconnexion ----------
onAuthStateChanged(auth, (user) => {
  session++;
  pro = undefined;
  editing = false;
  jobs = [];
  jobsAt = 0;
  mine = [];
  apps = [];
  myName = "";
  me = user ? user.uid : null;
  if (!$("view-jobs").hidden) renderJobs();
});
