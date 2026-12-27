/* Silencio — moteur de statistiques, page Stats, labo de graphiques, « Ton année ». */
(function () {
"use strict";
const S = window.Silencio, St = S.stats = {}, G = S.graph;
const { $, $$, esc, ico, el } = S;
const moyenne = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const mediane = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };

// le nom lisible d'un type de film (genre, thème, genre × époque, notoriété, cinéphile…)
S.nomTypeFilm = x => {
  const NIV = { bas: "public < 6", moyen: "public 6-6,8", bon: "public 6,8-7,4", tres_bon: "public 7,4-8", excellent: "public 8+" };
  const CIN = { fort: "Films de cinéphiles", modere: "Films plutôt cinéphiles", grand_public: "Films grand public", neutre: "IMDb et Letterboxd d'accord" };
  const NOT = { confidentiel: "Films confidentiels", peu_connu: "Films peu connus", connu: "Films connus", blockbuster: "Très gros films" };
  const un = (f, p, n) => f === "genre" ? (S.GENRES[p] || p) : f === "decennie" ? `années ${String(p).slice(2)}` : f === "niveau" ? (NIV[p] || p) : f === "notoriete" ? (NOT[p] || p) : f === "cinephile" ? (CIN[p] || p) : (n && n !== p ? n : p);
  if (x.famille.includes("*")) return String(x.id).split("|").map((p, k) => un(x.famille.split("*")[k], p, String(x.nom || "").split("|")[k])).join(" · ");
  return un(x.famille, x.id, x.nom);
};
// ------------------------------------------------------------------ lignes de données
/* Pour un profil : T = une ligne par titre vu (note actuelle), V = une ligne par visionnage du journal. */
St.donnees = (pid) => {
  const doc = S.docDe(pid); if (!doc) return { T: [], V: [] };
  const cleCache = `${pid || "moi"}|${S.version}|${Object.keys(S.base?.titres || {}).length}`;
  S.statsCache = S.statsCache || {};
  if (S.statsCache[cleCache]) return S.statsCache[cleCache];
  const metas = S.base?.titres || {};
  const series = S.vivants(doc.series);
  const parTitre = {};
  const V = [];
  for (const [id, e] of Object.entries(S.vivants(doc.journal))) {
    if (!e.cle) continue;
    const m = metas[e.cle]; const t = doc.titres?.[e.cle];
    const v = { id, p: pid, cle: e.cle, m, date: e.date, note: e.note ?? (t && !t.x ? t.note : null), coeur: !!(t && t.coeur), ou: e.ou, prix: e.prix, avec: e.avec || [], revision: !!e.revision, critique: e.critique, approx: !!e.approx, imax: !!e.imax, version: e.version };
    V.push(v);
    (parTitre[e.cle] = parTitre[e.cle] || []).push(v);
  }
  V.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const T = [];
  for (const [cle, t] of Object.entries(S.vivants(doc.titres))) {
    if (!t.vu && t.note == null) continue;
    const vis = parTitre[cle] || [];
    const m = metas[cle];
    let part = 1;
    if (cle[0] === "t" && series[cle] && m?.ne) part = Math.min(1, Math.max((series[cle].episodes || []).length / m.ne, vis.length ? 1 : 0));
    T.push({ p: pid, cle, m, note: t.note ?? null, coeur: !!t.coeur, dates: vis.map(v => v.date).filter(Boolean), nbVis: Math.max(1, vis.length), revs: vis.filter(v => v.revision).length, premiere: vis.find(v => v.date && !v.approx)?.date || vis[0]?.date || null, part, etiquettes: t.etiquettes || [], detail: t.detail || {} });
  }
  const r = { T, V };
  S.statsCache[cleCache] = r;
  return r;
};

// filtres communs : période, type, format, genre
St.filtrer = (d, f = {}) => {
  const okM = m => {
    if (!m) return !(f.type || f.format || f.genre || f.decennie || f.pays);
    if (f.type && m.ty !== f.type) return false;
    if (f.format && m.fmt !== f.format) return false;
    if (f.genre && !(m.g || []).includes(+f.genre)) return false;
    if (f.decennie && Math.floor((m.a || 0) / 10) * 10 !== +f.decennie) return false;
    if (f.pays && !(m.p || []).includes(f.pays)) return false;
    return true;
  };
  const dansPeriode = date => {
    if (!f.periode || f.periode === "tout") return true;
    if (!date) return false;
    if (f.periode === "12m") { const lim = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10); return date >= lim; }
    return date.startsWith(f.periode);
  };
  const V = d.V.filter(v => okM(v.m) && dansPeriode(v.date) && (f.noteMin == null || (v.note ?? -1) >= f.noteMin));
  const T = d.T.filter(t => okM(t.m) && (!f.periode || f.periode === "tout" || t.dates.some(dansPeriode)) && (f.noteMin == null || (t.note ?? -1) >= f.noteMin));
  return { T, V };
};

// ------------------------------------------------------------------ dimensions et mesures (labo)
const pers = id => S.base?.pers?.[id] || {};
const nomPers = id => pers(id).n || `#${id}`;
const lesPers = (m, role) => !m ? [] : role === "acteur" ? (m.ca || []) : role === "real" ? (m.eq?.real || m.re || []) : role === "tous" ? [...new Set([...(m.re || []), ...(m.ca || []), ...Object.values(m.eq || {}).flat()])] : (m.eq?.[role] || []);
const anneeVue = r => (r.date || r.premiere || "").slice(0, 4) || null;
St.DIMS = {
  annee: { lib: "Année de sortie", num: true, de: r => r.m?.a ?? null },
  decennie: { lib: "Décennie", num: true, de: r => r.m?.a ? Math.floor(r.m.a / 10) * 10 : null, libelle: v => `années ${String(v).slice(2)}` },
  annee_vue: { lib: "Année de visionnage", num: true, vis: true, de: r => anneeVue(r) ? +anneeVue(r) : null },
  mois_vue: { lib: "Mois de visionnage", vis: true, temps: true, de: r => r.date ? r.date.slice(0, 7) : null, libelle: v => S.fmtDate(v, true) },
  mois: { lib: "Mois de l'année", num: true, vis: true, de: r => r.date ? +r.date.slice(5, 7) : null, libelle: v => S.MOIS_C[v - 1] },
  jour: { lib: "Jour de la semaine", num: true, vis: true, de: r => r.date ? (new Date(r.date + "T12:00").getDay() + 6) % 7 : null, libelle: v => S.JOURS[(v + 1) % 7] },
  genre: { lib: "Genre", multi: true, de: r => r.m?.g || [], libelle: v => S.GENRES[v] || v },
  pays: { lib: "Pays", multi: true, de: r => r.m?.p || [], libelle: v => S.pays(v) },
  langue: { lib: "Langue originale", de: r => r.m?.l || null, libelle: v => S.langue(v) },
  format: { lib: "Format", de: r => r.m?.fmt || null, libelle: v => S.FORMATS[v] || v },
  type: { lib: "Film ou série", de: r => r.m?.ty || null, libelle: v => v === "t" ? "Séries" : "Films" },
  real: { lib: "Réalisateur·rice", multi: true, pers: true, de: r => r.m?.eq?.real || r.m?.re || [], libelle: nomPers },
  acteur: { lib: "Acteur·rice", multi: true, pers: true, de: r => r.m?.ca || [], libelle: nomPers },
  image: { lib: "Chef opérateur·rice", multi: true, pers: true, de: r => r.m?.eq?.image || [], libelle: nomPers },
  musique: { lib: "Compositeur·rice", multi: true, pers: true, de: r => r.m?.eq?.musique || [], libelle: nomPers },
  scen: { lib: "Scénariste", multi: true, pers: true, de: r => r.m?.eq?.scen || [], libelle: nomPers },
  montage: { lib: "Monteur·se", multi: true, pers: true, de: r => r.m?.eq?.montage || [], libelle: nomPers },
  studio: { lib: "Studio / société", multi: true, de: r => r.m?.so || [], libelle: v => S.base?.so?.[v]?.n || v },
  motcle: { lib: "Mot-clé", multi: true, de: r => r.m?.mc || [], libelle: v => S.base?.mc?.[v] || v },
  note: { lib: "Ta note", num: true, de: r => r.note, libelle: v => S.fmtNote(v) },
  note_imdb: { lib: "Note IMDb (arrondie)", num: true, de: r => r.m?.ir ? Math.floor(r.m.ir) : null },
  duree: { lib: "Durée (tranches de 30 min)", num: true, de: r => r.m?.r && r.m.ty === "m" ? Math.floor(r.m.r / 30) * 30 : null, libelle: v => `${S.duree(v)}–${S.duree(v + 30)}` },
  ou: { lib: "Où (cinéma, plateforme…)", vis: true, de: r => r.ou?.type || null, libelle: v => ({ cinema: "Cinéma", plateforme: "Plateforme", support: "Support" }[v] || v) },
  plateforme: { lib: "Plateforme ou support", vis: true, de: r => r.ou?.nom || null },
  cinema: { lib: "Cinéma", vis: true, de: r => r.ou?.type === "cinema" ? (r.ou.cinema || "?") : null },
  avec: { lib: "Avec qui", multi: true, vis: true, de: r => r.avec || [], libelle: v => S.amis[v]?.profil?.nom || v },
  etiquette: { lib: "Étiquette", multi: true, de: r => r.etiquettes || [] },
};
const num = f => rows => { const a = rows.map(f).filter(v => v != null && !isNaN(v)); return moyenne(a); };
St.MES = {
  nb: { lib: "Nombre", f: rows => rows.length, entier: true },
  moy_note: { lib: "Ta note moyenne", f: num(r => r.note), note: true },
  med_note: { lib: "Ta note médiane", f: rows => mediane(rows.map(r => r.note).filter(v => v != null)), note: true },
  moy_imdb: { lib: "Note IMDb moyenne", f: num(r => r.m?.ir), note: true },
  moy_tmdb: { lib: "Note TMDB moyenne", f: num(r => r.m?.vt || null), note: true },
  ecart: { lib: "Écart avec IMDb (ta note − IMDb)", f: num(r => r.note != null && r.m?.ir ? r.note - r.m.ir : null) },
  heures: { lib: "Heures passées", f: rows => rows.reduce((s, r) => s + (r.m?.r || 0) * (r.part ?? 1), 0) / 60 },
  duree_moy: { lib: "Durée moyenne (min)", f: num(r => r.m?.ty === "m" ? r.m.r || null : null) },
  annee_moy: { lib: "Année de sortie moyenne", f: num(r => r.m?.a) },
  budget_moy: { lib: "Budget moyen ($)", f: num(r => r.m?.b || null), argent: true },
  recettes_moy: { lib: "Recettes moyennes ($)", f: num(r => r.m?.rc || null), argent: true },
  pct_coeur: { lib: "Part de coups de cœur (%)", f: rows => rows.length ? 100 * rows.filter(r => r.coeur).length / rows.length : null },
  prix_tot: { lib: "Dépenses au cinéma (€)", f: rows => rows.reduce((s, r) => s + (r.prix || 0), 0), vis: true },
};
St.CHAMPS = {
  note: { lib: "Ta note", f: r => r.note },
  imdb: { lib: "Note IMDb", f: r => r.m?.ir ?? null },
  tmdb: { lib: "Note TMDB", f: r => r.m?.vt || null },
  annee: { lib: "Année de sortie", f: r => r.m?.a ?? null },
  duree: { lib: "Durée (min)", f: r => r.m?.ty === "m" ? r.m?.r || null : null },
  budget: { lib: "Budget ($)", f: r => r.m?.b || null },
  recettes: { lib: "Recettes ($)", f: r => r.m?.rc || null },
  rentab: { lib: "Rentabilité (recettes ÷ budget)", f: r => r.m?.b > 1000 && r.m?.rc ? r.m.rc / r.m.b : null },
  votes: { lib: "Votes IMDb", f: r => r.m?.iv || r.m?.nv || null },
  ecart: { lib: "Ta note − IMDb", f: r => r.note != null && r.m?.ir ? r.note - r.m.ir : null },
  date_vue: { lib: "Date de visionnage", f: r => r.premiere ? +new Date(r.premiere) : null, temps: true },
  popularite: { lib: "Popularité TMDB", f: r => r.m?.pop || null },
};

/* Regroupe des lignes selon une dimension : [[valeur, lignes]] trié (numérique : croissant ; sinon : effectif). */
St.grouper = (rows, dimCle, top = 15, min = 1) => {
  const dim = St.DIMS[dimCle]; const g = new Map();
  for (const r of rows) {
    let v = dim.de(r); if (v == null) continue;
    for (const x of (dim.multi ? v : [v])) { if (x == null || x === "") continue; if (!g.has(x)) g.set(x, []); g.get(x).push(r); }
  }
  let e = [...g.entries()].filter(([, l]) => l.length >= min);
  if (dim.num || dim.temps) e.sort((a, b) => (a[0] > b[0] ? 1 : -1));
  else { e.sort((a, b) => b[1].length - a[1].length); if (top) e = e.slice(0, top); }
  return e;
};

// ------------------------------------------------------------------ rendu d'une configuration de graphique (labo, épinglés)
/* cfg = { mode: "agrege"|"nuage"|"personnes", vue: "courbe"|"barres"|"radar"|"carte", dim, mes, series: "aucune"|"profils"|"genre"|"format"|"decennie"|"personnes",
   profils: [pid], personnes: [{id, nom}], role, x, y, imdb, filtres, top, min } */
St.dessiner = (conteneur, cfg) => {
  const profils = (cfg.profils && cfg.profils.length ? cfg.profils : [""]).filter(p => p === "" || S.amis[p]);
  const couleurs = S.COULEURS;
  const nomP = p => p ? S.nomDe(p) : (S.moi?.profil?.nom || "Moi");
  const lignesDe = p => { const d = St.filtrer(St.donnees(p || undefined), cfg.filtres || {}); return d; };
  const zone = el(`<div></div>`); conteneur.innerHTML = ""; conteneur.append(zone);
  const leg = el(`<div></div>`); conteneur.prepend(leg);
  if (cfg.mode === "personnes") {
    const series = [];
    const rolesOk = cfg.role || "tous";
    (cfg.personnes || []).forEach((pp, i) => {
      profils.forEach((p, j) => {
        const { T } = lignesDe(p);
        const films = T.filter(r => r.note != null && lesPers(r.m, rolesOk).includes(+pp.id));
        films.sort((a, b) => (a.m.ds || "").localeCompare(b.m.ds || ""));
        const couleur = couleurs[(i * Math.max(1, profils.length) + j) % couleurs.length];
        const nom = pp.nom + (profils.length > 1 ? `, ${nomP(p)}` : "");
        const pts = films.map((r, k) => ({ x: cfg.x === "ordre" ? k + 1 : (cfg.x === "date_vue" ? +new Date(r.premiere || r.m.ds) : r.m.a), y: r.note, lib: `${S.nomTitre(r.m)} (${r.m.a || "?"})`, cle: r.cle, info: `<div class="l"><i style="background:${couleur}"></i>${esc(nom)}, ${S.fmtNote(r.note)}${r.m.ir ? `, IMDb ${S.fmtNote(r.m.ir)}` : ""}</div>` }));
        series.push({ nom, couleur, points: pts, relier: true, lisse: false });
        if (cfg.imdb && j === 0) series.push({ nom: pp.nom + ", IMDb", couleur, pointille: true, relier: true, lisse: false, points: films.filter(r => r.m.ir).map((r, k) => ({ x: cfg.x === "ordre" ? films.indexOf(r) + 1 : (cfg.x === "date_vue" ? +new Date(r.premiere || r.m.ds) : r.m.a), y: r.m.ir, lib: `${S.nomTitre(r.m)} (${r.m.a})`, cle: r.cle, info: `<div class="l">IMDb ${S.fmtNote(r.m.ir)}</div>` })) });
      });
    });
    if (!series.some(s => s.points.length)) { zone.innerHTML = S.vide("Aucun film noté", "Choisis une ou plusieurs personnes dont tu as noté des films."); return; }
    leg.innerHTML = G.legende(series, { toujours: true });
    G.points(zone, { series, x: { type: cfg.x === "date_vue" ? "temps" : "num", titre: cfg.x === "ordre" ? "Ordre dans sa filmographie (films vus)" : cfg.x === "date_vue" ? "Date de visionnage" : "Année de sortie", format: cfg.x === "ordre" || cfg.x === "date_vue" ? null : d3.format("d") }, y: { titre: "Note", domaine: [0, 10] }, hauteur: 340 });
    return;
  }
  if (cfg.mode === "nuage") {
    const cx = St.CHAMPS[cfg.x || "imdb"], cy = St.CHAMPS[cfg.y || "note"];
    const series = [];
    const parSerie = (rows, cle) => {
      if (cfg.series === "genre") return St.grouper(rows, "genre", 6).map(([v, l]) => [S.GENRES[v] || v, l]);
      if (cfg.series === "format") return St.grouper(rows, "format", 6).map(([v, l]) => [S.FORMATS[v] || v, l]);
      if (cfg.series === "decennie") return St.grouper(rows, "decennie").map(([v, l]) => [`années ${String(v).slice(2)}`, l]);
      return [[cle, rows]];
    };
    profils.forEach(p => {
      const { T } = lignesDe(p);
      for (const [nom, rows] of parSerie(T, nomP(p))) {
        const pts = rows.map(r => ({ x: cx.f(r), y: cy.f(r), lib: `${S.nomTitre(r.m)} (${r.m?.a || "?"})`, cle: r.cle, info: `<div class="l">${esc(cx.lib)} : ${cx.temps ? S.fmtDate(r.premiere) : S.fmtNote(cx.f(r))}</div><div class="l">${esc(cy.lib)} : ${S.fmtNote(cy.f(r))}</div>` })).filter(pt => pt.x != null && pt.y != null);
        series.push({ nom: profils.length > 1 && parSerie(T, "").length > 1 ? `${nom}, ${nomP(p)}` : nom, couleur: couleurs[series.length % couleurs.length], points: pts });
      }
    });
    const n = series.reduce((s, x) => s + x.points.length, 0);
    leg.innerHTML = G.legende(series) + `<div class="mini discret">${S.pluriel(n, "titre")}${n > 2 ? ", " + correlation(series.flatMap(s => s.points)) : ""}</div>`;
    G.points(zone, { series, x: { type: cx.temps ? "temps" : "num", titre: cx.lib, format: cx.temps ? null : (v => Math.abs(v) >= 1e6 ? S.argent(v) : d3.format("~r")(v)) }, y: { titre: cy.lib, format: v => Math.abs(v) >= 1e6 ? S.argent(v) : S.fmtNote(v) }, hauteur: 360 });
    return;
  }
  // agrégé : une dimension, une mesure, éventuellement plusieurs séries
  const dim = St.DIMS[cfg.dim || "annee"], mes = St.MES[cfg.mes || "nb"];
  const unite = (dim.vis || mes.vis) ? "V" : "T";
  const groupes = [];
  const ajouterSerie = (nom, rows) => groupes.push({ nom, g: St.grouper(rows, cfg.dim || "annee", cfg.vue === "radar" ? (cfg.top || 8) : (cfg.top || 15), cfg.min || 1) });
  profils.forEach(p => {
    const d = lignesDe(p); const rows = d[unite];
    if (cfg.series === "personnes" && (cfg.personnes || []).length) (cfg.personnes || []).forEach(pp => ajouterSerie(pp.nom + (profils.length > 1 ? ", " + nomP(p) : ""), rows.filter(r => lesPers(r.m, cfg.role || "tous").includes(+pp.id))));
    else if (["genre", "format", "decennie", "type"].includes(cfg.series) && cfg.series !== cfg.dim) St.grouper(rows, cfg.series, 5).forEach(([v, l]) => ajouterSerie((St.DIMS[cfg.series].libelle || (x => x))(v) + (profils.length > 1 ? ", " + nomP(p) : ""), l));
    else ajouterSerie(nomP(p), rows);
  });
  // catégories communes
  let cats = [];
  if (dim.num || dim.temps) {
    cats = [...new Set(groupes.flatMap(s => s.g.map(([v]) => v)))].sort((a, b) => (a > b ? 1 : -1));
    if (dim.num && cats.length && typeof cats[0] === "number" && ["annee", "annee_vue", "decennie"].includes(cfg.dim)) {  // combler les trous
      const pas = cfg.dim === "decennie" ? 10 : 1; const plein = []; for (let v = cats[0]; v <= cats[cats.length - 1]; v += pas) plein.push(v); cats = plein;
    }
    if (cfg.dim === "mois_vue" && cats.length) { const plein = []; let [a, m] = cats[0].split("-").map(Number); const fin = cats[cats.length - 1]; while (true) { const k = `${a}-${String(m).padStart(2, "0")}`; plein.push(k); if (k >= fin) break; m++; if (m > 12) { m = 1; a++; } } cats = plein; }
  } else {
    const total = new Map(); groupes.forEach(s => s.g.forEach(([v, l]) => total.set(v, (total.get(v) || 0) + l.length)));
    cats = [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, cfg.vue === "radar" ? (cfg.top || 8) : (cfg.top || 15)).map(([v]) => v);
  }
  const lib = dim.libelle || (v => String(v));
  const series = groupes.map((s, i) => { const mp = new Map(s.g); return { nom: s.nom, couleur: couleurs[i % couleurs.length], valeurs: cats.map(c => mp.has(c) ? mes.f(mp.get(c)) : (mes.entier ? 0 : null)), n: cats.map(c => mp.has(c) ? mp.get(c).length : 0) }; });
  const fmtV = mes.argent ? S.argent : (v => v == null ? "–" : mes.entier ? S.fmtNombre(Math.round(v)) : S.fmtNote(v));
  if (!cats.length) { zone.innerHTML = S.vide("Pas assez de données"); return; }
  if (cfg.vue === "carte" && cfg.dim === "pays") {
    G.carte(zone, { valeurs: Object.fromEntries(cats.map((c, i) => [c, series[0].valeurs[i]]).filter(([, v]) => v != null)), titre: mes.lib, format: fmtV, clic: iso => S.aller(`#/stats?pays=${iso}`) });
    return;
  }
  leg.innerHTML = G.legende(series);
  if (cfg.vue === "radar") {
    G.radar(zone, { axes: cats.map(lib), series: series.map(s => ({ ...s, valeurs: s.valeurs.map(v => v ?? 0), bruts: s.valeurs.map((v, i) => `${fmtV(v)} (${s.n[i]})`) })), max: mes.note ? 10 : undefined, min: mes.note ? Math.max(0, Math.floor(Math.min(...series.flatMap(s => s.valeurs.filter(v => v != null))) - 1)) : 0 });
    return;
  }
  if (cfg.vue === "barres" && !(dim.num || dim.temps) && series.length === 1) {
    G.barresH(zone, cats.map((c, i) => ({ lib: lib(c), v: series[0].valeurs[i] ?? 0, txt: fmtV(series[0].valeurs[i]), sous: mes.entier ? "" : `(${series[0].n[i]})`, lien: dim.pers ? `#/personne/${c}` : null })));
    return;
  }
  if (cfg.vue === "courbe" && (dim.num || dim.temps)) {
    const tps = dim.temps;
    G.points(zone, { series: series.map(s => ({ ...s, relier: true, points: cats.map((c, i) => ({ x: tps ? +new Date(c + "-15") : c, y: s.valeurs[i], n: s.n[i] })).filter(p => p.y != null && (mes.entier || p.n > 0)) })), x: { type: tps ? "temps" : "num", titre: dim.lib, format: tps ? null : (dim.libelle ? (v => dim.libelle(v)) : d3.format("d")), libelle: tps ? (v => S.fmtDate(new Date(+v).toISOString().slice(0, 7))) : lib }, y: { titre: mes.lib, domaine: mes.note ? [0, 10] : undefined, format: mes.argent ? S.argent : null }, reperes: true, hauteur: 320 });
    return;
  }
  G.barres(zone, { categories: cats, series, libelle: lib, y: { titre: mes.lib, format: mes.argent ? S.argent : (mes.note ? (v => S.fmtNote(v)) : d3.format("~s")), formatBulle: fmtV, min: 0, max: mes.note ? 10 : undefined }, hauteur: 300, clic: dim.pers ? (c => S.aller(`#/personne/${c}`)) : null });
};
function correlation(pts) {
  const n = pts.length; if (n < 3) return "";
  const mx = moyenne(pts.map(p => p.x)), my = moyenne(pts.map(p => p.y));
  let a = 0, b = 0, c = 0; for (const p of pts) { a += (p.x - mx) * (p.y - my); b += (p.x - mx) ** 2; c += (p.y - my) ** 2; }
  const r = b && c ? a / Math.sqrt(b * c) : 0;
  return `corrélation ${r.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} (${Math.abs(r) > .6 ? "forte" : Math.abs(r) > .3 ? "moyenne" : "faible"})`;
}
St.correlation = correlation;

