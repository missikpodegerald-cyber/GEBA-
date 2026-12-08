// =====================================================
// GEBA - Photo de profil, couverture et statuts de 24 h
// À charger APRÈS posts.js (module).
// avatars/{membre}            : photo (petite) et couverture, visibles par le membre et ses amis
// stories/{membre}/items/{id} : statuts (texte, photo ou vidéo courte), valables 24 h
// stories/{membre}/items/{id}/parts/{0..4} : morceaux d'une vidéo
// =====================================================
import { getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDb } from "./gebadb.js";

const auth = getAuth(getApp());
const DAY = 24 * 3600 * 1000;
const AV_TTL = 6 * 3600 * 1000;      // une photo d'ami est relue au plus toutes les 6 h
const LIST_TTL = 120000;             // la rangée de statuts est relue au plus toutes les 2 min
const MAX_ACTIVE = 3;                // statuts actifs par membre (protège le quota gratuit)
const MAX_FRIENDS = 40;
const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#be185d", "#c2410c", "#334155"];

let fs = null;
let db = null;
let me = null;
let session = 0;
let groups = [];
let listAt = 0;
let listing = false;
let friendsCache = { at: 0, ids: [] };
const avCache = new Map();
const avPending = new Map();

const ready = async () => { if (!fs) ({ fs, db } = await getDb()); };
const msOf = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.now());
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (error) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (error) { /* ignoré */ } };

// ---------- Style ----------
const style = document.createElement("style");
style.textContent = `
  #stories { display:flex; gap:8px; overflow-x:auto; padding:2px 0 10px; margin-bottom:4px; }
  #stories .tile { flex:0 0 84px; height:128px; border-radius:12px; border:1px solid var(--border); background:var(--card);
    display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:4px; padding:8px 4px; cursor:pointer;
    color:var(--text); font:inherit; font-size:.78rem; text-align:center; overflow:hidden; position:relative; }
  #stories .ring { padding:2px; border-radius:50%; border:3px solid var(--border); display:flex; }
  #stories .ring.new { border-color:var(--primary); }
  #stories .name { width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #stories .plus { width:42px; height:42px; border-radius:50%; background:var(--primary); color:#fff; display:grid; place-items:center; font-size:1.5rem; font-weight:700; }
  .cover { height:120px; border-radius:12px 12px 0 0; margin:-16px -16px 0; background:linear-gradient(135deg,var(--primary),#2563eb) center/cover no-repeat; }
  .cover + #profile-avatar { margin-top:-48px; position:relative; }
  .cover + #profile-avatar .avatar { border:4px solid var(--card); box-sizing:border-box; }
  #story-viewer { position:fixed; inset:0; background:#000; z-index:70; display:flex; flex-direction:column; color:#fff; }
  #story-viewer .bars { display:flex; gap:4px; padding:10px 10px 4px; }
  #story-viewer .bars i { flex:1; height:3px; background:rgba(255,255,255,.35); border-radius:2px; overflow:hidden; }
  #story-viewer .bars i b { display:block; height:100%; width:0; background:#fff; }
  #story-viewer .top { display:flex; align-items:center; gap:10px; padding:6px 10px; }
  #story-viewer .top .grow { flex:1; min-width:0; }
  #story-viewer .top button { background:rgba(255,255,255,.18); color:#fff; border:0; border-radius:10px; padding:8px 12px; font-size:1rem; }
  #story-viewer .body { flex:1; position:relative; display:flex; align-items:center; justify-content:center; min-height:0; }
  #story-viewer .body img, #story-viewer .body video { max-width:100%; max-height:100%; }
  #story-viewer .words { padding:24px; font-size:1.5rem; font-weight:700; text-align:center; white-space:pre-wrap; overflow-wrap:anywhere; width:100%; box-sizing:border-box; }
  #story-viewer .caption { position:absolute; left:0; right:0; bottom:0; padding:12px 16px 20px; background:linear-gradient(transparent,rgba(0,0,0,.7)); text-align:center; white-space:pre-wrap; overflow-wrap:anywhere; }
  #story-viewer .zone { position:absolute; top:0; bottom:64px; width:30%; }
  #story-maker { position:fixed; inset:0; background:rgba(0,0,0,.6); z-index:65; display:flex; align-items:flex-end; justify-content:center; }
  #story-maker .sheet { background:var(--card); color:var(--text); width:100%; max-width:520px; max-height:92vh; overflow:auto; border-radius:16px 16px 0 0; padding:16px; box-sizing:border-box; }
  #story-maker .swatches { display:flex; gap:8px; margin:8px 0; flex-wrap:wrap; }
  #story-maker .swatches button { width:34px; height:34px; border-radius:50%; border:3px solid transparent; }
  #story-maker .swatches button.on { border-color:var(--text); }
  #story-maker .paper { border-radius:12px; min-height:140px; display:flex; align-items:center; justify-content:center; padding:16px; color:#fff; font-weight:700; font-size:1.3rem; text-align:center; white-space:pre-wrap; overflow-wrap:anywhere; }
`;
document.head.append(style);

