// =====================================================
// GEBA - Disposition du téléphone : boutons du haut (＋ 🔍 ☰) et barre d'onglets
// Ne change aucun écran : il appuie sur les boutons existants de la barre.
// =====================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const tabs = {
    "nav-home": "Accueil", "nav-friends": "Amis", "nav-market": "Vendre"
  };
  Object.keys(tabs).forEach((id) => { const b = $(id); if (b) b.setAttribute("aria-label", tabs[id]); });
  const names = { messages: "Messages", jobs: "Emplois", notifications: "Alertes" };
  const label = () => document.querySelectorAll(".nav button").forEach((b) => {
    if (!b.getAttribute("aria-label") && names[b.dataset.view]) b.setAttribute("aria-label", names[b.dataset.view]);
  });
  label();
  setTimeout(label, 500); // le bouton « Emplois » est ajouté par jobs.js

  const click = (selector) => { const b = document.querySelector(selector); if (b) b.click(); };

  $("top-new").onclick = () => {
    click("#nav-home");
    const t = $("post-text");
    if (t) setTimeout(() => t.focus(), 50);
  };
  $("top-search").onclick = () => {
    click("#nav-search");
    const i = $("search-input");
    if (i) setTimeout(() => i.focus(), 50);
  };
  $("top-menu").onclick = () => click('.nav button[data-view="profile"]');
})();
