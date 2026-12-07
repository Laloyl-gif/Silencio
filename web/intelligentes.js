/* Silencio — listes intelligentes : une liste qui se remplit toute seule avec des règles (note, année de visionnage,
   cinéma, personne, genre…). Ses titres sont recalculés après chaque changement de ton profil et enregistrés : la liste
   reste donc à jour partout, y compris sur Letterboxd, IMDb et TMDB. Les listes automatiques « transformées en vraies
   listes » (Vus au cinéma, Vus en 2026…) sont tenues à jour de la même façon. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc, el } = S;

const LIEUX = [["", "N'importe où"], ["cinema", "Au cinéma"], ["imax", "En IMAX"], ["plateforme", "En streaming"], ["maison", "Jamais au cinéma"]];
const TRIS = [["note", "Ta note (classée)"], ["vu", "Vu récemment"], ["annee", "Année de sortie"], ["pred", "Note prédite"]];

// ---- les règles → les titres
S.evaluerRegles = (r = {}, avant = []) => {
  const garder = new Set(avant);
  const besoinMeta = !!(r.genre || r.decennie || r.anneeMin || r.anneeMax || r.pays || r.dureeMax || r.personne);
  const doc = S.moi || {};
  const titres = S.vivants(doc.titres), journal = Object.values(S.vivants(doc.journal));
  const parCle = {};
  for (const e of journal) (parCle[e.cle] = parCle[e.cle] || []).push(e);
  const okVis = e => (!r.vuEn || (e.date || "").startsWith(String(r.vuEn))) && (!r.lieu || r.lieu === "maison" || (r.lieu === "imax" ? e.imax : e.ou?.type === r.lieu))
    && (!r.avec || (e.avec || []).some(a => S.normNom(a) === S.normNom(r.avec))) && (!r.version || e.version === r.version);
  const filtreVis = !!(r.vuEn || (r.lieu && r.lieu !== "maison") || r.avec || r.version);
  const cles = r.source === "watchlist" ? Object.keys(S.vivants(doc.watchlist)) : [...new Set([...Object.keys(titres), ...journal.map(e => e.cle)])];
  let l = cles.filter(c => {
    const t = titres[c] || {}, m = S.info(c) || {}, vis = parCle[c] || [];
    if (besoinMeta && !S.base?.titres?.[c] && !S.infos?.[c]) return garder.has(c);     // fiche pas encore chargée : on ne retire rien
    if (r.source !== "watchlist" && !(t.vu || t.note != null || vis.length)) return false;
    if (r.type && c[0] !== r.type) return false;
    const n = S.noteEff(t);
    if (r.noteMin != null && r.noteMin !== "" && !(n != null && n >= +r.noteMin)) return false;
    if (r.noteMax != null && r.noteMax !== "" && !(n != null && n <= +r.noteMax)) return false;
    if (r.coeur && !t.coeur) return false;
    if (r.genre && !(m.g || []).includes(+r.genre)) return false;
    if (r.decennie && Math.floor((m.a || 0) / 10) * 10 !== +r.decennie) return false;
    if (r.anneeMin && !(m.a >= +r.anneeMin)) return false;
    if (r.anneeMax && !(m.a && m.a <= +r.anneeMax)) return false;
    if (r.pays && !(m.p || []).includes(r.pays)) return false;
    if (r.dureeMax && !(m.r && m.r <= +r.dureeMax)) return false;
    if (r.personne) {
      const id = +r.personne;
      const ids = [...(m.re || []), ...(m.ca || []).slice(0, 10), ...Object.values(m.eq || {}).flat()];
      if (!ids.includes(id)) return false;
    }
    if (r.etiquette && !(t.etiquettes || []).includes(r.etiquette)) return false;
    if (r.lieu === "maison" && vis.some(e => e.ou?.type === "cinema")) return false;
    if (filtreVis && !vis.some(okVis)) return false;
    return true;
  });
  const dernier = c => (parCle[c] || []).reduce((d, e) => (e.date || "") > d ? e.date : d, "");
  const tri = r.tri || "note";
  if (tri === "note") l.sort((a, b) => S.comparerNotes(a, b));
  else if (tri === "vu") l.sort((a, b) => dernier(b).localeCompare(dernier(a)));
  else if (tri === "annee") l.sort((a, b) => ((S.info(a) || {}).a || 0) - ((S.info(b) || {}).a || 0));
  else if (tri === "pred") {
    // triée par note prédite : celles qui manquent sont calculées (le téléphone aussi, dans ce cas-là)
    const manque = l.filter(c => S.complements[c]?.pred == null && /^[mt]:\d+$/.test(c)).slice(0, 250);
    if (manque.length && !S.evaluerRegles.enCours) {
      S.evaluerRegles.enCours = true;
      S.api("/api/complements?calc=1&c=" + manque.join(",")).then(x => { Object.assign(S.complements, x.r || {}); S.evaluerRegles.enCours = false; if (Object.values(x.r || {}).some(v => v.pred != null)) S.majListesAuto(200); }).catch(() => { S.evaluerRegles.enCours = false; });
    }
    l.sort((a, b) => (S.complements[b]?.pred ?? -1) - (S.complements[a]?.pred ?? -1));
  }
  if (+r.limite > 0) l = l.slice(0, +r.limite);
  return l;
};

S.resumeRegles = r => {
  const b = [];
  if (r.source === "watchlist") b.push("dans ta watchlist");
  if (r.type) b.push(r.type === "m" ? "films" : "séries");
  if (r.personne) b.push("avec " + (r.personneNom || S.base?.pers?.[r.personne]?.n || "cette personne"));
  if (r.genre) b.push(S.GENRES[r.genre] || "genre");
  if (r.decennie) b.push(`années ${String(r.decennie).slice(2)}`);
  if (r.anneeMin || r.anneeMax) b.push(`sortis ${r.anneeMin && r.anneeMax ? `de ${r.anneeMin} à ${r.anneeMax}` : r.anneeMin ? `depuis ${r.anneeMin}` : `jusqu'en ${r.anneeMax}`}`);
  if (r.pays) b.push(S.pays(r.pays));
  if (r.noteMin != null && r.noteMin !== "") b.push(`notés ${S.fmtNote(+r.noteMin)} ou plus`);
  if (r.noteMax != null && r.noteMax !== "") b.push(`notés ${S.fmtNote(+r.noteMax)} ou moins`);
  if (r.coeur) b.push("coups de cœur");
  if (r.vuEn) b.push(`vus en ${r.vuEn}`);
  if (r.lieu) b.push((LIEUX.find(x => x[0] === r.lieu) || ["", ""])[1].toLowerCase());
  if (r.version) b.push("en " + r.version);
  if (r.avec) b.push("avec " + r.avec);
  if (r.dureeMax) b.push(`${S.duree(+r.dureeMax)} ou moins`);
  if (r.etiquette) b.push("étiquette " + r.etiquette);
  b.push("triés par " + (TRIS.find(x => x[0] === (r.tri || "note")) || TRIS[0])[1].replace(" (classée)", "").toLowerCase());
  if (+r.limite > 0) b.push(`les ${r.limite} premiers`);
  return b.join(", ");
};

// ---- tenir à jour les listes intelligentes et les listes automatiques devenues vraies listes
let minuterie = null, enCours = false;
S.majListesAuto = (delai = 900) => {
  clearTimeout(minuterie);
  minuterie = setTimeout(async () => {
    if (enCours || !S.moi || !S.base) return;
    enCours = true;
    try {
      for (const [id, l] of Object.entries(S.vivants(S.moi.listes))) {
        let items = null;
        if (l.regles) items = S.evaluerRegles(l.regles, l.items || []);
        else if (l.auto && S.defListeAuto && S.listeAuto) items = S.listeAuto(l.auto);
        if (!items) continue;
        const avant = l.items || [];
        if (items.length === avant.length && items.every((c, i) => c === avant[i])) continue;
        await S.agir("liste", { liste: { id, items }, silencieux: true }, { toast: false, sansRendu: true, sansMaj: true });
      }
    } catch (e) { /* hors ligne : on réessaiera au prochain changement */ }
    enCours = false;
  }, delai);
};