// ---------- Photos de profil et de couverture ----------
function lsKey(uid) { return "geba_av_" + me + "_" + uid; }

function readAv(uid) {
  const mem = avCache.get(uid);
  if (mem) return mem;
  const stored = lsGet(lsKey(uid));
  if (stored && Date.now() - stored.at < AV_TTL) { avCache.set(uid, stored); return stored; }
  return null;
}

async function fetchAv(uid) {
  const known = readAv(uid);
  if (known && Date.now() - known.at < AV_TTL) return known;
  if (avPending.has(uid)) return avPending.get(uid);
  const job = (async () => {
    let value = { photo: "", cover: "", at: Date.now() };
    try {
      await ready();
      const snap = await fs.getDoc(fs.doc(db, "avatars", uid));
      if (snap.exists()) {
        const x = snap.data();
        value = { photo: typeof x.photo === "string" ? x.photo : "", cover: typeof x.cover === "string" ? x.cover : "", at: Date.now() };
      }
    } catch (error) { /* pas amis, ou règles non publiées : simple lettre */ }
    avCache.set(uid, value);
    lsSet(lsKey(uid), value);
    avPending.delete(uid);
    return value;
  })();
  avPending.set(uid, job);
  return job;
}

// Cercle avec la photo du membre (la lettre s'affiche en attendant)
window.gebaAvatar = function (uid, name, big) {
  const label = name || "?";
  const known = uid ? readAv(uid) : null;
  if (known && known.photo) return avatar({ name: label, photo: known.photo }, big);
  const node = avatar({ name: label }, big);
  if (uid) {
    fetchAv(uid).then((a) => {
      if (a.photo && node.isConnected) node.replaceWith(avatar({ name: label, photo: a.photo }, big));
    });
  }
  return node;
};

async function fit(file, w, h, limit, crop) {
  const bmp = await createImageBitmap(file);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height, tw = w, th = h;
  if (crop) {
    const ar = w / h;
    if (sw / sh > ar) { const nw = sh * ar; sx = (sw - nw) / 2; sw = nw; }
    else { const nh = sw / ar; sy = (sh - nh) / 2; sh = nh; }
  } else {
    const k = Math.min(1, w / Math.max(bmp.width, bmp.height));
    tw = Math.max(1, Math.round(bmp.width * k));
    th = Math.max(1, Math.round(bmp.height * k));
  }
  for (const k of [1, 0.8, 0.62]) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(tw * k));
    canvas.height = Math.max(1, Math.round(th * k));
    canvas.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    for (const q of [0.8, 0.65, 0.5]) {
      const url = canvas.toDataURL("image/jpeg", q);
      if (url.length <= limit) return url;
    }
  }
  throw new Error("Image trop lourde");
}

async function saveAvatarField(field, url) {
  await ready();
  await fs.setDoc(fs.doc(db, "avatars", me), { [field]: url }, { merge: true });
  const old = readAv(me) || { photo: "", cover: "" };
  const value = { ...old, [field]: url, at: Date.now() };
  avCache.set(me, value);
  lsSet(lsKey(me), value);
}

function decorateComposer() {
  const form = $("post-form");
  if (!form || !me || typeof data === "undefined" || !data.user) return;
  let row = $("composer-me");
  if (!row) {
    row = el("div", "row");
    row.id = "composer-me";
    form.prepend(row);
  }
  row.replaceChildren(window.gebaAvatar(me, data.user.name), el("strong", "", data.user.name));
}

