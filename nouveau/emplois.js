// =====================================================
// GEBA (nouvelle version) - Onglet Emplois
// ctx = { me(), profile(), safe(fn), say(text), esc(text), when(iso) }
// =====================================================
import * as J from "../supabase-jobs.js";

const $ = (id) => document.getElementById(id);
let ctx = null, pane = "offers", jobs = [];

export function initEmplois(c) {
  ctx = c;
  $("j-tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-jt]"); if (!b) return;
    showPane(b.dataset.jt);
  });
  ["j-offers", "j-seekers", "j-mine", "j-own"].forEach((id) => {
    $(id).addEventListener("click", onClick);
    $(id).addEventListener("submit", onSubmit);
  });
}

export function openEmplois() { showPane(pane); }

function showPane(name) {
  pane = name;
  document.querySelectorAll("#j-tabs [data-jt]").forEach((b) => b.classList.toggle("on", b.dataset.jt === name));
  ["offers", "seekers", "mine", "own"].forEach((n) => { $("j-" + n).hidden = n !== name; });
  ctx.safe(async () => {
    if (name === "offers") await renderOffers();
    if (name === "seekers") await renderSeekers();
    if (name === "mine") await renderMine();
    if (name === "own") await renderOwn();
  });
}

const empty = (t) => '<p class="muted center">' + t + "</p>";

// ---------- Offres (tout le monde) ----------
function jobCard(j, mode) {
  const e = ctx.esc, me = ctx.me().id;
  const mineJob = j.author_id === me;
  let acts = "";
  if (mode === "offers") {
    acts = mineJob ? '<span class="muted small">Votre offre</span>'
      : '<button type="button" class="chip ok" data-act="open-apply" data-id="' + e(j.id) + '">Postuler</button>';
  }
  if (mode === "own") acts = '<button type="button" class="chip" data-act="del-job" data-id="' + e(j.id) + '">Supprimer l\'offre</button>';
  return '<article class="card job" data-id="' + e(j.id) + '"><h3>' + e(j.title) + "</h3><b>" + e(j.company) + "</b>" +
    '<div class="tags"><span>📍 ' + e(j.place) + "</span><span>" + e(j.type || "Autre") + "</span><span>" + e(ctx.when(j.created_at)) + "</span></div>" +
    "<p>" + e(j.text) + '</p><div class="acts">' + acts + '</div><div class="slot"></div></article>';
}

function jobForm() {
  const opts = J.JOB_TYPES.map((t) => "<option>" + ctx.esc(t) + "</option>").join("");
  return '<form class="card stack" data-form="job"><h2>Publier une offre</h2>' +
    '<input name="title" type="text" maxlength="100" placeholder="Titre du poste" required>' +
    '<input name="company" type="text" maxlength="100" placeholder="Entreprise ou activité" required>' +
    '<input name="place" type="text" maxlength="100" placeholder="Lieu (ville)" required>' +
    '<select name="type" aria-label="Type de contrat">' + opts + "</select>" +
    '<textarea name="text" rows="4" maxlength="1000" placeholder="Description du poste" required></textarea>' +
    '<button class="btn" type="submit">Publier pour tous les membres</button></form>';
}

async function renderOffers() {
  jobs = await J.loadJobs();
  $("j-offers").innerHTML = '<details class="card"><summary>➕ Publier une offre</summary>' + jobForm() + "</details>" +
    (jobs.length ? jobs.map((j) => jobCard(j, "offers")).join("") : empty("Aucune offre pour le moment."));
}

// ---------- Demandes d'emploi (tout le monde) ----------
async function renderSeekers() {
  const me = ctx.me().id, e = ctx.esc;
  const list = await J.loadSeekers();
  const mine = list.find((s) => s.user_id === me);
  const form = '<form class="card stack" data-form="seeker"><h2>' + (mine ? "Ma demande d'emploi" : "Publier ma demande d'emploi") + "</h2>" +
    '<p class="muted small">Visible par tous les membres : votre nom, votre métier, vos compétences, votre ville et votre message.</p>' +
    '<input name="headline" type="text" maxlength="80" placeholder="Votre métier (ex. comptable)" required value="' + e(mine ? mine.headline : "") + '">' +
    '<textarea name="skills" rows="2" maxlength="300" placeholder="Vos compétences">' + e(mine ? mine.skills : "") + "</textarea>" +
    '<input name="place" type="text" maxlength="60" placeholder="Votre ville" value="' + e(mine ? mine.place : "") + '">' +
    '<textarea name="text" rows="3" maxlength="300" placeholder="Un message pour les recruteurs">' + e(mine ? mine.text : "") + "</textarea>" +
    '<button class="btn" type="submit">' + (mine ? "Mettre à jour" : "Publier") + "</button>" +
    (mine ? '<button type="button" class="btn light" data-act="del-seeker">Retirer ma demande</button>' : "") + "</form>";
  const cards = list.filter((s) => s.user_id !== me).map((s) =>
    '<article class="card job"><h3>' + e(s.name) + "</h3><b>" + e(s.headline) + "</b>" +
    '<div class="tags">' + (s.place ? "<span>📍 " + e(s.place) + "</span>" : "") + "<span>" + e(ctx.when(s.created_at)) + "</span></div>" +
    (s.skills ? "<p><b>Compétences :</b> " + e(s.skills) + "</p>" : "") + (s.text ? "<p>" + e(s.text) + "</p>" : "") + "</article>").join("");
  $("j-seekers").innerHTML = form + (cards || empty("Aucune autre demande d'emploi pour le moment."));
}