// ---- l'éditeur de règles
S.editerRegles = (id) => {
  const l = id ? S.vivants(S.moi.listes)[id] : null;
  const r = { tri: "note", ...(l?.regles || {}) };
  const T = Object.entries(S.vivants(S.moi.titres));
  const genres = [...new Set(T.flatMap(([c]) => (S.info(c) || {}).g || []))].sort((a, b) => (S.GENRES[a] || "").localeCompare(S.GENRES[b] || ""));
  const decs = [...new Set(T.map(([c]) => Math.floor(((S.info(c) || {}).a || 0) / 10) * 10).filter(Boolean))].sort();
  const pays = [...new Set(T.flatMap(([c]) => (S.info(c) || {}).p || []))].sort((a, b) => S.pays(a).localeCompare(S.pays(b)));
  const ans = [...new Set(Object.values(S.vivants(S.moi.journal)).map(e => e.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  const etiquettes = [...new Set(T.flatMap(([, t]) => t.etiquettes || []))].sort();
  // les personnes que tu as vues au moins deux fois, pour la règle « avec… »
  const cpt = {};
  for (const [c] of T) { const m = S.info(c) || {}; for (const p of new Set([...(m.re || []), ...(m.ca || []).slice(0, 10), ...Object.values(m.eq || {}).flat()])) cpt[p] = (cpt[p] || 0) + 1; }
  const gens = Object.entries(cpt).filter(([, n]) => n >= 2).map(([p, n]) => [p, S.base?.pers?.[p]?.n, n]).filter(x => x[1]).sort((a, b) => b[2] - a[2]).slice(0, 600);
  const notes = Array.from({ length: 20 }, (_, i) => (i + 1) / 2);
  const sel = (k, opts, vide) => `<select class="champ" data-r="${k}"><option value="">${vide}</option>${opts.map(([v, lib]) => `<option value="${esc(v)}" ${String(r[k] ?? "") === String(v) ? "selected" : ""}>${esc(lib)}</option>`).join("")}</select>`;
  const corps = el(`<div class="regles">
    <label class="etiquette" style="margin-top:0">Nom</label><input class="champ" data-nom value="${esc(l?.nom || "")}" placeholder="Mes Lynch préférés">
    <div class="regles-g">
      <label><span>Parmi</span>${sel("source", [["watchlist", "Ta watchlist"]], "Tes titres vus")}</label>
      <label><span>Type</span>${sel("type", [["m", "Films"], ["t", "Séries"]], "Films et séries")}</label>
      <label class="large"><span>Avec la personne</span><input class="champ" data-personne list="regles-gens" value="${esc(r.personneNom || (r.personne ? S.base?.pers?.[r.personne]?.n || "" : ""))}" placeholder="Réalisateur, acteur… (vu au moins 2 fois)"><datalist id="regles-gens">${gens.map(([, n, k]) => `<option value="${esc(n)}">${k} titres</option>`).join("")}</datalist></label>
      <label><span>Note mini</span>${sel("noteMin", notes.map(n => [n, S.fmtNote(n)]), "–")}</label>
      <label><span>Note maxi</span>${sel("noteMax", notes.map(n => [n, S.fmtNote(n)]), "–")}</label>
      <label><span>Genre</span>${sel("genre", genres.map(g => [g, S.GENRES[g] || g]), "Tous")}</label>
      <label><span>Décennie</span>${sel("decennie", decs.map(d => [d, `Années ${String(d).slice(2)}`]), "Toutes")}</label>
      <label><span>Pays</span>${sel("pays", pays.map(p => [p, S.pays(p)]), "Tous")}</label>
      <label><span>Vu en</span>${sel("vuEn", ans.map(a => [a, a]), "N'importe quand")}</label>
      <label><span>Où</span>${sel("lieu", LIEUX.slice(1), "N'importe où")}</label>
      <label><span>Avec qui</span>${sel("avec", S.mesPersonnes().map(p => [p, p]), "Avec ou sans")}</label>
      <label><span>Version</span>${sel("version", [["VO", "VO"], ["VF", "VF"]], "VO ou VF")}</label>
      <label><span>Durée</span>${sel("dureeMax", [[90, "≤ 1 h 30"], [120, "≤ 2 h"], [150, "≤ 2 h 30"]], "Toutes")}</label>
      ${etiquettes.length ? `<label><span>Étiquette</span>${sel("etiquette", etiquettes.map(e => [e, e]), "Toutes")}</label>` : ""}
      <label><span>Trier par</span>${sel("tri", TRIS.slice(1), TRIS[0][1])}</label>
      <label><span>Garder</span>${sel("limite", [[10, "les 10 premiers"], [20, "les 20 premiers"], [50, "les 50 premiers"], [100, "les 100 premiers"]], "tout")}</label>
    </div>
    <label class="interrupteur-l"><input type="checkbox" data-r-coeur ${r.coeur ? "checked" : ""}> Seulement les coups de cœur</label>
    <label class="interrupteur-l"><input type="checkbox" data-privee ${l?.privee ? "checked" : ""}> Privée (pas envoyée sur tes plateformes ni montrée à tes amis)</label>
    <p class="mini" data-apercu></p><div class="rangee regles-apercu" data-apercu-g></div></div>`);
  S.ouvrirModale({ titre: id ? "Règles de la liste" : "Nouvelle liste intelligente", corps, large: true,
    pied: `${id ? `<button class="aj-supprimer" data-suppr>Supprimer</button>` : ""}<button class="bouton principal" data-ok>${id ? "Enregistrer" : "Créer"}</button>` });
  const m = corps.closest(".modale");
  const lire = () => {
    const x = { ...r };
    $$("[data-r]", corps).forEach(s => { const v = s.value; if (v === "") delete x[s.dataset.r]; else x[s.dataset.r] = /^(noteMin|noteMax|genre|decennie|limite|dureeMax|vuEn)$/.test(s.dataset.r) ? +v : v; });
    if (!x.tri) x.tri = "note";
    x.coeur = $("[data-r-coeur]", corps).checked || undefined;
    const nom = $("[data-personne]", corps).value.trim();
    const g = gens.find(([, n]) => S.normNom(n) === S.normNom(nom));
    if (g) { x.personne = +g[0]; x.personneNom = g[1]; } else { delete x.personne; delete x.personneNom; }
    Object.keys(x).forEach(k => x[k] === undefined && delete x[k]);
    return x;
  };
  const apercu = () => {
    const x = lire(), l2 = S.evaluerRegles(x);
    $("[data-apercu]", corps).innerHTML = `<b>${S.pluriel(l2.length, "titre")}</b> — ${esc(S.resumeRegles(x))}`;
    $("[data-apercu-g]", corps).innerHTML = l2.slice(0, 12).map(c => S.vignette(c, { legende: false })).join("");
  };
  $$("select, input", corps).forEach(i => i.addEventListener(i.tagName === "SELECT" || i.type === "checkbox" ? "change" : "input", apercu));
  apercu();
  $("[data-ok]", m).onclick = async () => {
    const x = lire();
    const nom = $("[data-nom]", corps).value.trim() || S.resumeRegles(x).split(", triés")[0].replace(/^./, c => c.toUpperCase()).slice(0, 80) || "Liste intelligente";
    const items = S.evaluerRegles(x);
    const rr = await S.agir("liste", { liste: { id, nom, regles: x, items, classee: (x.tri || "note") === "note", privee: $("[data-privee]", corps).checked } }, { toast: id ? "Règles enregistrées" : `Liste « ${nom} » créée`, sansRendu: true });
    S.fermerModale(); S.majChrome();
    if (!id) S.aller("#/liste/" + rr.modifs[0][1]); else S.rafraichir(true);
  };
  const sup = $("[data-suppr]", m); if (sup) sup.onclick = async () => { await S.agir("suppr_liste", { id }, { toast: "Liste supprimée", sansRendu: true }); S.fermerModale(); S.majChrome(); S.aller("#/listes"); };
};
})();
