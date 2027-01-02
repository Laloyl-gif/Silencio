/* Silencio — mode présentation d'une liste : plein écran, un film par diapo (image de fond, affiche, rang, titre,
   réalisateur, ta note, ta critique). Flèches, espace ou clic pour avancer ; flèche gauche pour revenir ; Échap pour
   quitter. On choisit le sens au départ : du premier au dernier, ou en compte à rebours (du dernier au n° 1). */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc } = S;

S.presenterListe = (id, pid = "") => {
  const doc = S.docDe(pid), l = S.vivants(doc?.listes)[id];
  if (!l || !(l.items || []).length) return S.toast("La liste est vide.");
  const m = S.ouvrirModale({ titre: "Mode présentation", corps: `<p class="muet" style="margin-top:0">Plein écran, un film par diapo. Flèches, espace ou clic pour avancer, flèche gauche pour revenir, Échap pour quitter.</p>
    <label class="etiquette">Dans quel sens ?</label>
    <div class="pz-sens"><button class="bouton principal" data-sens="1">Du premier au dernier</button><button class="bouton" data-sens="-1">${l.classee ? "Compte à rebours (du dernier au n° 1)" : "Du dernier au premier"}</button></div>` });
  $$("[data-sens]", m).forEach(b => b.onclick = () => { S.fermerModale(); lancer(l, doc, +b.dataset.sens); });
};

function lancer(l, doc, sens) {
  const items = l.items || [];
  const ordre = items.map((c, i) => ({ c, rang: i + 1 }));
  if (sens < 0) ordre.reverse();
  const titres = S.vivants(doc?.titres);
  const critiqueDe = c => {
    const j = Object.values(S.vivants(doc?.journal)).filter(e => e.cle === c && e.critique && !e.critique_privee).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return j[0]?.critique || "";
  };
  const z = document.createElement("div");
  z.className = "pz";
  z.tabIndex = -1;
  z.innerHTML = `<div class="pz-fonds"></div><div class="pz-scene"></div>
    <div class="pz-bas"><span class="pz-liste">${esc(l.nom)}</span><span class="pz-pos" data-pos></span></div>
    <div class="pz-barre"><i data-barre></i></div>`;
  document.body.appendChild(z);
  document.body.classList.add("en-presentation");
  try { z.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {}); } catch { /* le navigateur refuse : on reste en plein écran dans la page */ }
  let i = -1;
  const total = ordre.length;
  const diapoTitre = () => `<div class="pz-d pz-ouverture"><span class="pz-sur">${l.classee ? (sens < 0 ? "Compte à rebours" : "Classement") : "Liste"}</span><h1>${esc(l.nom)}</h1>
    ${l.description ? `<p class="pz-desc">${esc(l.description)}</p>` : ""}<p class="pz-nb">${S.pluriel(total, "titre")}</p><p class="pz-aide">Flèche droite, espace ou clic pour commencer</p></div>`;
  const diapo = k => {
    const { c, rang } = ordre[k], m = S.info(c) || { k: c }, t = titres[c] || {};
    const reals = (m.re || []).map(r => S.base?.pers?.[r]?.n).filter(Boolean).slice(0, 2);
    const crit = critiqueDe(c);
    return `<div class="pz-d">
      <div class="pz-aff">${S.affiche(m, { taille: "w500" })}</div>
      <div class="pz-txt">
        ${l.classee ? `<span class="pz-rang">${rang}</span>` : ""}
        <h2>${esc(S.nomTitre(m))}</h2>
        <p class="pz-meta">${[m.a, m.r ? S.duree(m.r) : "", reals.length ? "de " + reals.join(", ") : ""].filter(Boolean).map(esc).join("<span>·</span>")}</p>
        ${t.note != null ? `<p class="pz-note"><b>${S.fmtNote(t.note)}</b><small>/ 10</small>${t.coeur ? `<em>coup de cœur</em>` : ""}</p>` : ""}
        ${crit ? `<blockquote class="pz-crit">${esc(crit)}</blockquote>` : ""}
      </div></div>`;
  };
  const fonds = $(".pz-fonds", z), scene = $(".pz-scene", z);
  const montrer = (k, dir = 1) => {
    if (k < -1) k = -1;
    if (k >= total) return finir();
    i = k;
    const m = i >= 0 ? S.info(ordre[i].c) || {} : null;
    const src = m?.fd ? S.img(m.fd, "w1280") : m?.af ? S.img(m.af, "w780") : "";
    const img = document.createElement("div");
    img.className = "pz-fond" + (m && !m.fd ? " flou" : "");
    if (src) img.style.backgroundImage = `url("${src}")`;
    fonds.appendChild(img);
    requestAnimationFrame(() => img.classList.add("visible"));
    [...fonds.children].slice(0, -2).forEach(x => x.remove());
    setTimeout(() => [...fonds.children].slice(0, -1).forEach(x => x.classList.remove("visible")), 20);
    scene.innerHTML = i < 0 ? diapoTitre() : diapo(i);
    const d = $(".pz-d", scene);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) d.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.7,.2,1)" });
    $("[data-pos]", z).textContent = i < 0 ? "" : `${i + 1} / ${total}`;
    $("[data-barre]", z).style.width = `${Math.max(0, (i + 1) / total * 100)}%`;
    // on précharge l'image suivante
    const s = ordre[i + 1] && S.info(ordre[i + 1].c); if (s?.fd) new Image().src = S.img(s.fd, "w1280");
  };
  const finir = () => {
    scene.innerHTML = `<div class="pz-d pz-ouverture"><h1>Fin</h1><p class="pz-desc">${esc(l.nom)}</p><p class="pz-aide">Échap pour quitter · flèche gauche pour revenir</p></div>`;
    i = total;
    $("[data-barre]", z).style.width = "100%";
  };
  const quitter = () => {
    document.removeEventListener("keydown", clavier, true);
    document.removeEventListener("fullscreenchange", surPleinEcran);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    document.body.classList.remove("en-presentation");
    z.remove();
  };
  const clavier = e => {
    if (["ArrowRight", "ArrowDown", " ", "PageDown", "Enter"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); if (i < total) montrer(i + 1, 1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); montrer(Math.min(i, total) - 1, -1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); quitter(); }
    else if (e.key === "Home") montrer(-1, -1);
    else if (e.key === "End") montrer(total - 1, 1);
  };
  // Échap sort d'abord du plein écran du navigateur : on quitte aussi la présentation
  const surPleinEcran = () => { if (!document.fullscreenElement && document.body.classList.contains("en-presentation") && z.dataset.plein) quitter(); };
  setTimeout(() => { if (document.fullscreenElement) z.dataset.plein = "1"; }, 800);
  document.addEventListener("keydown", clavier, true);
  document.addEventListener("fullscreenchange", surPleinEcran);
  // clic : moitié droite avance, tiers gauche revient ; glisser sur téléphone
  let x0 = null;
  z.addEventListener("pointerdown", e => { x0 = e.clientX; });
  z.addEventListener("pointerup", e => {
    if (x0 == null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 60) return dx < 0 ? (i < total && montrer(i + 1, 1)) : montrer(Math.min(i, total) - 1, -1);
    if (e.clientX < innerWidth / 3) montrer(Math.min(i, total) - 1, -1); else if (i < total) montrer(i + 1, 1);
  });
  z.focus();
  montrer(-1);
}
})();
