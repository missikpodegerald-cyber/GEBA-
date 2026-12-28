// =====================================================
// GEBA (nouvelle version) - Statuts de 24 h
// ctx = { me(), profile(), basic(), safe, say, esc, when, ava, shrink }
// =====================================================
import * as S from "../supabase-stories.js";

const $ = (id) => document.getElementById(id);
let ctx = null, groups = [], cur = null, idx = 0, timer = null, photoData = null, bg = S.COLORS[0];

export function initStatuts(c) {
  ctx = c;
  $("st-strip").addEventListener("click", (e) => {
    const b = e.target.closest("[data-st]"); if (!b) return;
    if (b.dataset.st === "new") openComposer(); else viewGroup(b.dataset.st);
  });
  $("st-viewer").addEventListener("click", onViewerClick);
  $("st-form").addEventListener("submit", onSubmit);
  $("st-photo").addEventListener("change", onPhoto);
  $("st-colors").innerHTML = S.COLORS.map((c2, i) => '<button type="button" class="swatch' + (i === 0 ? " on" : "") + '" data-bg="' + c2 + '" style="background:' + c2 + '" aria-label="Couleur ' + (i + 1) + '"></button>').join("");
  $("st-colors").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bg]"); if (!b) return;
    bg = b.dataset.bg; $("st-colors").querySelectorAll(".swatch").forEach((x) => x.classList.toggle("on", x === b)); $("st-paper").style.background = bg;
  });
  $("st-cancel").addEventListener("click", closeComposer);
}

const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

export async function refreshStatuts() {
  groups = await S.loadStories(ctx.me().id, { basic: ctx.basic() });
  const me = ctx.me().id, e = ctx.esc;
  const mine = groups.find((g) => g.author_id === me);
  let h = '<button type="button" class="stile newtile" data-st="new"><div class="top">' + ctx.ava(me, ctx.profile().name, false, "tile") + '</div><div class="plus">＋</div><span class="lbl">Créer un statut</span></button>';
  groups.forEach((g) => {
    const isMe = g.author_id === me;
    const last = g.items[g.items.length - 1];
    const pic = [...g.items].reverse().find((x) => x.photo && JPEG.test(x.photo));
    const col = S.COLORS.includes(last.bg) ? last.bg : S.COLORS[0];
    const style = pic ? "background-image:url(" + pic.photo + ")" : "background:" + col;
    const snippet = !pic && last.text && last.kind === "text" ? '<i class="snip">' + e(last.text.slice(0, 60)) + "</i>" : "";
    h += '<button type="button" class="stile" data-st="' + e(g.author_id) + '" style="' + style + '"><b class="cnt">' + g.items.length + "</b>" + snippet +
      '<span class="lbl">' + e(isMe ? "Mon statut (" + g.items.length + ")" : g.name) + "</span></button>";
  });
  $("st-strip").innerHTML = h;
  $("st-card").hidden = false;
  return !!mine;
}

function openComposer() {
  photoData = null; bg = S.COLORS[0];
  $("st-form").reset(); $("st-paper").style.background = bg; $("st-paper").style.backgroundImage = "";
  $("st-colors").querySelectorAll(".swatch").forEach((x, i) => x.classList.toggle("on", i === 0));
  $("st-composer").hidden = false;
}
function closeComposer() { $("st-composer").hidden = true; photoData = null; }

async function onPhoto(ev) {
  const f = ev.target.files && ev.target.files[0]; if (!f) return;
  ctx.safe(async () => {
    photoData = await ctx.shrink(f);
    $("st-paper").style.backgroundImage = "url(" + photoData + ")";
  });
}

function onSubmit(ev) {
  ev.preventDefault();
  const text = $("st-text").value;
  ctx.safe(async () => {
    const me = ctx.me().id, name = ctx.profile().name;
    if (photoData) await S.createPhotoStory(me, name, photoData, text);
    else await S.createTextStory(me, name, text, bg);
    closeComposer(); ctx.say("Statut publié pour 24 h."); await refreshStatuts();
  });
}

function viewGroup(uid) {
  cur = groups.find((g) => g.author_id === uid); if (!cur) return;
  idx = 0; $("st-viewer").hidden = false; document.body.style.overflow = "hidden"; show();
}

function closeViewer() { clearTimeout(timer); $("st-viewer").hidden = true; document.body.style.overflow = ""; cur = null; }

async function show() {
  clearTimeout(timer);
  const s = cur.items[idx], e = ctx.esc, mine = s.author_id === ctx.me().id;
  const stage = $("st-stage");
  stage.style.background = s.bg || S.COLORS[0]; stage.style.backgroundImage = "";
  $("st-bars").innerHTML = cur.items.map((_, i) => '<i class="' + (i <= idx ? "on" : "") + '"></i>').join("");
  $("st-who").innerHTML = "<b>" + e(s.name) + '</b> <span class="muted">' + e(ctx.when(s.created_at)) + "</span>";
  $("st-del").hidden = !mine;
  let body = "";
  if (s.kind === "photo") {
    if (s.photo === undefined) body = '<button type="button" class="chip" data-v="load">Touchez pour voir la photo</button>';
    else if (s.photo) stage.style.backgroundImage = "url(" + s.photo + ")";
  }
  $("st-text-show").innerHTML = (s.kind === "text" ? e(s.text) : (s.text && s.text !== "📷" ? e(s.text) : "")) + body;
  if (!(s.kind === "photo" && s.photo === undefined)) timer = setTimeout(next, 5000);
}

function next() { if (!cur) return; if (idx < cur.items.length - 1) { idx++; show(); } else closeViewer(); }
function prev() { if (idx > 0) { idx--; show(); } }

function onViewerClick(ev) {
  const t = ev.target.closest("[data-v],[data-vact]");
  const a = t && (t.dataset.v || t.dataset.vact);
  if (a === "close") return closeViewer();
  if (a === "load") { const s = cur.items[idx]; return ctx.safe(async () => { s.photo = await S.getStoryPhoto(s.id); show(); }); }
  if (a === "del") { if (!confirm("Supprimer ce statut ?")) return; const s = cur.items[idx]; return ctx.safe(async () => { await S.deleteStory(s.id); closeViewer(); await refreshStatuts(); }); }
  if (a === "prev") return prev();
  if (a === "next") return next();
}