// ------------------------------------------------------------------ page Stats
const BLOCS = [];
const carte = (id, titre, sous, large) => `<section class="graph-carte ${large ? "large" : ""}" data-bloc="${id}"><div class="flex haut"><div><h3>${titre}</h3></div><span class="espace"></span><span data-act></span></div><div data-outils class="outils"></div><div data-zone></div></section>`;

S.pages.stats = async (vue, args, params) => {
  if (!S.base) { vue.innerHTML = S.chargement(); await S.chargerBase(); }
  const f = S.filtresMemo.stats = S.filtresMemo.stats || { pid: "", periode: "tout", type: "", format: "" };
  if (params.pays) f.pays = params.pays; else delete f.pays;
  const annees = [...new Set(St.donnees().V.map(v => v.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  const onglet = S.filtresMemo.stats_o = params.o || S.filtresMemo.stats_o || "chiffres";
  const ONGLETS = [["chiffres", "Chiffres"], ["annees", "Années"], ["personnes", "Personnes"], ["gouts", "Goûts"], ["criteres", "Critères"], ["cinemas", "Cinémas"], ["temps", "Temps"], ["amis", "Amis"]];
  vue.innerHTML = `
    <div class="entete"><h1>Stats</h1><nav class="liens-tete"><a href="#/labo">Labo</a></nav></div>
    <div class="onglets onglets-stats">${ONGLETS.map(([k, l]) => `<a href="#/stats?o=${k}"><button class="${k === onglet ? "actif" : ""}">${l}</button></a>`).join("")}</div>
    <div class="stats-barre">
      <select class="champ" data-f="pid" style="width:auto;height:36px;font-size:13px"><option value="">${esc(S.moi.profil.nom)}</option>${Object.entries(S.amis).map(([id, a]) => `<option value="${esc(id)}">${esc(a.profil?.nom || id)}</option>`).join("")}</select>
      <select class="champ" data-f="periode" style="width:auto;height:36px;font-size:13px"><option value="tout">Toujours</option><option value="12m">12 mois</option>${annees.map(a => `<option value="${a}">${a}</option>`).join("")}</select>
      <div class="segments" data-f="type"><button data-v="">Tout</button><button data-v="m">Films</button><button data-v="t">Séries</button></div>
      ${f.pays ? `<span class="puce actif">${esc(S.pays(f.pays))} <a class="x" href="#/stats">×</a></span>` : ""}
    </div>
    <div class="sp-champ"><input class="champ" data-sp-q placeholder="Pose ta question : « moyenne des films de Spielberg avec Tom Hanks »" enterkeyhint="search" autocomplete="off"><div class="puces sp-sugg" data-sp-sugg></div><div data-sp-res></div></div>
    <div data-epingles class="stats-grille" style="margin-top:14px"></div>
    <div class="stats-grille" style="margin-top:14px" data-grille></div>`;
  // une question en phrase : la réponse s'affiche sous le champ
  const spq = $("[data-sp-q]", vue), spr = $("[data-sp-res]", vue);
  if (spq) {
    const repondre = () => { const q = spq.value.trim(); S.filtresMemo.sp_q = q; if (!q) { spr.innerHTML = ""; return; }
      const r = S.statsPhrase(q); if (r) S.afficherStatsPhrase(spr, r); else spr.innerHTML = `<p class="mini discret">Je n'ai pas compris. Essaie « moyenne des comédies par décennie », « mes 10 meilleurs films de Lynch » ou « horreur contre comédie depuis 2010 ».</p>`; };
    const sugg = $("[data-sp-sugg]", vue);
    const proposer = () => { const l = S.suggestionsStats ? S.suggestionsStats(spq.value) : [];
      sugg.innerHTML = l.map(x => `<button class="puce" data-sq="${esc(x.q)}">${esc(x.lib)}${x.sous ? ` <small class="discret">${esc(x.sous)}</small>` : ""}</button>`).join(""); };
    sugg.onclick = e => { const b = e.target.closest("[data-sq]"); if (!b) return; spq.value = b.dataset.sq; spq.focus(); proposer(); repondre(); };
    if (params.q) S.filtresMemo.sp_q = params.q;
    spq.value = S.filtresMemo.sp_q || ""; spq.oninput = S.debounce(() => { proposer(); repondre(); }, 250); proposer(); if (spq.value) repondre();
  }
  $$("[data-f]", vue).forEach(c => {
    const k = c.dataset.f;
    if (c.tagName === "SELECT") { c.value = f[k] || ""; c.onchange = () => { f[k] = c.value; S.rafraichir(true); }; }
    else { $$("button", c).forEach(b => { b.classList.toggle("actif", (f[k] || "") === b.dataset.v); b.onclick = () => { f[k] = b.dataset.v; S.rafraichir(true); }; }); }
  });
  const pid = f.pid || undefined;
  const d = St.filtrer(St.donnees(pid), f);
  const grille = $("[data-grille]", vue);
  const { T, V } = d;
  const notes = T.map(t => t.note).filter(n => n != null);
  const minutes = T.reduce((s, t) => s + (t.m?.r || 0) * (t.part ?? 1), 0);
  const cine = V.filter(v => v.ou?.type === "cinema");
  const chiffres = `<section class="large"><div class="chiffres">
    <div class="chiffre"><b>${S.fmtNombre(T.filter(t => t.m?.ty !== "t").length)}</b><span>films</span></div>
    <div class="chiffre"><b>${S.fmtNombre(T.filter(t => t.m?.ty === "t").length)}</b><span>séries</span></div>
    <div class="chiffre"><b>${S.fmtNombre(Math.round(minutes / 60))}</b><span>heures</span></div>
    <div class="chiffre"><b>${S.fmtNote(moyenne(notes))}</b><span>moyenne</span></div>
    <div class="chiffre"><b>${S.fmtNombre(T.filter(t => t.coeur).length)}</b><span>coups de cœur</span></div>
    <div class="chiffre"><b>${S.fmtNombre(cine.length)}</b><span>séances</span></div>
  </div></section>`;
  const PAR_ONGLET = {
    chiffres: chiffres + carte("distribution", "Tes notes") + carte("severite", "Ta sévérité face à IMDb") + carte("contre_public", "Ta note contre le public", "", true) + carte("records", "Tes records", "", true) + carte("prediction", "Tes notes prédites : fiabilité", "", true) + carte("abonnement", "Ton abonnement cinéma", "", true) + carte("pays", "Ton tour du monde", "", true) + carte("top250", "Les Top 250", "", true) + carte("rythme", "Ton rythme", "", true) + carte("revisionnages", "Revisionnages"),
    annees: carte("annees", "Par année de sortie", "", true),
    personnes: carte("personnes", "Personnes", "", true) + carte("decouvertes", "Découvertes") + carte("completion", "Complétion", "", true),
    gouts: carte("genres", "Genres") + carte("radar", "Radar de tes goûts") + carte("decennies", "Décennies") + carte("durees", "Durées") + carte("pays", "Pays", "", true) + carte("budget", "Budget et recettes", "", true),
    temps: `<section class="large"><div class="raccourcis-decouvrir"><a href="#/wrapped/${(annees[0] || S.aujourdhui().slice(0, 4))}"><b>Ton année</b><span>Le récap de ${annees[0] || S.aujourdhui().slice(0, 4)}</span></a><a href="#/wrapped/${S.moisPrecedent()}"><b>Ton mois</b><span>Le récap du mois dernier</span></a></div></section>` + carte("courbe_moy", "La courbe de ta moyenne", "", true) + carte("comparer", "Comparer deux périodes", "", true) + carte("cinema", "Au cinéma") + carte("avec", "Avec qui"),
    amis: carte("compat", "Compatibilité", "", true) + carte("compagnons", "Avec qui tu regardes", "", true),
    criteres: carte("crit_moy", "Tes moyennes par critère") + carte("crit_poids", "Ce qui fait ta note") + carte("crit_top", "Tes meilleurs films par critère", "", true) + carte("crit_pers", "Par équipe, critère par critère", "", true),
    cinemas: (params.c ? carte("cine_un", esc(params.c), "", true) : carte("carte_cines", "La carte de tes cinémas", "", true) + carte("cines", "Tes cinémas", "", true)) + carte("abonnement", "Ton abonnement cinéma", "", true) + carte("depenses", "Dépenses cinéma", "", true),
  };
  grille.innerHTML = PAR_ONGLET[onglet] || PAR_ONGLET.chiffres;
  // graphiques épinglés
  const ep = onglet === "chiffres" ? Object.entries(S.vivants(S.moi.graphiques)) : [];
  $("[data-epingles]", vue).innerHTML = ep.map(([id, g]) => `<section class="graph-carte ${g.large !== false ? "large" : ""}" data-g="${id}"><div class="flex"><h3>${esc(g.titre || "Graphique")}</h3><span class="espace"></span><a class="lien" href="#/labo/${id}">Modifier</a></div><div data-zone></div></section>`).join("");
  requestAnimationFrame(() => {
    ep.forEach(([id, g]) => { const z = $(`[data-g="${id}"] [data-zone]`, vue); if (g.phrase) { const r = S.statsPhrase(g.phrase); if (r) S.afficherStatsPhrase(z, r, { epingler: false }); } else St.dessiner(z, g); });
    // chaque bloc ne se dessine que quand il approche de l'écran, un par un, sans bloquer la page
    const file = [];
    let actif = false;
    const dessiner = b => { if (b.dataset.fait) return; b.dataset.fait = 1; try { (BLOC[b.dataset.bloc] || (() => {}))(b, d, pid, f); } catch (e) { console.error(e); $("[data-zone]", b).innerHTML = `<div class="vide petit">${esc(e.message)}</div>`; } };
    const suivant = () => { const b = file.shift(); if (!b) { actif = false; return; } if (b.isConnected) dessiner(b); setTimeout(suivant, 0); };
    const io = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); file.push(e.target); if (!actif) { actif = true; setTimeout(suivant, 0); } } }), { rootMargin: "900px 0px" }) : null;
    for (const b of $$("[data-bloc]", grille)) { if (!$("[data-zone]", b).innerHTML.trim()) $("[data-zone]", b).innerHTML = `<div class="bloc-attente"></div>`; if (io) io.observe(b); else file.push(b); }
    if (!io) { actif = true; suivant(); }
  });
};

const BLOC = {};
// ------------------------------------------------------------------ notes détaillées
const critVals = (T, k) => T.map(r => ({ r, v: (r.detail || {})[k] })).filter(x => x.v > 0);
const critPresents = T => { const ks = new Set(T.flatMap(r => Object.entries(r.detail || {}).filter(([, v]) => v > 0).map(([k]) => k))); return [...S.CRITERES_TOUS.filter(([k]) => ks.has(k)), ...[...ks].filter(k => k.startsWith("perso:")).map(k => [k, S.libCritere(k)])]; };
BLOC.crit_moy = (b, d) => {
  const lignes = critPresents(d.T).map(([k, lib]) => { const l = critVals(d.T, k); return { lib, v: moyenne(l.map(x => x.v)) || 0, n: l.length }; }).filter(x => x.n);
  if (!lignes.length) { zoneDe(b).innerHTML = `<div class="vide petit">Remplis les notes détaillées d'un film (dans « Critique et notes détaillées ») pour voir tes moyennes ici.</div>`; return; }
  zoneDe(b).innerHTML = `<div data-r></div><div data-l style="margin-top:10px"></div>`;
  if (lignes.length >= 3) G.radar($("[data-r]", b), { axes: lignes.map(l => l.lib), series: [{ nom: "Moyenne", couleur: S.COULEURS[0], valeurs: lignes.map(l => l.v), bruts: lignes.map(l => `${S.fmtNote(l.v)} (${S.pluriel(l.n, "film")})`) }], max: 10, hauteur: 300 });
  G.barresH($("[data-l]", b), lignes.sort((a, c) => c.v - a.v).map(l => ({ lib: l.lib, v: l.v, txt: S.fmtNote(l.v), sous: S.pluriel(l.n, "film") })));
};
BLOC.crit_poids = (b, d) => {
  // corrélation entre chaque critère et ta note finale : ce qui « tire » ta note
  const lignes = critPresents(d.T).map(([k, lib]) => {
    const pts = critVals(d.T, k).filter(x => x.r.note != null).map(x => [x.v, x.r.note]);
    if (pts.length < 4) return null;
    const mx = moyenne(pts.map(p => p[0])), my = moyenne(pts.map(p => p[1]));
    let a = 0, bx = 0, by = 0; for (const [x, y] of pts) { a += (x - mx) * (y - my); bx += (x - mx) ** 2; by += (y - my) ** 2; }
    return { lib, v: bx && by ? a / Math.sqrt(bx * by) : 0, n: pts.length };
  }).filter(Boolean).sort((x, y) => y.v - x.v);
  if (!lignes.length) { zoneDe(b).innerHTML = `<div class="vide petit">Il faut au moins 4 films notés sur un critère.</div>`; return; }
  zoneDe(b).innerHTML = `<p class="mini discret" style="margin:0 0 10px">Plus la barre est longue, plus ce critère va de pair avec ta note finale.</p><div data-l></div>`;
  G.barresH($("[data-l]", b), lignes.map(l => ({ lib: l.lib, v: Math.max(0, l.v), txt: `${Math.round(l.v * 100)} %`, sous: S.pluriel(l.n, "film") })));
};
BLOC.crit_top = (b, d) => {
  let k = memo("crit_top_k", "image");
  const dessiner = () => {
    const l = critVals(d.T, k).sort((a, c) => c.v - a.v || (c.r.note ?? 0) - (a.r.note ?? 0)).slice(0, 12);
    zoneDe(b).innerHTML = l.length ? `<div class="lignes">${l.map(x => S.ligneTitre(x.r.cle, { glisse: false, droite: `<span class="note-txt">${x.v}</span><span class="mini">/10</span>` })).join("")}</div>` : `<div class="vide petit">Aucun film noté sur ce critère.</div>`;
  };
  const s = el(`<select class="champ" style="width:auto;height:32px;font-size:12.5px">${critPresents(d.T).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>`);
  s.value = k; s.onchange = () => { k = S.filtresMemo.crit_top_k = s.value; dessiner(); }; outilsDe(b).append(s);
  dessiner();
};
BLOC.crit_pers = (b, d) => {
  // la personne responsable du critère : chef op pour la photographie, compositeur pour la musique…
  const ROLE = { image: "image", musique: "musique", montage: "montage", decors: "decors", costumes: "costumes", scenario: "scen", realisation: "real", jeu: "acteur", son: "son", originalite: "real" };
  let k = memo("crit_pers_k", "image");
  const dessiner = () => {
    const role = ROLE[k], g = new Map();
    for (const { r, v } of critVals(d.T, k)) {
      const ids = role === "acteur" ? (r.m?.ca || []).slice(0, 3) : role === "real" ? (r.m?.re || []) : (r.m?.eq?.[role] || []);
      for (const id of ids) { const e = g.get(id) || { n: 0, s: 0 }; e.n++; e.s += v; g.set(id, e); }
    }
    const l = [...g.entries()].filter(([, e]) => e.n >= 2).map(([id, e]) => ({ id, moy: e.s / e.n, n: e.n })).sort((a, c) => c.moy - a.moy || c.n - a.n).slice(0, 12);
    if (!l.length) { zoneDe(b).innerHTML = `<div class="vide petit">Il faut au moins deux films de la même personne notés sur ce critère.</div>`; return; }
    G.barresH(zoneDe(b), l.map(x => ({ lib: S.base.pers[x.id]?.n || "?", v: x.moy, txt: S.fmtNote(x.moy), sous: S.pluriel(x.n, "film"), lien: `#/personne/${x.id}` })));
  };
  const s = el(`<select class="champ" style="width:auto;height:32px;font-size:12.5px">${S.CRITERES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`);
  s.value = k; s.onchange = () => { k = S.filtresMemo.crit_pers_k = s.value; dessiner(); }; outilsDe(b).append(s);
  dessiner();
};

