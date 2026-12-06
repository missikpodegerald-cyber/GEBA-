// =====================================================
// GEBA - Vrais emplois (Firestore) : offres visibles par tous les membres,
// candidatures visibles seulement par le candidat et le recruteur.
// À charger APRÈS posts.js (module).
// pros/{uid} : compte professionnel (privé)
// seekers/{uid} : profil de chercheur d'emploi publié (visible par tous les membres)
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
let seeker = null;            // mon profil de chercheur d'emploi publié (candidat)
let seekers = [];             // profils publiés (recruteur)
let pickRole;                 // undefined = rôle du compte, "" = écran de choix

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

async function loadSeeker() {
  await ready();
  try {
    const snap = await fs.getDoc(fs.doc(db, "seekers", me));
    seeker = snap.exists() ? snap.data() : null;
  } catch (error) {
    seeker = null;
    toast("Mon profil publié est indisponible : " + (error.code || error.message));
  }
}

async function loadSeekers() {
  await ready();
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "seekers"), fs.orderBy("createdAt", "desc"), fs.limit(50)));
    seekers = snap.docs.map((d) => {
      const x = d.data({ serverTimestamps: "estimate" });
      return {
        id: d.id, name: String(x.name || "Membre"), headline: String(x.headline || ""), skills: String(x.skills || ""),
        place: String(x.place || ""), text: String(x.text || ""), createdAt: msOf(x.createdAt)
      };
    });
  } catch (error) {
    seekers = [];
    toast("Candidats indisponibles : " + (error.code || error.message));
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
      pickRole = undefined;
      renderJobs();
    })
  );
  view().append(head, el("p", "muted", "Chargement des offres…"));
  const note = view().lastChild;
  if (recruiter) await Promise.all([loadMyOffers(), loadApps("jobOwner"), loadSeekers()]);
  else await Promise.all([loadJobs(false), loadApps("candidateId"), loadSeeker()]);
  if (token !== session || !$("view-jobs") || $("view-jobs").hidden) return;
  note.remove();
  if (recruiter) recruiterView();
  else candidateView();
};

function proForm() {
  const old = pro || {};
  const role = pickRole !== undefined ? pickRole : (pro ? pro.role : "");
  view().replaceChildren(el("h2", "", "Emplois"));

  if (!role) {
    const box = el("div", "card");
    box.append(el("h3", "", "Que voulez-vous faire ?"));
    const seek = btn("🔎 Je cherche un emploi", "btn", () => { pickRole = "candidat"; proForm(); });
    const hire = btn("🏢 Je recrute", "btn", () => { pickRole = "recruteur"; proForm(); });
    seek.style.cssText = hire.style.cssText = "width:100%;margin-top:8px";
    box.append(
      seek,
      el("p", "muted", "Vous voyez les offres, vous postulez, et vous pouvez publier votre profil pour être trouvé par les recruteurs."),
      hire,
      el("p", "muted", "Vous publiez des offres d'emploi, vous recevez des candidatures et vous trouvez des candidats.")
    );
    if (pro) box.append(btn("Annuler", "btn light", () => { editing = false; pickRole = undefined; renderJobs(); }));
    return view().append(box);
  }

  const form = el("form", "card");
  form.append(el("h3", "", role === "recruteur" ? "Compte recruteur" : "Compte candidat"));
  form.append(el("p", "muted", "Ces informations sont privées. Vous choisirez ensuite ce que vous publiez."));
  const keep = old.role === role;
  const headline = field(form, role === "recruteur" ? "Votre entreprise ou votre activité" : "Votre métier (ex. comptable, électricien)", "input", 80, keep ? old.headline : "");
  const skills = field(form, role === "recruteur" ? "Ce que fait votre entreprise" : "Vos compétences", "textarea", 300, keep ? old.skills : "");
  const save = el("button", "btn", "Enregistrer");
  form.append(save, btn("Changer de type de compte", "btn light", () => { pickRole = ""; proForm(); }));
  if (pro) form.append(btn("Annuler", "btn light", () => { editing = false; pickRole = undefined; renderJobs(); }));
  form.onsubmit = async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      await ready();
      const next = { role, headline: headline.value.trim(), skills: skills.value.trim() };
      await fs.setDoc(fs.doc(db, "pros", me), next);
      pro = next;
      editing = false;
      pickRole = undefined;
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
  view().append(seekerCard(), refresh, search, list);
  draw();
}

