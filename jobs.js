// =====================================================
// GEBA - Espace Emplois (démonstration)
// Ce fichier doit être chargé APRÈS app.js
// =====================================================

// ---------- Style ----------
const jobStyle = document.createElement("style");
jobStyle.textContent = `
  #view-jobs select { width: 100%; padding: 12px; margin-bottom: 10px; border-radius: 10px;
    border: 1px solid var(--border); background: var(--card); color: var(--text); font-size: 16px; }
  .job-tag { display: inline-block; font-size: .8rem; padding: 2px 10px; margin: 6px 0;
    border-radius: 12px; border: 1px solid var(--accent); }
  @media (max-width: 380px) { .nav button { font-size: .62rem; } }
`;
document.head.append(jobStyle);

// ---------- Bouton et écran ----------
const jobButton = el("button");
jobButton.dataset.view = "jobs";
jobButton.append(el("span", "", "💼"), "Emplois");
document.querySelector('.nav button[data-view="profile"]').before(jobButton);

const jobView = el("section", "view");
jobView.id = "view-jobs";
jobView.hidden = true;
document.querySelector(".content").append(jobView);

jobButton.onclick = () => {
  show("jobs");
  renderJobs();
};

// ---------- Données ----------
function initJobs() {
  if (data.jobs) return;
  data.pro = null;
  data.applications = [];
  data.jobs = [
    { id: "j1", title: "Développeur web (démo)", company: "Entreprise fictive A", place: "Cotonou", type: "CDI", text: "Créer et améliorer des sites web.", mine: false },
    { id: "j2", title: "Community manager (démo)", company: "Entreprise fictive B", place: "À distance", type: "Stage", text: "Animer les réseaux sociaux.", mine: false }
  ];
  save();
}

// ---------- Outils ----------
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

function button(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

// ---------- Affichage ----------
function renderJobs() {
  initJobs();
  jobView.replaceChildren(el("h2", "", "Emplois"));
  if (!data.pro || data.pro.editing) return renderProForm();

  const recruiter = data.pro.role === "recruteur";
  const head = el("div", "card");
  head.append(
    el("strong", "", recruiter ? "Compte recruteur" : "Compte candidat"),
    el("div", "muted", data.pro.headline),
    button("Modifier mon compte professionnel", "btn light", () => {
      data.pro.editing = true;
      renderJobs();
    })
  );
  jobView.append(head);

  if (recruiter) renderRecruiter();
  else renderCandidate();
}

// Créer ou modifier le compte professionnel
function renderProForm() {
  const old = data.pro || {};
  const form = el("form", "card");
  form.append(el("p", "", "Créez votre compte professionnel."));

  const role = el("select");
  role.setAttribute("aria-label", "Type de compte");
  role.append(new Option("Je cherche un emploi (candidat)", "candidat"), new Option("Je recrute (recruteur)", "recruteur"));
  role.value = old.role || "candidat";
  form.append(role);

  const headline = field(form, "Votre métier ou votre entreprise", "input", 80, old.headline);
  const skills = field(form, "Vos compétences ou votre activité", "textarea", 300, old.skills);
  form.append(el("button", "btn", "Enregistrer"));

  form.onsubmit = (event) => {
    event.preventDefault();
    data.pro = { role: role.value, headline: headline.value.trim(), skills: skills.value.trim() };
    save();
    renderJobs();
  };
  jobView.append(form);
}

function jobCard(job) {
  const card = el("article", "card");
  card.append(
    el("strong", "", job.title),
    el("div", "muted", job.company + " · " + job.place),
    el("span", "job-tag", job.type),
    el("p", "post-text", job.text)
  );
  return card;
}

// ---------- Côté candidat ----------
function renderCandidate() {
  const search = el("input");
  search.type = "search";
  search.placeholder = "Métier, entreprise ou lieu…";
  const list = el("div");

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const cards = data.jobs
      .filter((j) => (j.title + " " + j.company + " " + j.place).toLowerCase().includes(q))
      .map((job) => {
        const card = jobCard(job);
        const sent = data.applications.find((a) => a.jobId === job.id);
        if (sent) {
          card.append(el("div", "muted", "Ma candidature : " + sent.status));
        } else {
          const apply = button("Postuler", "btn", () => {
            const form = el("form");
            const message = field(form, "Pourquoi ce poste vous intéresse ?", "textarea", 600);
            form.append(el("button", "btn", "Envoyer ma candidature"));
            form.onsubmit = (event) => {
              event.preventDefault();
              const text = message.value.trim();
              if (!text) return toast("Écrivez un message.");
              data.applications.push({
                id: "a" + Date.now(), jobId: job.id, name: data.user.name, email: data.user.email,
                headline: data.pro.headline, skills: data.pro.skills, message: text, status: "Envoyée"
              });
              notify("Candidature envoyée : " + job.title);
              renderJobs();
            };
            apply.replaceWith(form);
          });
          card.append(apply);
        }
        return card;
      });
    list.replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucune offre trouvée.")]));
  };

  search.oninput = draw;
  jobView.append(search, list);
  draw();
}

// ---------- Côté recruteur ----------
function renderRecruiter() {
  const form = el("form", "card");
  form.append(el("h3", "", "Publier une offre"));
  const title = field(form, "Titre du poste");
  const company = field(form, "Entreprise");
  const place = field(form, "Lieu (ou À distance)");
  const type = el("select");
  type.setAttribute("aria-label", "Type de contrat");
  ["CDI", "CDD", "Stage", "Freelance", "Temps partiel"].forEach((t) => type.append(new Option(t)));
  form.append(type);
  const text = field(form, "Description du poste", "textarea", 1000);
  form.append(el("button", "btn", "Publier l'offre"));

  form.onsubmit = (event) => {
    event.preventDefault();
    const job = {
      id: "j" + Date.now(), title: title.value.trim(), company: company.value.trim(),
      place: place.value.trim(), type: type.value, text: text.value.trim(), mine: true
    };
    if (!job.title || !job.company || !job.place || !job.text) return toast("Remplissez toutes les cases.");
    data.jobs.unshift(job);
    notify("Offre publiée : " + job.title);
    renderJobs();
  };
  jobView.append(form, el("h3", "", "Mes offres"));

  const mine = data.jobs.filter((j) => j.mine);
  if (!mine.length) jobView.append(el("p", "muted", "Aucune offre publiée."));

  mine.forEach((job) => {
    const card = jobCard(job);
    const received = data.applications.filter((a) => a.jobId === job.id);
    card.append(el("strong", "", "Candidatures reçues : " + received.length));

    received.forEach((a) => {
      const box = el("div", "comment");
      box.append(
        el("strong", "", a.name + " · " + a.headline),
        el("div", "muted", a.email),
        el("div", "", "Compétences : " + a.skills),
        el("p", "post-text", a.message),
        el("div", "muted", "Statut : " + a.status)
      );
      const decide = (status) => () => {
        a.status = status;
        notify("Candidature " + status.toLowerCase() + " : " + job.title);
        renderJobs();
      };
      const actions = el("div", "actions");
      actions.append(button("Accepter", "btn", decide("Acceptée")), button("Refuser", "btn light", decide("Refusée")));
      box.append(actions);
      card.append(box);
    });

    card.append(button("Supprimer l'offre", "btn light", () => {
      if (!confirm("Supprimer cette offre et ses candidatures ?")) return;
      data.jobs = data.jobs.filter((j) => j.id !== job.id);
      data.applications = data.applications.filter((a) => a.jobId !== job.id);
      save();
      renderJobs();
    }));
    jobView.append(card);
  });
}
