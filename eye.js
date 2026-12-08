// GEBA - Bouton « œil » pour voir / cacher le mot de passe (tous les champs mot de passe)
(function () {
  function addEye(input) {
    if (input.dataset.eye) return;
    input.dataset.eye = "1";
    const wrap = document.createElement("span");
    wrap.style.cssText = "position:relative;display:block;width:100%";
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input);
    input.style.paddingRight = "48px";
    input.style.boxSizing = "border-box";
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "👁️";
    b.setAttribute("aria-label", "Voir le mot de passe");
    b.style.cssText = "position:absolute;right:4px;top:50%;transform:translateY(-50%);width:40px;height:40px;border:0;background:transparent;font-size:1.25rem;cursor:pointer;padding:0";
    b.onclick = function () {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      b.textContent = show ? "🙈" : "👁️";
      b.setAttribute("aria-label", show ? "Cacher le mot de passe" : "Voir le mot de passe");
    };
    wrap.append(b);
  }
  function scan() { document.querySelectorAll('input[type="password"]').forEach(addEye); }
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
})();
