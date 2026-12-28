// =====================================================
// GEBA (nouvelle version) - Messages et Alertes
// ctx = { me(), profile(), safe(fn), say(text), esc(text), when(iso), photos(), ava(id,name,online) , setBadge(id,n) }
// =====================================================
import * as P from "../supabase-profils.js";
import * as C from "../supabase-chat.js";
import { REACTIONS, reactionsOf } from "../supabase-posts.js";

const $ = (id) => document.getElementById(id);
let ctx = null, current = null, other = null, otherName = "", pollTimer = null, relations = null;

const seenKey = () => "geba_alerts_seen_" + ctx.me().id;
function getSeen() { try { return localStorage.getItem(seenKey()) || ""; } catch (e) { return ""; } }
function setSeen(v) { try { localStorage.setItem(seenKey(), v); } catch (e) { /* ignoré */ } }

export function initSocial(c) {
  $("chat-input").addEventListener("input", setSendIcon);
  $("emoji-btn").onclick = () => { const bar = $("emoji-bar"); bar.hidden = !bar.hidden; };
  $("emoji-bar").innerHTML = EMOJIS.map((x) => '<button type="button" data-emoji="' + x + '">' + x + "</button>").join("");
  $("emoji-bar").addEventListener("click", (e) => { const b = e.target.closest("[data-emoji]"); if (!b) return; const i = $("chat-input"); i.value = (i.value + b.dataset.emoji).slice(0, 500); setSendIcon(); i.focus(); });
  $("msg-search-btn").onclick = () => { const f = $("msg-search"); f.hidden = !f.hidden; if (f.hidden) { f.value = ""; filterChats(""); } else f.focus(); };
  $("msg-search").addEventListener("input", (e) => filterChats(e.target.value));
  $("msg-new").onclick = () => { const k = $("chat-new-card"); k.hidden = !k.hidden; };
  ctx = c;
  $("chat-form").addEventListener("submit", (e) => { e.preventDefault(); ctx.safe(sendCurrent); });
  $("v-messages").addEventListener("click", (e) => {
    const b = e.target.closest("[data-chat]");
    if (b) { ctx.safe(() => openChat(b.dataset.chat, b.dataset.name)); return; }
    if (e.target.closest('[data-act="chat-back"]')) { closeChat(); ctx.safe(openMessages); }
  });
  $("v-alerts").addEventListener("click", (e) => {
    const d = e.target.closest("[data-del]");
    if (d) ctx.safe(async () => { await C.deleteNotif(ctx.me().id, d.dataset.del); await renderAlerts(); });
    if (e.target.closest('[data-act="clear-alerts"]') && confirm("Effacer toutes les alertes ?")) ctx.safe(async () => { await C.clearNotifs(ctx.me().id); await renderAlerts(); });
  });
}

// ---------- Messages ----------
function filterChats(q) {
  const t = q.trim().toLowerCase();
  document.querySelectorAll("#chat-list .row").forEach((r) => { r.hidden = !!t && !(r.dataset.name || "").toLowerCase().includes(t); });
}
function personButton(p, online) {
  return '<button type="button" data-chat="' + ctx.esc(p.id) + '" data-name="' + ctx.esc(p.name) + '">' + ctx.ava(p.id, p.name, online) + "<small>" + ctx.esc(p.name) + "</small></button>";
}

export async function openMessages() {
  stopPoll();
  $("msg-list-pane").hidden = false; $("msg-chat-pane").hidden = true; current = null; other = null;
  const me = ctx.me().id, e = ctx.esc;
  relations = await P.loadRelations(me);
  const online = await P.onlineFriends(relations.friends.map((f) => f.id));
  const chats = await C.listChats(me);
  const names = {}; relations.friends.forEach((f) => { names[f.id] = f; });
  const missing = chats.map((c) => c.other).filter((id) => !names[id]);
  if (missing.length) {
    const pr = await P.getPhotos(missing); Object.assign(ctx.photos(), pr);
  }
  Object.assign(ctx.photos(), await P.getPhotos(relations.friends.map((f) => f.id)));
  const onl = relations.friends.filter((f) => online.has(f.id));
  $("online-strip").innerHTML = onl.length ? onl.map((f) => personButton(f, true)).join("") : '<p class="muted">Aucun ami en ligne pour le moment.</p>';
  const act = await P.lastActive([...new Set([...relations.friends.map((f) => f.id), ...chats.map((c) => c.other)])]);
  const mins = (id) => { const ms = act.get(id); return ms == null ? null : Math.round(ms / 60000); };
  $("chat-list").innerHTML = chats.length ? chats.map((c) => {
    const p = names[c.other] || { id: c.other, name: "Membre" };
    const m = mins(c.other), isOn = online.has(c.other);
    const badge = !isOn && m != null && m < 60 ? '<span class="mins">' + m + " min</span>" : "";
    let right = "";
    if (c.unread) right = '<span class="unreaddot" aria-label="Non lu"></span>';
    else if (c.last_text && c.last_from === me) right = '<span class="tick' + (C.seenByOther(c, me, { created_at: c.last_at }) ? " seen" : "") + '">✓</span>';
    return '<div class="row click' + (c.unread ? " unread" : "") + '" data-chat="' + e(c.other) + '" data-name="' + e(p.name) + '"><div class="avwrap">' + ctx.ava(c.other, p.name, isOn) + badge + '</div>' +
      '<div class="grow"><b>' + e(p.name) + '</b><span class="muted">' + e((c.last_from === me ? "Vous : " : "") + (c.last_text || "")) + "</span></div>" + right + "</div>";
  }).join("") : '<p class="muted">Aucune discussion. Touchez ＋ pour écrire à un ami.</p>';
  $("chat-friends").innerHTML = relations.friends.length ? relations.friends.map((f) => personButton(f, online.has(f.id))).join("") : '<p class="muted">Ajoutez d\'abord des amis (onglet Amis).</p>';
  $("chat-friends").className = "strip";
  ctx.setBadge("b-messages", chats.filter((c) => c.unread).length);
}

