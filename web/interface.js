/* Silencio — rangement de l'interface : rien ne défile sur le côté. Les rangées d'affiches deviennent des grilles de
   deux lignes (« Afficher plus » pour le reste), le casting une grille, et sur téléphone un menu réunit les pages. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc } = S;

// ---- grilles limitées à deux lignes
const LIMITES = [[".rangee", 2], [".prog-rangee", 2], [".suivre", 2], [".ff-cast", 2], [".prog-cast", 2]];
function colonnes(g) {
  const t = getComputedStyle(g).gridTemplateColumns;
  return t && t !== "none" ? t.split(" ").filter(Boolean).length : 1;
}
function ranger(racine) {
  for (const [sel, lignes] of LIMITES) {
    for (const g of $$(sel, racine)) {
      if (g.dataset.tout === "1") continue;
      const enfants = [...g.children].filter(x => !x.classList.contains("plus-grille"));
      const max = colonnes(g) * lignes;
      enfants.forEach((x, i) => { x.hidden = i >= max; });
      let b = g.nextElementSibling && g.nextElementSibling.classList.contains("plus-grille-b") ? g.nextElementSibling : null;
      const caches = enfants.length - max;
      if (caches > 0) {
        if (!b) { b = Object.assign(document.createElement("button"), { className: "lien plus-grille-b" }); g.after(b); }
        b.textContent = `Afficher plus (${caches})`;
        b.onclick = () => { g.dataset.tout = "1"; enfants.forEach(x => { x.hidden = false; }); b.remove(); };
      } else if (b) b.remove();
    }
  }
}
let attente = null;
const plusTard = () => { clearTimeout(attente); attente = setTimeout(() => ranger(document), 40); };
new MutationObserver(plusTard).observe(document.body, { childList: true, subtree: true });
window.addEventListener("resize", plusTard);
S.ranger = ranger;

// ---- ajout rapide : appui long sur une affiche (hors listes où l'appui long sélectionne) → vu aujourd'hui + note
let appuiLong = null, appuiFait = false;
document.addEventListener("touchstart", ev => {
  const v = ev.target.closest('a.vignette[href^="#/titre/"]');
  if (!v || v.closest("[data-selectionnable]") || v.closest(".modale")) return;
  appuiFait = false;
  // v39 : l'appui long sélectionne (partout) ; toucher d'autres affiches les ajoute, puis une action groupée
  appuiLong = setTimeout(() => {
    appuiFait = true; navigator.vibrate?.(15);
    const zone = v.closest(".grille, .prog-rangee, .lignes, .rangee, .ff-section, section") || v.parentElement;
    const sel = zone._selection || S.selectionnable(zone);
    sel.commencer(v.getAttribute("href").slice(8));
  }, 480);
}, { passive: true });
const annuler = () => clearTimeout(appuiLong);
document.addEventListener("touchmove", annuler, { passive: true });
document.addEventListener("touchend", ev => { annuler(); if (appuiFait) { ev.preventDefault(); setTimeout(() => { appuiFait = false; }, 60); } });
document.addEventListener("click", ev => { if (appuiFait && ev.target.closest("a.vignette")) { ev.preventDefault(); ev.stopPropagation(); } }, true);
// sur écran tactile, pas de menu « ouvrir le lien » par-dessus l'ajout rapide
document.addEventListener("contextmenu", ev => { if (matchMedia("(pointer: coarse)").matches && ev.target.closest('a.vignette[href^="#/titre/"]')) ev.preventDefault(); });
S.ajoutRapide = ajoutRapide;
function ajoutRapide(cle) {
  const m = S.info(cle) || {};
  let note = null;
  const mo = S.ouvrirModale({ titre: S.nomTitre(m) || "Vu", corps: `<p class="petit muet" style="margin-top:0">Vu aujourd'hui. Ta note :</p><div data-n></div>
    <div class="flex" style="margin-top:14px;flex-wrap:wrap"><button class="bouton principal" data-ok>Ajouter au journal</button><button class="bouton" data-plus>Plus de détails</button></div>` });
  $("[data-n]", mo).append(S.rangee(null, v => { note = v; }, { grande: true }));
  $("[data-ok]", mo).onclick = async () => { await S.agir("journal", { entree: { cle, date: S.aujourdhui(), note } }, { toast: "Ajouté au journal" }); S.fermerModale(); };
  $("[data-plus]", mo).onclick = () => { S.fermerModale(); setTimeout(() => S.ouvrirAjout(cle), 320); };
}

// ---- le menu (téléphone)
const ENTREES = [["#/journal", "Journal"], ["#/watchlist", "Watchlist"], ["#/listes", "Listes"], ["#/jeu", "Jeux"], ["#/objectifs", "Filmographies à finir"], ["#/avancee", "Recherche avancée"],
  ["#/labo", "Labo"], ["#/amis", "Amis"], ["#/envois", "Historique des envois"], ["#/notifs", "Notifications"], ["#/reglages", "Réglages"]];
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-menu]"); if (!b) return;
  const m = S.ouvrirModale({ titre: "Menu", corps: `<nav class="menu-tel">${ENTREES.map(([h, l]) => `<a href="${h}">${esc(l)}${h === "#/notifs" && S.etat?.notifs ? ` <b>${S.etat.notifs}</b>` : ""}</a>`).join("")}</nav>` });
  // la modale se referme (retour d'historique) avant d'aller à la page choisie
  $$("a", m).forEach(a => a.addEventListener("click", ev => {
    ev.preventDefault(); const h = a.getAttribute("href");
    let fait = false; const aller = () => { if (fait) return; fait = true; location.hash = h; };
    window.addEventListener("popstate", () => setTimeout(aller, 0), { once: true });
    S.fermerModale(); setTimeout(aller, 400);
  }));
});

// ---- le profil d'un geste : sur le téléphone, glisser vers la droite depuis l'accueil ouvre ton profil,
// et glisser vers la gauche sur ton profil ramène à l'accueil
let geste = null;
document.addEventListener("touchstart", ev => {
  if (ev.touches.length !== 1 || document.querySelector(".modale") || ev.target.closest("input, textarea, .classement, [data-classement], canvas, .ff-note")) { geste = null; return; }
  geste = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now() };
}, { passive: true });
document.addEventListener("touchend", ev => {
  if (!geste) return;
  const t = ev.changedTouches[0], dx = t.clientX - geste.x, dy = t.clientY - geste.y, dt = Date.now() - geste.t;
  geste = null;
  if (dt > 600 || Math.abs(dx) < 90 || Math.abs(dy) > Math.abs(dx) * 0.5) return;
  const h = location.hash || "#/";
  if (dx > 0 && (h === "#/" || h === "#")) location.hash = "#/profil";
  else if (dx < 0 && h.startsWith("#/profil") && !h.startsWith("#/profil/")) location.hash = "#/";
}, { passive: true });

// ---- transitions douces : l'affiche touchée s'agrandit jusqu'à la fiche du film (navigateurs qui savent le faire),
// sinon la nouvelle page apparaît en fondu
const vt = !!document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
document.addEventListener("click", ev => {
  const a = ev.target.closest('a[href^="#/titre/"]'); if (!a || !vt) return;
  const aff = a.querySelector(".affiche"); if (!aff) return;
  $$(".affiche[style*='view-transition-name']").forEach(x => { if (!x.closest(".ff-affiche")) x.style.viewTransitionName = ""; });
  aff.style.viewTransitionName = "affiche-" + a.getAttribute("href").slice(8).replace(":", "-");
}, true);
if (!vt) window.addEventListener("hashchange", () => {
  const v = $("#vue"); if (!v) return;
  v.classList.remove("entree"); void v.offsetWidth; v.classList.add("entree");
});
})();
