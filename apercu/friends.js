// =====================================================
// GEBA - Amis (démonstration)
// Ce fichier doit être chargé APRÈS app.js
// =====================================================

const friendList = el("div");
$("search-input").before(friendList);

// États possibles : "recue", "envoyee", "ami"
function friends() {
  if (!data.friends) data.friends = { u4: "recue" }; // demande fictive pour essayer
  return data.friends;
}

function setFriend(id, state) {
  if (state) friends()[id] = state;
  else delete friends()[id];
  save();
  renderSearch();
}

function friendButton(text, className, action) {
  const b = el("button", className, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

function personCard(p) {
  const state = friends()[p.id];
  const card = el("div", "card");

  const head = el("div", "row");
  const info = el("div", "grow");
  info.append(el("strong", "", p.name), el("div", "muted", p.country + " · " + p.bio));
  head.append(avatar(p), info);

  const actions = el("div", "row");
  actions.style.marginTop = "10px";
  actions.style.flexWrap = "wrap";

  if (state === "ami") {
    actions.append(el("span", "grow", "✅ Ami"), friendButton("Retirer", "btn light", () => {
      if (confirm("Retirer " + p.name + " de vos amis ?")) setFriend(p.id, null);
    }));
  } else if (state === "recue") {
    actions.append(
      friendButton("Accepter", "btn", () => {
        notify("Vous êtes maintenant ami avec " + p.name + ".");
        setFriend(p.id, "ami");
      }),
      friendButton("Refuser", "btn light", () => setFriend(p.id, null))
    );
  } else if (state === "envoyee") {
    actions.append(friendButton("Annuler la demande", "btn light", () => setFriend(p.id, null)));
  } else {
    actions.append(friendButton("➕ Ajouter", "btn", () => {
      setFriend(p.id, "envoyee");
      toast("Demande envoyée.");
      // Acceptation simulée après quelques secondes
      const owner = data;
      setTimeout(() => {
        if (data !== owner || !data.loggedIn || friends()[p.id] !== "envoyee") return;
        notify(p.name + " a accepté votre demande d'ami.");
        setFriend(p.id, "ami");
      }, 3000);
    }));
  }

  actions.append(friendButton("Écrire", "btn light", () => {
    show("messages");
    openChat(p.id);
  }));

  card.append(head, actions);
  return card;
}

// Remplace la recherche d'origine par une version avec les amis
renderSearch = function () {
  const count = Object.values(friends()).filter((s) => s === "ami").length;
  const waiting = Object.values(friends()).filter((s) => s === "recue").length;
  friendList.replaceChildren(
    el("p", "muted", "Mes amis : " + count + " · Demandes reçues : " + waiting)
  );

  const q = $("search-input").value.trim().toLowerCase();
  const order = { recue: 0, ami: 1, envoyee: 2 };
  const cards = PEOPLE
    .filter((p) => (p.name + " " + p.country).toLowerCase().includes(q))
    .sort((a, b) => (order[friends()[a.id]] ?? 3) - (order[friends()[b.id]] ?? 3))
    .map(personCard);

  $("search-results").replaceChildren(...(cards.length ? cards : [el("p", "muted", "Aucun résultat.")]));
};

$("search-input").oninput = renderSearch;