// ------------------------------------------------------------------ cinémas et salles
const seances = d => d.V.filter(v => v.ou?.type === "cinema");
BLOC.cines = (b, d) => {
  const c = seances(d);
  if (!c.length) { zoneDe(b).innerHTML = `<div class="vide petit">Indique « Cinéma » dans les détails d'un visionnage pour voir tes cinémas ici.</div>`; return; }
  const g = St.grouper(c, "cinema", 0);
  zoneDe(b).innerHTML = `<div class="chiffres"><div class="chiffre"><b>${c.length}</b><span>séances</span></div><div class="chiffre"><b>${g.length}</b><span>cinémas</span></div><div class="chiffre"><b>${c.filter(v => v.imax).length}</b><span>en IMAX</span></div><div class="chiffre"><b>${S.fmtNote(moyenne(c.map(v => v.note).filter(n => n != null)))}</b><span>note moyenne en salle</span></div></div>
    <div class="lignes cines-l">${g.map(([nom, l]) => `<a class="ligne" href="#/stats?o=cinemas&c=${encodeURIComponent(nom)}"><div class="corps"><b>${esc(nom)}</b><span>${l.length} séance${l.length > 1 ? "s" : ""}, ${new Set(l.map(v => v.ou.salle).filter(Boolean)).size || "?"} salle(s), dernière le ${esc(S.fmtDateP(l[l.length - 1].date) || "?")}</span></div><span class="note-txt">${S.fmtNote(moyenne(l.map(v => v.note).filter(n => n != null)))}</span></a>`).join("")}</div>`;
};
BLOC.cine_un = (b, d, pid, f, params) => {
  const nom = new URLSearchParams(location.hash.split("?")[1] || "").get("c");
  const c = seances(d).filter(v => (v.ou.cinema || "?") === nom);
  outilsDe(b).innerHTML = `<a class="lien" href="#/stats?o=cinemas">Tous tes cinémas</a>`;
  if (!c.length) { zoneDe(b).innerHTML = `<div class="vide petit">Aucune séance ici.</div>`; return; }
  const salles = new Map(); for (const v of c) { const k = v.ou.salle || "Salle non indiquée"; (salles.get(k) || salles.set(k, []).get(k)).push(v); }
  const prix = c.filter(v => v.prix);
  zoneDe(b).innerHTML = `<div class="chiffres"><div class="chiffre"><b>${c.length}</b><span>séances</span></div><div class="chiffre"><b>${S.fmtNote(moyenne(c.map(v => v.note).filter(n => n != null)))}</b><span>note moyenne</span></div><div class="chiffre"><b>${c.filter(v => v.imax).length}</b><span>en IMAX</span></div><div class="chiffre"><b>${prix.length ? S.fmtNote(prix.reduce((s, v) => s + v.prix, 0)) + " €" : "—"}</b><span>payés sur place</span></div></div>
    <h4 style="margin:16px 0 6px">Par salle</h4><div data-salles></div>
    <h4 style="margin:16px 0 6px">Films vus ici</h4><div class="lignes">${[...c].reverse().slice(0, 40).map(v => S.ligneTitre(v.cle, { glisse: false, droite: `<span class="mini">${esc(S.fmtDateP(v.date) || "")}${v.ou.salle ? `, salle ${esc(v.ou.salle)}` : ""}${v.imax ? ", IMAX" : ""}</span>${v.note != null ? `<span class="note-txt">${S.fmtNote(v.note)}</span>` : ""}` })).join("")}</div>`;
  G.barresH($("[data-salles]", b), [...salles.entries()].sort((x, y) => y[1].length - x[1].length).map(([s, l]) => ({ lib: /^\d+$/.test(s) ? `Salle ${s}` : s, v: l.length, txt: `${l.length}`, sous: `moy. ${S.fmtNote(moyenne(l.map(v => v.note).filter(n => n != null)))}` })));
};
BLOC.depenses = (b, d) => {
  // dépenses = places payées + suppléments + mois d'abonnement (ex. Pathé : abonnement mensuel, séances comprises)
  const abos = Object.entries(S.vivants(S.moi.abonnements || {}));
  const c = seances(d);
  const moisDe = a => { const r = []; const fin = a.fin || S.aujourdhui().slice(0, 7); let m = a.debut; while (m && m <= fin && r.length < 240) { r.push(m); const [y, mo] = m.split("-").map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; } return r; };
  const parMois = new Map();
  const ajouter = (m, k, v) => { const e = parMois.get(m) || { places: 0, abo: 0, n: 0 }; e[k] += v; parMois.set(m, e); };
  for (const v of c) { if (v.date) { ajouter(v.date.slice(0, 7), "n", 1); if (v.prix) ajouter(v.date.slice(0, 7), "places", v.prix); } }
  for (const [, a] of abos) for (const m of moisDe(a)) if (!(a.sauf || []).includes(m)) ajouter(m, "abo", +a.prix || 0);
  const mois = [...parMois.keys()].sort().slice(-12);
  const total = [...parMois.values()].reduce((s, e) => s + e.places + e.abo, 0);
  const nSeances = c.length;
  zoneDe(b).innerHTML = `<div class="chiffres"><div class="chiffre"><b>${S.fmtNote(total)} €</b><span>au total</span></div><div class="chiffre"><b>${nSeances ? S.fmtNote(total / nSeances) + " €" : "—"}</b><span>par séance</span></div><div class="chiffre"><b>${S.fmtNote([...parMois.values()].reduce((s, e) => s + e.abo, 0))} €</b><span>d'abonnement</span></div><div class="chiffre"><b>${S.fmtNote(c.reduce((s, v) => s + (v.prix || 0), 0))} €</b><span>places et suppléments</span></div></div>
    <div data-g style="margin-top:10px"></div>
    <h4 style="margin:16px 0 6px">Abonnements</h4>
    <div class="lignes">${abos.map(([id, a]) => `<div class="ligne"><div class="corps"><b>${esc(a.nom)}</b><span>${S.fmtNote(+a.prix)} € par mois, depuis ${esc(a.debut)}${a.fin ? ` jusqu'à ${esc(a.fin)}` : ", en cours"}${(a.sauf || []).length ? `, ${a.sauf.length} mois non payé(s)` : ""}</span></div><button class="lien" data-abo-mod="${id}">Modifier</button></div>`).join("") || `<p class="mini discret">Aucun abonnement noté. Avec un abonnement (Pathé, UGC…), tes séances ne coûtent que le supplément : note le prix du supplément sur la séance (0 si rien), et l'abonnement ici.</p>`}</div>
    <button class="bouton petit" data-abo-ajout style="margin-top:8px">+</button>`;
  if (mois.length) {
    const series = [{ nom: "Abonnement", couleur: S.COULEURS[1], valeurs: mois.map(m => parMois.get(m).abo) }, { nom: "Places et suppléments", couleur: S.COULEURS[0], valeurs: mois.map(m => parMois.get(m).places) }];
    $("[data-g]", b).innerHTML = G.legende(series) + `<div data-gg></div>`;
    G.barres($("[data-gg]", b), { categories: mois, series, libelle: m => S.fmtDate(m), libelleLong: m => S.fmtDate(m), y: { titre: "€" } });
  }
  const editer = id => {
    const a = id ? S.moi.abonnements[id] : { nom: "Pathé", prix: "", debut: S.aujourdhui().slice(0, 7), fin: "", sauf: [] };
    const m = S.ouvrirModale({ titre: id ? "Modifier l'abonnement" : "Ajouter un abonnement", corps: `
      <label class="etiquette">Nom</label><input class="champ" data-a="nom" value="${esc(a.nom)}">
      <label class="etiquette">Prix par mois (€)</label><input class="champ" data-a="prix" inputmode="decimal" value="${esc(a.prix)}">
      <div class="grille-2"><div><label class="etiquette">Premier mois payé</label><input class="champ" type="month" data-a="debut" value="${esc(a.debut)}"></div><div><label class="etiquette">Dernier mois (vide si en cours)</label><input class="champ" type="month" data-a="fin" value="${esc(a.fin || "")}"></div></div>
      <label class="etiquette">Mois non payés (pause, offert…), séparés par des virgules : AAAA-MM</label><input class="champ" data-a="sauf" value="${esc((a.sauf || []).join(", "))}">
      <div class="flex" style="margin-top:14px"><button class="bouton principal" data-ok>Enregistrer</button>${id ? `<button class="bouton" data-suppr>Supprimer</button>` : ""}</div>` });
    const val = k => m.querySelector(`[data-a="${k}"]`).value.trim();
    m.querySelector("[data-ok]").onclick = async () => {
      const abo = { nom: val("nom") || "Abonnement", prix: parseFloat(val("prix").replace(",", ".")) || 0, debut: val("debut"), fin: val("fin"), sauf: val("sauf").split(/[,\s]+/).filter(x => /^\d{4}-\d{2}$/.test(x)) };
      if (!abo.debut) return S.toast("Indique le premier mois payé");
      await S.agir("abonnement", { id, abonnement: abo }); S.fermerModale();
    };
    const sup = m.querySelector("[data-suppr]"); if (sup) sup.onclick = async () => { await S.agir("abonnement", { id, suppr: true }); S.fermerModale(); };
  };
  $("[data-abo-ajout]", b).onclick = () => editer(null);
  $$("[data-abo-mod]", b).forEach(x => x.onclick = () => editer(x.dataset.aboMod));
};
const zoneDe = b => $("[data-zone]", b), outilsDe = b => $("[data-outils]", b);
function segments(b, options, valeur, fn) {
  const o = outilsDe(b);
  const s = el(`<div class="segments">${options.map(([v, l]) => `<button data-v="${v}" class="${v === valeur ? "actif" : ""}">${l}</button>`).join("")}</div>`);
  $$("button", s).forEach(x => x.onclick = () => { $$("button", s).forEach(y => y.classList.toggle("actif", y === x)); fn(x.dataset.v); });
  o.append(s); return s;
}
function selectAmis(b, valeur, fn, libVide = "Comparer avec…") {
  if (!Object.keys(S.amis).length) return;
  const s = el(`<select class="champ" style="width:auto;height:32px;font-size:12.5px"><option value="">${libVide}</option>${Object.entries(S.amis).map(([id, a]) => `<option value="${esc(id)}">${esc(a.profil?.nom || id)}</option>`).join("")}</select>`);
  s.value = valeur || ""; s.onchange = () => fn(s.value); outilsDe(b).append(s);
}
const memo = (k, def) => (S.filtresMemo[k] = S.filtresMemo[k] ?? def);

BLOC.distribution = (b, d, pid, f) => {
  let ami = memo("dist_ami", "");
  const dessiner = () => {
    const cats = d3.range(1, 21).map(i => i / 2);
    const compte = rows => cats.map(c => rows.filter(r => r.note === c).length);
    const series = [{ nom: pid ? S.nomDe(pid) : S.moi.profil.nom, couleur: S.COULEURS[0], valeurs: compte(d.T) }];
    if (ami && ami !== pid) {
      const da = St.filtrer(St.donnees(ami), f).T; const tot1 = d.T.filter(r => r.note != null).length || 1, tot2 = da.filter(r => r.note != null).length || 1;
      series[0].valeurs = series[0].valeurs.map(v => 100 * v / tot1);
      series.push({ nom: S.nomDe(ami), couleur: S.COULEURS[1], valeurs: compte(da).map(v => 100 * v / tot2) });
    }
    $("[data-zone]", b).innerHTML = G.legende(series) + `<div data-g></div>`;
    G.barres($("[data-g]", b), { categories: cats, series, libelle: v => Number.isInteger(v) ? String(v) : "", libelleLong: v => `Note ${S.fmtNote(v)}`, y: { titre: series.length > 1 ? "% des notes" : "titres", formatBulle: v => series.length > 1 ? S.fmtNote(v) + " %" : S.fmtNombre(v) }, hauteur: 220 });
  };
  selectAmis(b, ami, v => { ami = S.filtresMemo.dist_ami = v; dessiner(); });
  dessiner();
};
BLOC.severite = (b, d, pid) => {
  const parAn = St.grouper(d.T.filter(t => t.premiere && t.note != null), "annee_vue");
  if (parAn.length < 2) { zoneDe(b).innerHTML = `<div class="vide petit">Il faut au moins deux années de journal.</div>`; return; }
  const moi = { nom: "Ta note", couleur: S.COULEURS[0], relier: true, points: parAn.map(([a, l]) => ({ x: +a, y: moyenne(l.map(r => r.note)), n: l.length })) };
  const im = { nom: "IMDb (mêmes films)", couleur: S.COULEURS[3], relier: true, pointille: true, points: parAn.map(([a, l]) => ({ x: +a, y: moyenne(l.map(r => r.m?.ir).filter(Boolean)), n: l.filter(r => r.m?.ir).length })).filter(p => p.y != null) };
  zoneDe(b).innerHTML = G.legende([moi, im]) + `<div data-g></div>`;
  G.points($("[data-g]", b), { series: [moi, im], x: { type: "cat", domaine: parAn.map(([a]) => +a) }, y: { domaine: [Math.max(0, Math.floor(Math.min(...moi.points.map(p => p.y), ...im.points.map(p => p.y)) - 1)), 10] }, reperes: true, hauteur: 220 });
};
BLOC.rythme = (b, d) => {
  let mode = memo("rythme", "mois");
  const dessiner = () => {
    const z = zoneDe(b);
    if (mode === "jour") { const g = St.grouper(d.V, "jour"); G.barres(z, { categories: d3.range(7), series: [{ nom: "Visionnages", couleur: S.COULEURS[0], valeurs: d3.range(7).map(i => (g.find(([v]) => v === i)?.[1] || []).length) }], libelle: i => S.JOURS[(i + 1) % 7].slice(0, 3), libelleLong: i => S.JOURS[(i + 1) % 7], hauteur: 220 }); return; }
    if (mode === "cumul") {
      let n = 0; const pts = d.V.filter(v => v.date && !v.approx).map(v => ({ x: +new Date(v.date), y: ++n, lib: S.nomTitre(v.m) + ", " + S.fmtDate(v.date), cle: v.cle }));
      G.points(z, { series: [{ nom: "Visionnages cumulés", couleur: S.COULEURS[0], relier: true, aire: true, pointsVisibles: false, points: pts }], x: { type: "temps" }, y: { titre: "visionnages", format: d3.format("~s") }, hauteur: 240 }); return;
    }
    const g = St.grouper(d.V.filter(v => !v.approx), "mois_vue");
    if (!g.length) { z.innerHTML = `<div class="vide petit">Ton journal est vide pour cette période.</div>`; return; }
    let cats = []; let [a, m] = g[0][0].split("-").map(Number); const fin = g[g.length - 1][0];
    while (true) { const k = `${a}-${String(m).padStart(2, "0")}`; cats.push(k); if (k >= fin) break; if (++m > 12) { m = 1; a++; } }
    if (cats.length > 36) cats = cats.slice(-36);
    const mp = new Map(g);
    G.barres(z, { categories: cats, series: [{ nom: "Visionnages", couleur: S.COULEURS[0], valeurs: cats.map(c => (mp.get(c) || []).length) }], libelle: c => c.endsWith("-01") || cats.length < 13 ? S.fmtDate(c, true).replace(/ \d{4}$/, c.endsWith("-01") ? " " + c.slice(2, 4) : "") : "", libelleLong: c => S.fmtDate(c), hauteur: 220, clic: c => S.aller(`#/mois/${c}`) });
  };
  segments(b, [["mois", "Par mois"], ["jour", "Par jour"], ["cumul", "Cumul"]], mode, v => { mode = S.filtresMemo.rythme = v; dessiner(); });
  dessiner();
};

BLOC.personnes = (b, d, pid) => {
  const st = memo("pers", { role: "real", tri: "nb", min: 2, complet: false, format: "" });
  const z = zoneDe(b), o = outilsDe(b);
  o.innerHTML = `<div class="segments" data-role>${[["real", "Réalisation"], ["acteur", "Acteurs"], ["actrice", "Actrices"], ["image", "Image"], ["musique", "Musique"], ["scen", "Scénario"], ["montage", "Montage"]].map(([v, l]) => `<button data-v="${v}">${l}</button>`).join("")}</div>
    <select class="champ" data-tri style="width:auto;height:32px;font-size:12.5px"><option value="nb">Les plus vus</option><option value="chouchous">Mieux notés</option><option value="betes">Moins bien notés</option><option value="imdb">Au-dessus d'IMDb</option></select>
    <label class="flex mini muet">au moins <select class="champ" data-min style="width:auto;height:32px;font-size:12.5px">${[1, 2, 3, 5, 8, 10].map(n => `<option>${n}</option>`).join("")}</select></label>
    <select class="champ" data-format style="width:auto;height:32px;font-size:12.5px"><option value="">Tous formats</option><option value="long">Longs métrages</option><option value="court">Courts métrages</option><option value="docu">Documentaires</option></select>
    <label class="case mini"><input type="checkbox" data-complet> Filmo complète</label>`;
  $$("[data-role] button", o).forEach(x => { x.classList.toggle("actif", x.dataset.v === st.role); x.onclick = () => { st.role = x.dataset.v; BLOC.personnes(b, d, pid); }; });
  $("[data-tri]", o).value = st.tri; $("[data-tri]", o).onchange = e => { st.tri = e.target.value; BLOC.personnes(b, d, pid); };
  $("[data-min]", o).value = st.min; $("[data-min]", o).onchange = e => { st.min = +e.target.value; BLOC.personnes(b, d, pid); };
  $("[data-format]", o).value = st.format; $("[data-format]", o).onchange = e => { st.format = e.target.value; BLOC.personnes(b, d, pid); };
  $("[data-complet]", o).checked = st.complet; $("[data-complet]", o).onchange = e => { st.complet = e.target.checked; BLOC.personnes(b, d, pid); };
  const rows = d.T.filter(r => r.m && (!st.format || r.m.fmt === st.format));
  const role = st.role === "actrice" ? "acteur" : st.role;
  let g = St.grouper(rows, role, 0, st.tri === "nb" ? st.min : Math.max(5, st.min));
  if (st.role === "actrice") g = g.filter(([id]) => pers(id).g === 1);
  else if (st.role === "acteur") g = g.filter(([id]) => pers(id).g !== 1);
  let liste = g.map(([id, l]) => { const n = l.map(r => r.note).filter(x => x != null); const im = l.map(r => r.m.ir).filter(Boolean); return { id, l, nb: l.length, moy: moyenne(n), imdb: moyenne(im), ecart: n.length && im.length ? moyenne(l.filter(r => r.note != null && r.m.ir).map(r => r.note - r.m.ir)) : null }; });
  const tri = { nb: (a, b) => b.nb - a.nb || (b.moy || 0) - (a.moy || 0), chouchous: (a, b) => (b.moy ?? -1) - (a.moy ?? -1) || b.nb - a.nb, betes: (a, b) => (a.moy ?? 99) - (b.moy ?? 99) || b.nb - a.nb, imdb: (a, b) => (b.ecart ?? -99) - (a.ecart ?? -99) };
  liste = liste.filter(x => st.tri === "nb" || st.tri === "imdb" ? true : x.moy != null).sort(tri[st.tri]);
  const afficher = (l, completion) => {
    z.innerHTML = l.length ? `<div class="classement-p">${l.slice(0, 30).map((x, i) => { const p = pers(x.id); const c = completion?.[x.id]; return `<a href="#/personne/${x.id}"><span class="n">${i + 1}</span>${S.portrait(p.ph, p.n)}<span><b style="font-weight:550">${esc(p.n || x.id)}</b><br><span class="mini discret">${S.pluriel(x.nb, "titre")}${c ? `, ${c.vus}/${c.total} de sa filmo` : ""}</span></span><span class="valeurs"><span class="note-txt">${S.fmtNote(x.moy)}</span><small>IMDb ${S.fmtNote(x.imdb)}</small></span></a>`; }).join("")}</div>` : `<div class="vide petit">Personne avec au moins ${st.min} titre${st.min > 1 ? "s" : ""}.</div>`;
  };
  if (!st.complet) { afficher(liste); return; }
  z.innerHTML = S.chargement();
  const candidats = liste.slice(0, 60);
  S.api("/api/filmos?ids=" + candidats.map(x => x.id).join(",")).then(filmos => {
    const vus = new Set(d.T.map(r => r.cle));
    const auj = S.aujourdhui();
    const comp = {};
    for (const x of candidats) {
      const fl = (filmos[x.id] || []).filter(([cle, roles, fmt, date]) => date && date <= auj && roles.includes(role === "acteur" ? "acteur" : role) && (!st.format || fmt === st.format) && (st.format || fmt !== "court"));
      comp[x.id] = { total: fl.length, vus: fl.filter(([cle]) => vus.has(cle)).length };
    }
    afficher(candidats.filter(x => comp[x.id].total && comp[x.id].vus >= comp[x.id].total), comp);
    if (!z.querySelector("a")) z.innerHTML = `<div class="vide petit">Aucune filmographie complète parmi tes ${candidats.length} premiers (${st.format ? S.FORMATS[st.format].toLowerCase() + "s" : "courts métrages exclus"}).</div>`;
  }).catch(e => z.innerHTML = `<div class="vide petit">${esc(e.horsLigne ? "Hors ligne : la complétion a besoin de TMDB." : e.message)}</div>`);
};