// ---------- Mes candidatures ----------
async function renderMine() {
  const e = ctx.esc;
  const list = await J.loadMyApplications(ctx.me().id);
  $("j-mine").innerHTML = list.length ? list.map((a) =>
    '<article class="card job"><h3>' + e(a.job.title) + "</h3><b>" + e(a.job.company) + "</b>" +
    '<div class="tags"><span class="badge-st ' + (a.status === "Acceptée" ? "ok" : a.status === "Refusée" ? "no" : "") + '">' + e(a.status) + "</span><span>" + e(ctx.when(a.created_at)) + "</span></div>" +
    "<p>" + e(a.message) + '</p><div class="acts"><button type="button" class="chip" data-act="withdraw" data-id="' + e(a.job_id) + '">Retirer ma candidature</button></div></article>').join("")
    : empty("Vous n'avez pas encore postulé. Ouvrez l'onglet « Offres ».");
}

// ---------- Mes offres et candidatures reçues ----------
async function renderOwn() {
  const me = ctx.me().id, e = ctx.esc;
  const [all, received] = await Promise.all([J.loadJobs(200), J.loadReceived(me)]);
  const own = all.filter((j) => j.author_id === me);
  $("j-own").innerHTML = own.length ? own.map((j) => {
    const apps = received.filter((a) => a.job_id === j.id);
    const list = apps.map((a) => '<div class="row"><div class="grow"><b>' + e(a.name) + "</b><span class=\"muted\">" + e(a.headline || "") + "</span><div>" + e(a.message) + "</div>" +
      (a.skills ? '<div class="muted small">Compétences : ' + e(a.skills) + "</div>" : "") + "</div>" +
      (a.status === "Envoyée"
        ? '<button type="button" class="chip ok" data-act="decide" data-st="Acceptée" data-id="' + e(j.id) + '" data-cid="' + e(a.candidate_id) + '">Accepter</button>' +
          '<button type="button" class="chip" data-act="decide" data-st="Refusée" data-id="' + e(j.id) + '" data-cid="' + e(a.candidate_id) + '">Refuser</button>'
        : '<span class="badge-st ' + (a.status === "Acceptée" ? "ok" : "no") + '">' + e(a.status) + "</span>") + "</div>").join("");
    return jobCard(j, "own").replace('<div class="slot"></div>', '<div class="slot"><b>Candidatures reçues : ' + apps.length + "</b>" + list + "</div>");
  }).join("") : empty("Vous n'avez publié aucune offre.");
}

// ---------- Clics ----------
function applyForm(id) {
  const p = ctx.profile();
  return '<form class="stack" data-form="apply" data-id="' + ctx.esc(id) + '">' +
    '<input name="headline" type="text" maxlength="80" placeholder="Votre métier">' +
    '<textarea name="skills" rows="2" maxlength="300" placeholder="Vos compétences"></textarea>' +
    '<textarea name="message" rows="3" maxlength="1000" placeholder="Votre message au recruteur" required></textarea>' +
    '<p class="muted small">Seul le recruteur verra votre candidature, sous le nom « ' + ctx.esc(p.name) + ' ».</p>' +
    '<button class="btn" type="submit">Envoyer ma candidature</button></form>';
}

function onClick(ev) {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, id = b.dataset.id;
  if (act === "open-apply") {
    const slot = b.closest(".job").querySelector(".slot");
    slot.innerHTML = slot.innerHTML ? "" : applyForm(id);
  }
  if (act === "del-job" && confirm("Supprimer cette offre et ses candidatures ?")) ctx.safe(async () => { await J.deleteJob(id); ctx.say("Offre supprimée."); await renderOwn(); });
  if (act === "del-seeker" && confirm("Retirer votre demande d'emploi ?")) ctx.safe(async () => { await J.removeSeeker(ctx.me().id); ctx.say("Demande retirée."); await renderSeekers(); });
  if (act === "withdraw" && confirm("Retirer cette candidature ?")) ctx.safe(async () => { await J.withdraw(ctx.me().id, id); ctx.say("Candidature retirée."); await renderMine(); });
  if (act === "decide") ctx.safe(async () => { await J.decide(id, b.dataset.cid, b.dataset.st); ctx.say("Candidature " + b.dataset.st.toLowerCase() + "."); await renderOwn(); });
}

function onSubmit(ev) {
  ev.preventDefault();
  const form = ev.target, kind = form.dataset.form, f = Object.fromEntries(new FormData(form).entries());
  const me = ctx.me().id, name = ctx.profile().name;
  if (kind === "job") ctx.safe(async () => { await J.createJob(me, f); ctx.say("Offre publiée. Tous les membres peuvent la voir."); await renderOffers(); });
  if (kind === "seeker") ctx.safe(async () => { await J.saveSeeker(me, name, f); ctx.say("Demande publiée. Tous les membres peuvent la voir."); await renderSeekers(); });
  if (kind === "apply") ctx.safe(async () => {
    const r = await J.apply(me, name, form.dataset.id, f);
    ctx.say(r === "already" ? "Vous avez déjà postulé à cette offre." : "Candidature envoyée.");
    if (r === "sent") form.closest(".slot").innerHTML = "";
  });
}
