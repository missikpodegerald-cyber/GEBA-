// =====================================================
// GEBA (nouvelle version) - Groupes
// ctx = { me(), profile(), safe(fn), say(text), esc(text), when(iso) }
// =====================================================
import * as G from "../supabase-groups.js";

const $ = (id) => document.getElementById(id);
let ctx = null, groups = [], open = null;

export function initGroupes(c) {
  ctx = c;
  $("v-groups").addEventListener("click", onClick);
  $("v-groups").addEventListener("submit", onSubmit);
}

export async function openGroupes() {
  if (open) await showGroup(open.id); else await renderList();
}

async function renderList() {
  open = null;
  const e = ctx.esc;
  groups = await G.listGroups(ctx.me().id);
  $("g-detail").hidden = true; $("g-list-pane").hidden = false;
  $("g-list").innerHTML = groups.length ? groups.map((g) =>
    '<article class="card job" data-gid="' + e(g.id) + '"><h3>' + e(g.name) + "</h3><p>" + e(g.about) + '</p><div class="tags"><span>👥 ' + g.members + " membre" + (g.members > 1 ? "s" : "") + "</span><span>Créé par " + e(g.owner_name) + "</span></div>" +
    '<div class="acts"><button type="button" class="chip ok" data-act="open-group">Ouvrir</button>' +
    (g.joined ? "" : '<button type="button" class="chip" data-act="join">Rejoindre</button>') + "</div></article>").join("")
    : '<p class="muted center">Aucun groupe pour le moment. Créez le premier !</p>';
}

async function showGroup(id) {
  const e = ctx.esc, me = ctx.me().id;
  groups = await G.listGroups(me);
  const g = groups.find((x) => x.id === id);
  if (!g) { await renderList(); ctx.say("Ce groupe n'existe plus."); return; }
  open = g;
  const [posts, members] = await Promise.all([G.loadGroupPosts(id), G.loadMembers(id)]);
  const owner = g.owner_id === me;
  $("g-list-pane").hidden = true; $("g-detail").hidden = false;
  $("g-head").innerHTML = '<button type="button" class="chip" data-act="g-back">← Groupes</button><h2 style="margin-top:10px">' + e(g.name) + '</h2><p class="muted">' + e(g.about) + "</p>" +
    '<div class="acts">' + (g.joined ? (owner ? '<button type="button" class="chip" data-act="del-group">Supprimer le groupe</button>' : '<button type="button" class="chip" data-act="leave">Quitter le groupe</button>')
      : '<button type="button" class="chip ok" data-act="join-open">Rejoindre pour publier</button>') + "</div>";
  $("g-compose").hidden = !g.joined;
  $("g-posts").innerHTML = posts.length ? posts.map((p) =>
    '<div class="card post" data-pid="' + e(p.id) + '"><header><b>' + e(p.name) + '</b><span class="meta">' + e(ctx.when(p.created_at)) + "</span></header><p>" + e(p.text) + "</p>" +
    ((p.from_id === me || owner) ? '<button type="button" class="chip" data-act="del-gpost">Supprimer</button>' : "") + "</div>").join("")
    : '<p class="muted center">Aucune publication dans ce groupe.</p>';
  $("g-members").innerHTML = "<h3>Membres (" + members.length + ")</h3>" + members.map((m) =>
    '<div class="row"><div class="grow"><b>' + e(m.name) + (m.id === g.owner_id ? " · créateur" : "") + "</b></div>" +
    ((owner && m.id !== me) ? '<button type="button" class="chip" data-act="kick" data-uid="' + e(m.id) + '">Retirer</button>' : "") + "</div>").join("");
}

function onClick(ev) {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, me = ctx.me().id;
  const card = b.closest("[data-gid]"), gid = card && card.dataset.gid;
  if (act === "open-group") ctx.safe(() => showGroup(gid));
  if (act === "join") ctx.safe(async () => { await G.joinGroup(me, gid); ctx.say("Vous avez rejoint le groupe."); await renderList(); });
  if (act === "join-open") ctx.safe(async () => { await G.joinGroup(me, open.id); ctx.say("Vous avez rejoint le groupe."); await showGroup(open.id); });
  if (act === "g-back") ctx.safe(renderList);
  if (act === "leave" && confirm("Quitter ce groupe ?")) ctx.safe(async () => { await G.leaveGroup(me, open.id); ctx.say("Vous avez quitté le groupe."); await renderList(); });
  if (act === "del-group" && confirm("Supprimer ce groupe et toutes ses publications ?")) ctx.safe(async () => { await G.deleteGroup(open.id); ctx.say("Groupe supprimé."); await renderList(); });
  if (act === "del-gpost" && confirm("Supprimer cette publication ?")) ctx.safe(async () => { await G.deleteGroupPost(b.closest("[data-pid]").dataset.pid); await showGroup(open.id); });
  if (act === "kick" && confirm("Retirer ce membre du groupe ?")) ctx.safe(async () => { await G.kickMember(open.id, b.dataset.uid); await showGroup(open.id); });
}

function onSubmit(ev) {
  ev.preventDefault();
  const form = ev.target, kind = form.dataset.form, f = Object.fromEntries(new FormData(form).entries());
  if (kind === "group") ctx.safe(async () => { const g = await G.createGroup(ctx.me().id, ctx.profile().name, f); form.reset(); ctx.say("Groupe créé."); await showGroup(g.id); });
  if (kind === "gpost") ctx.safe(async () => { await G.postInGroup(ctx.me().id, ctx.profile().name, open.id, f.text); form.reset(); await showGroup(open.id); });
}