const blocBarres = (dimCle, top = 12) => (b, d) => {
  let mes = memo("mes_" + dimCle, "nb");
  const dessiner = () => {
    const dim = St.DIMS[dimCle];
    const rows = d.T;
    let g = St.grouper(rows, dimCle, top * 3, mes === "nb" ? 1 : 2).map(([v, l]) => ({ v, l, nb: l.length, moy: moyenne(l.map(r => r.note).filter(n => n != null)) }));
    if (mes === "moy") g = g.filter(x => x.moy != null).sort((a, b) => b.moy - a.moy);
    g = g.slice(0, top);
    G.barresH(zoneDe(b), g.map(x => ({ lib: (dim.libelle || String)(x.v), v: mes === "nb" ? x.nb : x.moy, txt: mes === "nb" ? S.fmtNombre(x.nb) : S.fmtNote(x.moy), sous: mes === "nb" ? (x.moy != null ? `moy. ${S.fmtNote(x.moy)}` : "") : `(${x.nb})`, lien: dimCle === "motcle" ? `#/motcle/${x.v}` : dimCle === "pays" ? `#/stats?pays=${x.v}` : null })), { couleur: mes === "nb" ? "var(--c1)" : "var(--c7)" });
  };
  segments(b, [["nb", "Nombre"], ["moy", "Ta moyenne"]], mes, v => { mes = S.filtresMemo["mes_" + dimCle] = v; dessiner(); });
  dessiner();
};
BLOC.genres = blocBarres("genre", 14);
BLOC.langues = blocBarres("langue", 10);
BLOC.motscles = blocBarres("motcle", 15);
BLOC.studios = blocBarres("studio", 12);
BLOC.radar = (b, d, pid, f) => {
  let ami = memo("radar_ami", ""), mes = memo("radar_mes", "moy_note");
  const dessiner = () => {
    const cfg = { mode: "agrege", vue: "radar", dim: "genre", mes, top: 8, profils: [pid || "", ...(ami && ami !== pid ? [ami] : [])], filtres: f, min: 2 };
    if (mes === "nb") cfg.mes = "pct";
    if (mes === "nb") { // part de chaque genre (%), comparable entre profils
      const profs = cfg.profils; const cats = St.grouper(d.T, "genre", 8).map(([v]) => v);
      const series = profs.map((p, i) => { const T = St.filtrer(St.donnees(p || undefined), f).T; const tot = T.length || 1; return { nom: p ? S.nomDe(p) : S.moi.profil.nom, couleur: S.COULEURS[i], valeurs: cats.map(c => 100 * T.filter(r => (r.m?.g || []).includes(c)).length / tot), bruts: cats.map(c => S.fmtNote(100 * T.filter(r => (r.m?.g || []).includes(c)).length / tot) + " %") }; });
      zoneDe(b).innerHTML = G.legende(series) + `<div data-g></div>`;
      G.radar($("[data-g]", b), { axes: cats.map(c => S.GENRES[c] || c), series, hauteur: 320 });
      return;
    }
    St.dessiner(zoneDe(b), cfg);
  };
  segments(b, [["moy_note", "Ta moyenne"], ["nb", "Part des films"]], mes, v => { mes = S.filtresMemo.radar_mes = v; dessiner(); });
  selectAmis(b, ami, v => { ami = S.filtresMemo.radar_ami = v; dessiner(); });
  dessiner();
};
// v49 : la frise des années de sortie. Une barre par année (hauteur = nombre de titres, teinte = ta moyenne), large
// et facile à toucher ; une année choisie montre ses titres, du mieux noté au moins bien. Les décennies servent de raccourcis.
BLOC.annees = (b, d) => {
  const z = zoneDe(b);
  const par = new Map();
  for (const t of d.T) { const a = t.m?.a; if (a) (par.get(a) || par.set(a, []).get(a)).push(t); }
  if (!par.size) { z.innerHTML = S.vide("Pas encore de titres datés"); return; }
  const ans = [...par.keys()], min = Math.min(...ans), max = Math.max(...ans);
  const tous = []; for (let a = min; a <= max; a++) tous.push(a);
  const nMax = Math.max(...[...par.values()].map(l => l.length));
  const moyDe = l => moyenne(l.map(t => t.note).filter(n => n != null));
  const teinte = m => m == null ? "rgba(255,255,255,.18)" : `hsl(${Math.round(Math.max(0, Math.min(1, (m - 4) / 5)) * 130)}, 55%, ${42 + Math.max(0, Math.min(1, (m - 4) / 5)) * 10}%)`;
  const memo = S.filtresMemo.stats_annee;
  const choisie = par.has(memo) ? memo : [...par.entries()].sort((x, y) => y[1].length - x[1].length)[0][0];
  const decs = [...new Set(tous.map(a => Math.floor(a / 10) * 10))];
  z.innerHTML = `<div class="frise-decennies">${decs.map(dc => `<button class="puce" data-dec="${dc}">${String(dc).slice(2)}s</button>`).join("")}</div>
    <div class="frise" data-frise>${tous.map(a => { const l = par.get(a) || [], m = moyDe(l);
      return `<button class="frise-an${a === choisie ? " actif" : ""}${l.length ? "" : " vide"}" data-an="${a}" ${l.length ? "" : "disabled"} title="${a} : ${S.pluriel(l.length, "titre")}${m != null ? `, moyenne ${S.fmtNote(Math.round(m * 10) / 10)}` : ""}">
        <span class="frise-barre" style="height:${l.length ? Math.max(6, Math.round(l.length / nMax * 100)) : 2}%;background:${teinte(m)}"></span><span class="frise-lib">${a % 5 === 0 || a === choisie ? a : ""}</span></button>`; }).join("")}</div>
    <div class="frise-legende mini discret">Hauteur : nombre de titres. Couleur : ta moyenne (rouge, bas ; vert, haut).</div>
    <div data-annee></div>`;
  const montrer = a => {
    S.filtresMemo.stats_annee = a;
    $$(".frise-an", z).forEach(x => x.classList.toggle("actif", +x.dataset.an === a));
    $$(".frise-an .frise-lib", z).forEach(x => { const an = +x.parentNode.dataset.an; x.textContent = an % 5 === 0 || an === a ? an : ""; });
    const l = (par.get(a) || []).slice().sort((x, y) => (y.note ?? -1) - (x.note ?? -1) || (y.m?.ir || 0) - (x.m?.ir || 0));
    const m = moyDe(l);
    $("[data-annee]", z).innerHTML = `<div class="frise-detail"><h3>${a}</h3><div class="chiffres-ligne"><span><b>${S.fmtNombre(l.length)}</b> ${l.length > 1 ? "titres" : "titre"}</span>${m != null ? `<span><b>${S.fmtNote(Math.round(m * 10) / 10)}</b> moyenne</span>` : ""}<span><b>${S.fmtNombre(l.filter(t => t.coeur).length)}</b> coups de cœur</span></div>
      <div class="lignes">${l.map(t => S.ligneTitre(t.cle, { glisse: false, droite: t.note != null ? `<span class="note-txt">${S.fmtNote(t.note)}</span>` : `<span class="etat-txt">vu</span>` })).join("")}</div></div>`;
  };
  const fr = $("[data-frise]", z);
  fr.onclick = e => { const x = e.target.closest("[data-an]"); if (x && !x.disabled) montrer(+x.dataset.an); };
  $$("[data-dec]", z).forEach(x => x.onclick = () => { const el2 = $(`[data-an="${x.dataset.dec}"]`, fr) || $(`[data-an]:not(.vide)`, fr); el2?.scrollIntoView({ inline: "start", block: "nearest", behavior: "smooth" }); });
  montrer(choisie);
  requestAnimationFrame(() => $(".frise-an.actif", fr)?.scrollIntoView({ inline: "center", block: "nearest" }));
};
BLOC.decennies = (b, d, pid, f) => St.dessiner(zoneDe(b), { mode: "agrege", vue: "barres", dim: "decennie", mes: "nb", profils: [pid || ""], filtres: f });
BLOC.durees = (b, d, pid, f) => St.dessiner(zoneDe(b), { mode: "agrege", vue: "barres", dim: "duree", mes: "nb", profils: [pid || ""], filtres: Object.assign({}, f, { type: "m" }) });
BLOC.pays = (b, d, pid, f) => {
  let mes = memo("pays_mes", "nb");
  const zone = zoneDe(b);
  zone.innerHTML = `<div data-carte></div><div data-liste style="margin-top:12px"></div>`;
  const dessiner = () => {
    St.dessiner($("[data-carte]", zone), { mode: "agrege", vue: "carte", dim: "pays", mes: mes === "moy" ? "moy_note" : "nb", profils: [pid || ""], filtres: f, top: 300, min: mes === "moy" ? 2 : 1 });
    const g = St.grouper(d.T, "pays", 10).map(([v, l]) => ({ v, nb: l.length, moy: moyenne(l.map(r => r.note).filter(n => n != null)) }));
    G.barresH($("[data-liste]", zone), g.map(x => ({ lib: S.pays(x.v), v: x.nb, sous: x.moy != null ? `moy. ${S.fmtNote(x.moy)}` : "", lien: `#/stats?pays=${x.v}` })));
  };
  segments(b, [["nb", "Nombre"], ["moy", "Ta moyenne"]], mes, v => { mes = S.filtresMemo.pays_mes = v; dessiner(); });
  const nbPays = new Set(d.T.flatMap(r => r.m?.p || [])).size;
  $("[data-act]", b).innerHTML = `<span class="mini discret">${S.pluriel(nbPays, "pays", "pays")}</span>`;
  dessiner();
};
BLOC.budget = (b, d, pid, f) => {
  let y = memo("budget_y", "note");
  const dessiner = () => St.dessiner(zoneDe(b), { mode: "nuage", x: "budget", y, profils: [pid || ""], filtres: Object.assign({}, f, { type: "m" }) });
  segments(b, [["note", "Ta note"], ["recettes", "Recettes"], ["rentab", "Rentabilité"]], y, v => { y = S.filtresMemo.budget_y = v; dessiner(); });
  dessiner();
};
BLOC.decouvertes = (b, d) => {
  const vu = { real: new Map(), acteur: new Map() };
  const evenements = [];
  const ordre = [...d.T].sort((a, b) => (a.premiere || "0000").localeCompare(b.premiere || "0000"));
  for (const r of ordre) {
    for (const [role, ids] of [["real", r.m?.eq?.real || r.m?.re || []], ["acteur", (r.m?.ca || []).slice(0, 5)]]) {
      for (const id of ids) if (!vu[role].has(id)) { vu[role].set(id, r); if (r.premiere) evenements.push({ role, id, r }); }
    }
  }
  const parAn = d3.rollup(evenements, l => ({ real: l.filter(e => e.role === "real").length, acteur: l.filter(e => e.role === "acteur").length }), e => e.r.premiere.slice(0, 4));
  const ans = [...parAn.keys()].sort();
  const z = zoneDe(b);
  z.innerHTML = `<div data-g></div><div class="section-titre" style="margin:14px 0 6px"><h2 style="font-size:14px">Dernières découvertes</h2></div><div class="classement-p">${evenements.filter(e => e.role === "real").slice(-8).reverse().map(e => { const p = pers(e.id); return `<a href="#/personne/${e.id}"><span class="n"></span>${S.portrait(p.ph, p.n)}<span><b style="font-weight:550">${esc(p.n || "")}</b><br><span class="mini discret">avec ${esc(S.nomTitre(e.r.m))}, ${S.fmtDate(e.r.premiere, true)}</span></span><span></span></a>`; }).join("") || `<div class="vide petit">Ajoute des films à ton journal pour voir tes découvertes.</div>`}</div>`;
  if (ans.length) {
    const series = [{ nom: "Réalisateurs", couleur: S.COULEURS[0], valeurs: ans.map(a => parAn.get(a).real) }, { nom: "Acteurs (rôles principaux)", couleur: S.COULEURS[2], valeurs: ans.map(a => parAn.get(a).acteur) }];
    $("[data-g]", z).innerHTML = G.legende(series) + "<div></div>";
    G.barres($("[data-g] > div:last-child", z), { categories: ans, series, hauteur: 200 });
  }
};
BLOC.revisionnages = (b, d) => {
  const l = d.T.filter(r => r.nbVis > 1).sort((a, b) => b.nbVis - a.nbVis).slice(0, 12);
  zoneDe(b).innerHTML = l.length ? `<div class="lignes">${l.map(r => S.ligneTitre(r.cle, { glisse: false, droite: `<span class="mini">${r.nbVis} fois</span>${r.note != null ? `<span class="note-txt">${S.fmtNote(r.note)}</span>` : ""}` })).join("")}</div>` : `<div class="vide petit">Aucun film vu plusieurs fois (dans ton journal).</div>`;
};
St.compat = (pa, pb) => {
  const A = new Map(St.donnees(pa || undefined).T.filter(r => r.note != null).map(r => [r.cle, r]));
  const communs = St.donnees(pb || undefined).T.filter(r => r.note != null && A.has(r.cle)).map(r => ({ cle: r.cle, m: r.m, a: A.get(r.cle).note, b: r.note }));
  if (!communs.length) return { n: 0 };
  const ecart = moyenne(communs.map(c => Math.abs(c.a - c.b)));
  const pts = communs.map(c => ({ x: c.a, y: c.b }));
  const mx = moyenne(pts.map(p => p.x)), my = moyenne(pts.map(p => p.y));
  let s1 = 0, s2 = 0, s3 = 0; for (const p of pts) { s1 += (p.x - mx) * (p.y - my); s2 += (p.x - mx) ** 2; s3 += (p.y - my) ** 2; }
  const r = s2 && s3 ? s1 / Math.sqrt(s2 * s3) : 0;
  const accord = Math.max(0, Math.round(100 - ecart * 12));
  return { n: communs.length, ecart, r, accord, communs, desaccords: [...communs].sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 5), coeurs: [...communs].sort((x, y) => (y.a + y.b) - (x.a + x.b)).slice(0, 5) };
};
BLOC.compat = (b, d, pid) => {
  const amis = Object.keys(S.amis).filter(a => a !== pid);
  if (!amis.length) { zoneDe(b).innerHTML = `<div class="vide petit">Tes amis apparaîtront ici dès que la synchro GitHub sera réglée (Réglages).</div>`; return; }
  let ami = memo("compat_ami", amis[0]);
  if (!amis.includes(ami)) ami = amis[0];
  const dessiner = () => {
    const c = St.compat(pid, ami);
    const z = zoneDe(b);
    if (!c.n) { z.innerHTML = `<div class="vide petit">Aucun film noté en commun avec ${esc(S.nomDe(ami))}.</div>`; return; }
    z.innerHTML = `<div class="chiffres"><div class="chiffre"><b>${c.accord} %</b><span>d'accord (écart moyen ${S.fmtNote(c.ecart)} pt)</span></div><div class="chiffre"><b>${S.fmtNombre(c.n)}</b><span>films notés en commun</span></div><div class="chiffre"><b>${c.r.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}</b><span>corrélation de vos notes</span></div></div>
      <div class="grille-2 compat-listes" style="margin-top:12px;gap:14px"><div><div class="mini muet" style="margin:4px 0 6px">Vos plus gros désaccords</div><div class="lignes">${c.desaccords.map(x => S.ligneTitre(x.cle, { glisse: false, droite: `<span class="note-txt">${S.fmtNote(x.a)}</span><span class="discret">/</span><span class="note-txt" style="color:var(--c2)">${S.fmtNote(x.b)}</span>` })).join("")}</div></div>
      <div><div class="mini muet" style="margin:4px 0 6px">Vos coups de cœur communs</div><div class="lignes">${c.coeurs.map(x => S.ligneTitre(x.cle, { glisse: false, droite: `<span class="note-txt">${S.fmtNote(x.a)}</span><span class="discret">/</span><span class="note-txt" style="color:var(--c2)">${S.fmtNote(x.b)}</span>` })).join("")}</div></div></div>
      <div data-g style="margin-top:12px"></div>`;
    const series = [{ nom: `${pid ? S.nomDe(pid) : "Toi"} (x) contre ${S.nomDe(ami)} (y)`, couleur: S.COULEURS[0], points: c.communs.map(x => ({ x: x.a + (Math.random() - .5) * .18, y: x.b + (Math.random() - .5) * .18, lib: S.nomTitre(x.m), cle: x.cle, info: `<div class="l">${esc(pid ? S.nomDe(pid) : "Toi")} ${S.fmtNote(x.a)}, ${esc(S.nomDe(ami))} ${S.fmtNote(x.b)}</div>` })) }];
    G.points($("[data-g]", z), { series, x: { titre: pid ? S.nomDe(pid) : "Ta note", domaine: [0, 10] }, y: { titre: S.nomDe(ami), domaine: [0, 10] }, hauteur: 280 });
  };
  const s = el(`<select class="champ" style="width:auto;height:32px;font-size:12.5px">${amis.map(a => `<option value="${esc(a)}">${esc(S.nomDe(a))}</option>`).join("")}</select>`);
  s.value = ami; s.onchange = () => { ami = S.filtresMemo.compat_ami = s.value; dessiner(); }; outilsDe(b).append(s);
  dessiner();
};
BLOC.completion = (b, d, pid) => {
  const z = zoneDe(b);
  const vus = new Set(d.T.map(r => r.cle));
  const fav = Object.entries(S.vivants(S.docDe(pid)?.favoris));
  z.innerHTML = `<div data-fav></div><div class="section-titre" style="margin:16px 0 8px"><h2 style="font-size:14px">Palmarès</h2></div><div data-prix class="barres-h"></div>`;
  if (fav.length) {
    $("[data-fav]", z).innerHTML = S.chargement();
    S.api("/api/filmos?ids=" + fav.map(([id]) => id).join(",")).then(fl => {
      const auj = S.aujourdhui();
      const lignes = fav.map(([id, p]) => { const l = (fl[id] || []).filter(([, roles, fmt, date]) => date && date <= auj && fmt !== "court" && (roles.includes("real") || roles.includes(p.metier === "acteur" ? "acteur" : "real") || roles.includes(p.metier))); const v = l.filter(([c]) => vus.has(c)).length; return { lib: p.nom, v: l.length ? 100 * v / l.length : 0, txt: `${v}/${l.length}`, lien: `#/personne/${id}` }; }).sort((a, b) => b.v - a.v);
      G.barresH($("[data-fav]", z), lignes);
    }).catch(() => $("[data-fav]", z).innerHTML = `<div class="vide petit">Hors ligne.</div>`);
  } else $("[data-fav]", z).innerHTML = `<div class="vide petit">Ajoute des personnes en favori (cœur sur leur page) pour suivre ta complétion de leur filmographie.</div>`;
  S.api("/api/palmares").then(liste => {
    const cont = $("[data-prix]", z);
    cont.innerHTML = Object.entries(liste).map(([k, nom]) => `<div class="barre-h" data-prix-cle="${k}" style="cursor:pointer"><span class="lib">${esc(nom)}</span><span class="piste"><i style="width:0"></i></span><span class="val mini discret">…</span></div>`).join("");
    for (const [k] of Object.entries(liste)) S.api("/api/palmares/" + k).then(p => {
      const l = $(`[data-prix-cle="${k}"]`, cont); if (!l) return;
      const v = p.films.filter(f => vus.has(f.cle)).length;
      $("i", l).style.width = Math.max(1.5, 100 * v / (p.films.length || 1)) + "%";
      $(".val", l).innerHTML = `${v}/${p.films.length}`;
      l.onclick = () => S.aller(`#/palmares/${k}`);
    }).catch(() => { const l = $(`[data-prix-cle="${k}"] .val`, cont); if (l) l.textContent = "hors ligne"; });
  }).catch(() => {});
};
BLOC.cinema = (b, d) => {
  const c = d.V.filter(v => v.ou?.type === "cinema");
  const z = zoneDe(b);
  if (!c.length) { z.innerHTML = `<div class="vide petit">Indique « Cinéma » dans les détails d'un visionnage pour voir tes séances ici.</div>`; return; }
  const prix = c.filter(v => v.prix);
  z.innerHTML = `<div class="chiffres"><div class="chiffre"><b>${c.length}</b><span>séances</span></div><div class="chiffre"><b>${S.fmtNote(prix.reduce((s, v) => s + v.prix, 0))} €</b><span>dépensés (${prix.length ? S.fmtNote(moyenne(prix.map(v => v.prix))) + " € en moyenne" : "prix non notés"})</span></div><div class="chiffre"><b>${new Set(c.map(v => v.ou.cinema).filter(Boolean)).size}</b><span>cinémas différents</span></div></div><div data-l style="margin-top:12px"></div>`;
  const g = St.grouper(c, "cinema", 10);
  G.barresH($("[data-l]", z), g.map(([v, l]) => ({ lib: v, v: l.length, sous: l.some(x => x.prix) ? `${S.fmtNote(l.reduce((s, x) => s + (x.prix || 0), 0))} €` : "" })));
};
BLOC.avec = (b, d) => {
  const g = St.grouper(d.V, "avec", 12);
  if (!g.length) { zoneDe(b).innerHTML = `<div class="vide petit">Indique avec qui tu as vu un film (détails du visionnage).</div>`; return; }
  G.barresH(zoneDe(b), g.map(([v, l]) => ({ lib: S.amis[v]?.profil?.nom || v, v: l.length, sous: `moy. ${S.fmtNote(moyenne(l.map(x => x.note).filter(n => n != null)))}` })));
};

