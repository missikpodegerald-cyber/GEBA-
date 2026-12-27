// =====================================================
// GEBA (nouvelle version) - Onglet Vendre et administration
// ctx = { me(), profile(), basic(), safe(fn), say(text), esc(text), when(iso), shrink(file) }
// =====================================================
import * as M from "../supabase-market.js";

const $ = (id) => document.getElementById(id);
let ctx = null, listings = [], pendingPhoto = "", verified = false, filter = "";

const okImg = (s) => typeof s === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s);
const money = (n) => (n == null ? "Prix à discuter" : new Intl.NumberFormat("fr-FR").format(n) + " FCFA");

export function initVendre(c) {
  ctx = c;
  $("v-market").addEventListener("click", onClick);
  $("v-market").addEventListener("submit", onSubmit);
  $("v-market").addEventListener("change", (e) => {
    if (e.target.id === "mk-filter") { filter = e.target.value; ctx.safe(loadList); }
    if (e.target.id === "mk-photo") ctx.safe(async () => {
      const f = e.target.files[0]; if (!f) return;
      pendingPhoto = await ctx.shrink(f);
      $("mk-preview").innerHTML = '<img alt="Aperçu" src="' + pendingPhoto + '">'; $("mk-preview").hidden = false;
    });
  });
  $("admin-card").addEventListener("toggle", () => { if ($("admin-card").open) ctx.safe(renderAdmin); });
  $("admin-card").addEventListener("click", onAdminClick);
}

export async function openVendre() {
  verified = await M.isVerified(ctx.me().id);
  await renderTop();
  await loadList();
}

export async function checkAdmin() {
  $("admin-card").hidden = !(await M.isAdmin());
}

// ---------- Haut de page : publier ou demander la vérification ----------
async function renderTop() {
  const e = ctx.esc, me = ctx.me().id;
  let html = '<div class="card"><h2>🛍️ Vendre</h2><p class="muted small">Tous les membres voient les annonces. Seuls les vendeurs <b>vérifiés</b> par l\'administrateur peuvent publier : cela limite les faux comptes.</p>';
  if (verified) {
    const opts = M.CATEGORIES.map((c) => "<option>" + e(c) + "</option>").join("");
    html += '<span class="badge-st ok">✔ Vendeur vérifié</span>' +
      '<details style="margin-top:10px"><summary>➕ Publier une annonce</summary><form class="stack" data-form="listing">' +
      '<input name="title" type="text" maxlength="100" placeholder="Ce que vous vendez" required>' +
      '<input name="price" type="number" min="0" step="1" inputmode="numeric" placeholder="Prix en FCFA (facultatif)">' +
      '<select name="category" aria-label="Catégorie">' + opts + "</select>" +
      '<input name="place" type="text" maxlength="100" placeholder="Ville" required>' +
      '<textarea name="text" rows="4" maxlength="1000" placeholder="Description" required></textarea>' +
      '<input name="contact" type="tel" inputmode="numeric" maxlength="20" placeholder="Numéro WhatsApp avec indicatif (facultatif), ex. 22961000000">' +
      '<p class="muted small">Si vous indiquez un numéro, il sera visible par tous les membres.</p>' +
      '<label class="chip">📷 Photo<input id="mk-photo" type="file" accept="image/*" hidden></label><div id="mk-preview" class="preview" hidden></div>' +
      '<button class="btn" type="submit">Publier</button></form></details>';
  } else {
    const req = await M.myVerifRequest(me);
    if (req) {
      html += '<span class="badge-st">⏳ Vérification en attente</span><p>Votre code de vérification : <b style="font-size:1.4rem;letter-spacing:2px">' + e(req.code) + '</b></p>' +
        '<p class="muted small">L\'administrateur vous contactera au ' + e(req.phone) + " et vous demandera ce code. Ne le donnez à personne d'autre.</p>" +
        '<button type="button" class="chip" data-act="cancel-verif">Annuler ma demande</button>';
    } else {
      html += '<span class="badge-st">Vous n\'êtes pas encore vérifié</span>' +
        '<form class="stack" data-form="verif" style="margin-top:8px"><input name="phone" type="tel" inputmode="numeric" maxlength="20" placeholder="Votre numéro avec indicatif, ex. 22961000000" required>' +
        '<p class="muted small">Seul l\'administrateur verra ce numéro. Il vous appellera pour confirmer que vous êtes bien le titulaire du compte.</p>' +
        '<button class="btn" type="submit">Demander la vérification</button></form>';
    }
  }
  html += "</div>";
  const opts = '<option value="">Toutes les catégories</option>' + M.CATEGORIES.map((c) => '<option' + (filter === c ? " selected" : "") + ">" + e(c) + "</option>").join("");
  html += '<select id="mk-filter" aria-label="Filtrer par catégorie">' + opts + "</select>";
  $("mk-top").innerHTML = html;
}

// ---------- Liste des annonces ----------
function listingHtml(l) {
  const e = ctx.esc, me = ctx.me().id;
  let pic = "";
  if (l.has_photo) pic = ((!ctx.basic() || l.shown) && okImg(l.photo)) ? '<img class="pic" alt="Photo" src="' + l.photo + '">' : '<button type="button" class="nophoto" data-act="show-lphoto">📷 Touchez pour voir la photo</button>';
  const wa = l.contact ? '<a class="chip ok" href="https://wa.me/' + e(l.contact) + '" target="_blank" rel="noopener">💬 WhatsApp</a><a class="chip" href="tel:+' + e(l.contact) + '">📞 Appeler</a>' : "";
  const mine = l.seller_id === me;
  return '<article class="card job post" data-id="' + e(l.id) + '"><h3>' + e(l.title) + "</h3>" + pic +
    '<p><b style="color:var(--brand)">' + e(money(l.price)) + '</b></p><div class="tags"><span>' + e(l.category) + "</span><span>📍 " + e(l.place) + "</span><span>" + e(ctx.when(l.created_at)) + "</span></div>" +
    "<p>" + e(l.text) + '</p><p class="muted small">Vendeur : ' + e(l.seller_name) + " ✔ vérifié</p>" +
    '<div class="acts">' + wa + (mine ? '<button type="button" class="chip" data-act="del-listing">Supprimer</button>' : '<button type="button" class="chip" data-act="report-listing">🚩 Signaler</button>') + "</div></article>";
}

