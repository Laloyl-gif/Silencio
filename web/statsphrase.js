/* Silencio : tes stats en une phrase.
   « la moyenne des films d'horreur entre 2000 et 2020 avec une courbe », « combien de films au cinéma en 2025 »,
   « mes 10 meilleurs films de Lynch », « les réalisateurs que je note le mieux », « horreur contre comédie depuis 2010 »,
   « heures passées par mois cette année », « au cinéma contre en streaming »…
   Le résultat (chiffres, courbe, classement) s'affiche tout de suite ; il peut être épinglé dans tes Stats. */
(() => {
const S = window.Silencio;
const { $, $$, esc } = S;
const norm = s => ` ${String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, " ").replace(/[?!.,;:]/g, " ").replace(/\s+/g, " ").trim()} `;
const moyenne = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

const INTENTION = /\b(moyennes?|combien|nombre|total|heures?|temps|courbes?|evolution|graphiques?|graphe|stats?|statistiques?|classement|top|meilleurs?|meilleures?|pires?|contre|versus|vs|compar\w*|repartition|par (an|annees?|decennies?|genres?|realisat\w*|acteurs?|actrices?|pays|mois|cinemas?|compagnons?|jours?|langues?)|que je note|depenses?|note moyenne)\b/;

const GENRES = [[27, ["horreur", "horrifiques?", "epouvante"]], [35, ["comedies?", "comiques?"]], [18, ["drames?", "dramatiques?"]], [878, ["science fiction", "sf", "science-fiction"]],
  [53, ["thrillers?"]], [16, ["animation", "animes?", "dessins? animes?"]], [99, ["documentaires?", "docus?"]], [10749, ["romances?", "romantiques?"]], [10752, ["guerre"]],
  [37, ["westerns?"]], [28, ["action"]], [12, ["aventures?"]], [80, ["policiers?", "polars?", "crime"]], [14, ["fantastiques?", "fantasy"]], [36, ["historiques?", "histoire"]],
  [10402, ["musicals?", "comedies? musicales?", "musique"]], [9648, ["mysteres?"]], [10751, ["familiaux", "familial", "famille"]]];
const DIMS_MOTS = [[/par (annee|an) de (visionnage|vision)|par annee vue/, "annee_vue"], [/par mois/, "mois_vue"], [/par (decennie|decennies)/, "decennie"], [/par (annee|annees|an)\b/, "annee"],
  [/par genres?/, "genre"], [/par realisat\w*/, "real"], [/par (acteur|actrice)s?/, "acteur"], [/par pays/, "pays"], [/par cinemas?/, "cinema"],
  [/par (compagnon|personne|ami)s?|avec qui/, "avec"], [/par jours?/, "jour"], [/par langues?/, "langue"], [/par (plateforme|support)s?/, "plateforme"]];
const CIBLES = [[/realisat\w*|cineastes?/, "real"], [/acteurs?|actrices?|comediens?/, "acteur"], [/genres?/, "genre"], [/pays/, "pays"], [/decennies?/, "decennie"],
  [/cinemas?|salles?/, "cinema"], [/compagnons?|amis?|personnes avec/, "avec"], [/annees?/, "annee"], [/compositeurs?/, "musique"], [/scenaristes?/, "scen"]];

// les filtres d'un morceau de phrase : chaque filtre a un « genre » (pour les comparaisons, un filtre de période ou
// de lieu écrit d'un seul côté vaut pour les deux)
function filtres(t) {
  const f = [], prendre = (re, fn) => { const m = t.match(re); if (!m) return; t = t.replace(re, " "); fn(m); };
  const an = +S.aujourdhui().slice(0, 4);
  const vis = (lib, test, k = "vision") => f.push({ k, lib, vis: true, test });
  const tit = (lib, test, k) => f.push({ k, lib, test });
  prendre(/\b(au |en )?(cinema|cine|en salle|salle)s?\b/, () => vis("au cinéma", r => r.ou?.type === "cinema", "lieu"));
  prendre(/\b(en |sur (les |une )?)?(streaming|plateformes?)\b/, () => vis("en streaming", r => r.ou?.type === "plateforme", "lieu"));
  prendre(/\b(en )?imax\b/, () => vis("en IMAX", r => r.imax, "lieu"));
  prendre(/\b(en )?vo(st)?\b/, () => vis("en VO", r => r.version === "VO", "version"));
  prendre(/\b(en )?vf\b/, () => vis("en VF", r => r.version === "VF", "version"));
  prendre(/\b(revus?|revues?)\b/, () => vis("revus", r => r.revision, "revu"));
  prendre(/\bcoups? de c(oe|œ)ur\b/, () => tit("coups de cœur", r => r.coeur, "coeur"));
  if (/\bseries?\b/.test(t)) { t = t.replace(/\bseries?\b/, " "); tit("séries", r => r.m?.ty === "t", "type"); }
  else if (/\bfilms?\b/.test(t) && !/\bfilms? de \w/.test(t)) tit("films", r => r.m?.ty !== "t", "type");
  // années de sortie ou de visionnage
  const vusAvant = re => new RegExp(`\\b(vus?|vues|regardes?|visionnes?)\\s+${re.source}`);
  prendre(vusAvant(/entre (\d{4}) et (\d{4})/), m => vis(`vus entre ${m[2]} et ${m[3]}`, r => r.date && +r.date.slice(0, 4) >= +m[2] && +r.date.slice(0, 4) <= +m[3], "periode_v"));
  prendre(/\b(?:sortis? )?entre (\d{4}) et (\d{4})\b/, m => tit(`sortis entre ${m[1]} et ${m[2]}`, r => r.m?.a >= +m[1] && r.m?.a <= +m[2], "periode_s"));
  prendre(vusAvant(/depuis (\d{4})/), m => vis(`vus depuis ${m[2]}`, r => r.date && +r.date.slice(0, 4) >= +m[2], "periode_v"));
  prendre(/\b(?:sortis? )?depuis (\d{4})\b/, m => tit(`sortis depuis ${m[1]}`, r => r.m?.a >= +m[1], "periode_s"));
  prendre(/\b(?:sortis? )?(?:avant) (\d{4})\b/, m => tit(`sortis avant ${m[1]}`, r => r.m?.a < +m[1], "periode_s"));
  prendre(/\b(?:sortis? )?(?:apres) (\d{4})\b/, m => tit(`sortis après ${m[1]}`, r => r.m?.a > +m[1], "periode_s"));
  prendre(/\b(?:des )?annees (19|20)?(\d)0\b/, m => { const d = +`${m[1] || (+m[2] < 3 ? "20" : "19")}${m[2]}0`; tit(`des années ${String(d).slice(2)}`, r => r.m?.a >= d && r.m?.a < d + 10, "periode_s"); });
  prendre(/\bsortis? en (\d{4})\b/, m => tit(`sortis en ${m[1]}`, r => r.m?.a === +m[1], "periode_s"));
  prendre(/\bcette annee\b/, () => vis(`vus en ${an}`, r => r.date?.startsWith(String(an)), "periode_v"));
  prendre(/\bl (an|annee) derni\w*\b/, () => vis(`vus en ${an - 1}`, r => r.date?.startsWith(String(an - 1)), "periode_v"));
  prendre(/\bce mois\w*\b/, () => { const m0 = S.aujourdhui().slice(0, 7); vis("ce mois-ci", r => r.date?.startsWith(m0), "periode_v"); });
  prendre(/\b(?:vus? )?en (\d{4})\b/, m => vis(`vus en ${m[1]}`, r => r.date?.startsWith(m[1]), "periode_v"));
  // notes
  prendre(/\bnotes? (?:au moins |plus de |>= ?)?(\d+(?:[.,]5)?) ?(?:\+|et plus|ou plus)\b|\bnotes? au moins (\d+(?:[.,]5)?)\b/, m => { const v = parseFloat((m[1] || m[2]).replace(",", ".")); tit(`notés ${S.fmtNote(v)}+`, r => (r.note ?? -1) >= v, "note"); });
  // genres
  for (const [id, mots] of GENRES) prendre(new RegExp(`\\b(?:d |de |des )?(?:films? )?(?:d )?(${mots.join("|")})\\b`), () => tit((S.GENRES[id] || "").toLowerCase(), r => (r.m?.g || []).includes(id), "genre"));
  // compagnons (amis Silencio et noms saisis à la main)
  const noms = new Map();
  for (const [id, a] of Object.entries(S.amis || {})) noms.set(norm((a.profil?.nom || id).split(" ")[0]).trim(), [id, a.profil?.nom || id]);
  for (const j of Object.values(S.vivants(S.moi.journal))) for (const a of j.avec || []) if (!S.amis?.[a]) noms.set(norm(a).trim(), [a, a]);
  for (const [n, [id, lib]] of noms) if (n && t.includes(` avec ${n} `)) { t = t.replace(` avec ${n} `, " "); vis(`avec ${lib}`, r => (r.avec || []).includes(id), "avec"); }
  // des personnes : « de Spielberg avec Tom Hanks », « de Lynch sans Kyle MacLachlan », « réalisés par Villeneuve »
  // (plusieurs à la fois ; un nom peut tenir en 1 à 3 mots ; si plusieurs personnes portent ce nom, la plus présente
  // dans tes films gagne)
  const { index, compte } = indexPersonnes();
  const CONNECTEURS = /^(de|d|par|avec|et|sans|realises?|realisees?|joues?|ecrits?|composes?)$/;
  const mots = t.trim().split(/\s+/).filter(Boolean);
  const garde = [];
  for (let i = 0; i < mots.length; i++) {
    const m0 = mots[i];
    if (!CONNECTEURS.test(m0) || i + 1 >= mots.length) { garde.push(m0); continue; }
    let j = i + 1;
    if (mots[j] === "par") j++;                       // « réalisés par »
    let trouve = null;
    for (let n = 3; n >= 1 && !trouve; n--) {
      const nom = mots.slice(j, j + n).join(" ");
      if (n === 1 && (nom.length < 3 || MOTS_VIDES.has(nom))) continue;
      const ids = index.get(nom);
      if (ids?.length) trouve = { n, ids };
    }
    if (!trouve) { garde.push(m0); continue; }
    const meilleur = trouve.ids.slice().sort((a, b) => (compte.get(b) || 0) - (compte.get(a) || 0))[0];
    const pers = S.base?.pers || {}, nomP = pers[meilleur]?.n || String(meilleur);
    const sans = m0 === "sans";
    tit(`${sans ? "sans" : "avec"} ${nomP}`, r => { const a = [...(r.m?.re || []), ...(r.m?.ca || []), ...Object.values(r.m?.eq || {}).flat()].includes(meilleur); return sans ? !a : a; }, "personne_" + meilleur);
    i = j + trouve.n - 1;
  }
  t = ` ${garde.join(" ")} `;
  return { f, reste: t };
}

// ---- v49 : les personnes de tes films, retrouvables par leur nom (entier, nom de famille, prénom + nom)
const MOTS_VIDES = new Set(["les", "des", "une", "plus", "moins", "mes", "films", "film", "courbe", "moyenne", "series", "serie", "notes", "note", "tout", "tous", "ans", "annee", "annees", "mois", "cinema"]);
let idxMemo = null;
function indexPersonnes() {
  const pers = S.base?.pers || {}, titres = S.base?.titres || {};
  const cleM = Object.keys(pers).length + "|" + Object.keys(titres).length;
  if (idxMemo?.cle === cleM) return idxMemo;
  const index = new Map(), compte = new Map();
  const vus = new Set(Object.entries(S.vivants(S.moi?.titres || {})).filter(([, t]) => t.vu || t.note != null).map(([c]) => c));
  for (const [c, m] of Object.entries(titres)) {
    if (!vus.has(c)) continue;
    for (const i of [...(m.re || []), ...(m.ca || []).slice(0, 8), ...Object.values(m.eq || {}).flat()]) compte.set(i, (compte.get(i) || 0) + 1);
  }
  const ajout = (k, id) => { if (!k) return; const l = index.get(k) || []; if (!l.includes(id)) l.push(id); index.set(k, l); };
  for (const [id, p] of Object.entries(pers)) {
    const w = norm(p.n).trim().split(" ").filter(Boolean);
    if (!w.length) continue;
    ajout(w.join(" "), +id);                                   // « tom hanks »
    ajout(w[w.length - 1], +id);                               // « hanks »
    if (w.length > 2) ajout(w.slice(-2).join(" "), +id);       // « del toro »
  }
  idxMemo = { cle: cleM, index, compte, mots: new Set([...index.keys()].flatMap(k => k.split(" "))) };
  return idxMemo;
}
// ---- v49 : fautes de frappe. « moyenn des film de spilberg » → « moyenne des film de spielberg » : chaque mot
// inconnu est remplacé par le mot connu le plus proche (vocabulaire des stats, genres, noms de tes films)
const VOCAB = ("moyenne moyennes combien nombre total heures temps courbe courbes evolution graphique graphe stats statistiques classement top " +
  "meilleurs meilleures meilleur pires pire preferes contre versus compare comparaison repartition par annee annees decennie decennies genre genres " +
  "realisateur realisateurs realisatrice realisatrices acteur acteurs actrice actrices pays mois cinema cinemas salle compagnon compagnons jour jours " +
  "langue langues plateforme plateformes depenses note notes noter films film series serie avec sans entre depuis avant apres sortis sorti vus vues " +
  "revus coups coeur streaming imax cette derniere dernier horreur comedie comedies drame drames thriller thrillers animation documentaire documentaires " +
  "romance romances guerre western westerns action aventure aventures policier policiers fantastique historique musique musical mystere familial " +
  "science fiction ecart imdb compositeur compositeurs scenariste scenaristes mieux moins bien que je mes les des de du la le une un mon ma").split(" ");
function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
S.corrigerPhrase = q => {
  const { mots } = indexPersonnes();
  const connus = new Set([...VOCAB, ...mots]);
  const corrections = [];
  const t = norm(q).trim().split(" ").map(w => {
    if (w.length < 4 || connus.has(w) || /^\d+$/.test(w)) return w;
    let best = null, bd = 9;
    const max = w.length <= 5 ? 1 : 2;
    for (const c of connus) {
      if (Math.abs(c.length - w.length) > max || (c[0] !== w[0] && c[1] !== w[1])) continue;
      const dd = distance(w, c);
      if (dd < bd || (dd === bd && VOCAB.includes(c))) { bd = dd; best = c; }
      if (bd === 1 && VOCAB.includes(best)) break;
    }
    if (best && bd <= max) { corrections.push([w, best]); return best; }
    return w;
  }).join(" ");
  return { texte: t, corrections };
};

// v49 : propositions pendant qu'on tape une question de stats : les noms de tes films qui commencent par le dernier
// mot tapé (les plus présents d'abord), et des questions toutes prêtes quand le champ est vide
S.suggestionsStats = q => {
  const t = norm(q).trim();
  if (!t) {
    const { compte } = indexPersonnes(), pers = S.base?.pers || {};
    const reals = Object.values(S.base?.titres || {}).flatMap(m => m.re || []);
    const top = [...new Set(reals)].filter(i => pers[i]).sort((a, b) => (compte.get(b) || 0) - (compte.get(a) || 0))[0];
    return [top ? `moyenne des films de ${pers[top].n}` : "", "mes 10 meilleurs films", "nombre de films par année", "moyenne par décennie",
      "horreur contre comédie", "heures passées par mois cette année", "les réalisateurs que je note le mieux"].filter(Boolean).map(x => ({ q: x, lib: x }));
  }
  const mots = t.split(" "), dernier = mots[mots.length - 1];
  if (dernier.length < 3) return [];
  const { index, compte } = indexPersonnes(), pers = S.base?.pers || {};
  const ids = new Set();
  for (const [k, l] of index) if (k.split(" ").some(w => w.startsWith(dernier))) l.forEach(i => ids.add(i));
  const avant = q.replace(/\S+\s*$/, "");
  return [...ids].sort((a, b) => (compte.get(b) || 0) - (compte.get(a) || 0)).slice(0, 6).filter(i => compte.get(i))
    .map(i => ({ q: avant + pers[i].n + " ", lib: pers[i].n, sous: S.pluriel(compte.get(i) || 0, "film") }));
};

// lit la phrase ; null si ce n'est pas une question de stats
S.statsPhrase = q => {
  const corr = S.base ? S.corrigerPhrase(q) : { texte: q, corrections: [] };
  const t0 = norm(corr.texte);
  if (!INTENTION.test(t0)) return null;
  let t = t0;
  const r = { phrase: q.trim(), mesure: "moy_note", dim: null, classement: null, compris: [], corrections: corr.corrections };
  // ce qu'on mesure
  if (/\b(combien|nombre)\b/.test(t)) r.mesure = "nb";
  else if (/\b(heures?|temps)\b/.test(t)) r.mesure = "heures";
  else if (/\b(depenses?|argent|euros?|prix)\b/.test(t)) r.mesure = "prix_tot";
  else if (/\becart\b/.test(t)) r.mesure = "ecart";
  else if (/\bimdb\b/.test(t)) r.mesure = "moy_imdb";
  // classement : « mes 10 meilleurs films », « les réalisateurs que je note le mieux », « top 5 genres »
  const mTop = t.match(/\b(?:top|mes|les)?\s*(\d+)?\s*(meilleurs?|meilleures?|pires?|preferes?|top|classement)\b/) || t.match(/\bque je note le (mieux|moins bien)\b/);
  if (mTop) {
    const n = +((t.match(/\b(?:top )?(\d{1,2})\b(?! ?(?:et|\d))/) || [])[1]) || 10;
    const sens = /pires?|moins bien/.test(t) ? 1 : -1;
    const cible = (CIBLES.find(([re]) => re.test(t)) || [null, "film"])[1];
    r.classement = { n: Math.min(50, n), sens, cible };
    t = t.replace(/\b(top|mes|les|meilleurs?|meilleures?|pires?|preferes?|classement|que je note le (mieux|moins bien))\b/g, " ");
    for (const [re] of CIBLES) t = t.replace(re, " ");
    t = t.replace(/\b\d{1,2}\b(?! ?(?:et|\d))/, " ");
  }
  // regroupement : « par année », « par genre »… ; une courbe sans précision suit les années
  for (const [re, d] of DIMS_MOTS) if (re.test(t)) { r.dim = d; t = t.replace(re, " "); break; }
  const veutCourbe = /\b(courbes?|evolution|graphiques?|graphe)\b/.test(t);
  t = t.replace(/\b(la |une |avec une |en )?(moyennes?|note moyenne|combien|nombre|total|heures?|temps passe|courbes?|evolution|graphiques?|graphe|stats?|statistiques?|de|des|du|les|la|le|mes|ma|mon|j ai|ai je|vus?|vues|films? que)\b/g, m => /\b(de|des|du|vus?|vues)\b/.test(m) ? m : " ");
  // comparaison : « horreur contre comédie »
  const morceaux = t.split(/\b(?:contre|versus|vs|face a|compare(?:e|s)? (?:a|avec))\b/);
  const parts = morceaux.map(filtres);
  if (parts.length > 1) {
    // ce qui n'est écrit que d'un côté (période, lieu, type…) vaut pour les deux, sauf ce qui oppose les deux côtés
    const kinds = parts.map(p => new Set(p.f.map(x => x.k)));
    for (const [i, p] of parts.entries()) for (const x of p.f) for (const [j, q2] of parts.entries()) if (j !== i && !kinds[j].has(x.k) && !kinds[i].has("_" + x.k)) { q2.f.push({ ...x, commun: true }); }
  }
  r.series = parts.map((p, i) => ({ nom: p.f.filter(x => !x.commun).map(x => x.lib).join(", ") || (parts.length > 1 ? `Côté ${i + 1}` : "Tout"), filtres: p.f }));
  if (parts.length > 1) {
    // dédoublonne les filtres recopiés (même libellé)
    for (const s of r.series) s.filtres = s.filtres.filter((x, i, l) => l.findIndex(y => y.lib === x.lib) === i);
  }
  r.compris = [...new Set(r.series.flatMap(s => s.filtres.map(x => x.lib)))];
  if (!r.dim && veutCourbe) r.dim = r.series.some(s => s.filtres.some(x => x.k === "periode_s")) ? "annee" : "annee_vue";
  if (!r.dim && !r.classement && !r.compris.length && !/\bmoyenne|combien|nombre|heures?\b/.test(t0)) return null;
  return r;
};

// les lignes (titres et visionnages) d'une série de filtres
function lignes(filtresS) {
  const d = S.stats.donnees();
  const visF = filtresS.filter(x => x.vis), titF = filtresS.filter(x => !x.vis);
  const V = d.V.filter(v => visF.every(x => x.test(v)) && titF.every(x => x.test(v)));
  let T;
  if (visF.length) { const cles = new Set(V.map(v => v.cle)); T = d.T.filter(t => cles.has(t.cle)); }
  else T = d.T.filter(t => titF.every(x => x.test(t)));
  return { T, V };
}

const COUL = () => S.COULEURS || ["#fff", "#4d5ef2", "#e3b341", "#5fb987"];
const fmtMes = (mes, v) => v == null || isNaN(v) ? "–" : mes === "nb" ? S.fmtNombre(Math.round(v)) : mes === "heures" ? `${S.fmtNombre(Math.round(v))} h` : mes === "prix_tot" ? `${S.fmtNombre(Math.round(v))} €` : S.fmtNote(Math.round(v * 100) / 100);
const LIB_MES = { moy_note: "ta moyenne", nb: "titres", heures: "heures", prix_tot: "dépensés", ecart: "écart avec IMDb", moy_imdb: "moyenne IMDb" };

// affiche le résultat dans une zone ; o.epingler : bouton pour le garder dans tes Stats
S.afficherStatsPhrase = (zone, r, o = {}) => {
  if (!S.base) { zone.innerHTML = S.chargement(); S.chargerBase().then(() => S.afficherStatsPhrase(zone, r, o)).catch(() => {}); return; }
  const St = S.stats, G = S.graph, MES = St.MES;
  const series = r.series.map((s, i) => ({ ...s, ...lignes(s.filtres), couleur: COUL()[i % COUL().length] }));
  const vision = r.dim && St.DIMS[r.dim]?.vis;
  const mesF = rows => MES[r.mesure].f(rows);
  const tete = `${r.corrections?.length ? `<p class="mini discret sp-corr">Compris : ${r.corrections.map(([a, b]) => `${esc(a)} → <b>${esc(b)}</b>`).join(", ")}</p>` : ""}<div class="sp-tete"><div class="sp-compris">${r.compris.map(c => `<span>${esc(c)}</span>`).join("") || "<span>tout ton journal</span>"}</div>${o.epingler !== false ? `<button class="lien" data-sp-epingler>Épingler dans tes Stats</button>` : ""}</div>`;
  const chiffres = `<div class="sp-chiffres">${series.map(s => `<div class="sp-serie" style="--c:${s.couleur}">${series.length > 1 ? `<span class="sp-nom">${esc(s.nom)}</span>` : ""}
    <b>${fmtMes(r.mesure, mesF(r.mesure === "prix_tot" ? s.V : s.T))}</b><small>${LIB_MES[r.mesure] || MES[r.mesure].lib}</small>
    ${r.mesure !== "nb" ? `<em>${S.pluriel(s.T.length, "titre")}</em>` : `<em>${s.T.length ? `moyenne ${fmtMes("moy_note", MES.moy_note.f(s.T))}` : ""}</em>`}</div>`).join("")}</div>`;
  zone.innerHTML = `<div class="sp-carte">${tete}${chiffres}<div data-sp-graph></div></div>`;
  const g = $("[data-sp-graph]", zone);
  if (r.classement && r.classement.cible === "film") {
    // les films, classés
    const l = series[0].T.filter(t => t.note != null).sort((a, b) => r.classement.sens * (a.note - b.note) || (b.m?.ir || 0) - (a.m?.ir || 0)).slice(0, r.classement.n);
    g.innerHTML = l.length ? `<div class="lignes sp-top">${l.map((t, i) => `<a class="ligne" href="#/titre/${t.cle}"><span class="rang">${i + 1}</span>${S.affiche(t.m || {}, { taille: "w92" })}<div class="corps"><b>${esc(S.nomTitre(t.m))}</b><span>${t.m?.a || ""}</span></div><span class="note-txt">${S.fmtNote(t.note)}</span></a>`).join("")}</div>` : S.vide("Aucun titre noté");
  } else if (r.classement) {
    // des groupes classés (réalisateurs, genres…) : au moins 2 titres chacun
    const min = ["real", "acteur", "musique", "scen"].includes(r.classement.cible) ? 2 : 1;
    const gr = St.grouper(series[0].T, r.classement.cible, 500, min).map(([v, rows]) => ({ v, rows, val: mesF(rows) })).filter(x => x.val != null);
    gr.sort((a, b) => r.classement.sens * (a.val - b.val) || b.rows.length - a.rows.length);
    const dim = St.DIMS[r.classement.cible];
    G.barresH(g, gr.slice(0, r.classement.n).map(x => ({ lib: dim.libelle ? dim.libelle(x.v) : String(x.v), v: x.val, txt: fmtMes(r.mesure, x.val), sous: S.pluriel(x.rows.length, "titre"),
      lien: dim.pers ? `#/personne/${x.v}` : null })), { format: v => fmtMes(r.mesure, v) });
  } else if (r.dim) {
    const dim = St.DIMS[r.dim];
    if (dim.num || dim.temps) {
      // décennies, mois de l'année, jours : des catégories dans l'ordre (pas une échelle continue)
      const cat = !dim.temps && !!dim.libelle;
      const pts = series.map(s => {
        const gr = St.grouper(vision ? s.V : s.T, r.dim, 500, 1);
        return { nom: s.nom, couleur: s.couleur, relier: true, points: gr.map(([v, rows]) => ({ x: dim.temps ? +new Date(v + "-15") : cat ? (dim.libelle ? dim.libelle(v) : String(v)) : v, y: mesF(rows), lib: `${dim.libelle ? dim.libelle(v) : v} : ${fmtMes(r.mesure, mesF(rows))}`, info: `<div class="l">${S.pluriel(rows.length, "titre")}</div>` })).filter(p => p.y != null) };
      });
      g.innerHTML = (series.length > 1 ? G.legende(pts) : "") + "<div></div>";
      requestAnimationFrame(() => G.points(g.lastElementChild, { series: pts, x: cat ? { type: "cat", titre: dim.lib, domaine: [...new Set(pts.flatMap(p => p.points).map(p => p.x))] } : { type: dim.temps ? "temps" : "num", titre: dim.lib, format: dim.temps ? null : d3.format("d") },
        y: { titre: MES[r.mesure].lib, ...(MES[r.mesure].note ? { domaine: [0, 10] } : {}) }, hauteur: 260 }));
    } else {
      g.innerHTML = series.map(s => `<div class="sp-bh">${series.length > 1 ? `<h4>${esc(s.nom)}</h4>` : ""}<div></div></div>`).join("");
      series.forEach((s, i) => { const gr = St.grouper(vision ? s.V : s.T, r.dim, 15, 1).map(([v, rows]) => ({ lib: dim.libelle ? dim.libelle(v) : String(v), v: mesF(rows), txt: fmtMes(r.mesure, mesF(rows)), sous: S.pluriel(rows.length, "titre") })).filter(x => x.v != null);
        G.barresH($$(".sp-bh > div", g)[i], gr, { format: v => fmtMes(r.mesure, v) }); });
    }
  } else {
    // v49 : sans regroupement, les titres concernés, du mieux noté au moins bien (avec ta note et celle d'IMDb)
    const tout = series.map(s => s.T.slice().sort((a, b) => (b.note ?? -1) - (a.note ?? -1) || (b.m?.ir || 0) - (a.m?.ir || 0)));
    const LIM = 60;
    g.innerHTML = tout.some(l => l.length) ? `<div class="sp-films">${tout.map((l, i) => `<div>${series.length > 1 ? `<h4>${esc(series[i].nom)}</h4>` : ""}<div class="lignes">${l.slice(0, LIM).map(t => S.ligneTitre(t.cle, { glisse: false,
      droite: `${t.m?.ir ? `<span class="mini discret">IMDb ${S.fmtNote(t.m.ir)}</span>` : ""}${t.note != null ? `<span class="note-txt">${S.fmtNote(t.note)}</span>` : `<span class="etat-txt">vu</span>`}` })).join("")}</div>${l.length > LIM ? `<p class="mini discret">Et ${l.length - LIM} autres.</p>` : ""}</div>`).join("")}</div>` : "";
    // un petit graphique quand ça a du sens : ta note dans le temps (année de sortie)
    if (series.length === 1 && tout[0].filter(t => t.note != null && t.m?.a).length >= 4) {
      const pts = tout[0].filter(t => t.note != null && t.m?.a).map(t => ({ x: t.m.a, y: t.note, lib: `${S.nomTitre(t.m)} (${t.m.a}) : ${S.fmtNote(t.note)}` }));
      const gz = document.createElement("div"); gz.className = "sp-nuage"; g.prepend(gz);
      requestAnimationFrame(() => G.points(gz, { series: [{ nom: "Tes notes", couleur: COUL()[0], points: pts }], x: { type: "num", titre: "Année de sortie", format: d3.format("d") }, y: { titre: "Ta note", domaine: [0, 10] }, hauteur: 200 }));
    }
  }
  const ep = $("[data-sp-epingler]", zone);
  if (ep) ep.onclick = async () => { await S.agir("graphique", { graphique: { titre: r.phrase, phrase: r.phrase, large: true } }, { toast: "Épinglé dans tes Stats", sansRendu: true }); ep.remove(); };
};
})();