// ---------- En-tête d'Accueil : couverture, photo, nom, boutons (comme Facebook) ----------
const homeCard = el("div", "card");
homeCard.id = "home-me";
homeCard.hidden = true;
homeCard.style.overflow = "hidden";
$("post-form").before(homeCard);

function openSettingsPage() {
  const b = [...$("view-profile").querySelectorAll("button")].find((x) => x.textContent.includes("Paramètres"));
  if (b) b.click();
  else toast("Paramètres indisponibles : settings.js n'est pas chargé.");
}

function decorateHome() {
  if (!me || typeof data === "undefined" || !data.user) { homeCard.hidden = true; return; }
  homeCard.hidden = false;
  const cover = el("div", "cover");
  cover.style.height = "110px";
  const known = readAv(me);
  if (known && known.cover) cover.style.backgroundImage = "url(" + known.cover + ")";
  fetchAv(me).then((a) => { if (a.cover) cover.style.backgroundImage = "url(" + a.cover + ")"; });
  const holder = el("div");
  holder.style.cssText = "display:flex;justify-content:center;margin-top:-44px;position:relative";
  holder.append(window.gebaAvatar(me, data.user.name, true));
  const name = el("strong", "", data.user.name);
  name.style.cssText = "display:block;text-align:center;margin:6px 0 8px";
  const tools = el("div", "row");
  tools.style.cssText = "justify-content:center;flex-wrap:wrap";
  const settings = el("button", "btn light", "⚙️ Paramètres");
  settings.type = "button";
  settings.onclick = openSettingsPage;
  tools.append(
    pickImage("📷 Photo de profil", 192, 192, 28000, true, async (url) => {
      await saveAvatarField("photo", url);
      data.user.photo = url;
      save();
      toast("Photo de profil changée. Vos amis la verront.");
      decorateHome();
      decorateComposer();
    }),
    pickImage("🖼️ Couverture", 720, 270, 80000, true, async (url) => {
      await saveAvatarField("cover", url);
      toast("Couverture changée. Vos amis la verront.");
      decorateHome();
    }),
    settings
  );
  homeCard.replaceChildren(cover, holder, name, tools);
}

function pickImage(label, w, h, limit, crop, onDone) {
  const input = el("input");
  input.type = "file";
  input.accept = "image/*";
  input.hidden = true;
  input.onchange = async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      toast("Préparation de l'image…");
      const url = await fit(file, w, h, limit, crop);
      await onDone(url);
    } catch (error) {
      toast(error.code === "permission-denied"
        ? "Refusé : les règles de sécurité doivent être à jour."
        : "Image impossible : " + (error.message || error.code));
    }
  };
  const b = el("label", "btn light", label);
  b.append(input);
  return b;
}

// Profil : la photo et la couverture se changent dans Accueil. Ici : photo affichée, Paramètres en haut.
function decorateProfile() {
  if (!me) return;
  const holder = $("profile-avatar");
  const cardNode = holder.parentElement;
  cardNode.querySelectorAll(".cover, .photo-tools").forEach((n) => n.remove());
  holder.replaceChildren(window.gebaAvatar(me, data.user.name, true));
  const oldBtn = cardNode.querySelector("label.btn");
  if (oldBtn) oldBtn.remove();
}

const baseProfile = renderProfile;
renderProfile = function () {
  baseProfile();
  decorateProfile();
};

// ---------- Statuts : lecture de la liste ----------
async function friendIds(force) {
  if (!force && Date.now() - friendsCache.at < LIST_TTL) return friendsCache.ids;
  await ready();
  const lists = await Promise.all(["from", "to"].map((side) =>
    fs.getDocs(fs.query(fs.collection(db, "requests"), fs.where(side, "==", me)))));
  const ids = new Set();
  lists.flatMap((l) => l.docs)
    .filter((d) => d.data().status === "accepted")
    .forEach((d) => ids.add(d.data().from === me ? d.data().to : d.data().from));
  friendsCache = { at: Date.now(), ids: [...ids].slice(0, MAX_FRIENDS) };
  return friendsCache.ids;
}

