/* Silencio : la fenêtre d'ajout (et de modification) d'un titre de ta watchlist : humeurs, priorité, conseillé par,
   raison. Tout est facultatif ; « Ajouter » suffit. */
(() => {
const S = window.Silencio;
const { $, $$, esc, el } = S;

S.fenetreWatchlist = (cle) => {
  const ex = S.vivants(S.moi.watchlist)[cle];
  const edition = !!ex;
  const m = S.info(cle) || {};
  const etat = { humeurs: S.humeursDe(ex), prio: S.rangPrio(ex) < 9 ? S.rangPrio(ex) : 0, conseils: S.conseilsDe(ex), note: ex?.note || "" };
  const prenomsAmis = Object.values(S.amis || {}).map(a => (a.profil?.nom || "").split(" ")[0]).filter(Boolean);
  // tes amis, tes compagnons, les critiques/vidéastes que tu suis, et tous ceux déjà cités dans ta watchlist
  const dejaCites = Object.values(S.vivants(S.moi.watchlist)).flatMap(w => S.conseilsDe(w));
  const gens = [...new Set([...prenomsAmis, ...S.mesPersonnes(), ...S.CONSEILLERS_DEFAUT, ...dejaCites, ...etat.conseils].map(S.nomCanonique))];
  const corps = el(`<div class="fwl"><div class="fwl-film">${S.affiche(m, { taille: "w92" })}<div><b>${esc(S.nomTitre(m))}</b><span>${[m.a, m.r ? S.duree(m.r) : ""].filter(Boolean).join(" · ")}</span></div></div>
    <h4>Humeur</h4><div class="aj-tags" data-humeurs></div>
    <h4>Priorité</h4><div class="segments" data-prio><button data-v="0">Aucune</button><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div>
    <h4>Conseillé par</h4><div class="aj-tags" data-conseil></div>
    <h4>Pourquoi</h4><input class="champ" data-raison maxlength="120" placeholder="vu la bande-annonce, pour un dimanche pluvieux…" value="${esc(etat.note)}"></div>`);
  const pied = `<div class="pied-question">${edition ? `<button class="bouton" data-retirer>Retirer</button>` : ""}<button class="bouton principal" data-ok>${edition ? "Enregistrer" : "Ajouter à ta watchlist"}</button></div>`;
  const mo = S.ouvrirModale({ titre: edition ? "Dans ta watchlist" : "Ajouter à ta watchlist", corps, pied });
  const peindreHumeurs = () => {
    const toutes = [...new Set([...S.mesHumeurs(), ...etat.humeurs])];
    $("[data-humeurs]", corps).innerHTML = toutes.map(h => `<button class="${etat.humeurs.includes(h) ? "actif" : ""}" data-h="${esc(h)}">${esc(h)}</button>`).join("") + `<button data-nouvelle>+ Nouvelle</button>`;
    $$("[data-h]", corps).forEach(b => b.onclick = () => { const h = b.dataset.h; etat.humeurs = etat.humeurs.includes(h) ? etat.humeurs.filter(x => x !== h) : [...etat.humeurs, h]; peindreHumeurs(); });
    $("[data-nouvelle]", corps).onclick = async () => {
      const n = ((await S.saisir("Nouvelle humeur", "", "film du dimanche, à voir en VO…")) || "").trim().slice(0, 30);
      if (!n) return;
      if (!S.mesHumeurs().includes(n)) await S.agir("profil", { champs: { reglages: { humeurs: [...S.mesHumeurs(), n] } } }, { toast: false, sansAnnuler: true, sansRendu: true });
      etat.humeurs = [...new Set([...etat.humeurs, n])]; peindreHumeurs();
    };
  };
  const peindrePrio = () => $$("[data-prio] button", corps).forEach(b => b.classList.toggle("actif", +b.dataset.v === etat.prio));
  $$("[data-prio] button", corps).forEach(b => b.onclick = () => { etat.prio = +b.dataset.v; peindrePrio(); });
  // conseillé par : plusieurs personnes possibles, et « + Quelqu'un d'autre » pour en ajouter
  const peindreConseil = () => {
    $("[data-conseil]", corps).innerHTML = gens.map(g => `<button class="${etat.conseils.includes(g) ? "actif" : ""}" data-g="${esc(g)}">${esc(g)}</button>`).join("") + `<button data-autre>+ Quelqu'un d'autre</button>`;
    $$("[data-g]", corps).forEach(b => b.onclick = () => { const g = b.dataset.g; etat.conseils = etat.conseils.includes(g) ? etat.conseils.filter(x => x !== g) : [...etat.conseils, g]; peindreConseil(); });
    $("[data-autre]", corps).onclick = async () => {
      const n = S.nomCanonique(((await S.saisir("Conseillé par", "", "un prénom, un critique, une émission…")) || "").trim().slice(0, 40));
      if (!n) return;
      if (!gens.includes(n)) gens.push(n);
      if (!etat.conseils.includes(n)) etat.conseils.push(n);
      peindreConseil();
    };
  };
  peindreHumeurs(); peindrePrio(); peindreConseil();
  $("[data-ok]", mo).onclick = async () => {
    const d = { cle, humeurs: etat.humeurs, prio: etat.prio, conseils: etat.conseils, note: $("[data-raison]", corps).value.trim() };
    S.fermerModale();
    if (edition) await S.agir("watchlist_details", d, { toast: "Watchlist modifiée" });
    else await S.agir("watchlist", { ...d, val: true }, { toast: "Ajouté à ta watchlist" });
  };
  const ret = $("[data-retirer]", mo);
  if (ret) ret.onclick = async () => { S.fermerModale(); await S.agir("watchlist", { cle, val: false }, { toast: "Retiré de ta watchlist" }); };
};
})();
