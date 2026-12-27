/* Silencio — tier list d'une liste : des lignes (S, A, B…) aux couleurs choisies, on y range les films.
   Sur téléphone : on touche une affiche, puis la ligne où la mettre. Sur PC : glisser-déposer aussi. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc } = S;
const DEFAUT = [["S", "#ff7f7f"], ["A", "#ffbf7f"], ["B", "#ffdf7f"], ["C", "#bfff7f"], ["D", "#7fbfff"]];
const COULEURS = ["#ff7f7f", "#ffbf7f", "#ffdf7f", "#ffff7f", "#bfff7f", "#7fff7f", "#7fffff", "#7fbfff", "#bf7fbf", "#cfcfcf"];

S.pages.tiers = async (vue, args) => {
  const id = args[0];
  const l = S.vivants(S.moi.listes)[id];
  if (!l) { vue.innerHTML = S.vide("Liste introuvable"); return; }
  const items = l.items || [];
  const toutes = S.reglage("tiers", {}) || {};
  const t = JSON.parse(JSON.stringify(toutes[id] || { lignes: DEFAUT.map(([nom, couleur]) => ({ nom, couleur, items: [] })) }));
  // les films ajoutés à la liste depuis arrivent dans le bac ; ceux retirés de la liste disparaissent
  const dansListe = new Set(items);
  t.lignes.forEach(g => { g.items = g.items.filter(c => dansListe.has(c)); });
  const ranges = new Set(t.lignes.flatMap(g => g.items));
  let choisi = null, minuterie = null;
  const sauver = () => { clearTimeout(minuterie); minuterie = setTimeout(() => S.agir("profil", { champs: { reglages: { tiers: { ...(S.reglage("tiers", {}) || {}), [id]: t } } } }, { toast: false, sansRendu: true, sansAnnuler: true }).catch(() => {}), 600); };
  const affiche = c => { const m = S.info(c) || { k: c }; return `<button class="tl-film${choisi === c ? " choisi" : ""}" draggable="true" data-c="${c}" title="${esc(S.nomTitre(m))}">${S.affiche(m, { taille: "w154" })}</button>`; };
  const peindre = () => {
    const bac = items.filter(c => !t.lignes.some(g => g.items.includes(c)));
    vue.innerHTML = `<div class="entete"><div style="min-width:0"><h1>Tier list</h1><div class="mini discret">${esc(l.nom)}</div></div><span class="espace"></span><nav class="liens-tete"><a href="#/liste/${id}">Retour à la liste</a></nav></div>
      <p class="mini discret">${choisi ? "Touche la ligne où ranger ce film (ou le bac pour le retirer)." : "Touche une affiche puis une ligne, ou glisse-la. Touche le nom d'une ligne pour la renommer, la pastille pour sa couleur."}</p>
      <div class="tl">${t.lignes.map((g, k) => `<div class="tl-ligne" data-l="${k}">
        <div class="tl-nom" style="background:${esc(g.couleur)}"><button data-nom="${k}">${esc(g.nom)}</button><button class="tl-coul" data-coul="${k}" aria-label="Couleur"></button></div>
        <div class="tl-zone" data-zone="${k}">${g.items.map(affiche).join("")}</div>
        <div class="tl-outils"><button data-haut="${k}" ${k ? "" : "disabled"} aria-label="Monter">Monter</button><button data-bas="${k}" ${k < t.lignes.length - 1 ? "" : "disabled"} aria-label="Descendre">Descendre</button><button data-suppr="${k}">Retirer</button></div></div>`).join("")}</div>
      <div class="flex" style="margin:10px 0 18px;gap:8px;flex-wrap:wrap"><button class="bouton" data-tl-ajout>Ajouter une ligne</button><button class="bouton" data-tl-vider>Tout remettre dans le bac</button></div>
      <h2 class="tl-bac-t">Le bac <small>${bac.length}</small></h2><div class="tl-zone tl-bac" data-zone="bac">${bac.map(affiche).join("") || `<p class="mini discret">Tout est rangé.</p>`}</div>`;
    const deplacer = (c, dest) => {
      t.lignes.forEach(g => { g.items = g.items.filter(x => x !== c); });
      if (dest !== "bac") t.lignes[+dest].items.push(c);
      choisi = null; sauver(); peindre();
    };
    $$(".tl-film", vue).forEach(b => {
      b.onclick = e => { e.stopPropagation(); if (choisi && choisi !== b.dataset.c) { const z = b.closest("[data-zone]").dataset.zone; return deplacer(choisi, z); } choisi = choisi === b.dataset.c ? null : b.dataset.c; peindre(); };
      b.ondragstart = e => { e.dataTransfer.setData("text/plain", b.dataset.c); };
    });
    $$("[data-zone]", vue).forEach(z => {
      z.onclick = () => { if (choisi) deplacer(choisi, z.dataset.zone); };
      z.ondragover = e => { e.preventDefault(); z.classList.add("survol"); };
      z.ondragleave = () => z.classList.remove("survol");
      z.ondrop = e => { e.preventDefault(); const c = e.dataTransfer.getData("text/plain"); if (c) deplacer(c, z.dataset.zone); };
    });
    $$("[data-nom]", vue).forEach(b => b.onclick = e => { e.stopPropagation(); const k = +b.dataset.nom; const n = prompt("Nom de la ligne", t.lignes[k].nom); if (n != null && n.trim()) { t.lignes[k].nom = n.trim().slice(0, 24); sauver(); peindre(); } });
    $$("[data-coul]", vue).forEach(b => b.onclick = e => {
      e.stopPropagation(); const k = +b.dataset.coul;
      const m = S.ouvrirModale({ titre: "Couleur de la ligne", corps: `<div class="tl-palette">${COULEURS.map(c => `<button data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join("")}</div><label class="etiquette">Ou n'importe laquelle</label><input type="color" class="champ" value="${esc(t.lignes[k].couleur)}" data-libre>` });
      $$("[data-c]", m).forEach(x => x.onclick = () => { t.lignes[k].couleur = x.dataset.c; S.fermerModale(); sauver(); peindre(); });
      $("[data-libre]", m).onchange = ev => { t.lignes[k].couleur = ev.target.value; S.fermerModale(); sauver(); peindre(); };
    });
    $$("[data-haut]", vue).forEach(b => b.onclick = () => { const k = +b.dataset.haut; [t.lignes[k - 1], t.lignes[k]] = [t.lignes[k], t.lignes[k - 1]]; sauver(); peindre(); });
    $$("[data-bas]", vue).forEach(b => b.onclick = () => { const k = +b.dataset.bas; [t.lignes[k + 1], t.lignes[k]] = [t.lignes[k], t.lignes[k + 1]]; sauver(); peindre(); });
    $$("[data-suppr]", vue).forEach(b => b.onclick = () => { const k = +b.dataset.suppr; if (t.lignes.length > 1 && confirm(`Retirer la ligne « ${t.lignes[k].nom} » ? Ses films retournent dans le bac.`)) { t.lignes.splice(k, 1); sauver(); peindre(); } });
    $("[data-tl-ajout]", vue).onclick = () => { t.lignes.push({ nom: String.fromCharCode(65 + Math.min(25, t.lignes.length - 1)), couleur: COULEURS[t.lignes.length % COULEURS.length], items: [] }); sauver(); peindre(); };
    $("[data-tl-vider]", vue).onclick = () => { if (confirm("Remettre tous les films dans le bac ?")) { t.lignes.forEach(g => { g.items = []; }); sauver(); peindre(); } };
  };
  void ranges;
  peindre();
};
})();