async function readStories(uid) {
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, "stories", uid, "items"), fs.orderBy("createdAt", "desc"), fs.limit(6)));
    return snap.docs.map((d) => {
      const x = d.data({ serverTimestamps: "estimate" });
      return {
        id: d.id, uid, name: String(x.name || "Membre"), kind: x.kind, text: x.text || "", bg: x.bg || COLORS[0],
        photo: x.photo || "", video: x.video && typeof x.video === "object" ? x.video : null, createdAt: msOf(x.createdAt)
      };
    });
  } catch (error) {
    return [];
  }
}

async function removeStory(s) {
  await ready();
  const batch = fs.writeBatch(db);
  if (s.video) for (let i = 0; i < s.video.parts; i++) batch.delete(fs.doc(db, "stories", s.uid, "items", s.id, "parts", String(i)));
  batch.delete(fs.doc(db, "stories", s.uid, "items", s.id));
  await batch.commit();
}

const seenKey = () => "geba_seen_" + me;
const seenSet = () => new Set(lsGet(seenKey()) || []);
function markSeen(id) {
  const set = seenSet();
  set.add(id);
  lsSet(seenKey(), [...set].slice(-300));
}

async function loadStories(force) {
  if (!me || listing) return;
  if (!force && Date.now() - listAt < LIST_TTL) return;
  const mine = session;
  listing = true;
  try {
    await ready();
    const ids = [me, ...(await friendIds(force))];
    const lists = await Promise.all(ids.map((uid) => readStories(uid)));
    if (mine !== session) return;
    const cutoff = Date.now() - DAY;
    // Je range mes statuts périmés
    const old = (lists[0] || []).filter((s) => s.createdAt < cutoff);
    for (const s of old) { try { await removeStory(s); } catch (error) { /* réessai plus tard */ } }
    groups = lists
      .map((l) => l.filter((s) => s.createdAt >= cutoff).sort((a, b) => a.createdAt - b.createdAt))
      .filter((l) => l.length)
      .map((l) => ({ uid: l[0].uid, name: l[0].name, items: l }));
    listAt = Date.now();
  } catch (error) {
    console.warn("Statuts indisponibles :", error.message);
  } finally {
    listing = false;
  }
}

// ---------- Rangée de cercles ----------
const bar = el("div");
bar.id = "stories";
bar.hidden = true;
$("post-form").after(bar);

function drawBar() {
  if (!me) { bar.hidden = true; return; }
  bar.hidden = false;
  const seen = seenSet();
  const nodes = [];
  const create = el("button", "tile");
  create.type = "button";
  const plus = el("div", "plus", "+");
  create.append(plus, el("div", "name", "Créer un statut"));
  create.onclick = () => openMaker();
  nodes.push(create);
  const ordered = [...groups].sort((a, b) => {
    if (a.uid === me) return -1;
    if (b.uid === me) return 1;
    const ua = a.items.some((s) => !seen.has(s.id)) ? 0 : 1;
    const ub = b.items.some((s) => !seen.has(s.id)) ? 0 : 1;
    return ua - ub || b.items[b.items.length - 1].createdAt - a.items[a.items.length - 1].createdAt;
  });
  ordered.forEach((g) => {
    const tile = el("button", "tile");
    tile.type = "button";
    const unseen = g.items.some((s) => !seen.has(s.id));
    const ring = el("div", "ring" + (unseen ? " new" : ""));
    ring.append(window.gebaAvatar(g.uid, g.name));
    tile.append(ring, el("div", "name", g.uid === me ? "Mon statut" : g.name));
    tile.onclick = () => openViewer(ordered, ordered.indexOf(g));
    nodes.push(tile);
  });
  bar.replaceChildren(...nodes);
}

async function refreshStories(force) {
  drawBar();
  await loadStories(force);
  drawBar();
}

// ---------- Création d'un statut ----------
let maker = null;
function closeMaker() {
  if (maker) maker.remove();
  maker = null;
}

function openMaker() {
  if (!me) return toast("Connexion en cours, réessayez dans un instant.");
  const active = (groups.find((g) => g.uid === me) || { items: [] }).items.length;
  if (active >= MAX_ACTIVE) {
    return toast("Vous avez déjà " + MAX_ACTIVE + " statuts actifs. Supprimez-en un ou attendez 24 h.");
  }
  closeMaker();
  maker = el("div");
  maker.id = "story-maker";
  const sheet = el("div", "sheet");
  maker.append(sheet);
  maker.onclick = (event) => { if (event.target === maker) closeMaker(); };
  document.body.append(maker);
  menu(sheet);
}