function renderList() {
  $("mk-list").innerHTML = listings.length ? listings.map(listingHtml).join("") : '<p class="muted center">Aucune annonce pour le moment.</p>';
}

async function loadList() {
  listings = await M.loadListings({ basic: ctx.basic(), category: filter });
  renderList();
  $("mk-more").hidden = listings.length < 20;
}

async function loadMore() {
  const last = listings[listings.length - 1]; if (!last) return;
  const more = await M.loadListings({ basic: ctx.basic(), category: filter, before: last.created_at });
  listings = listings.concat(more); renderList(); $("mk-more").hidden = more.length < 20;
}

// ---------- Clics ----------
function onClick(ev) {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, card = b.closest(".post"), id = card && card.dataset.id;
  const l = id && listings.find((x) => x.id === id);
  if (act === "more") ctx.safe(loadMore);
  if (act === "show-lphoto" && l) ctx.safe(async () => {
    b.textContent = "Chargement...";
    l.photo = await M.getListingPhoto(id);
    if (!okImg(l.photo)) throw new Error("Photo introuvable.");
    l.shown = true; card.outerHTML = listingHtml(l);
  });
  if (act === "del-listing" && l && confirm("Supprimer cette annonce ?")) ctx.safe(async () => { await M.deleteListing(id); listings = listings.filter((x) => x.id !== id); renderList(); ctx.say("Annonce supprimée."); });
  if (act === "report-listing" && l) {
    const reason = prompt("Pourquoi signalez-vous cette annonce ? (arnaque, faux produit, interdit...)");
    if (reason) ctx.safe(async () => { const r = await M.reportListing(ctx.me().id, id, reason); ctx.say(r === "already" ? "Vous avez déjà signalé cette annonce." : "Merci, l'administrateur va examiner cette annonce."); });
  }
  if (act === "cancel-verif") ctx.safe(async () => { await M.rejectVerification(ctx.me().id); ctx.say("Demande annulée."); await renderTop(); });
}

function onSubmit(ev) {
  ev.preventDefault();
  const form = ev.target, kind = form.dataset.form, f = Object.fromEntries(new FormData(form).entries());
  const me = ctx.me().id;
  if (kind === "listing") ctx.safe(async () => {
    const made = await M.createListing(me, ctx.profile().name, { ...f, photo: pendingPhoto });
    pendingPhoto = ""; await renderTop(); await loadList(); ctx.say("Annonce publiée. Tous les membres peuvent la voir.");
    void made;
  });
  if (kind === "verif") ctx.safe(async () => { await M.requestVerification(me, ctx.profile().name, f.phone); ctx.say("Demande envoyée."); await renderTop(); });
}

// ---------- Administration ----------
async function renderAdmin() {
  const e = ctx.esc;
  const [reqs, reports] = await Promise.all([M.loadVerifRequests(), M.loadListingReports()]);
  $("admin-body").innerHTML = "<h3>Demandes de vérification (" + reqs.length + ")</h3>" +
    (reqs.length ? reqs.map((r) => '<div class="row"><div class="grow"><b>' + e(r.name) + '</b><span class="muted">📞 ' + e(r.phone) + " · code " + e(r.code) + "</span></div>" +
      '<button type="button" class="chip ok" data-adm="verify" data-uid="' + e(r.user_id) + '">Valider</button><button type="button" class="chip" data-adm="reject" data-uid="' + e(r.user_id) + '">Refuser</button></div>').join("")
      : '<p class="muted">Aucune demande.</p>') +
    "<h3>Annonces signalées (" + reports.length + ")</h3>" +
    (reports.length ? reports.map((r) => '<div class="row"><div class="grow"><b>' + e(r.listing.title) + '</b><span class="muted">' + e(r.listing.seller_name) + " · " + e(r.reason) + "</span></div>" +
      '<button type="button" class="chip" data-adm="del-listing" data-lid="' + e(r.listing_id) + '">Supprimer l\'annonce</button><button type="button" class="chip" data-adm="dismiss" data-lid="' + e(r.listing_id) + '" data-rid="' + e(r.reporter_id) + '">Ignorer</button></div>').join("")
      : '<p class="muted">Aucun signalement.</p>');
}

function onAdminClick(ev) {
  const b = ev.target.closest("[data-adm]"); if (!b) return;
  const a = b.dataset.adm;
  if (a === "verify" && confirm("Valider ce vendeur ? Vérifiez d'abord le code avec lui par téléphone.")) ctx.safe(async () => { await M.verifyMember(ctx.me().id, b.dataset.uid); ctx.say("Vendeur validé."); await renderAdmin(); });
  if (a === "reject") ctx.safe(async () => { await M.rejectVerification(b.dataset.uid); await renderAdmin(); });
  if (a === "del-listing" && confirm("Supprimer cette annonce ?")) ctx.safe(async () => { await M.deleteListing(b.dataset.lid); ctx.say("Annonce supprimée."); await renderAdmin(); });
  if (a === "dismiss") ctx.safe(async () => { await M.dismissReport(b.dataset.lid, b.dataset.rid); await renderAdmin(); });
}