// ta note en face de la note IMDb, film par film : au-dessus de la diagonale, tu as aimé plus que le public
BLOC.contre_public = (b, d) => {
  const l = d.T.filter(t => t.note != null && t.m?.ir);
  if (l.length < 5) { zoneDe(b).innerHTML = `<div class="vide petit">Note au moins cinq films qui ont une note IMDb.</div>`; return; }
  const plus = [...l].sort((a, b2) => (b2.note - b2.m.ir) - (a.note - a.m.ir)), moins = [...plus].reverse();
  const pts = l.map(t => ({ x: t.m.ir, y: t.note, lib: `${S.nomTitre(t.m)} : toi ${S.fmtNote(t.note)}, IMDb ${S.fmtNote(t.m.ir)}`, cle: t.cle }));
  const ligne = t => `<a href="#/titre/${t.cle}"><b>${esc(S.nomTitre(t.m))}</b> <span>${S.fmtNote(t.note)} contre ${S.fmtNote(t.m.ir)}</span></a>`;
  zoneDe(b).innerHTML = `<div data-g></div><div class="cp-listes"><div><h4>Tu as aimé plus que le public</h4>${plus.slice(0, 5).filter(t => t.note > t.m.ir).map(ligne).join("")}</div><div><h4>Tu as aimé moins</h4>${moins.slice(0, 5).filter(t => t.note < t.m.ir).map(ligne).join("")}</div></div>`;
  G.points($("[data-g]", b), { series: [{ nom: "Tes films", couleur: S.COULEURS[0], points: pts }], x: { titre: "IMDb", domaine: [Math.max(0, Math.floor(d3.min(pts, p => p.x)) - 0.5), 10] }, y: { titre: "Ta note", domaine: [0, 10] }, hauteur: 300, diagonale: true });
};
// la note prédite : à quel point l'algorithme te connaît (chaque film est prédit sans sa propre note)
BLOC.prediction = (b) => {
  zoneDe(b).innerHTML = S.chargement();
  b.id = "prediction";
  S.api("/api/prediction-bilan").then(r => {
    if (!b.isConnected) return;
    if (!r.n || r.n < 10) { zoneDe(b).innerHTML = `<div class="vide petit">Note au moins 10 titres.</div>`; return; }
    const v = x => String(x).replace(".", ",");
    const pct = x => Math.round(x * 100) + " %";
    const bins = d3.range(-4, 4.5, 0.5).map(x => ({ x, n: r.ecarts.filter(e => e >= x - 0.25 && e < x + 0.25).length }));
    const max = d3.max(bins, x => x.n) || 1;
    const film = x => `<a href="#/titre/${x.cle}">${S.affiche({ af: x.af, t: x.t }, { taille: "w92" })}<span><b>${esc(x.t)}</b><small>prédit ${S.fmtNote(x.pred)}, noté ${S.fmtNote(x.note)}</small></span></a>`;
    zoneDe(b).innerHTML = `<div class="pf-chiffres">
        <div><b>${v(r.mae)}</b><span>écart moyen</span></div>
        <div><b>${pct(r.a_demi)}</b><span>à 0,5 près</span></div>
        <div><b>${pct(r.a_un)}</b><span>à 1 point près</span></div>
        ${r.progression ? `<div><b>${S.fmtNombre(r.progression.calcules)}</b><span>films prédits${r.progression.telephone ? " (sur ton PC)" : ` sur ${S.fmtNombre(r.progression.candidats)} trouvés`}</span></div>` : ""}
        <div><b>${v(r.moy_pred)} / ${v(r.moy_note)}</b><span>moyenne prédite / ta moyenne</span></div>
        <div><b>${r.biais > 0 ? "+" : ""}${v(r.biais)}</b><span>${Math.abs(r.biais) < 0.1 ? "ni trop haut ni trop bas" : r.biais > 0 ? "prédit un peu trop haut" : "prédit un peu trop bas"}</span></div>
      </div>
      ${r.dynamique ? `<p class="mini discret">Notes prédites sur tes titres notés : de ${v(r.dynamique.min)} à ${v(r.dynamique.max)}, sans recentrage ni prudence (somme directe au dixième).</p>` : ""}
      <p class="mini discret">Avec seulement la moyenne IMDb / Letterboxd brute, l'écart moyen serait de ${v(r.mae_base)} : tes réalisateurs, acteurs, genres… ${r.mae < r.mae_base ? `font gagner ${v(Math.round((r.mae_base - r.mae) * 100) / 100)} point.` : "n'aident pas encore beaucoup."} Chaque film est prédit sans sa propre note, sur ${S.pluriel(r.n, "titre")} noté${r.n > 1 ? "s" : ""}.</p>
      ${(r.par_mois || []).length >= 2 ? (() => { const mx = d3.max(r.par_mois, x => x[1]) || 1; return `<h4 class="pf-t">Précision mois par mois <small class="discret">(écart moyen sur les titres notés ce mois-là ; plus c'est bas, mieux c'est)</small></h4>
        <div class="abo-mois pf-mois">${r.par_mois.map(([m, e, n]) => `<div class="abo-m" title="${S.fmtDate(m)} : écart moyen ${String(e).replace(".", ",")} sur ${n} titres"><i style="height:${Math.max(4, Math.round(e / mx * 100))}%"></i><span>${String(e).replace(".", ",")}</span><small>${new Date(m + "-15").toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}</small></div>`).join("")}</div>`; })() : ""}
      ${r.ia ? `<p class="mini discret">IA entraînée ${r.ia.recue ? "sur ton PC (reçue par la synchro)" : "ici"} le ${new Date(r.ia.t * 1000).toLocaleDateString("fr-FR")} sur ${r.ia.n} titres ; ${r.ia.utile === false ? "elle ne faisait pas mieux que le reste du calcul sur des films qu'elle n'avait pas vus, elle est donc mise de côté pour l'instant" : "elle n'est gardée que si elle fait mieux"} ; réentraînée tous les 10 titres notés.</p>` : `<p class="mini discret">L'IA (arbres de décision) s'entraîne sur le PC à partir de 60 titres notés, puis tous les 10 ; le téléphone la reçoit par la synchro.</p>`}
      ${r.facon ? `<h4 class="pf-t">Ta façon de noter</h4><p class="mini discret">Sur tes films, tu mets ${v(r.facon.ta_moy)} en moyenne, le public ${v(r.facon.pub_moy)}. Quand le public monte d'un point, tu montes de ${v(r.facon.pente)}.
        Ton écart au public est ensuite mesuré type de film par type de film${r.repartition ? ", les notes prédites sont calquées sur la répartition de tes vraies notes" : ""}${r.contraste ? `, puis l'écart à ta moyenne est amplifié ×${v(r.contraste)} (réglable dans Réglages) et étiré encore au-dessus de ${v(r.haut_etire[0])}` : ""}.${r.mae_somme != null ? ` Avant cette répartition, l'écart moyen était de ${v(r.mae_somme)}.` : ""}</p>` : ""}
      ${(r.types || []).length ? `<h4 class="pf-t">Les types de film où tu t'écartes le plus du public</h4>
        <div class="evo-liste">${r.types.map(x => { const nom = S.nomTypeFilm(x);
          return `<div class="evo-l ${x.ecart > 0 ? "plus" : "moins"}"><span class="evo-n">${esc(nom)}</span><span class="evo-v"><b>${x.ecart > 0 ? "+" : "−"}${v(Math.abs(x.ecart))}</b></span><small>toi ${v(x.ta_moy)} · public ${v(x.pub_moy)} · ${x.n} titres</small></div>`; }).join("")}</div>` : ""}
      ${r.importance && Object.keys(r.importance).length ? `<p class="mini discret">Tes réglages d'importance : ${Object.entries(r.importance).filter(([, f]) => f !== 1).map(([k, f]) => `${{ real: "réalisation", image: "photographie", scen: "scénario", acteurs: "acteurs et musique", type: "type de film", amis: "amis", proches: "films proches", sagas: "sagas, prix, conseils" }[k] || k} ×${v(f)}`).join(" · ") || "tout à 5"} (Réglages → Tes notes).</p>` : ""}
      ${r.etoiles && Object.keys(r.etoiles).length ? `<p class="mini discret">Bonus de départ des personnes étoilées, appris sur tes notes : ${[[3, "★★★"], [2, "★★"], [1, "★"], [0, "à suivre"]].filter(([k]) => r.etoiles[k] != null).map(([k, l]) => `${l} +${v(r.etoiles[k])}`).join(" · ")}.</p>` : ""}
      ${(r.criteres || []).length ? `<h4 class="pf-t">Ce qui compte le plus dans tes notes détaillées <small class="discret">(à quel point chaque critère va avec ta note finale)</small></h4>
        <div class="coefs">${r.criteres.slice(0, 12).map(x => `<div><span>${esc(S.libCritere(x.critere))}<small class="discret"> · ${x.n} films${x.ecart_aimes != null ? ` · ${x.ecart_aimes > 0 ? "+" : "−"}${v(Math.abs(x.ecart_aimes))} sur tes films aimés` : ""}</small></span><b>${Math.round(x.correlation * 100)} %</b></div>`).join("")}</div>` : ""}
      ${(r.erreurs_types || []).length ? `<h4 class="pf-t">Où l'algorithme se trompe le plus <small class="discret">(prédit sans ta note ; + : il te surestime)</small></h4>
        <div class="evo-liste">${r.erreurs_types.map(x => `<div class="evo-l ${x.ecart < 0 ? "plus" : "moins"}"><span class="evo-n">${esc(S.nomTypeFilm(x))}</span><span class="evo-v"><b>${x.ecart > 0 ? "+" : "−"}${v(Math.abs(x.ecart))}</b></span><small>${x.ecart > 0 ? "il te surestime" : "il te sous-estime"} · ${x.n} titres</small></div>`).join("")}</div>` : ""}
      ${r.coefs && Object.keys(r.coefs).length ? `<h4 class="pf-t">Coefficients des métiers <small class="discret">(appris sur tes notes : la part de l'écart qu'on garde)</small></h4>
        <div class="coefs">${[["real", "Réalisation"], ["scen", "Scénario"], ["image", "Photographie"], ["musique", "Musique"], ["montage", "Montage"], ["acteur", "Acteurs 1 à 3 (4 à 6 : ×0,6)"], ["pers", "Une même personne, tous rôles"]].filter(([k]) => r.coefs[k] != null).map(([k, l]) => `<div><span>${l}</span><b>${v(r.coefs[k])}</b></div>`).join("")}</div>` : ""}
      ${Object.keys(r.poids || {}).length ? `<h4 class="pf-t">Ce qui pèse dans tes notes</h4><div data-pf-poids></div>` : ""}
      <div class="pf-histo"><div class="ph-barres">${bins.map(x => `<i class="${x.x === 0 ? "toi" : ""}" style="height:${Math.max(2, Math.round(x.n / max * 100))}%" title="${x.x > 0 ? "+" : ""}${v(x.x)} : ${x.n}"></i>`).join("")}</div>
        <div class="ph-axe"><span>tu as aimé moins (−4)</span><span>pile</span><span>tu as aimé plus (+4)</span></div></div>
      ${(r.evolution || []).length ? `<h4 class="pf-t">Évolution de tes goûts <small class="discret">(ton écart au public ces 2 dernières années, contre avant)</small></h4>
        <div class="evo-liste">${r.evolution.slice(0, 12).map(x => { const nom = x.famille === "genre" ? (S.GENRES[x.id] || x.id) : x.famille === "pays" ? S.pays(x.id) : x.famille === "langue" ? S.langue(x.id) : x.famille === "decennie" ? `Années ${String(x.id).slice(2)}` : x.famille === "duree" ? ({ court: "Films courts", normal: "Films de durée normale", long: "Films longs", tres_long: "Films très longs" }[x.id] || x.id) : (x.nom || x.id);
          const f = e => (e > 0 ? "+" : e < 0 ? "−" : "") + v(Math.abs(e));
          return `<div class="evo-l ${x.delta > 0 ? "plus" : "moins"}"><span class="evo-n">${esc(nom)}</span><span class="evo-v">${f(x.avant)} → <b>${f(x.recent)}</b></span><small>${x.delta > 0 ? "tu aimes de plus en plus" : "tu aimes de moins en moins"} · ${x.n_avant} puis ${x.n_recent} titres</small></div>`; }).join("")}</div>` : ""}
      <div class="pf-cols">${[["Plus aimés que prévu", r.meilleurs], ["Moins aimés que prévu", r.pires], ["Vu juste", r.justes]].filter(([, l]) => l.length).map(([t, l]) => `<div><h4>${t}</h4><div class="pf-films">${l.map(film).join("")}</div></div>`).join("")}</div>`;
    const zp = $("[data-pf-poids]", b);
    if (zp) {
      const LIB = { public: "Le public", popularite: "La notoriété", duree: "La durée", annee: "L'année", format: "Film ou série", real: "Les réalisateurs", scen: "Les scénaristes",
        acteur: "Les acteurs", musique: "Les compositeurs", image: "Les chefs op", montage: "Les monteurs", decors: "Les décorateurs", costumes: "Les costumes", son: "Le son", vfx: "Les effets",
        prod: "Les producteurs", casting: "Le casting", pers: "Les personnes, tous rôles", genre: "Les genres", decennie: "La décennie", pays: "Les pays", langue: "La langue",
        motcle: "Les thèmes", societe: "Les sociétés", saga: "Les sagas", prix: "Les prix reçus", nom: "Les nominations", fmt: "Le format", crit: "Tes notes détaillées", knn: "Les films qui ressemblent", amis: "Tes amis",
        niveau: "Le niveau du public", aff: "IMDb ou Letterboxd", facon: "Ta façon de noter", semblables: "Les films qui ressemblent", synopsis: "Les histoires proches", reco_vers: "Les films qui le recommandent",
        reco_de: "Ce qu'il recommande", "genre*niveau": "Genre × niveau du public", "genre*decennie": "Genre × époque", "genre*genre": "Deux genres ensemble",
        "real*genre": "Réalisateur × genre", "genre*duree": "Genre × durée", "pays*genre": "Pays × genre" };
      const l = Object.entries(r.poids || {}).filter(([, v]) => v > 0.005).sort((a, c) => c[1] - a[1]).slice(0, 10);
      const tot = d3.sum(l, x => x[1]) || 1;
      G.barresH(zp, l.map(([k, v]) => ({ lib: LIB[k] || k, v: v / tot * 100, txt: Math.round(v / tot * 100) + " %" })));
    }
  }).catch(() => { zoneDe(b).innerHTML = `<div class="vide petit">Hors ligne.</div>`; });
};
// l'abonnement cinéma (Pathé…) : prix réel par séance, mois rentabilisés ou pas
BLOC.abonnement = (b, d) => {
  const a = S.reglage("abonnement_cine", null) || {};
  const ens = S.normNom(a.enseigne || "Pathé");
  const seances = d.V.filter(v => v.date && v.ou?.type === "cinema" && S.normNom(v.ou.cinema || "").includes(ens));
  if (!a.prix) { zoneDe(b).innerHTML = `<div class="vide petit">Indique le prix de ton abonnement dans <a href="#/reglages/cinemas" class="lien-souligne">Réglages → Cinémas</a>.${seances.length ? ` ${S.pluriel(seances.length, "séance")} ${esc(a.enseigne || "Pathé")} déjà dans ton journal.` : ""}</div>`; return; }
  const debut = a.depuis || (seances.map(v => v.date.slice(0, 7)).sort()[0]) || new Date().toISOString().slice(0, 7);
  const fin = new Date().toISOString().slice(0, 7);
  const mois = []; for (let m = debut; m <= fin; ) { mois.push(m); const [y, mm] = m.split("-").map(Number); m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`; }
  const L = mois.map(m => { const l = seances.filter(v => v.date.startsWith(m)); const sup = d3.sum(l, v => +v.prix || 0); return { m, n: l.length, cout: a.prix + sup, parSeance: l.length ? (a.prix + sup) / l.length : null }; });
  const tot = d3.sum(L, x => x.cout), n = d3.sum(L, x => x.n), place = a.place || null;
  const rentables = place ? L.filter(x => x.n && x.parSeance <= place).length : null;
  const eco = place ? n * place - tot : null;
  const max = d3.max(L, x => x.n) || 1;
  const e = v => v.toFixed(2).replace(".", ",") + " €";
  zoneDe(b).innerHTML = `<div class="pf-chiffres"><div><b>${S.fmtNombre(n)}</b><span>séances ${esc(a.enseigne || "Pathé")} depuis ${S.fmtDate(debut)}</span></div>
      <div><b>${n ? e(tot / n) : "–"}</b><span>prix réel par séance (suppléments compris)</span></div>
      ${place ? `<div><b>${rentables} / ${L.length}</b><span>mois rentabilisés (place à ${e(place)})</span></div><div><b>${eco >= 0 ? "+" : "−"}${e(Math.abs(eco))}</b><span>${eco >= 0 ? "économisés" : "perdus"} par rapport à des places à l'unité</span></div>` : ""}</div>
    <div class="abo-mois">${L.slice(-18).map(x => `<div class="abo-m ${place && x.n ? (x.parSeance <= place ? "ok" : "ko") : x.n ? "" : "ko"}" title="${S.fmtDate(x.m)} : ${S.pluriel(x.n, "séance")}${x.n ? `, ${e(x.parSeance)} la séance` : ""}">
      <i style="height:${Math.max(3, Math.round(x.n / max * 100))}%"></i><span>${x.n}</span><small>${new Date(x.m + "-15").toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}</small></div>`).join("")}</div>
    ${place ? `<p class="mini discret">Barre blanche : mois rentabilisé (moins cher qu'une place à ${e(place)}). Il faut ${Math.ceil(a.prix / place)} séances par mois pour rentabiliser ${e(a.prix)}.</p>` : ""}`;
};
// la carte de tes cinémas (fond OpenStreetMap, assombri) : un point par salle, sa taille selon le nombre de séances
BLOC.carte_cines = (b) => {
  const z = zoneDe(b);
  z.innerHTML = S.chargement();
  const charger = (essais = 0) => S.api("/api/geo/cinemas").then(d => {
    if (!b.isConnected) return;
    if (!d.r.length) { z.innerHTML = `<div class="vide petit">Aucune séance de cinéma dans ton journal.</div>`; return; }
    const pts = d.r.filter(x => x.pos);
    z.innerHTML = `<div data-carte-t></div><div class="cc-liste">${d.r.map(x => `<a href="#/stats?o=cinemas&c=${encodeURIComponent(x.nom)}"><b>${esc(x.nom)}</b><span>${S.pluriel(x.n, "séance")}${x.moy != null ? ` · moy. ${S.fmtNote(Math.round(x.moy * 10) / 10)}` : ""}${x.pos ? "" : " · position inconnue"}</span></a>`).join("")}</div>
      ${d.attente ? `<p class="mini discret">Recherche de la position de ${S.pluriel(d.attente, "cinéma")} sur OpenStreetMap…</p>` : ""}`;
    if (pts.length) S.carteTuiles($("[data-carte-t]", z), pts.map(x => ({ lat: x.pos[0], lon: x.pos[1], r: 5 + Math.sqrt(x.n) * 3, titre: `<b>${esc(x.nom)}</b><div class="l">${S.pluriel(x.n, "séance")}${x.moy != null ? `, moyenne ${S.fmtNote(Math.round(x.moy * 10) / 10)}` : ""}${x.der ? `<br>dernière : ${S.fmtDate(x.der)}` : ""}</div>` })));
    if (d.attente && essais < 6) setTimeout(() => charger(essais + 1), 5000);
  }).catch(() => { z.innerHTML = `<div class="vide petit">Hors ligne.</div>`; });
  charger();
};
// tes records : plus long, plus ancien, plus revu, série de jours au cinéma, mois le plus chargé…
BLOC.records = (b, d) => {
  const T = d.T, V = d.V.filter(v => v.date && !v.approx);
  if (!T.length) { zoneDe(b).innerHTML = `<div class="vide petit">Ton journal est vide.</div>`; return; }
  const films = T.filter(t => t.m?.ty === "m");
  const long = films.filter(t => t.m.r).sort((a, b2) => b2.m.r - a.m.r)[0], court = films.filter(t => t.m.r >= 40).sort((a, b2) => a.m.r - b2.m.r)[0];
  const vieux = T.filter(t => t.m?.a).sort((a, b2) => a.m.a - b2.m.a)[0], recent = T.filter(t => t.m?.a).sort((a, b2) => b2.m.a - a.m.a)[0];
  const revus = d3.rollups(d.V, l => l.length, v => v.cle).sort((a, b2) => b2[1] - a[1])[0];
  const mois = d3.rollups(V, l => l.length, v => v.date.slice(0, 7)).sort((a, b2) => b2[1] - a[1])[0];
  const jour = d3.rollups(V, l => l.length, v => v.date.slice(0, 10)).sort((a, b2) => b2[1] - a[1])[0];
  // la plus longue série de jours consécutifs avec au moins un film, et au cinéma
  const serie = l => { const js = [...new Set(l.map(v => v.date.slice(0, 10)))].sort(); let best = 0, cur = 0, prev = null;
    for (const j of js) { cur = prev && (new Date(j) - new Date(prev)) === 864e5 ? cur + 1 : 1; best = Math.max(best, cur); prev = j; } return best; };
  const cineSemaines = (() => { const ws = [...new Set(V.filter(v => v.ou?.type === "cinema").map(v => d3.timeMonday.floor(new Date(v.date)).toISOString().slice(0, 10)))].sort(); let best = 0, cur = 0, prev = null;
    for (const w of ws) { cur = prev && (new Date(w) - new Date(prev)) === 7 * 864e5 ? cur + 1 : 1; best = Math.max(best, cur); prev = w; } return best; })();
  const nom = t => `<a href="#/titre/${t.cle}">${esc(S.nomTitre(t.m))}</a>`;
  const R = [long && ["Le plus long", S.duree(long.m.r), nom(long)], court && ["Le plus court", S.duree(court.m.r), nom(court)], vieux && ["Le plus ancien", vieux.m.a, nom(vieux)],
    recent && ["Le plus récent", recent.m.a, nom(recent)], revus && revus[1] > 1 && ["Le plus revu", `${revus[1]} fois`, nom(T.find(t => t.cle === revus[0]) || { cle: revus[0], m: S.info(revus[0]) || {} })],
    mois && ["Ton mois le plus chargé", `${mois[1]} films`, esc(S.fmtDate(mois[0]))], jour && jour[1] > 1 && ["Ta plus grosse journée", `${jour[1]} films`, esc(S.fmtDate(jour[0]))],
    serie(V) > 1 && ["Jours d'affilée", `${serie(V)} jours`, "avec au moins un film"], cineSemaines > 1 && ["Semaines d'affilée au cinéma", `${cineSemaines} semaines`, "au moins une séance par semaine"]].filter(Boolean);
  zoneDe(b).innerHTML = `<div class="records">${R.map(([l, v, sous]) => `<div><span>${l}</span><b>${v}</b><small>${sous}</small></div>`).join("")}</div>`;
};
// les Top 250 d'IMDb et de Letterboxd : combien tu en as vu, ta moyenne, et les prochains à voir
BLOC.top250 = (b) => {
  zoneDe(b).innerHTML = S.chargement();
  const charger = (essais = 0) => S.api("/api/top250").then(r => {
    if (!b.isConnected) return;
    const colonne = (nom, x, lien) => !x ? "" : x.attente && !x.total ? `<div class="t250"><h4>${nom}</h4><p class="mini discret">Lecture par l'extension…</p></div>`
      : `<div class="t250"><h4>${nom}</h4><b class="t250-n">${x.vus}<small> / ${x.total}</small></b><i class="pc-barre"><u style="width:${Math.round(x.vus / Math.max(1, x.total) * 100)}%"></u></i>
        <p class="mini discret">${x.moy != null ? `ta moyenne sur ces films : <b>${S.fmtNote(Math.round(x.moy * 10) / 10)}</b>` : ""}</p>
        ${x.suite?.length ? `<p class="mini" style="margin:10px 0 6px">Les prochains, dans l'ordre :</p><div class="t250-suite">${x.suite.slice(0, 8).map(f => f.cle ? `<a href="#/titre/${f.cle}" title="${esc(f.titre)}">${S.affiche({ af: f.af, t: f.titre }, { taille: "w92" })}<span>${f.rang}. ${esc(f.titre)}</span></a>`
          : `<a href="${lien(f)}" target="_blank" rel="noopener"><span>${f.rang}. ${esc(f.titre)}${f.annee ? ` (${f.annee})` : ""}</span></a>`).join("")}</div>` : ""}</div>`;
    zoneDe(b).innerHTML = (r.imdb || r.lb) ? `<div class="t250-cols">${colonne("IMDb", r.imdb, f => `https://www.imdb.com/title/${f.im}/`)}${colonne("Letterboxd", r.lb, f => `https://letterboxd.com/film/${f.slug}/`)}</div>`
      : `<div class="vide petit">Les listes n'ont pas pu être lues (hors ligne ?).</div>`;
    if (r.lb?.attente && essais < 10) { if (essais === 0) window.dispatchEvent(new Event("silencio-amis")); setTimeout(() => charger(essais + 1), 8000); }
  }).catch(() => { zoneDe(b).innerHTML = `<div class="vide petit">Hors ligne.</div>`; });
  charger();
};