function menu(sheet) {
  const text = el("button", "btn light", "✍️ Statut texte");
  text.type = "button";
  text.onclick = () => textForm(sheet);
  const photo = pickImage("📷 Statut photo", 720, 960, 120000, false, (url) => captionForm(sheet, { kind: "photo", photo: url }));
  const video = el("label", "btn light", "🎬 Statut vidéo (15 s max)");
  const vin = el("input");
  vin.type = "file";
  vin.accept = "video/*";
  vin.hidden = true;
  vin.onchange = () => { const f = vin.files[0]; vin.value = ""; if (f) videoForm(sheet, f); };
  video.append(vin);
  const cancel = el("button", "btn light", "Annuler");
  cancel.type = "button";
  cancel.onclick = closeMaker;
  const col = el("div");
  col.style.cssText = "display:flex;flex-direction:column;gap:8px";
  col.append(text, photo, video, cancel);
  sheet.replaceChildren(el("h3", "", "Créer un statut (visible 24 h par vos amis)"), col);
}

function publishBar(sheet, build) {
  const go = el("button", "btn", "Publier le statut");
  go.type = "button";
  const back = el("button", "btn light", "Annuler");
  back.type = "button";
  back.onclick = closeMaker;
  const row = el("div", "row");
  row.append(go, back);
  go.onclick = async () => {
    go.disabled = true;
    go.textContent = "Publication…";
    try {
      await build();
      closeMaker();
      toast("Statut publié pour 24 h.");
      listAt = 0;
      await refreshStories(true);
    } catch (error) {
      go.disabled = false;
      go.textContent = "Publier le statut";
      toast(error.code === "permission-denied"
        ? "Refusé : les règles de sécurité doivent être à jour."
        : "Statut impossible : " + (error.message || error.code));
    }
  };
  return row;
}

async function myName() {
  await ready();
  try {
    const snap = await fs.getDoc(fs.doc(db, "users", me));
    if (snap.exists()) return String(snap.data().name || "Membre");
  } catch (error) { /* ignoré */ }
  return (typeof data !== "undefined" && data.user && data.user.name) || "Membre";
}

function textForm(sheet) {
  let bg = COLORS[0];
  const paper = el("div", "paper", "Votre texte");
  paper.style.background = bg;
  const area = el("textarea");
  area.rows = 3;
  area.maxLength = 150;
  area.placeholder = "Écrivez votre statut (150 caractères max)";
  area.oninput = () => { paper.textContent = area.value || "Votre texte"; };
  const sw = el("div", "swatches");
  COLORS.forEach((c) => {
    const b = el("button");
    b.type = "button";
    b.style.background = c;
    b.setAttribute("aria-label", "Couleur");
    if (c === bg) b.classList.add("on");
    b.onclick = () => {
      bg = c;
      paper.style.background = c;
      sw.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    };
    sw.append(b);
  });
  const row = publishBar(sheet, async () => {
    const text = area.value.trim().slice(0, 150);
    if (!text) throw new Error("Écrivez un texte.");
    await ready();
    const ref = fs.doc(fs.collection(db, "stories", me, "items"));
    await fs.setDoc(ref, { authorId: me, name: await myName(), kind: "text", text, bg, createdAt: fs.serverTimestamp() });
  });
  sheet.replaceChildren(el("h3", "", "Statut texte"), paper, sw, area, row);
}

function captionForm(sheet, base) {
  const img = el("img");
  img.src = base.photo;
  img.alt = "Aperçu";
  img.style.cssText = "width:100%;max-height:50vh;object-fit:contain;border-radius:10px;background:#000";
  const area = el("textarea");
  area.rows = 2;
  area.maxLength = 150;
  area.placeholder = "Légende (facultative)";
  area.style.margin = "8px 0";
  const row = publishBar(sheet, async () => {
    await ready();
    const ref = fs.doc(fs.collection(db, "stories", me, "items"));
    const doc = { authorId: me, name: await myName(), kind: "photo", photo: base.photo, createdAt: fs.serverTimestamp() };
    const text = area.value.trim().slice(0, 150);
    if (text) doc.text = text;
    await fs.setDoc(ref, doc);
  });
  sheet.replaceChildren(el("h3", "", "Aperçu du statut"), img, area, row);
}