// Mon profil de chercheur d'emploi : publié seulement si je le décide
function seekerCard() {
  const box = el("div", "card");
  box.append(el("h3", "", "Mon profil de chercheur d'emploi"));
  const publishForm = () => {
    const form = el("form");
    const place = field(form, "Votre ville (ex. Cotonou)", "input", 60, seeker ? seeker.place : "");
    const text = field(form, "Un message pour les recruteurs", "textarea", 300, seeker ? seeker.text : "");
    const go = el("button", "btn", seeker ? "Mettre à jour mon profil" : "Publier mon profil");
    form.append(go);
    form.onsubmit = async (event) => {
      event.preventDefault();
      go.disabled = true;
      try {
        await ready();
        const name = await myDisplayName();
        const doc = {
          authorId: me, name, headline: pro.headline, skills: pro.skills,
          place: place.value.trim(), text: text.value.trim(), createdAt: fs.serverTimestamp()
        };
        await fs.setDoc(fs.doc(db, "seekers", me), doc);
        seeker = { ...doc, createdAt: Date.now() };
        toast("Profil publié. Les recruteurs peuvent vous trouver.");
        renderJobs();
      } catch (error) {
        go.disabled = false;
        toast(error.code === "permission-denied" ? "Publication refusée : les règles de sécurité doivent être à jour." : "Publication impossible : " + (error.code || error.message));
      }
    };
    return form;
  };
  if (seeker) {
    box.append(
      el("p", "", "✅ Votre profil est publié. Tous les membres connectés peuvent le voir."),
      el("div", "muted", seeker.headline + " · " + seeker.place),
      el("p", "muted", seeker.text)
    );
    const edit = btn("Mettre à jour", "btn light", () => { edit.replaceWith(publishForm()); });
    const remove = btn("Retirer mon profil", "btn light", async () => {
      try {
        await ready();
        await fs.deleteDoc(fs.doc(db, "seekers", me));
        seeker = null;
        toast("Profil retiré.");
        renderJobs();
      } catch (error) {
        toast("Action impossible : " + (error.code || error.message));
      }
    });
    box.append(edit, remove);
  } else {
    box.append(
      el("p", "muted", "Facultatif. Publiez votre profil pour que les recruteurs vous trouvent. Seront visibles par tous les membres : votre nom, votre métier, vos compétences, votre ville et votre message. Votre numéro n'est jamais publié."),
      publishForm()
    );
  }
  return box;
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

  // Candidats qui ont publié leur profil
  view().append(el("h3", "", "Candidats qui cherchent un emploi"));
  const find = el("input");
  find.type = "search";
  find.placeholder = "Métier, compétence ou ville…";
  const people = el("div");
  const drawPeople = () => {
    const q = find.value.trim().toLowerCase();
    const cards = seekers
      .filter((x) => (x.name + " " + x.headline + " " + x.skills + " " + x.place).toLowerCase().includes(q))
      .map((x) => {
        const c = el("article", "card");
        c.append(el("strong", "", x.name), el("div", "muted", x.headline + " · " + x.place + " · " + day(x.createdAt)));
        c.append(el("div", "", "Compétences : " + x.skills));
        const note = el("p", "post-text", x.text);
        note.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere";
        c.append(note, btn("Contacter", "btn light", async () => {
          let friend = false;
          try {
            const lists = await Promise.all(["from", "to"].map((side) =>
              fs.getDocs(fs.query(fs.collection(db, "requests"), fs.where(side, "==", me)))));
            friend = lists.flatMap((l) => l.docs).some((d) => {
              const r = d.data();
              return r.status === "accepted" && (r.from === x.id || r.to === x.id);
            });
          } catch (error) { /* on tente la recherche */ }
          if (friend) { // déjà amis : on écrit directement
            document.dispatchEvent(new CustomEvent("geba-chat", { detail: { uid: x.id, name: x.name } }));
            return;
          }
          document.querySelector('.nav button[data-view="search"]').click();
          $("search-input").value = x.name;
          $("search-input").dispatchEvent(new Event("input"));
          toast("Envoyez une demande d'ami avec un message d'invitation.");
        }));
        return c;
      });
    people.replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucun candidat n'a encore publié son profil.")]));
  };
  find.oninput = drawPeople;
  view().append(find, people);
  drawPeople();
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
  seeker = null;
  seekers = [];
  pickRole = undefined;
  myName = "";
  me = user ? user.uid : null;
  if (!$("view-jobs").hidden) renderJobs();
});