// ta moyenne mois par mois (barres légères) et ta moyenne cumulée (la ligne qui bouge lentement)
BLOC.courbe_moy = (b, d) => {
  const V = d.V.filter(v => v.date && !v.approx && v.note != null);
  if (V.length < 3) { zoneDe(b).innerHTML = `<div class="vide petit">Note au moins trois visionnages datés.</div>`; return; }
  const parMois = {};
  V.forEach(v => (parMois[v.date.slice(0, 7)] = parMois[v.date.slice(0, 7)] || []).push(v.note));
  let somme = 0, n = 0;
  const cumul = V.map(v => { somme += v.note; n++; return { x: +new Date(v.date), y: Math.round(somme / n * 100) / 100, lib: `${S.nomTitre(v.m)} : ${S.fmtNote(v.note)}`, info: `<div class="l">Moyenne après ce film : ${S.fmtNote(Math.round(somme / n * 100) / 100)}</div>`, cle: v.cle }; });
  const mois = Object.entries(parMois).sort().map(([k, l]) => ({ x: +new Date(k + "-15"), y: Math.round(moyenne(l) * 10) / 10, lib: `${S.fmtDate(k, true)} : ${S.pluriel(l.length, "note")}`, info: `<div class="l">Moyenne du mois : ${S.fmtNote(Math.round(moyenne(l) * 10) / 10)}</div>` }));
  G.points(zoneDe(b), { series: [{ nom: "Moyenne du mois", couleur: S.COULEURS[1], relier: true, points: mois }, { nom: "Moyenne depuis le début", couleur: S.COULEURS[0], relier: true, pointsVisibles: false, points: cumul }], x: { type: "temps" }, y: { titre: "note", domaine: [0, 10] }, hauteur: 260 });
};
// deux périodes côte à côte : combien, quelle moyenne, où, quoi
BLOC.comparer = (b, d, pid) => {
  const tout = St.donnees(pid);
  const ans = [...new Set(tout.V.map(v => v.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  if (!ans.length) { zoneDe(b).innerHTML = `<div class="vide petit">Ton journal est vide.</div>`; return; }
  const ici = new Date(), moisCourant = S.aujourdhui().slice(0, 7);
  const moisPasse = (() => { const x = new Date(ici.getFullYear(), ici.getMonth() - 1, 15); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; })();
  const options = [[moisCourant, "Ce mois-ci"], [moisPasse, "Le mois dernier"], ...ans.map(a => [a, a]), ...ans.slice(0, 2).flatMap(a => ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(m => [`${a}-${m}`, S.fmtDate(`${a}-${m}`, true)]).filter(([k]) => k <= moisCourant).reverse())];
  const p = memo("cmp_p", ans.length > 1 ? [ans[0], ans[1]] : [moisCourant, moisPasse]);
  const sel = i => `<select class="champ" data-cmp="${i}" style="width:auto;height:34px;font-size:13px">${options.map(([v, l]) => `<option value="${v}" ${p[i] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  outilsDe(b).innerHTML = `${sel(0)}<span class="mini discret">contre</span>${sel(1)}`;
  $$("[data-cmp]", b).forEach(x => x.onchange = () => { p[+x.dataset.cmp] = x.value; BLOC.comparer(b, d, pid); });
  const bilan = per => {
    const V = tout.V.filter(v => v.date && v.date.startsWith(per));
    const notes = V.map(v => v.note).filter(n => n != null);
    const cine = V.filter(v => v.ou?.type === "cinema");
    const minutes = V.reduce((s, v) => s + (v.m?.ty === "m" ? (v.m?.r || 0) : 0), 0);
    const genres = {}; V.forEach(v => (v.m?.g || []).forEach(g => genres[g] = (genres[g] || 0) + 1));
    const g1 = Object.entries(genres).sort((a, b) => b[1] - a[1])[0];
    const top = V.filter(v => v.note != null).sort((a, b) => b.note - a.note)[0];
    return { n: V.length, films: V.filter(v => v.cle[0] === "m").length, h: Math.round(minutes / 60), moy: moyenne(notes), cine: cine.length, prix: cine.reduce((s, v) => s + (v.prix || 0), 0),
      coeurs: new Set(V.filter(v => v.coeur).map(v => v.cle)).size, revus: V.filter(v => v.revision).length, decouv: new Set(V.filter(v => !v.revision).map(v => v.cle)).size,
      genre: g1 ? (S.GENRES[g1[0]] || g1[0]) : "–", top };
  };
  const [A, B] = [bilan(p[0]), bilan(p[1])];
  const lib = per => (options.find(o => o[0] === per) || [per, per])[1];
  const ecart = (a, b, f = x => S.fmtNombre(x)) => { if (a == null || b == null) return ""; const e = Math.round((a - b) * 10) / 10; return e ? `<em class="${e > 0 ? "plus" : "moins"}">${e > 0 ? "+" : ""}${f(e)}</em>` : ""; };
  const L = [["Visionnages", "n"], ["Films", "films"], ["Heures", "h"], ["Moyenne", "moy", x => S.fmtNote(Math.round(x * 10) / 10)], ["Séances au cinéma", "cine"], ["Dépenses cinéma", "prix", x => S.fmtNote(Math.round(x)) + " €"], ["Découvertes", "decouv"], ["Revus", "revus"], ["Coups de cœur", "coeurs"]];
  zoneDe(b).innerHTML = `<table class="tableau cmp"><thead><tr><th></th><th class="num">${esc(lib(p[0]))}</th><th class="num">${esc(lib(p[1]))}</th></tr></thead><tbody>
    ${L.map(([l, k, f = x => S.fmtNombre(x)]) => `<tr><td>${l}</td><td class="num">${A[k] != null ? f(A[k]) : "–"} ${ecart(A[k], B[k], f)}</td><td class="num">${B[k] != null ? f(B[k]) : "–"}</td></tr>`).join("")}
    <tr><td>Genre le plus vu</td><td class="num">${esc(A.genre)}</td><td class="num">${esc(B.genre)}</td></tr>
    <tr><td>Ton meilleur</td><td class="num">${A.top ? `<a href="#/titre/${A.top.cle}">${esc(S.nomTitre(A.top.m))}</a>` : "–"}</td><td class="num">${B.top ? `<a href="#/titre/${B.top.cle}">${esc(S.nomTitre(B.top.m))}</a>` : "–"}</td></tr></tbody></table>`;
};
// chaque compagnon : combien de films ensemble, ta moyenne avec lui, au cinéma ou pas, le meilleur
BLOC.compagnons = (b, d) => {
  const g = St.grouper(d.V, "avec", 30);
  if (!g.length) { zoneDe(b).innerHTML = `<div class="vide petit">Indique avec qui tu as vu un film (au moment de l'ajout).</div>`; return; }
  const seul = d.V.filter(v => !(v.avec || []).length), moySeul = moyenne(seul.map(v => v.note).filter(n => n != null));
  zoneDe(b).innerHTML = `<div class="defile-x"><table class="tableau"><thead><tr><th>Avec</th><th class="num">Vus</th><th class="num">Au ciné</th><th class="num">Moyenne</th><th>Le meilleur</th></tr></thead><tbody>
    ${g.map(([v, l]) => { const notes = l.map(x => x.note).filter(n => n != null); const top = l.filter(x => x.note != null).sort((a, b) => b.note - a.note)[0];
      return `<tr><td>${esc(S.amis[v]?.profil?.nom || v)}</td><td class="num">${l.length}</td><td class="num">${l.filter(x => x.ou?.type === "cinema").length}</td><td class="num">${notes.length ? S.fmtNote(Math.round(moyenne(notes) * 10) / 10) : "–"}</td><td>${top ? `<a href="#/titre/${top.cle}">${esc(S.nomTitre(top.m))}</a>` : ""}</td></tr>`; }).join("")}
    <tr class="discret"><td>Seul</td><td class="num">${seul.length}</td><td class="num">${seul.filter(x => x.ou?.type === "cinema").length}</td><td class="num">${moySeul != null ? S.fmtNote(Math.round(moySeul * 10) / 10) : "–"}</td><td></td></tr></tbody></table></div>`;
};

// ------------------------------------------------------------------ labo
const CFG_DEFAUT = { mode: "personnes", vue: "courbe", dim: "annee", mes: "moy_note", series: "aucune", profils: [""], personnes: [], role: "real", x: "annee", y: "note", imdb: true, filtres: {}, top: 15 };
S.pages.labo = async (vue, args) => {
  if (!S.base) { vue.innerHTML = S.chargement(); await S.chargerBase(); }
  const gid = args[0];
  const existant = gid ? S.vivants(S.moi.graphiques)[gid] : null;
  const cfg = S.filtresMemo.labo = (existant && S.filtresMemo.laboId !== gid) ? JSON.parse(JSON.stringify(existant)) : (S.filtresMemo.labo || JSON.parse(JSON.stringify(CFG_DEFAUT)));
  S.filtresMemo.laboId = gid || null;
  cfg.filtres = cfg.filtres || {};
  const opts = (o, v) => Object.entries(o).map(([k, x]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(x.lib || x)}</option>`).join("");
  const profils = [["", S.moi.profil.nom], ...Object.entries(S.amis).map(([id, a]) => [id, a.profil?.nom || id])];
  vue.innerHTML = `<div class="entete"><h1>Labo</h1><span class="espace"></span><button class="bouton petit" data-reinit>Réinitialiser</button></div>
  <div class="labo">
    <div class="carte reglages-g">
      <div class="etapes-labo"><button data-aller="1">1, Type</button><button data-aller="2">2, Axes</button><button data-aller="3">3, Filtres</button></div>
      <div data-etape="1"><div class="segments" data-mode style="margin-bottom:14px;display:flex;flex-wrap:wrap"><button data-v="personnes">Courbes par personne</button><button data-v="agrege">Constructeur libre</button><button data-v="nuage">Nuage de points</button></div></div>
      <div data-etape="2">
      <div data-r-personnes>
        <label class="etiquette">Personnes (jusqu'à 6)</label>
        <input class="champ" data-chercher-p placeholder="Lynch, Villeneuve, Huppert…">
        <div class="res-recherche" data-res-p></div>
        <div class="selection-p" data-sel-p></div>
        <label class="etiquette">Rôle</label>
        <select class="champ" data-c="role"><option value="tous">Tous les rôles</option><option value="real">Réalisation</option><option value="acteur">Interprétation</option><option value="image">Image</option><option value="musique">Musique</option><option value="scen">Scénario</option><option value="montage">Montage</option></select>
        <label class="etiquette">Axe horizontal</label>
        <select class="champ" data-c="x"><option value="annee">Année de sortie</option><option value="ordre">Ordre dans la filmo</option><option value="date_vue">Date de visionnage</option></select>
        <label class="case"><input type="checkbox" data-c="imdb"> Note IMDb en pointillé</label>
      </div>
      <div data-r-agrege>
        <label class="etiquette">Regrouper par (axe horizontal)</label><select class="champ" data-c="dim">${opts(St.DIMS, cfg.dim)}</select>
        <label class="etiquette">Mesure (axe vertical)</label><select class="champ" data-c="mes">${opts(St.MES, cfg.mes)}</select>
        <label class="etiquette">Graphique</label><div class="segments" data-vue><button data-v="courbe">Courbe</button><button data-v="barres">Barres</button><button data-v="radar">Radar</button><button data-v="carte">Carte</button></div>
        <label class="etiquette">Une série par</label><select class="champ" data-c="series"><option value="aucune">— (une seule)</option><option value="personnes">Personne choisie</option><option value="genre">Genre</option><option value="format">Format</option><option value="decennie">Décennie</option><option value="type">Film / série</option></select>
        <div data-pers-agrege class="cache"><label class="etiquette">Personnes</label><input class="champ" data-chercher-p2 placeholder="Chercher une personne…"><div class="res-recherche" data-res-p2></div><div class="selection-p" data-sel-p2></div></div>
        <label class="etiquette">Nombre max. de catégories</label><select class="champ" data-c="top">${[5, 8, 10, 15, 20, 30, 50].map(n => `<option ${n === +cfg.top ? "selected" : ""}>${n}</option>`).join("")}</select>
      </div>
      <div data-r-nuage>
        <label class="etiquette">Axe horizontal</label><select class="champ" data-c="x2">${opts(St.CHAMPS, cfg.x2 || "imdb")}</select>
        <label class="etiquette">Axe vertical</label><select class="champ" data-c="y">${opts(St.CHAMPS, cfg.y)}</select>
        <label class="etiquette">Couleur par</label><select class="champ" data-c="series2"><option value="aucune">— (profil)</option><option value="genre">Genre</option><option value="format">Format</option><option value="decennie">Décennie</option></select>
      </div>
      </div>
      <div data-etape="3">
      <label class="etiquette">Profils comparés</label>
      <div class="puces" data-profils>${profils.map(([id, n]) => `<button class="puce" data-p="${esc(id)}">${esc(n)}</button>`).join("")}</div>
      <label class="etiquette">Filtres</label>
      <div class="grille-2">
        <select class="champ" data-fi="type"><option value="">Films et séries</option><option value="m">Films</option><option value="t">Séries</option></select>
        <select class="champ" data-fi="format"><option value="">Tous formats</option>${Object.entries(S.FORMATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <select class="champ" data-fi="genre" style="margin-top:8px"><option value="">Tous genres</option>${Object.entries(S.GENRES).filter(([k]) => +k < 10759).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <select class="champ" data-fi="periode" style="margin-top:8px"><option value="tout">Depuis toujours</option><option value="12m">12 derniers mois</option>${[...new Set(St.donnees().V.map(v => v.date?.slice(0, 4)).filter(Boolean))].sort().reverse().map(a => `<option value="${a}">Vus en ${a}</option>`).join("")}</select>
      </div>
      <div class="separateur"></div>
      <input class="champ" data-titre placeholder="Titre du graphique" value="${esc(cfg.titre || "")}">
      <div class="flex" style="margin-top:10px"><button class="bouton principal" data-epingler style="flex:1">${gid ? "Mettre à jour" : "Épingler dans les stats"}</button>${gid ? `<button class="aj-supprimer" data-desepingler>Retirer</button>` : ""}</div>
      </div>
    </div>
    <div class="graph-carte" style="min-height:420px"><h3 data-titre-g></h3><div data-zone></div></div>
  </div>`;
  let etape = S.filtresMemo.labo_etape || "1";
  const montrerEtape = k => { etape = S.filtresMemo.labo_etape = k; $$("[data-etape]", vue).forEach(x => x.classList.toggle("etape-active", x.dataset.etape === k)); $$("[data-aller]", vue).forEach(b => b.classList.toggle("actif", b.dataset.aller === k)); };
  $$("[data-aller]", vue).forEach(b => b.onclick = () => montrerEtape(b.dataset.aller));
  montrerEtape(etape);
  const majVisibles = () => {
    $$("[data-mode] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === cfg.mode));
    ["personnes", "agrege", "nuage"].forEach(m => $(`[data-r-${m}]`, vue).classList.toggle("cache", cfg.mode !== m));
    $$("[data-vue] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === cfg.vue));
    $("[data-pers-agrege]", vue).classList.toggle("cache", cfg.series !== "personnes");
    $$("[data-p]", vue).forEach(b => b.classList.toggle("actif", (cfg.profils || [""]).includes(b.dataset.p)));
  };
  const titreAuto = () => cfg.mode === "personnes" ? `${(cfg.personnes || []).map(p => p.nom).join(", ") || "Personnes"} : tes notes` : cfg.mode === "nuage" ? `${St.CHAMPS[cfg.x2 || "imdb"].lib} et ${St.CHAMPS[cfg.y].lib}` : `${St.MES[cfg.mes].lib} par ${St.DIMS[cfg.dim].lib.toLowerCase()}`;
  const dessiner = () => {
    majVisibles();
    const c = cfg.mode === "nuage" ? { ...cfg, x: cfg.x2 || "imdb", series: cfg.series2 || "aucune" } : cfg;
    $("[data-titre-g]", vue).textContent = cfg.titre || titreAuto();
    St.dessiner($("[data-zone]", vue), c);
  };
  $$("[data-mode] button", vue).forEach(b => b.onclick = () => { if (matchMedia("(max-width: 899px)").matches) setTimeout(() => montrerEtape("2"), 150); cfg.mode = b.dataset.v; if (cfg.mode === "agrege" && cfg.vue === "courbe" && !St.DIMS[cfg.dim].num && !St.DIMS[cfg.dim].temps) cfg.vue = "barres"; dessiner(); });
  $$("[data-vue] button", vue).forEach(b => b.onclick = () => { cfg.vue = b.dataset.v; if (cfg.vue === "carte") { cfg.dim = "pays"; $("[data-c=dim]", vue).value = "pays"; } dessiner(); });
  $$("[data-c]", vue).forEach(c => {
    const k = c.dataset.c;
    if (c.type === "checkbox") { c.checked = !!cfg[k]; c.onchange = () => { cfg[k] = c.checked; dessiner(); }; }
    else { if (cfg[k] != null) c.value = cfg[k]; c.onchange = () => { cfg[k] = c.value; if (k === "dim" && cfg.vue === "courbe" && !St.DIMS[c.value].num && !St.DIMS[c.value].temps) cfg.vue = "barres"; dessiner(); }; }
  });
  $$("[data-fi]", vue).forEach(c => { c.value = cfg.filtres[c.dataset.fi] || (c.dataset.fi === "periode" ? "tout" : ""); c.onchange = () => { cfg.filtres[c.dataset.fi] = c.value; dessiner(); }; });
  $$("[data-p]", vue).forEach(b => b.onclick = () => { const p = b.dataset.p; cfg.profils = cfg.profils || [""]; cfg.profils = cfg.profils.includes(p) ? cfg.profils.filter(x => x !== p) : [...cfg.profils, p]; if (!cfg.profils.length) cfg.profils = [""]; dessiner(); });
  const choixPersonnes = (champ, res, sel) => {
    const peindreSel = () => { sel.innerHTML = (cfg.personnes || []).map((p, i) => `<span class="puce actif" style="border-color:${S.COULEURS[i % 8]}">${esc(p.nom)} <button class="x" data-i="${i}" aria-label="Retirer">×</button></span>`).join(""); $$("button", sel).forEach(x => x.onclick = () => { cfg.personnes.splice(+x.dataset.i, 1); peindreSel(); dessiner(); }); };
    peindreSel();
    champ.oninput = S.debounce(() => {
      const q = champ.value.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      if (q.length < 2) { res.innerHTML = ""; return; }
      const compte = new Map(); for (const r of St.donnees().T) for (const id of lesPers(r.m, "tous")) compte.set(id, (compte.get(id) || 0) + 1);
      const trouves = Object.entries(S.base.pers).filter(([, p]) => (p.n || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q)).map(([id, p]) => ({ id: +id, nom: p.n, ph: p.ph, n: compte.get(+id) || 0 })).sort((a, b) => b.n - a.n).slice(0, 6);
      res.innerHTML = trouves.map(p => `<div class="ligne" data-id="${p.id}"><div style="width:34px">${S.portrait(p.ph, p.nom)}</div><div class="corps"><b>${esc(p.nom)}</b><span>${S.pluriel(p.n, "titre vu", "titres vus")}</span></div></div>`).join("") || `<div class="mini discret" style="padding:6px">Personne trouvée dans tes films.</div>`;
      $$(".ligne", res).forEach(l => l.onclick = () => { const p = trouves.find(x => x.id === +l.dataset.id); cfg.personnes = (cfg.personnes || []).filter(x => x.id !== p.id).concat([{ id: p.id, nom: p.nom }]).slice(-6); champ.value = ""; res.innerHTML = ""; peindreSel(); dessiner(); });
    }, 120);
  };
  choixPersonnes($("[data-chercher-p]", vue), $("[data-res-p]", vue), $("[data-sel-p]", vue));
  choixPersonnes($("[data-chercher-p2]", vue), $("[data-res-p2]", vue), $("[data-sel-p2]", vue));
  $("[data-titre]", vue).oninput = e => { cfg.titre = e.target.value; $("[data-titre-g]", vue).textContent = cfg.titre || titreAuto(); };
  $("[data-reinit]", vue).onclick = () => { S.filtresMemo.labo = JSON.parse(JSON.stringify(CFG_DEFAUT)); S.filtresMemo.laboId = null; S.aller("#/labo"); S.rafraichir(); };
  $("[data-epingler]", vue).onclick = async () => { const g = JSON.parse(JSON.stringify(cfg)); g.titre = cfg.titre || titreAuto(); if (gid) g.id = gid; await S.agir("graphique", { graphique: g }, { toast: gid ? "Graphique mis à jour" : "Graphique épinglé sur la page Stats", sansRendu: true }); };
  const des = $("[data-desepingler]", vue); if (des) des.onclick = async () => { await S.agir("suppr_graphique", { id: gid }, { toast: "Graphique retiré", sansRendu: true }); S.aller("#/stats"); };
  dessiner();
};

// ------------------------------------------------------------------ « Ton année » et « Ton mois »
S.pages.annee = async (vue, args) => {
  if (!S.base) { vue.innerHTML = S.chargement(); await S.chargerBase(); }
  const an = args[0] || String(new Date().getFullYear());
  const d = St.donnees();
  const V = d.V.filter(v => v.date?.startsWith(an));
  const corr = S.vivants(S.moi.annees);
  const auto = new Set(V.map(v => v.cle));
  for (const [k, v] of Object.entries(corr)) { const [a, cle] = k.split("|"); if (a !== an) continue; if (v.val) auto.add(cle); else auto.delete(cle); }
  const cles = [...auto];
  const T = cles.map(c => d.T.find(t => t.cle === c)).filter(Boolean);
  const notes = T.map(t => t.note).filter(n => n != null);
  const min = T.reduce((s, t) => s + (t.m?.r || 0) * (t.part ?? 1), 0);
  const top = [...T].filter(t => t.note != null).sort((a, b) => b.note - a.note || (b.coeur - a.coeur)).slice(0, 10);
  const reals = St.grouper(T, "real", 5, 2);
  const acteurs = St.grouper(T, "acteur", 5, 2);
  const nouveaux = T.filter(t => t.m?.a === +an).length;
  const annees = [...new Set(d.V.map(v => v.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  vue.innerHTML = `<div class="entete"><h1>Ton ${esc(an)}</h1><span class="espace"></span><select class="champ" data-an style="width:auto;height:34px">${annees.map(a => `<option ${a === an ? "selected" : ""}>${a}</option>`).join("")}</select></div>
    <div class="chiffres"><div class="chiffre"><b>${T.length}</b><span>titres vus</span></div><div class="chiffre"><b>${S.fmtNombre(Math.round(min / 60))} h</b><span>devant l'écran</span></div><div class="chiffre"><b>${S.fmtNote((notes.reduce((a, b) => a + b, 0) / (notes.length || 1)) || null)}</b><span>note moyenne</span></div><div class="chiffre"><b>${V.filter(v => v.ou?.type === "cinema").length}</b><span>séances au cinéma</span></div><div class="chiffre"><b>${nouveaux}</b><span>sorties de ${esc(an)}</span></div><div class="chiffre"><b>${V.filter(v => v.revision).length}</b><span>revisionnages</span></div></div>
    <div class="section"><div class="section-titre"><h2>Ton top ${Math.min(10, top.length)}</h2></div><div class="grille">${top.map((t, i) => S.vignette(t.cle, { sous: `n° ${i + 1}` })).join("") || S.vide("Pas encore de notes cette année")}</div></div>
    <div class="stats-grille section">
      <section class="graph-carte"><h3>Mois par mois</h3><div data-mois></div></section>
      <section class="graph-carte"><h3>Les personnes de ton année</h3><div class="mini muet" style="margin:6px 0">Réalisateurs</div><div data-reals></div><div class="mini muet" style="margin:12px 0 6px">Acteurs</div><div data-acteurs></div></section>
    </div>
    <div class="section"><div class="section-titre"><h2>Vu en ${esc(an)}</h2><span class="mini discret">${cles.length} titres, liste automatique, corrigeable</span><button class="lien" data-ajouter style="margin-left:auto;color:var(--accent);font-size:13px">Ajouter</button></div>
    <div class="grille" data-liste>${cles.sort((a, b) => (d.V.find(v => v.cle === a)?.date || "").localeCompare(d.V.find(v => v.cle === b)?.date || "")).map(c => `<div style="position:relative">${S.vignette(c)}<button class="retirer-v" data-retirer="${c}">Retirer</button></div>`).join("")}</div></div>`;
  $("[data-an]", vue).onchange = e => S.aller("#/annee/" + e.target.value);
  const g = St.grouper(V, "mois");
  G.barres($("[data-mois]", vue), { categories: d3.range(1, 13), series: [{ nom: "Visionnages", couleur: S.COULEURS[0], valeurs: d3.range(1, 13).map(m => (g.find(([v]) => v === m)?.[1] || []).length) }], libelle: m => S.MOIS_C[m - 1], libelleLong: m => S.MOIS[m - 1] + " " + an, hauteur: 200, clic: m => S.aller(`#/mois/${an}-${String(m).padStart(2, "0")}`) });
  G.barresH($("[data-reals]", vue), reals.map(([id, l]) => ({ lib: nomPers(id), v: l.length, lien: `#/personne/${id}` })));
  G.barresH($("[data-acteurs]", vue), acteurs.map(([id, l]) => ({ lib: nomPers(id), v: l.length, lien: `#/personne/${id}` })), { couleur: "var(--c3)" });
  $$("[data-retirer]", vue).forEach(b => b.onclick = ev => { ev.preventDefault(); S.agir("annee", { annee: an, cle: b.dataset.retirer, val: false }, { toast: `Retiré de « Vu en ${an} »` }); });
  $("[data-ajouter]", vue).onclick = () => S.choisirTitre(cle => S.agir("annee", { annee: an, cle, val: true }, { toast: `Ajouté à « Vu en ${an} »` }));
};
S.pages.mois = async (vue, args) => {
  if (!S.base) { vue.innerHTML = S.chargement(); await S.chargerBase(); }
  const code = args[0] || S.aujourdhui().slice(0, 7);
  const V = St.donnees().V.filter(v => v.date?.startsWith(code)).reverse();
  const notes = V.map(v => v.note).filter(n => n != null);
  vue.innerHTML = `<div class="entete"><h1>${esc(S.fmtDate(code))}</h1></div>
    <div class="chiffres"><div class="chiffre"><b>${V.length}</b><span>visionnages</span></div><div class="chiffre"><b>${S.fmtNote(moyenne(notes))}</b><span>note moyenne</span></div><div class="chiffre"><b>${S.fmtNombre(Math.round(V.reduce((s, v) => s + (v.m?.ty === "m" ? v.m.r || 0 : 0), 0) / 60))} h</b><span>de films</span></div><div class="chiffre"><b>${V.filter(v => v.ou?.type === "cinema").length}</b><span>au cinéma</span></div></div>
    <div class="section"><div class="grille">${V.map(v => S.vignette(v.cle, { note: v.note, sous: S.fmtDate(v.date, true) })).join("") || S.vide("Rien ce mois-ci")}</div></div>`;
};
})();

// ------------------------------------------------------------------ Wrapped (ton année, ton mois), une carte par écran
(function () {
const S = window.Silencio, St = S.stats;
const { $, $$, esc, ico, el } = S;
const moyenne = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const nomP = id => S.base?.pers?.[id]?.n || "";
const photoP = id => S.base?.pers?.[id]?.ph;
function periode(code, pid) {
  const d = St.donnees(pid);
  const V = d.V.filter(v => v.date?.startsWith(code) && !v.approx);
  const cles = [...new Set(V.map(v => v.cle))];
  const T = cles.map(c => d.T.find(t => t.cle === c)).filter(Boolean);
  const min = T.reduce((s, t) => s + (t.m?.r || 0) * (t.part ?? 1), 0);
  return { V, T, min, moy: moyenne(V.map(v => v.note).filter(n => n != null)) };
}
// le récap d'un mois (ou d'une année) en une image à partager : chiffres et tes meilleurs titres
S.recapImage = async code => {
  if (!S.base) await S.chargerBase();
  const annee = code.length === 4, P = periode(code, undefined);
  const nom = annee ? code : S.fmtDate(code);
  const top = [...P.T].filter(t => t.note != null).sort((a, b) => b.note - a.note || (b.coeur - a.coeur)).slice(0, 6);
  const cine = P.V.filter(v => v.ou?.type === "cinema").length;
  const W = 1080, H = 1350, m = 64;
  const modale = S.ouvrirModale({ titre: `Ton ${annee ? "année" : "mois"} en image`, corps: `<div class="partage-apercu"><canvas data-canvas width="${W}" height="${H}"></canvas></div>
    <div class="flex" style="margin-top:12px;flex-wrap:wrap"><button class="bouton principal" data-envoyer>Partager</button><button class="bouton" data-enregistrer>Enregistrer l'image</button></div>` });
  const cv = $("[data-canvas]", modale), ctx = cv.getContext("2d");
  ctx.fillStyle = "#121212"; ctx.fillRect(0, 0, W, H);
  const fond = top[0] && await S.chargerImage(S.img(top[0].m?.fd || top[0].m?.af, "w780"));
  if (fond) { ctx.globalAlpha = .22; const h = W * fond.height / fond.width; ctx.drawImage(fond, 0, 0, W, h); ctx.globalAlpha = 1; const g = ctx.createLinearGradient(0, 0, 0, Math.min(h, 700)); g.addColorStop(0, "rgba(18,18,18,0)"); g.addColorStop(1, "#121212"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, Math.min(h, 700)); }
  ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "30px system-ui, sans-serif"; ctx.fillText(`Ton ${annee ? "année" : "mois"}`, m, 110);
  ctx.fillStyle = "#fff"; ctx.font = "700 92px system-ui, sans-serif"; ctx.fillText(nom.charAt(0).toUpperCase() + nom.slice(1), m, 205);
  const chiffres = [[P.T.length, "titres"], [Math.round(P.min / 60) + " h", "devant l'écran"], [P.moy != null ? S.fmtNote(Math.round(P.moy * 10) / 10) : "–", "de moyenne"], [cine, cine > 1 ? "séances" : "séance"]];
  chiffres.forEach(([v, l], i) => { const x = m + i * ((W - 2 * m) / 4); ctx.fillStyle = "#fff"; ctx.font = "700 64px system-ui, sans-serif"; ctx.fillText(String(v), x, 330); ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "26px system-ui, sans-serif"; ctx.fillText(l, x, 372); });
  if (top.length) {
    ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "30px system-ui, sans-serif"; ctx.fillText(`Ton top ${top.length}`, m, 470);
    const col = 3, ecart = 22, cw = (W - 2 * m - (col - 1) * ecart) / col, ch = cw * 1.5 * (top.length > 3 ? .62 : 1);
    const imgs = await Promise.all(top.map(t => S.chargerImage(S.img(S.monTitre(t.cle).affiche || t.m?.af, "w342"))));
    imgs.forEach((im, i) => {
      const x = m + (i % col) * (cw + ecart), y = 500 + Math.floor(i / col) * (ch + 70);
      if (im) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, cw, ch); ctx.clip(); const hh = cw * im.height / im.width; ctx.drawImage(im, x, y - (hh - ch) / 2, cw, hh); ctx.restore(); } else { ctx.fillStyle = "#2a2a2a"; ctx.fillRect(x, y, cw, ch); }
      ctx.fillStyle = "#fff"; ctx.font = "600 26px system-ui, sans-serif"; ctx.fillText(`${i + 1}. ${S.fmtNote(top[i].note)}`, x, y + ch + 36);
      ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "22px system-ui, sans-serif";
      let t = S.nomTitre(top[i].m) || ""; while (ctx.measureText(t).width > cw && t.length > 3) t = t.slice(0, -2); if (t !== (S.nomTitre(top[i].m) || "")) t += "…";
      ctx.fillText(t, x, y + ch + 62);
    });
  }
  ctx.fillStyle = "rgba(255,255,255,.45)"; ctx.font = "24px system-ui, sans-serif"; ctx.textAlign = "right"; ctx.fillText("Silencio", W - m, H - 40); ctx.textAlign = "left";
  const fichier = () => new Promise(ok => cv.toBlob(b => ok(new File([b], `silencio-${code}.png`, { type: "image/png" })), "image/png"));
  $("[data-envoyer]", modale).onclick = async () => { const f = await fichier(); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: nom }); } catch { /* annulé */ } } else S.enregistrerFichier(f); };
  $("[data-enregistrer]", modale).onclick = async () => S.enregistrerFichier(await fichier());
};
// v53 : les pages en plus du wrapped — tes personnes par métier (au masculin et au féminin), tes critères,
// toi contre le public (sévérité), ton portrait
function cartesV53(P, annee, nomPeriode) {
  const T = P.T, out = [];
  const critVals = (T, k) => T.map(r => ({ r, v: (r.detail || {})[k] })).filter(x => x.v > 0);
  const critPresents = T => { const ks = new Set(T.flatMap(r => Object.entries(r.detail || {}).filter(([, v]) => v > 0).map(([k]) => k))); return [...S.CRITERES_TOUS.filter(([k]) => ks.has(k)), ...[...ks].filter(k => k.startsWith("perso:")).map(k => [k, S.libCritere(k)])]; };
  if (!T.length) return out;
  const nom = id => S.base.pers[id]?.n || "?", photo = id => S.base.pers[id]?.ph || null;
  const METIERS = [["real", "Réalisateur", "Réalisatrice"], ["acteur", "Acteur", "Actrice"], ["image", "Directeur photo", "Directrice photo"], ["musique", "Compositeur", "Compositrice"], ["scen", "Scénariste", "Scénariste"], ["montage", "Monteur", "Monteuse"]];
  const lignes = [];
  for (const [role, m, f] of METIERS) {
    const g = St.grouper(T, role, 0, 1).map(([id, l]) => ({ id, n: l.length, g: S.base.pers[id]?.g, moy: d3.mean(l.filter(r => r.note != null), r => r.note) }));
    const mas = g.find(x => x.g !== 1 && x.n >= 2) || g.find(x => x.g !== 1), fem = g.find(x => x.g === 1 && x.n >= 2) || g.find(x => x.g === 1);
    if (mas) lignes.push([m, mas]); if (fem) lignes.push([f, fem]);
  }
  for (let k = 0; k < lignes.length; k += 4) {
    const bloc = lignes.slice(k, k + 4);
    out.push(`<div class="w-carte"><span class="w-sur">Tes équipes ${annee ? "de l'année" : "du mois"}${lignes.length > 4 ? ` (${k / 4 + 1}/${Math.ceil(lignes.length / 4)})` : ""}</span><div class="w-pers">${bloc.map(([lib, x], j) => `<a href="#/personne/${x.id}" class="w-pers-l" style="--i:${j}">${S.portrait(photo(x.id), nom(x.id))}<span><em>${lib}</em><b>${esc(nom(x.id))}</b><small>${S.pluriel(x.n, "titre")}${x.moy != null ? `, ${S.fmtNote(Math.round(x.moy * 10) / 10)} de moyenne` : ""}</small></span></a>`).join("")}</div></div>`);
  }
  // tes critères (notes détaillées) : la moyenne de chacun et le meilleur film
  const crit = critPresents(T).map(([k, lib]) => { const v = critVals(T, k); return v.length >= 2 ? { lib, moy: d3.mean(v, x => x.v), best: v.sort((a, b) => b.v - a.v)[0], n: v.length } : null; }).filter(Boolean).sort((a, b) => b.moy - a.moy).slice(0, 6);
  if (crit.length) out.push(`<div class="w-carte"><span class="w-sur">Tes critères</span><div class="w-crit">${crit.map((c, j) => `<div style="--i:${j}"><span>${esc(c.lib)}</span><i><b style="width:${c.moy * 10}%"></b></i><em>${S.fmtNote(Math.round(c.moy * 10) / 10)}</em><small>le meilleur : ${esc(S.nomTitre(c.best.r.m))} (${S.fmtNote(c.best.v)})</small></div>`).join("")}</div>
    <p class="w-texte">Ce qui t'a le plus plu ${annee ? "cette année" : "ce mois-ci"} : <b>${esc(crit[0].lib.toLowerCase())}</b>.</p></div>`);
  // toi contre le public : ta sévérité
  const ec = T.filter(r => r.note != null && r.m?.ir).map(r => r.note - r.m.ir);
  if (ec.length >= 3) {
    const m = d3.mean(ec), plus = ec.filter(x => x > 0.4).length, moins = ec.filter(x => x < -0.4).length;
    out.push(`<div class="w-carte"><span class="w-sur">Toi contre le public</span><div class="w-gros">${m >= 0 ? "+" : "−"}${S.fmtNote(Math.abs(Math.round(m * 10) / 10))}<small>en moyenne par rapport à IMDb</small></div>
      <p class="w-texte">${m <= -0.6 ? "Tu as été <b>sévère</b>" : m >= 0.6 ? "Tu as été <b>généreux</b>" : "Tu as été <b>dans la moyenne du public</b>"} : ${S.pluriel(plus, "titre")} mieux noté${plus > 1 ? "s" : ""} que le public, ${S.pluriel(moins, "titre")} moins bien.</p></div>`);
  }
  // ton portrait : une phrase tirée de la période
  const dec = St.grouper(T, "decennie", 0, 1).sort((a, b) => b[1].length - a[1].length)[0];
  const gen = St.grouper(T, "genre", 1, 1)[0];
  const pays = St.grouper(T, "pays", 0, 1).filter(([p]) => p !== "US");
  const cine = P.V.filter(v => v.ou?.type === "cinema").length;
  const moyAn = d3.mean(T.filter(r => r.m?.a), r => r.m.a);
  const traits = [];
  if (cine >= Math.max(3, P.V.length * .3)) traits.push("habitué des salles obscures");
  if (moyAn && moyAn < 1985) traits.push("amateur de classiques");
  if (pays.length >= 5) traits.push(`voyageur (${pays.length} pays hors États-Unis)`);
  if (ec.length >= 3 && d3.mean(ec) <= -0.6) traits.push("critique exigeant");
  if (T.filter(r => r.coeur).length >= Math.max(2, T.length * .15)) traits.push("cœur d'artichaut");
  const titre = gen && dec ? `L'explorateur ${S.GENRES[gen[0]] ? "du " + S.GENRES[gen[0]].toLowerCase() : ""} des années ${String(dec[0]).slice(2)}` : "Cinéphile";
  out.push(`<div class="w-carte"><span class="w-sur">Ton portrait ${annee ? "de l'année" : "du mois"}</span><h1 class="w-enorme w-portrait">${esc(titre)}</h1>
    <p class="w-texte">${traits.length ? "Mais aussi : " + traits.map(t => `<b>${esc(t)}</b>`).join(", ") + "." : ""} ${dec ? `${Math.round(100 * dec[1].length / T.length)} % de tes titres viennent des années ${String(dec[0]).slice(2)}.` : ""}</p></div>`);
  return out;
}

S.pages.wrapped = async (vue, args, params = {}) => {
  if (!S.base) { vue.innerHTML = S.chargement(); await S.chargerBase(); }
  const code = args[0] || S.aujourdhui().slice(0, 4);
  const annee = code.length === 4;
  const nomPeriode = annee ? code : S.fmtDate(code);
  const P = periode(code, undefined);
  const prec = annee ? String(+code - 1) : (() => { const [a, m] = code.split("-").map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`; })();
  const Pp = periode(prec, undefined);
  const top = [...P.T].filter(t => t.note != null).sort((a, b) => b.note - a.note || (b.coeur - a.coeur)).slice(0, annee ? 10 : 5);
  const plusVu = role => { const g = St.grouper(P.T, role, 1, 1); return g.length ? { id: g[0][0], n: g[0][1].length } : null; };
  const real = plusVu("real");
  const actG = St.grouper(P.T, "acteur", 0, 1).map(([id, l]) => ({ id, n: l.length, g: S.base.pers[id]?.g }));
  const acteur = actG.find(x => x.g !== 1), actrice = actG.find(x => x.g === 1);
  // plus belle découverte : un réalisateur vu pour la première fois sur la période, avec la meilleure note
  const avant = new Set(St.donnees().T.filter(t => t.premiere && t.premiere < code).flatMap(t => t.m?.eq?.real || t.m?.re || []));
  const decouverte = P.T.filter(t => t.note != null).sort((a, b) => b.note - a.note).flatMap(t => (t.m?.eq?.real || t.m?.re || []).filter(id => !avant.has(id)).map(id => ({ id, t })))[0];
  const parJour = d3.rollups(P.V, l => l.length, v => v.date?.slice(0, 10)).filter(([j]) => j?.length === 10).sort((a, b) => b[1] - a[1])[0];
  const parMois = annee ? d3.rollups(P.V, l => l.length, v => v.date?.slice(0, 7)).filter(([m]) => m?.length === 7).sort((a, b) => b[1] - a[1])[0] : null;
  const longs = P.T.filter(t => t.m?.ty === "m" && t.m.r).sort((a, b) => b.m.r - a.m.r);
  const vieux = P.T.filter(t => t.m?.a).sort((a, b) => a.m.a - b.m.a)[0];
  const amis = Object.keys(S.amis).map(id => ({ id, nom: S.nomDe(id), n: periode(code, id).V.length })).sort((a, b) => b.n - a.n);
  const delta = (a, b, f = x => Math.round(x)) => b && String(f(Math.abs(a - b))) !== "0" ? `<span class="delta ${a >= b ? "plus" : "moins"}">${a >= b ? "+" : "−"}${f(Math.abs(a - b))}</span>` : "";
  const fond = top[0]?.m?.af || P.T[0]?.m?.af;
  // ton genre du mois, et tes écarts avec IMDb : la surprise (tu as aimé bien plus) et la déception (bien moins)
  const genreG = St.grouper(P.T, "genre", 1, 1)[0];
  const ecarts = P.T.filter(t => t.note != null && t.m?.ir).map(t => ({ t, e: t.note - t.m.ir })).sort((a, b) => b.e - a.e);
  const surprise = ecarts[0] && ecarts[0].e >= 0.5 ? ecarts[0] : null, deception = ecarts.length && ecarts[ecarts.length - 1].e <= -0.5 ? ecarts[ecarts.length - 1] : null;
  const filmDuMois = top[0];
  // avec qui : la personne avec qui tu as vu le plus de titres sur la période
  const avecG = d3.rollups(P.V.flatMap(v => (v.avec || []).map(a => ({ a: S.nomCanonique ? S.nomCanonique(a) : a, v }))), l => l, x => x.a).sort((a, b) => b[1].length - a[1].length);
  const avecQui = avecG[0] && avecG[0][1].length >= 2 ? { nom: avecG[0][0], l: avecG[0][1].map(x => x.v), autres: avecG.slice(1, 4).map(([n, l]) => [n, l.length]) } : null;
  const seulN = P.V.filter(v => !(v.avec || []).length).length;
  // tes cinémas de la période
  const cine = P.V.filter(v => v.ou?.type === "cinema");
  const salles = d3.rollups(cine, l => l.length, v => v.ou.cinema || "?").sort((a, b) => b[1] - a[1]);
  const abo = S.reglage("abonnement_cine", null) || {};
  const aboN = abo.prix && !annee ? cine.filter(v => S.normNom(v.ou.cinema || "").includes(S.normNom(abo.enseigne || "Pathé"))).length : 0;
  // ce mois contre tes autres mois (ou cette année contre tes autres années)
  const tous = St.donnees();
  const cleP = v => annee ? v.date?.slice(0, 4) : v.date?.slice(0, 7);
  const parP = d3.rollups(tous.V.filter(v => v.date && !v.approx && cleP(v) < code), l => l.length, cleP).filter(([k]) => k);
  const moyP = parP.length ? d3.mean(parP, x => x[1]) : null;
  const rangP = [...parP.map(x => x[1]), P.V.length].sort((a, b) => b - a).indexOf(P.V.length) + 1;
  const moyTout = d3.mean(tous.T.filter(t => t.note != null), t => t.note);
  const n = (v, txt = v) => `<span class="w-n" data-n="${v}">${txt}</span>`;
  const fondDe = t => t?.m?.af ? ` data-fond="${t.m.af}"` : "";
  const cartes = P.V.length ? [
    `<div class="w-carte w-intro"><span class="w-sur">Ton ${annee ? "année" : "mois"}</span><h1 class="w-enorme">${esc(nomPeriode)}</h1><div class="w-gros">${n(P.T.length)}<small>titres</small></div><div class="w-gros">${n(Math.round(P.min / 60), S.fmtNombre(Math.round(P.min / 60)))}<small>heures</small></div></div>`,
    filmDuMois ? `<div class="w-carte w-film"${fondDe(filmDuMois)}><span class="w-sur">Ton film ${annee ? "de l'année" : "du mois"}</span><a href="#/titre/${filmDuMois.cle}" class="w-film-l">${S.affiche(filmDuMois.m, { taille: "w342" })}<h2>${esc(S.nomTitre(filmDuMois.m))}</h2><div class="w-gros">${S.fmtNote(filmDuMois.note)}<small>ta note${filmDuMois.coeur ? " · coup de cœur" : ""}</small></div></a></div>` : "",
    `<div class="w-carte w-carte-top"${fondDe(top[0])}><span class="w-sur">Ton top ${top.length}</span><div class="w-top">${top.map((t, i) => `<a href="#/titre/${t.cle}" class="w-top-l" style="--i:${(top.length - 1 - i) * 4}"><span class="w-rang">${i + 1}</span>${S.affiche(t.m, { taille: "w185" })}<span class="w-top-t"><b>${esc(S.nomTitre(t.m))}</b><em>${S.fmtNote(t.note)}</em></span></a>`).join("") || `<p>Pas encore de notes.</p>`}</div></div>`,
    `<div class="w-carte"><span class="w-sur">Tes personnes</span><div class="w-pers">${[[real, "Réalisateur·rice"], [acteur, "Acteur"], [actrice, "Actrice"]].filter(([x]) => x).map(([x, lib], i) => `<a href="#/personne/${x.id}" class="w-pers-l" style="--i:${i}">${S.portrait(photoP(x.id), nomP(x.id))}<span><em>${lib}</em><b>${esc(nomP(x.id))}</b><small>${S.pluriel(x.n, "titre")}</small></span></a>`).join("")}${decouverte ? `<a href="#/personne/${decouverte.id}" class="w-pers-l w-decouverte" style="--i:3">${S.portrait(photoP(decouverte.id), nomP(decouverte.id))}<span><em>Ta découverte</em><b>${esc(nomP(decouverte.id))}</b><small>${esc(S.nomTitre(decouverte.t.m))}</small></span></a>` : ""}</div></div>`,
    genreG ? `<div class="w-carte"${fondDe(genreG[1].slice().sort((a, b) => (b.note ?? 0) - (a.note ?? 0))[0])}><span class="w-sur">Ton genre ${annee ? "de l'année" : "du mois"}</span><h1 class="w-enorme">${esc(S.GENRES[genreG[0]] || genreG[0])}</h1><div class="w-gros">${n(genreG[1].length)}<small>titre${genreG[1].length > 1 ? "s" : ""} sur ${P.T.length}</small></div>${real ? `<p class="w-texte">Et la personne que tu as le plus vue : <b>${esc(S.base.pers[real.id]?.n || "")}</b> (${real.n} films)</p>` : ""}</div>` : "",
    surprise || deception ? `<div class="w-carte"${fondDe((surprise || deception).t)}><span class="w-sur">Toi contre IMDb</span><div class="w-duo">${[[surprise, "Ta surprise", "plus que le public"], [deception, "Ta déception", "moins que le public"]].filter(([x]) => x).map(([x, lib, sens]) => `<a href="#/titre/${x.t.cle}" class="w-duo-l">${S.affiche(x.t.m, { taille: "w185" })}<span class="w-sur">${lib}</span><b>${esc(S.nomTitre(x.t.m))}</b><small>${S.fmtNote(x.t.note)} contre ${S.fmtNote(x.t.m.ir)} : ${S.fmtNote(Math.abs(Math.round(x.e * 10) / 10))} ${sens}</small></a>`).join("")}</div></div>` : "",
    avecQui ? `<div class="w-carte"${fondDe(avecQui.l.map(v => P.T.find(t => t.cle === v.cle)).filter(Boolean).sort((a, b) => (b.note ?? 0) - (a.note ?? 0))[0])}><span class="w-sur">Avec qui</span>
      <h1 class="w-enorme">${esc(avecQui.nom)}</h1><div class="w-gros">${n(avecQui.l.length)}<small>titre${avecQui.l.length > 1 ? "s" : ""} vu${avecQui.l.length > 1 ? "s" : ""} ensemble${(() => { const no = avecQui.l.map(v => v.note).filter(x => x != null); return no.length ? `, ${S.fmtNote(Math.round(d3.mean(no) * 10) / 10)} de moyenne` : ""; })()}</small></div>
      <div class="w-affiches">${[...new Set(avecQui.l.map(v => v.cle))].slice(0, 6).map((c, i) => `<a href="#/titre/${c}" style="--i:${i}">${S.affiche(S.info(c) || {}, { taille: "w154" })}</a>`).join("")}</div>
      <p class="w-texte">${avecQui.autres.length ? `Puis ${avecQui.autres.map(([a, k]) => `<b>${esc(a)}</b> (${k})`).join(", ")}.` : ""}${seulN ? ` Et ${S.pluriel(seulN, "titre")} en solo.` : ""}</p></div>` : "",
    cine.length ? `<div class="w-carte"><span class="w-sur">Tes cinémas ${annee ? "de l'année" : "du mois"}</span><div class="w-gros">${n(cine.length)}<small>séance${cine.length > 1 ? "s" : ""}</small></div>
      <div class="w-records">${salles.slice(0, 3).map(([nom, k], i) => `<div style="--i:${i}"><b>${k}</b><span>${esc(nom)}${i === 0 && salles.length > 1 ? ", ta salle préférée" : ""}</span></div>`).join("")}
      ${cine.filter(v => v.imax).length ? `<div style="--i:3"><b>${cine.filter(v => v.imax).length}</b><span>en IMAX</span></div>` : ""}
      ${aboN && abo.prix ? `<div style="--i:4"><b>${((abo.prix + d3.sum(cine, v => +v.prix || 0)) / aboN).toFixed(2).replace(".", ",")} €</b><span>la séance avec ton abonnement${abo.place ? (abo.prix / aboN <= abo.place ? " : rentabilisé" : " : pas rentabilisé") : ""}</span></div>` : ""}</div></div>` : "",
    moyP != null ? `<div class="w-carte"><span class="w-sur">${annee ? "Cette année contre les autres" : "Ce mois contre tes autres mois"}</span>
      <div class="w-gros">${n(rangP, rangP === 1 ? "1<sup>er</sup>" : rangP + "<sup>e</sup>")}<small>${annee ? "année" : "mois"} le plus chargé sur ${parP.length + 1}</small></div>
      <div class="w-records"><div style="--i:0"><b>${P.V.length} ${delta(P.V.length, moyP)}</b><span>visionnages, contre ${S.fmtNote(Math.round(moyP * 10) / 10)} d'habitude</span></div>
      ${P.moy != null && moyTout != null ? `<div style="--i:1"><b>${S.fmtNote(P.moy)} ${delta(P.moy, moyTout, x => S.fmtNote(Math.round(x * 10) / 10))}</b><span>moyenne</span></div>` : ""}</div></div>` : "",
    ...cartesV53(P, annee, nomPeriode),
    `<div class="w-carte"><span class="w-sur">Records</span><div class="w-records">
      <div style="--i:0"><b>${S.fmtNombre(Math.round(P.min / 60))} h</b><span>devant l'écran</span></div>
      ${parJour && parJour[1] > 1 ? `<div style="--i:1"><b>${parJour[1]} titres</b><span>le ${S.fmtDate(parJour[0])}</span></div>` : ""}
      ${parMois ? `<div style="--i:2"><b>${esc(S.MOIS[+parMois[0].slice(5) - 1])}</b><span>ton mois le plus chargé (${parMois[1]})</span></div>` : ""}
      ${longs[0] ? `<div style="--i:3"><b>${S.duree(longs[0].m.r)}</b><span>${esc(S.nomTitre(longs[0].m))}, le plus long</span></div>` : ""}
      ${vieux ? `<div style="--i:4"><b>${vieux.m.a}</b><span>${esc(S.nomTitre(vieux.m))}, le plus ancien</span></div>` : ""}
      ${longs.length > 1 ? `<div style="--i:5"><b>${S.duree(longs[longs.length - 1].m.r)}</b><span>${esc(S.nomTitre(longs[longs.length - 1].m))}, le plus court</span></div>` : ""}
      ${P.T.length ? `<div style="--i:6"><b>${S.duree(Math.round(P.min / Math.max(1, P.V.length)))}</b><span>en moyenne par visionnage</span></div>` : ""}
    </div></div>`,
    `<div class="w-carte"><span class="w-sur">Et par rapport à ${annee ? prec : "le mois dernier"}</span><div class="w-records">
      <div style="--i:0"><b>${P.T.length} ${delta(P.T.length, Pp.T.length)}</b><span>titres</span></div>
      <div style="--i:1"><b>${S.fmtNombre(Math.round(P.min / 60))} h ${delta(P.min / 60, Pp.min / 60)}</b><span>de visionnage</span></div>
      <div style="--i:2"><b>${S.fmtNote(P.moy)} ${P.moy != null && Pp.moy != null ? delta(P.moy, Pp.moy, x => S.fmtNote(x)) : ""}</b><span>de moyenne</span></div>
    </div>${amis.length ? `<div class="w-amis">${[{ id: "", nom: "Toi", n: P.V.length }, ...amis].sort((a, b) => b.n - a.n).map((a, i) => `<div style="--i:${i + 3}"><span>${i + 1}</span>${S.avatar(a.id || S.etat.appareil.profil, a.nom, 30)}<b>${esc(a.nom)}</b><em>${a.n}</em></div>`).join("")}</div>` : ""}</div>`,
    `<div class="w-carte w-fin"><span class="w-sur">${esc(nomPeriode)}</span><div class="w-gros">${S.fmtNote(P.moy)}<small>ta note moyenne</small></div><button class="bouton principal grand" data-w-image>Partager l'image récap</button><a class="bouton grand" href="#/${annee ? "annee/" + code : "mois/" + code}">Tous les titres</a><a class="bouton grand" href="#/stats?o=temps">Fermer</a></div>`,
  ].filter(Boolean) : [`<div class="w-carte w-fin"><span class="w-sur">${esc(nomPeriode)}</span><h1 class="w-enorme">Rien vu</h1><a class="bouton grand" href="#/stats?o=temps">Fermer</a></div>`];
  document.body.classList.add("plein-ecran");
  vue.className = "plein";
  vue.innerHTML = `<div class="wrapped">${fond ? `<img class="w-fond" src="${S.img(fond, "w342")}" alt="">` : ""}<div class="w-barres">${cartes.map(() => `<i><b></b></i>`).join("")}</div><a class="w-fermer" href="${params.retour === "profil" ? "#/profil?o=wrapped" : "#/stats?o=temps"}">Fermer</a><div class="w-scene"></div>
    <div class="w-nav"><button class="w-nav-b" data-w-prec>Précédent</button><span data-w-pos></span><button class="w-nav-b" data-w-suiv>Suivant</button></div></div>`;
  // v53 : plus de minuterie. On glisse (ou flèches du clavier, ou boutons) pour changer de page, à son rythme.
  let i = 0;
  const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const compter = scene => $$(".w-n", scene).forEach(e => {
    const fin = +e.dataset.n; if (!isFinite(fin) || reduit || fin < 2) return;
    const suffixe = e.innerHTML.replace(/^[\d\s\u202f.,]+/, ""), t0 = performance.now(), d = Math.min(1400, 500 + fin * 12);
    const pas = now => { const p = Math.min(1, (now - t0) / d), v = Math.round(fin * (1 - Math.pow(1 - p, 3))); e.innerHTML = S.fmtNombre(v) + suffixe; if (p < 1 && e.isConnected) requestAnimationFrame(pas); };
    requestAnimationFrame(pas);
  });
  const fondImg = $(".w-fond", vue);
  const changerFond = af => { if (!af || !fondImg) return; const src = S.img(af, "w342"); if (fondImg.getAttribute("src") === src) return; fondImg.classList.add("change"); setTimeout(() => { fondImg.src = src; fondImg.onload = () => fondImg.classList.remove("change"); }, 250); };
  const scene = $(".w-scene", vue);
  const montrer = (k, sens = 0) => {
    if (!scene.isConnected || !location.hash.startsWith("#/wrapped")) return;
    const j = Math.max(0, Math.min(cartes.length - 1, k));
    if (j === i && scene.innerHTML) { scene.style.transform = ""; return; }
    i = j;
    scene.innerHTML = cartes[i];
    scene.scrollTop = 0;
    if (!reduit && sens) { scene.animate([{ transform: `translateX(${sens * 40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.2,.7,.3,1)" }); }
    $$(".w-barres i", vue).forEach((b, n) => { b.classList.toggle("fait", n < i); b.classList.toggle("actif", n === i); const x = b.querySelector("b"); x.style.transition = "none"; x.style.width = n <= i ? "100%" : "0"; });
    $("[data-w-pos]", vue).textContent = `${i + 1} / ${cartes.length}`;
    $("[data-w-prec]", vue).disabled = i === 0; $("[data-w-suiv]", vue).disabled = i === cartes.length - 1;
    const c = $(".w-carte", vue);
    changerFond(c?.dataset.fond || fond);
    compter(vue);
    const bi2 = $("[data-w-image]", vue); if (bi2) bi2.onclick = () => S.recapImage(code);
    S.son(i === cartes.length - 1 ? "fin" : "carte", i);
  };
  $("[data-w-prec]", vue).onclick = () => montrer(i - 1, -1);
  $("[data-w-suiv]", vue).onclick = () => montrer(i + 1, 1);
  // glisser : la carte suit le doigt, puis passe à la suivante (ou revient) ; un glissement vertical fait défiler la carte
  const w = $(".wrapped", vue);
  let x0 = null, y0 = 0, horiz = null;
  w.addEventListener("touchstart", e => { if (e.touches.length !== 1) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; horiz = null; scene.style.transition = "none"; }, { passive: true });
  w.addEventListener("touchmove", e => {
    if (x0 == null) return;
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (horiz == null && Math.hypot(dx, dy) > 10) horiz = Math.abs(dx) > Math.abs(dy) * 1.2;
    if (horiz) { e.preventDefault(); const bord = (i === 0 && dx > 0) || (i === cartes.length - 1 && dx < 0); scene.style.transform = `translateX(${bord ? dx / 4 : dx}px)`; }
  }, { passive: false });
  w.addEventListener("touchend", e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    scene.style.transition = "transform .2s"; 
    if (horiz && Math.abs(dx) > Math.min(90, innerWidth * .18)) { scene.style.transform = ""; scene.style.transition = "none"; montrer(i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); }
    else scene.style.transform = "";
  });
  // à la souris : glisser aussi, ou molette horizontale
  let mx = null;
  w.addEventListener("pointerdown", e => { if (e.pointerType === "mouse" && !e.target.closest("a, button")) mx = e.clientX; });
  w.addEventListener("pointerup", e => { if (mx == null) return; const dx = e.clientX - mx; mx = null; if (Math.abs(dx) > 80) montrer(i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); });
  document.onkeydown = e => { if (!location.hash.startsWith("#/wrapped")) { document.onkeydown = null; return; }
    if (e.key === "ArrowRight") montrer(i + 1, 1); else if (e.key === "ArrowLeft") montrer(i - 1, -1); };
  montrer(0);
  // bouton « en image » (et ouverture directe depuis la notification du récap)
  const bi = el(`<button class="w-image">En image</button>`); $(".wrapped", vue).append(bi); bi.onclick = () => S.recapImage(code);
  if (params.image && P.V.length) S.recapImage(code);
};
const sortir = () => { if (!location.hash.startsWith("#/wrapped")) document.body.classList.remove("plein-ecran"); };
window.addEventListener("hashchange", sortir);
})();