async function videoForm(sheet, file) {
  const tools = window.gebaVideo;
  if (!tools) return toast("Vidéos indisponibles : posts.js n'est pas à jour.");
  const progress = el("progress");
  progress.max = 100;
  progress.value = 0;
  progress.style.width = "100%";
  const label = el("div", "muted", "Préparation de la vidéo… ne quittez pas cette page.");
  const stop = el("button", "btn light", "Annuler");
  stop.type = "button";
  let cancelled = false;
  stop.onclick = () => { cancelled = true; closeMaker(); };
  sheet.replaceChildren(el("h3", "", "Statut vidéo"), label, progress, stop);
  try {
    const prepared = await tools.prepare(file, (now, total) => {
      progress.value = Math.round((now / total) * 100);
      label.textContent = "Préparation… " + Math.round(now) + " / " + Math.round(total) + " s (ne quittez pas cette page)";
    });
    if (cancelled || !maker) return;
    const preview = document.createElement("video");
    preview.controls = true;
    preview.playsInline = true;
    preview.preload = "metadata";
    preview.src = URL.createObjectURL(prepared.blob);
    preview.style.cssText = "width:100%;max-height:50vh;border-radius:10px;background:#000";
    const note = el("div", "muted", prepared.sec + " s · " + tools.sizeLabel(prepared.blob.size));
    const row = publishBar(sheet, async () => {
      await ready();
      const b64 = await tools.toBase64(prepared.blob);
      const PART = 700000;
      const parts = Math.ceil(b64.length / PART);
      const ref = fs.doc(fs.collection(db, "stories", me, "items"));
      const batch = fs.writeBatch(db);
      for (let i = 0; i < parts; i++) {
        batch.set(fs.doc(db, "stories", me, "items", ref.id, "parts", String(i)), { i, data: b64.slice(i * PART, (i + 1) * PART) });
      }
      batch.set(ref, {
        authorId: me, name: await myName(), kind: "video", createdAt: fs.serverTimestamp(),
        video: { mime: prepared.mime, sec: prepared.sec, parts, size: prepared.blob.size }
      });
      await batch.commit();
    });
    sheet.replaceChildren(el("h3", "", "Aperçu du statut"), preview, note, row);
  } catch (error) {
    if (!cancelled) { closeMaker(); toast(error.message || "Vidéo impossible à préparer."); }
  }
}

// ---------- Lecture d'un statut ----------
let viewer = null;
let timer = null;

function closeViewer() {
  clearInterval(timer);
  timer = null;
  if (viewer) viewer.remove();
  viewer = null;
  drawBar();
}

async function storyVideoUrl(s) {
  await ready();
  const docs = await Promise.all(Array.from({ length: s.video.parts }, (_, i) =>
    fs.getDoc(fs.doc(db, "stories", s.uid, "items", s.id, "parts", String(i)))));
  const pieces = docs.map((d) => {
    if (!d.exists()) throw new Error("vidéo incomplète");
    return window.gebaVideo.bytesOf(String(d.data().data));
  });
  return URL.createObjectURL(new Blob(pieces, { type: s.video.mime }));
}