async function openChat(otherId, name) {
  other = otherId; otherName = name || "Membre";
  $("msg-list-pane").hidden = true; $("msg-chat-pane").hidden = false;
  $("chat-title").textContent = otherName; $("chat-status").textContent = ""; $("emoji-bar").hidden = true;
  $("chat-ava").innerHTML = ctx.ava(otherId, otherName, false);
  setSendIcon();
  await refreshChat(true);
  startPoll();
  setTimeout(() => $("chat-input").focus(), 50);
}

export function openChatWith(id, name) { return openChat(id, name); }

function closeChat() { stopPoll(); current = null; other = null; }

function statusText(ms) {
  if (ms == null) return "";
  const m = Math.round(ms / 60000);
  if (ms < 120000) return "Actif";
  if (m < 60) return "Actif il y a " + m + " min";
  if (m < 1440) return "Actif il y a " + Math.round(m / 60) + " h";
  return "";
}

async function refreshChat(scroll) {
  if (!other) return;
  const me = ctx.me().id, who = other;
  P.lastActive([who]).then((mp) => { if (other === who) $("chat-status").textContent = statusText(mp.get(who)); }).catch(() => {});
  current = await C.findChat(me, other);
  const box = $("chat-box");
  if (!current) { box.innerHTML = '<p class="muted center">Dites bonjour 👋</p>'; return; }
  const list = await C.loadMessages(current.id);
  const lastMine = [...list].reverse().find((m) => m.from_id === me);
  const lastId = list.length ? list[list.length - 1].id : null;
  box.innerHTML = list.map((m) => {
    const mine = m.from_id === me;
    let html = '<div class="bubble' + (mine ? " me" : "") + '">' + ctx.esc(m.text || "") + (m.id === lastId ? "<small>" + ctx.esc(ctx.when(m.created_at)) + "</small>" : "") + "</div>";
    if (mine && lastMine && m.id === lastMine.id) {
      html += C.seenByOther(current, me, m) ? '<span class="seenava">' + ctx.ava(other, otherName, false, "mini") + "</span>" : '<span class="sentnote">Envoyé</span>';
    }
    return html;
  }).join("");
  if (scroll) box.scrollTop = box.scrollHeight;
  if (current.last_from !== me) await C.markSeen(current, me);
}

async function sendCurrent() {
  const input = $("chat-input"), text = input.value.trim() || "👍";
  await C.sendMessage(ctx.me().id, other, text);
  input.value = ""; setSendIcon(); $("emoji-bar").hidden = true;
  await refreshChat(true);
}

function setSendIcon() { $("chat-send").textContent = $("chat-input").value.trim() ? "➤" : "👍"; }
const EMOJIS = ["😀","😂","😍","🥰","😘","😊","😉","😎","🤔","😢","😭","😡","👍","👏","🙏","💪","🔥","❤️","🎉","✅","🙌","😅","🤝","💼"];

function startPoll() { stopPoll(); pollTimer = setInterval(() => refreshChat(false).catch(() => {}), 5000); }
function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

// Pastille des messages non lus (appelée régulièrement)
export async function refreshMessageBadge() {
  const chats = await C.listChats(ctx.me().id);
  ctx.setBadge("b-messages", chats.filter((c) => c.unread).length);
}

// ---------- Alertes ----------
let reacts = {};
function alertText(n) {
  const e = ctx.esc;
  if (n.kind === "like") {
    const r = REACTIONS.find((x) => x.k === reacts[n.post_id + "|" + n.from_id]);
    return "<b>" + e(n.name) + "</b> " + (r && r.k !== "like" ? "a réagi " + r.e + " (" + e(r.l) + ") à" : "a aimé") + " votre publication" + (n.text ? " : « " + e(n.text) + " »" : ".");
  } + (n.text ? " : « " + e(n.text) + " »" : ".");
  if (n.kind === "comment") return "<b>" + e(n.name) + "</b> a commenté" + (n.text ? " : « " + e(n.text) + " »" : ".");
  return "<b>" + e(n.name) + "</b>";
}

async function renderAlerts() {
  const list = await C.loadNotifs(ctx.me().id);
  try { reacts = await reactionsOf([...new Set(list.filter((n) => n.kind === "like" && n.post_id).map((n) => n.post_id))]); } catch (_) { reacts = {}; }
  const seen = getSeen();
  $("alert-list").innerHTML = list.length ? list.map((n) =>
    '<div class="alert-item' + (!seen || n.created_at > seen ? " new" : "") + '"><div class="grow">' + alertText(n) + '<div class="muted small">' + ctx.esc(ctx.when(n.created_at)) + "</div></div>" +
    '<button type="button" class="chip" data-del="' + ctx.esc(n.id) + '" aria-label="Supprimer">✕</button></div>').join("")
    : '<p class="muted">Aucune alerte.</p>';
  return list;
}

export async function openAlerts() {
  const list = await renderAlerts();
  if (list.length) setSeen(list[0].created_at);
  ctx.setBadge("b-alerts", 0);
}

export async function refreshAlertBadge() {
  const list = await C.loadNotifs(ctx.me().id);
  const seen = getSeen();
  ctx.setBadge("b-alerts", list.filter((n) => !seen || n.created_at > seen).length);
}

export function stopSocial() { stopPoll(); }