function openViewer(list, gi) {
  closeViewer();
  viewer = el("div");
  viewer.id = "story-viewer";
  document.body.append(viewer);
  let g = gi;
  let i = 0;
  const seen = seenSet();
  const first = list[g].items.findIndex((s) => !seen.has(s.id));
  i = first >= 0 && list[g].uid !== me ? first : 0;
  let objectUrl = "";

  const next = () => {
    if (i + 1 < list[g].items.length) { i++; play(); }
    else if (g + 1 < list.length) { g++; i = 0; play(); }
    else closeViewer();
  };
  const prev = () => {
    if (i > 0) { i--; play(); }
    else if (g > 0) { g--; i = list[g].items.length - 1; play(); }
    else play();
  };

  async function play() {
    clearInterval(timer);
    if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ""; }
    const grp = list[g];
    const s = grp.items[i];
    markSeen(s.id);
    const bars = el("div", "bars");
    grp.items.forEach((x, k) => { const t = el("i"); const f = el("b"); f.style.width = k < i ? "100%" : "0"; t.append(f); bars.append(t); });
    const top = el("div", "top");
    const who = el("div", "grow");
    who.append(el("strong", "", grp.uid === me ? "Mon statut" : grp.name),
      el("div", "", new Date(s.createdAt).toLocaleString("fr-FR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })));
    top.append(window.gebaAvatar(grp.uid, grp.name), who);
    if (grp.uid === me) {
      const del = el("button", "", "🗑️");
      del.type = "button";
      del.setAttribute("aria-label", "Supprimer le statut");
      del.onclick = async () => {
        if (!confirm("Supprimer ce statut ?")) return;
        try {
          await removeStory(s);
          grp.items.splice(i, 1);
          if (!grp.items.length) groups = groups.filter((x) => x.uid !== me);
          toast("Statut supprimé.");
          closeViewer();
        } catch (error) {
          toast("Suppression impossible : " + (error.code || error.message));
        }
      };
      top.append(del);
    }
    const close = el("button", "", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Fermer");
    close.onclick = closeViewer;
    top.append(close);

    const body = el("div", "body");
    const left = el("div", "zone");
    left.style.left = "0";
    left.onclick = prev;
    const right = el("div", "zone");
    right.style.right = "0";
    right.onclick = next;
    viewer.replaceChildren(bars, top, body);

    const fill = bars.children[i].firstChild;
    const runTimer = (ms) => {
      const began = Date.now();
      timer = setInterval(() => {
        const k = Math.min(1, (Date.now() - began) / ms);
        fill.style.width = k * 100 + "%";
        if (k >= 1) { clearInterval(timer); next(); }
      }, 60);
    };

    if (s.kind === "text") {
      body.style.background = s.bg;
      body.append(el("div", "words", s.text), left, right);
      runTimer(6000);
    } else if (s.kind === "photo") {
      const img = el("img");
      img.src = s.photo;
      img.alt = "Statut";
      body.append(img);
      if (s.text) body.append(el("div", "caption", s.text));
      body.append(left, right);
      runTimer(6000);
    } else if (s.kind === "video" && s.video) {
      body.append(el("div", "words", "Chargement de la vidéo…"));
      try {
        const url = await storyVideoUrl(s);
        if (!viewer || list[g].items[i] !== s) { URL.revokeObjectURL(url); return; }
        objectUrl = url;
        const v = document.createElement("video");
        v.src = url;
        v.playsInline = true;
        v.muted = true;     // jamais de son sans action de la personne
        v.autoplay = true;
        v.controls = true;
        v.onended = next;
        v.ontimeupdate = () => { if (v.duration && Number.isFinite(v.duration)) fill.style.width = (v.currentTime / v.duration) * 100 + "%"; };
        body.replaceChildren(v, left, right);
        if (s.text) body.append(el("div", "caption", s.text));
        v.play().catch(() => {});
      } catch (error) {
        body.replaceChildren(el("div", "words", error.code === "permission-denied" ? "Statut indisponible (il faut être ami)." : "Vidéo indisponible."), left, right);
        runTimer(3000);
      }
    } else {
      body.append(left, right);
      runTimer(3000);
    }
  }
  play();
}

// ---------- Connexion / déconnexion ----------
onAuthStateChanged(auth, (user) => {
  session++;
  closeViewer();
  closeMaker();
  groups = [];
  listAt = 0;
  listing = false;
  friendsCache = { at: 0, ids: [] };
  avCache.clear();
  avPending.clear();
  me = user ? user.uid : null;
  if (!me) { bar.hidden = true; homeCard.hidden = true; return; }
  decorateComposer();
  fetchAv(me).then((a) => {
    if (a.photo && typeof data !== "undefined" && data.user && data.user.photo !== a.photo) {
      data.user.photo = a.photo;
      save();
    }
    decorateComposer();
    decorateHome();
  });
  decorateHome();
  if (!$("view-home").hidden) refreshStories(false);
  else drawBar();
});

// Rangée relue à chaque retour sur Accueil (au plus toutes les 2 minutes)
const baseFeed = renderFeed;
renderFeed = function () {
  baseFeed();
  decorateHome();
  decorateComposer();
  refreshStories(false);
};
