/* Silencio — cœur de l'interface : état, API, navigation, composants communs, ajout rapide. */
(function () {
"use strict";
const S = window.Silencio = {
  etat: null, moi: null, amis: {}, base: null, version: -1, infos: {}, memo: {}, pages: {}, positions: {},
  routeActuelle: null, filtresMemo: {},
};

// ------------------------------------------------------------------ utilitaires
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ico = (n, cls = "") => `<svg class="${cls}"><use href="#i-${n}"/></svg>`;
function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
Object.assign(S, { $, $$, esc, ico, el });

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
S.MOIS = MOIS; S.MOIS_C = MOIS_C; S.JOURS = JOURS;
S.fmtNote = n => n == null || n === "" ? "–" : (Math.round(n * 10) / 10).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
S.fmtNombre = n => (n ?? 0).toLocaleString("fr-FR");
S.fmtDate = (d, court) => { if (!d) return ""; const [a, m, j] = d.split("-").map(Number); if (!m) return String(a); return `${j ? j + " " : ""}${(court ? MOIS_C : MOIS)[m - 1]} ${a}`; };
S.aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
S.moisPrecedent = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
S.hier = () => { const d = new Date(Date.now() - 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
S.duree = min => { if (!min) return ""; const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`; };
S.argent = n => !n ? "–" : n >= 1e9 ? (n / 1e9).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " Md$" : n >= 1e6 ? Math.round(n / 1e6).toLocaleString("fr-FR") + " M$" : Math.round(n / 1e3) + " k$";
S.pluriel = (n, mot, pl) => `${S.fmtNombre(n)} ${n > 1 ? (pl || mot + "s") : mot}`;
S.img = (p, t = "w342") => p ? `/img/${t}${p}` : "";
const nomsPays = (() => { try { return new Intl.DisplayNames(["fr"], { type: "region" }); } catch { return null; } })();
const nomsLangues = (() => { try { return new Intl.DisplayNames(["fr"], { type: "language" }); } catch { return null; } })();
S.pays = c => { try { return nomsPays ? nomsPays.of(c) : c; } catch { return c; } };
S.langue = c => { if (!c) return ""; try { const n = nomsLangues ? nomsLangues.of(c) : c; return n === c ? c : n; } catch { return c; } };
S.GENRES = { 28: "Action", 12: "Aventure", 16: "Animation", 35: "Comédie", 80: "Crime", 99: "Documentaire", 18: "Drame", 10751: "Familial", 14: "Fantastique", 36: "Histoire", 27: "Horreur", 10402: "Musique", 9648: "Mystère", 10749: "Romance", 878: "Science-fiction", 10770: "Téléfilm", 53: "Thriller", 10752: "Guerre", 37: "Western", 10759: "Action & aventure", 10762: "Jeunesse", 10763: "Actualités", 10764: "Télé-réalité", 10765: "SF & fantastique", 10766: "Feuilleton", 10767: "Talk-show", 10768: "Guerre & politique" };
S.FORMATS = { long: "Long métrage", court: "Court métrage", docu: "Documentaire", telefilm: "Téléfilm", serie: "Série", mini: "Mini-série", docu_serie: "Série documentaire" };
S.METIERS = { real: "Réalisation", scen: "Scénario", image: "Image", musique: "Musique", montage: "Montage", decors: "Décors", costumes: "Costumes", prod: "Production", casting: "Casting", son: "Son", vfx: "Effets visuels", createur: "Création", acteur: "Interprétation" };
S.COULEURS = ["#5b8cff", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
S.couleurProfil = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return ["#8796ff", "#f2a65a", "#4fd1b5", "#e98bb5", "#c3a6ff", "#f2c14e", "#7fc8f8", "#ef7d7d"][h % 8]; };
S.initiales = nom => (nom || "?").split(/\s+/).map(m => m[0]).join("").slice(0, 2).toUpperCase();
// photo de profil : la tienne et celles de tes amis Silencio (lues sur Letterboxd par l'extension, synchronisées),
// et celles des comptes Letterboxd suivis (par pseudo)
S.photoDe = (id, u) => {
  const p = id && (id === S.etat?.appareil?.profil ? S.moi?.profil : S.amis?.[id]?.profil);
  if (p?.photo_perso) return p.photo_perso;
  if (p?.photo) return p.photo;
  if (u) { const k = String(u); if (S.moi?.profil?.photos_lb?.[k]) return S.moi.profil.photos_lb[k];
    for (const a of Object.values(S.amis || {})) { if (a.profil?.lb && a.profil.lb.toLowerCase() === k.toLowerCase() && a.profil.photo) return a.profil.photo; if (a.profil?.photos_lb?.[k]) return a.profil.photos_lb[k]; } }
  return "";
};
S.avatar = (id, nom, taille, u) => {
  const st = taille ? `;width:${taille}px;height:${taille}px;font-size:${taille * .42}px` : "";
  const ph = S.photoDe(id, u);
  return ph ? `<img class="avatar avatar-img" src="${esc(ph)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="background:${S.couleurProfil(id || u)}${st}" onerror="this.outerHTML='<span class=&quot;avatar&quot; style=&quot;background:${S.couleurProfil(id || u)}${st}&quot;>${esc(S.initiales(nom)).replace(/'/g, "")}</span>'">`
    : `<span class="avatar" style="background:${S.couleurProfil(id || u)}${st}">${esc(S.initiales(nom))}</span>`;
};
// recherches récentes (gardées sur cet appareil)
S.recherchesRecentes = () => { try { return JSON.parse(localStorage.getItem("silencio-recherches") || "[]"); } catch { return []; } };
S.retenirRecherche = q => { try { const l = q ? [q, ...S.recherchesRecentes().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8) : []; localStorage.setItem("silencio-recherches", JSON.stringify(l)); } catch { /* stockage indisponible */ } };
S.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ------------------------------------------------------------------ API
async function api(chemin, opts = {}) {
  const r = await fetch(chemin, opts);
  let d = null;
  try { d = await r.json(); } catch { d = null; }
  if (!r.ok) { const e = new Error((d && d.erreur) || `Erreur ${r.status}`); e.horsLigne = d && d.hors_ligne; e.code = r.status; throw e; }
  return d;
}
S.api = api;
// notes détaillées : critères (la clé « image » est la Photographie). 0 = « pas noté sur ce film » (choisi exprès)
// notes détaillées. Tous les critères possibles (clé → libellé) ; la clé « image » est la Photographie.
// 0 = « pas noté sur ce film » (choisi exprès) ; « perso:… » = un critère à toi, créé sur un film.
S.CRITERES_TOUS = [["scenario", "Scénario"], ["realisation", "Mise en scène"], ["jeu", "Jeu"], ["image", "Photographie"], ["montage", "Montage"],
  ["decors", "Décors"], ["costumes", "Costumes et maquillage"], ["musique", "Musique"], ["son", "Son"], ["originalite", "Originalité"],
  ["humour", "Humour"], ["alchimie", "Alchimie"], ["dialogues", "Dialogues"], ["animation", "Animation"], ["da", "Direction artistique"],
  ["doublage", "Doublage"], ["tension", "Tension"], ["ambiance", "Ambiance"], ["malaise", "Malaise"], ["effets", "Effets"],
  ["sujet", "Sujet"], ["pointdevue", "Point de vue"], ["enquete", "Enquête"], ["archives", "Archives et images"], ["univers", "Univers"],
  ["idees", "Idées"], ["action", "Scènes d'action"], ["chansons", "Chansons"], ["choregraphies", "Chorégraphies"], ["suspense", "Suspense"],
  ["fin", "Fin"], ["emotion", "Émotion"], ["personnages", "Personnages"]];
S.LIB_CRITERES = Object.fromEntries(S.CRITERES_TOUS);
S.libCritere = k => k.startsWith("perso:") ? k.slice(6) : (S.LIB_CRITERES[k] || k);
S.CRITERES = S.CRITERES_TOUS;                          // pour les stats et la recherche : tous
// critères proposés par défaut, puis ce que chaque genre (identifiants TMDB) ajoute, retire ou suggère
const CRIT_BASE = ["scenario", "realisation", "jeu", "image", "montage", "musique", "originalite"];
const CRIT_GENRES = [
  [[35], { plus: ["humour", "alchimie", "dialogues"], moins: ["decors", "image", "costumes", "son"] }],
  [[16], { plus: ["animation", "da", "doublage"], moins: ["costumes", "jeu", "decors", "image"] }],
  [[27], { plus: ["tension", "effets", "malaise", "ambiance"] }],
  [[99], { plus: ["sujet", "pointdevue", "enquete", "archives"], moins: ["jeu", "costumes", "decors", "scenario"] }],
  [[878, 14, 10765], { plus: ["univers", "effets", "idees"] }],
  [[28, 12, 10759], { plus: ["action", "effets"], moins: ["costumes", "decors"] }],
  [[10402], { plus: ["chansons", "choregraphies"] }],
  [[53, 80, 9648], { plus: ["suspense"], suggere: ["fin"] }],
  [[18, 10749], { plus: ["emotion", "personnages"], suggere: ["alchimie", "dialogues"] }],
];
S.criteresDe = (m, detail = {}) => {
  const g = new Set((m && m.g) || []);
  const plus = new Set(), moins = new Set(), suggere = new Set(["costumes", "decors", "son"]);
  for (const [ids, r] of CRIT_GENRES) if (ids.some(i => g.has(i))) { (r.plus || []).forEach(k => plus.add(k)); (r.moins || []).forEach(k => moins.add(k)); (r.suggere || []).forEach(k => suggere.add(k)); }
  const actifs = [...CRIT_BASE.filter(k => !moins.has(k) || plus.has(k)), ...[...plus].filter(k => !CRIT_BASE.includes(k))];
  // un critère déjà noté sur ce film reste toujours affiché
  for (const k of Object.keys(detail || {})) if (!actifs.includes(k) && detail[k] != null) actifs.push(k);
  const ordre = S.CRITERES_TOUS.map(x => x[0]);
  actifs.sort((a, b) => (ordre.indexOf(a) + 1 || 999) - (ordre.indexOf(b) + 1 || 999));
  return { actifs, suggeres: [...suggere].filter(k => !actifs.includes(k)) };
};
// moyenne des notes détaillées d'un film (pour la comparer à ta note)
S.moyenneDetail = detail => { const v = Object.values(detail || {}).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
// la note qui sert aux classements : la moyenne de tes notes détaillées si tu en as mis, sinon ta note
S.noteEff = (t) => { const md = S.moyenneDetail(t?.detail); return md != null ? md : (t?.note ?? null); };
// départager deux films à égalité : dans l'ordre réglé dans les réglages (même logique que tes listes classées)
S.DEPARTAGE = [["note", "Ta note"], ["duels", "Tes duels"], ["coeur", "Coup de cœur"], ["revus", "Nombre de visionnages"], ["imdb", "Note IMDb"], ["recent", "Vu le plus récemment"]];
let forcesMemo = null;
S.forcesDuels = () => {
  const doc = S.moi || {}, v = S.version;
  if (forcesMemo && forcesMemo.v === v) return forcesMemo.f;
  const comps = Object.values(S.vivants(doc.duels || {})).flatMap(d => d.c || []);
  const items = [...new Set(comps.flatMap(c => [c[0], c[1]]))];
  const f = {};
  if (items.length && S.duels?.forces) { const { w } = S.duels.forces(items, comps); items.forEach((c, i) => f[c] = Math.log(w[i])); }
  forcesMemo = { v, f };
  return f;
};
let visMemo = null;
const visionnagesDe = () => {
  if (visMemo && visMemo.v === S.version) return visMemo.d;
  const d = {};
  for (const e of Object.values(S.vivants(S.moi?.journal || {}))) { const x = d[e.cle] || (d[e.cle] = { n: 0, der: "" }); x.n++; if ((e.date || "") > x.der) x.der = e.date || ""; }
  visMemo = { v: S.version, d };
  return d;
};
S.comparerNotes = (a, b, doc = S.moi) => {
  const ta = doc?.titres?.[a] || {}, tb = doc?.titres?.[b] || {};
  const ea = S.noteEff(ta), eb = S.noteEff(tb);
  if ((ea ?? -1) !== (eb ?? -1)) return (eb ?? -1) - (ea ?? -1);
  if (doc !== S.moi) return (tb.note ?? -1) - (ta.note ?? -1);
  const ordre = S.reglage("departage", null) || S.DEPARTAGE.map(x => x[0]);
  const vis = visionnagesDe();
  for (const k of ordre) {
    let d = 0;
    if (k === "note") d = (tb.note ?? -1) - (ta.note ?? -1);
    else if (k === "duels") { const f = S.forcesDuels(); d = (f[b] ?? 0) - (f[a] ?? 0); }
    else if (k === "coeur") d = (tb.coeur ? 1 : 0) - (ta.coeur ? 1 : 0);
    else if (k === "revus") d = (vis[b]?.n || 0) - (vis[a]?.n || 0);
    else if (k === "imdb") d = (S.info(b)?.ir || 0) - (S.info(a)?.ir || 0);
    else if (k === "recent") d = (vis[b]?.der || "").localeCompare(vis[a]?.der || "");
    if (Math.abs(d) > 1e-9) return d;
  }
  return 0;
};
// cinémas habituels (prix par défaut, prix IMAX) et compagnons habituels : proposés en boutons à l'ajout
S.CINEMAS_DEFAUT = [{ nom: "Pathé Valenciennes", code: "P0617", prix: 0, prix_imax: 8 }, { nom: "L'Arsenal Valenciennes", code: "", recherche: "Arsenal Valenciennes", prix: 5.9 }];
// compagnons récurrents (une puce chacun à l'ajout d'un film) et groupes (un bouton coche tout le groupe)
// numéro de chaque visionnage d'un titre (1er, 2e…) : les dates inconnues passent en premier, puis dans l'ordre des dates
let numMemo = null;
S.numVis = (doc = S.moi) => {
  if (numMemo && numMemo.doc === doc && numMemo.v === S.version) return numMemo.r;
  const par = {};
  for (const [id, e] of Object.entries(S.vivants(doc?.journal || {}))) (par[e.cle] = par[e.cle] || []).push([id, e]);
  const r = { j: {}, n: {} };
  for (const [c, l] of Object.entries(par)) {
    l.sort((a, b) => (a[1].date || "").localeCompare(b[1].date || "") || (a[1].maj || 0) - (b[1].maj || 0));
    // un titre marqué « revu » dès son premier visionnage connu : il avait été vu avant Silencio
    const avant = l[0] && l[0][1].revision ? 1 : 0;
    l.forEach(([id], i) => r.j[id] = i + 1 + avant);
    r.n[c] = l.length + avant;
  }
  numMemo = { doc, v: S.version, r };
  return r;
};
S.badgeRevu = n => n >= 2 ? `<span class="badge-revu" title="${n}e visionnage">Revu ×${n}</span>` : "";
S.CONSEILLERS_DEFAUT = ["Regelegorilla", "Mehdi Omais"];   // proposés dans « conseillé par » de la watchlist
S.PERSONNES_DEFAUT = ["Lily", "Etienne", "Frère", "Coco", "Guillaume", "Matthieu", "Antoine"];
S.COMPAGNONS_DEFAUT = [{ nom: "Soirée Coco", personnes: ["Coco", "Guillaume", "Matthieu"] }, { nom: "Soirée Antoine", personnes: ["Coco", "Guillaume", "Matthieu", "Antoine"] }];
// un nom de compagnon sans tenir compte des accents ni des majuscules (Étienne = etienne)
S.normNom = n => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
S.nomCanonique = n => { const k = S.normNom(n); return S.mesPersonnes().find(p => S.normNom(p) === k) || n; };
// humeurs de la watchlist : prêtes à l'emploi, et celles que tu crées
S.HUMEURS_DEFAUT = ["Chill", "À savourer", "Classique à rattraper", "Sortie attendue"];
const HUMEURS_RETIREES = ["Grande soirée", "À voir au ciné", "À plusieurs"];
S.mesHumeurs = () => { const r = S.reglage("humeurs", null); return r ? [...new Set(r.map(h => h === "Grande soirée" ? "À savourer" : h).filter(h => !HUMEURS_RETIREES.includes(h)))] : S.HUMEURS_DEFAUT; };
// les humeurs d'un titre de watchlist (« Grande soirée » est devenue « À savourer »)
S.humeursDe = e => [...new Set((e?.humeurs || []).map(h => h === "Grande soirée" ? "À savourer" : h).filter(h => !HUMEURS_RETIREES.includes(h)))];
S.conseilsDe = e => e?.conseils || (e?.conseil ? e.conseil.split(",").map(x => x.trim()).filter(Boolean) : []);
S.mesPersonnes = () => S.reglage("personnes", null) || [...new Set([...S.PERSONNES_DEFAUT, ...S.mesCompagnons().flatMap(g => g.personnes)])];
S.mesCinemas = () => S.reglage("cinemas", null) || S.CINEMAS_DEFAUT;
S.mesCompagnons = () => (S.reglage("compagnons", null) || S.COMPAGNONS_DEFAUT).filter(g => (g.personnes || []).length > 1);
S.mesCinemasProches = () => S.reglage("cinemas_proches", null) || S.mesCinemas();
// nombre de films vus dans chaque cinéma (les boutons de l'ajout ne montrent que ceux où tu es allé au moins 5 fois)
S.filmsParCinema = () => { const n = {}; for (const j of Object.values(S.vivants(S.moi.journal))) if (j.ou?.type === "cinema" && j.ou.cinema) n[j.ou.cinema] = (n[j.ou.cinema] || 0) + 1; return n; };
S.post = (chemin, corps, brut) => api(chemin, { method: "POST", body: brut ? corps : JSON.stringify(corps || {}), headers: brut ? {} : { "Content-Type": "application/json" } });

// ------------------------------------------------------------------ données
S.vivants = sec => Object.fromEntries(Object.entries(sec || {}).filter(([, v]) => !v.x));
S.docDe = pid => !pid || pid === S.etat?.appareil?.profil ? S.moi : S.amis[pid];
S.nomDe = pid => (S.docDe(pid)?.profil?.nom) || pid;
S.monTitre = cle => { const t = S.moi?.titres?.[cle]; return t && !t.x ? t : {}; };
S.dansWatchlist = (cle, doc = S.moi) => { const w = doc?.watchlist?.[cle]; return !!(w && !w.x); };
S.journalDe = (cle, doc = S.moi) => Object.entries(doc?.journal || {}).filter(([, e]) => !e.x && e.cle === cle).map(([id, e]) => ({ id, ...e })).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
// la note proposée d'après la moyenne détaillée : demi-point le plus proche, mais plus généreux aux extrêmes
// (≥ 9,3 → 10 · 9 à 9,3 → 9,5 · 8,6 à 9 → 9 ; en bas, plus doux : < 1 → 0,5 · 1 à 1,3 → 1)
S.noteCoherente = md => md == null ? null : md >= 9.3 ? 10 : md >= 9 ? 9.5 : md >= 8.6 ? 9 : md < 1 ? 0.5 : md < 1.3 ? 1 : Math.round(md * 2) / 2;
// mots-clés proposés à l'ajout d'un film : ceux choisis dans Réglages › Affichage, sinon tes 10 étiquettes les plus utilisées
S.motsClesAjout = (dejaLa = []) => {
  let l = S.reglage("mots_cles", null);
  if (!l) {
    const n = {};
    Object.values(S.vivants(S.moi?.titres)).forEach(t => (t.etiquettes || []).forEach(k => { n[k] = (n[k] || 0) + 1; }));
    l = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 10).map(x => x[0]);
  }
  return [...new Set([...l, ...(dejaLa || [])])];
};
// une couleur tirée de l'affiche (teinte dominante, éclaircie) pour les boutons et barres de la fiche
S.couleurAffiche = chemin => {
  document.body.style.removeProperty("--accent-affiche");
  if (!chemin) return;
  const img = new Image(); img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 24;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data;
      let best = null, bs = -1;
      for (let i = 0; i < d.length; i += 4) {       // le pixel le plus coloré (saturé et pas trop sombre)
        const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const sc = (mx - mn) * (mx / 255);
        if (sc > bs) { bs = sc; best = [r, g, b]; }
      }
      if (!best || bs < 25) return;
      const k = 200 / Math.max(...best);           // éclaircie : lisible sur fond sombre
      document.body.style.setProperty("--accent-affiche", `rgb(${best.map(v => Math.min(255, Math.round(v * k))).join(",")})`);
    } catch { /* image d'un autre site sans autorisation : on garde le blanc */ }
  };
  img.src = S.img(chemin, "w92");
};
S.reglage = (k, def) => (S.moi?.profil?.reglages || {})[k] ?? def;
S.info = cle => S.base?.titres?.[cle] || S.infos[cle] || null;
S.nomTitre = m => !m ? "…" : (S.reglage("titres", "fr") === "vo" ? (m.o || m.t) : (m.t || m.o)) || "…";
S.autreTitre = m => { if (!m) return ""; const a = S.nomTitre(m), b = S.reglage("titres", "fr") === "vo" ? m.t : m.o; return b && b !== a ? b : ""; };
S.retenir = (r, type) => {  // garde les infos d'un résultat TMDB (recherche, recos…) pour l'afficher avant sa fiche
  const ty = type || r.media_type || (r.title !== undefined ? "movie" : "tv");
  if (ty !== "movie" && ty !== "tv") return null;
  const cle = (ty === "movie" ? "m:" : "t:") + r.id;
  const d = r.release_date || r.first_air_date || "";
  if (!S.base?.titres?.[cle]) S.infos[cle] = { k: cle, ty: cle[0], t: r.title || r.name, o: r.original_title || r.original_name, a: d ? +d.slice(0, 4) : null, ds: d, af: r.poster_path, fd: r.backdrop_path, vt: r.vote_average, g: r.genre_ids || [] };
  return cle;
};

// v49 : un petit cache sur l'appareil (IndexedDB) : à l'ouverture, la dernière page s'affiche tout de suite avec les
// données d'avant, puis se met à jour sans bruit quand le serveur a répondu
S.cache = (() => {
  let db = null;
  const ouvrir = () => db || (db = new Promise((ok, ko) => { try { const r = indexedDB.open("silencio", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); } catch (e) { ko(e); } }));
  const tx = async (mode, fn) => { const d = await ouvrir(); return new Promise((ok, ko) => { const t = d.transaction("kv", mode), st = t.objectStore("kv"), r = fn(st); t.oncomplete = () => ok(r?.result); t.onerror = () => ko(t.error); }); };
  return { lire: k => tx("readonly", st => st.get(k)).catch(() => null), ecrire: (k, v) => tx("readwrite", st => st.put(v, k)).catch(() => null) };
})();
let cacheEtatT = 0;
async function chargerEtat() {
  const e = await api("/api/etat" + (S.etat?.amis_sig && S.amis ? "?amis_sig=" + S.etat.amis_sig : ""));
  if (e.amis_inchanges) e.amis = S.amis;              // tes amis n'ont pas bougé : on garde ceux qu'on a
  S.etat = e; S.moi = e.profil; S.amis = e.amis || {}; S.version = e.version;
  if (Date.now() - cacheEtatT > 20000) { cacheEtatT = Date.now(); (window.requestIdleCallback || setTimeout)(() => S.cache.ecrire("etat", e)); }
  majChrome();
  // le code a été mis à jour pendant que Silencio tournait : la page est neuve mais le serveur est l'ancien
  if (e.relancer && !document.querySelector(".bandeau-relancer")) document.body.insertAdjacentHTML("afterbegin",
    `<div class="bandeau-relancer">Une mise à jour de Silencio est installée : ferme Silencio et relance-le pour qu'elle marche entièrement.</div>`);
  return e;
}
S.chargerEtat = chargerEtat;
let baseEnCours = null;
S.chargerBase = (forcer) => {
  if (S.base && !forcer) return Promise.resolve(S.base);
  // le serveur répond « inchangée » si rien n'a bougé depuis la dernière fois : pas de gros téléchargement ni de recalcul
  if (!baseEnCours) baseEnCours = api("/api/base" + (S.base?.sig && forcer ? "?si=" + S.base.sig : "")).then(b => { baseEnCours = null; if (b.inchange) return S.base; S.base = b; S.statsCache = null; if (S.majListesAuto) S.majListesAuto(3000); setTimeout(() => S.majChrome && S.majChrome(), 0);
    (window.requestIdleCallback || setTimeout)(() => { S.cache.ecrire("base", b); S.precalculer(); }, { timeout: 4000 }); return b; }).catch(e => { baseEnCours = null; throw e; });
  return baseEnCours;
};

// applique les modifications renvoyées par le serveur à la copie locale
function appliquer(modifs) {
  for (const [sec, cle, entree] of modifs || []) {
    if (sec === "profil") S.moi.profil = entree;
    else { S.moi[sec] = S.moi[sec] || {}; S.moi[sec][cle] = entree; }
  }
  S.statsCache = null;
}
S.agir = async (type, donnees = {}, opts = {}) => {
  try {
    const r = await S.post("/api/action", { type, ...donnees });
    appliquer(r.modifs); S.version = r.version;
    if (opts.toast !== false && r.modifs?.length) toast(opts.toast || r.libelle || "Enregistré", type === "annuler" || opts.sansAnnuler ? null : { texte: "Annuler", fn: () => S.agir("annuler", {}, { toast: "Annulé" }) });
    const nouveaux = (r.modifs || []).map(m => m[0] === "journal" ? m[2]?.cle : (m[0] === "titres" || m[0] === "watchlist") ? m[1] : null).filter(c => c && !S.base?.titres?.[c]);
    const touches = [...new Set((r.modifs || []).map(m => m[0] === "journal" ? m[2]?.cle : ["titres", "watchlist"].includes(m[0]) ? m[1] : null).filter(Boolean))];
    const surPlace = !opts.sansRendu && touches.length && (r.modifs || []).every(m => ["titres", "watchlist", "journal", "series"].includes(m[0])) && S.surPlacePossible(touches);
    if (nouveaux.length) setTimeout(() => S.chargerBase(true).then(() => surPlace ? S.majTuiles(nouveaux) : S.rafraichirFond()), 2500);
    if (surPlace) S.majTuiles(touches);
    else if (!opts.sansRendu) S.rafraichir(true);
    if (!opts.sansMaj && r.modifs?.length && S.majListesAuto) S.majListesAuto();
    return r;
  } catch (e) { toast(e.message); throw e; }
};

// une action sur un film (watchlist, vu, note, étiquette) : seules ses affiches et ses lignes changent, la page ne bouge pas
// (sauf sur sa propre fiche, et dans les pages qui listent justement ce qui change : watchlist, journal, une liste)
S.surPlacePossible = cles => {
  const h = location.hash.replace(/^#\/?/, "").split("?")[0], nom = h.split("/")[0] || "accueil";
  if (nom === "titre" && cles.includes(decodeURIComponent(h.split("/")[1] || ""))) return false;
  return !["watchlist", "journal", "liste", "listes", "duels", "wrapped"].includes(nom);
};
S.majTuiles = cles => {
  for (const c of cles) {
    $$(`.vignette[data-cle="${CSS.escape(c)}"]`).forEach(v => {
      let o = {}; try { o = JSON.parse(v.dataset.o || "{}"); } catch (e) { /* options perdues : affiche par défaut */ }
      const n = el(S.vignette(c, o));
      if (v.dataset.comp) n.dataset.comp = v.dataset.comp;
      v.replaceWith(n);
    });
    $$(`.ligne[data-cle="${CSS.escape(c)}"] .droite`).forEach(d => {
      const t = S.monTitre(c);
      if (d.dataset.fixe) return;
      d.innerHTML = t.note != null ? `<span class="note-txt ${t.coeur ? "cc" : ""}">${S.fmtNote(t.note)}</span>` : S.dansWatchlist(c) ? `<span class="etat-txt">à voir</span>` : t.vu ? `<span class="etat-txt">vu</span>` : "";
    });
  }
  S.majChrome && S.majChrome();
};
/* Recadrage sur les visages : dans une image recadrée (object-fit: cover ou background-size: cover), on garde le
   plus important à l'écran, surtout la tête des personnages. Repère les zones couleur peau (règles RVB et YCbCr),
   prend la fenêtre la plus dense ; sans peau, le tiers haut (là où sont les têtes, d'habitude). */
S.pointFort = function (img) {
  const L = 72, H = Math.max(8, Math.round(L * (img.naturalHeight || 1) / (img.naturalWidth || 1)));
  const c = document.createElement("canvas"); c.width = L; c.height = H;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, L, H);
  const d = x.getImageData(0, 0, L, H).data;            // lève une erreur si l'image n'autorise pas la lecture (CORS)
  const peau = new Float32Array(L * H);
  let n = 0;
  for (let i = 0; i < L * H; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const cb = 128 - 0.169 * r - 0.331 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.419 * g - 0.081 * b;
    if (r > 80 && g > 35 && b > 20 && mx - mn > 15 && r > g && r > b && Math.abs(r - g) > 12 && cb > 77 && cb < 130 && cr > 135 && cr < 175) {
      const y = Math.floor(i / L);
      peau[i] = 1 + 0.6 * (1 - y / H);                    // un visage est plus souvent en haut qu'en bas
      n++;
    }
  }
  if (n < L * H * 0.004) return { x: 50, y: 30 };
  const R = Math.max(3, Math.round(L / 10));              // fenêtre glissante : la zone de peau la plus dense
  let best = -1, bx = L / 2, by = H / 3;
  for (let y = 0; y < H; y += 2) for (let x0 = 0; x0 < L; x0 += 2) {
    let s = 0;
    for (let yy = Math.max(0, y - R); yy < Math.min(H, y + R); yy++) for (let xx = Math.max(0, x0 - R); xx < Math.min(L, x0 + R); xx++) s += peau[yy * L + xx];
    if (s > best) { best = s; bx = x0; by = y; }
  }
  return { x: Math.round(bx / L * 100), y: Math.round(Math.max(0, by / H * 100 - 8)) };
}
// les images de fond (fiche, bannière, tirage au sort, récaps) se recadrent sur les visages dès qu'elles sont chargées
document.addEventListener("load", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.matches(".fond-film img, .fiche-fond img, .banniere img, .tirage img.fond, .wm-carte img") || img.dataset.cadre) return;
  img.dataset.cadre = "1";
  try { const p = S.pointFort(img); img.style.objectPosition = `${p.x}% ${p.y}%`; } catch { img.style.objectPosition = "50% 30%"; }
}, true);
// recherche partout : tout en haut d'une page, on continue de tirer vers le haut (molette ou doigt), ou touche « / »
(() => {
  const z = el(`<form class="rech-rapide" role="search" aria-hidden="true"><input type="search" placeholder="Rechercher un film, une série, une personne…" autocomplete="off" enterkeyhint="search" aria-label="Rechercher"><button type="button" class="rr-fermer" aria-label="Fermer">×</button><div class="rr-sugg" hidden></div></form>`);
  document.body.appendChild(z);
  const champ = $("input", z), sugg = $(".rr-sugg", z);
  // propositions sous le champ : tes titres d'abord, puis TMDB (fautes de frappe tolérées)
  // v49 : la recherche trouve tout : une question de stats, tes listes, tes titres, les personnes et les titres de TMDB
  const proposer = (cles, extra = {}) => {
    const q = champ.value.trim();
    const sp = q.length > 6 && S.base && S.statsPhrase ? S.statsPhrase(q) : null;
    const nq = q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const listes = q.length >= 2 ? Object.entries(S.vivants(S.moi?.listes || {})).filter(([, v]) => (v.nom || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(nq)).slice(0, 3) : [];
    const pers = (extra.pers || []).slice(0, 3);
    const n = cles.length + listes.length + pers.length + (sp ? 1 : 0);
    sugg.hidden = !n;
    sugg.innerHTML = (sp ? `<a class="ligne" href="#/stats?q=${encodeURIComponent(q)}"><span class="rr-ico">${S.ico ? S.ico("stats") : ""}</span><div class="corps"><b>${esc(q)}</b><span>Statistique${sp.compris?.length ? " : " + esc(sp.compris.join(", ")) : ""}</span></div></a>` : "")
      + listes.map(([id, v]) => `<a class="ligne" href="#/liste/${id}"><span class="rr-ico rr-liste"></span><div class="corps"><b>${esc(v.nom)}</b><span>Liste, ${S.pluriel((v.items || []).length, "titre")}</span></div></a>`).join("")
      + cles.map(c => { const m = S.info(c) || {}; const t = S.monTitre(c);
      return `<a class="ligne" href="#/titre/${c}" data-cle="${c}">${S.affiche(m, { taille: "w92" })}<div class="corps"><b>${esc(S.nomTitre(m))}</b><span>${m.a || ""}${c[0] === "t" ? ", série" : ""}</span></div><span class="droite">${t.note != null ? `<span class="note-txt">${S.fmtNote(t.note)}</span>` : t.vu ? `<span class="etat-txt">vu</span>` : ""}</span></a>`; }).join("")
      + pers.map(p => `<a class="ligne" href="#/personne/${p.id}">${p.profile_path ? `<img class="rr-portrait" src="${S.img(p.profile_path, "w92")}" alt="" loading="lazy">` : `<span class="rr-ico"></span>`}<div class="corps"><b>${esc(p.name)}</b><span>${esc(p.known_for_department === "Directing" ? "Réalisation" : p.known_for_department === "Acting" ? "Acteur, actrice" : "Personne")}</span></div></a>`).join("");
  };
  sugg.onclick = e => { if (e.target.closest("a")) { fermer(); champ.value = ""; proposer([]); } };
  champ.oninput = S.debounce(async () => {
    const q = champ.value.trim(); if (q.length < 2) return proposer([]);
    const loc = S.rechercheLocale(q, 4); proposer(loc);
    try { const r = await S.rechercheTMDB(q); if (champ.value.trim() === q) proposer([...new Set([...loc, ...r.map(x => S.retenir(x)).filter(Boolean)])].slice(0, 6), { pers: r.filter(x => x.media_type === "person") }); } catch { /* hors ligne */ }
  }, 180);
  let ouverte = false;
  const ouvrir = () => { if (ouverte || pile.length) return; ouverte = true; z.classList.add("ouverte"); z.removeAttribute("aria-hidden"); setTimeout(() => champ.focus(), 60); };
  const fermer = () => { if (!ouverte) return; ouverte = false; z.classList.remove("ouverte"); z.setAttribute("aria-hidden", "true"); champ.blur(); };
  S.ouvrirRecherche = ouvrir;
  z.onsubmit = e => { e.preventDefault(); const q = champ.value.trim(); if (!q) return; fermer(); champ.value = ""; S.aller("#/recherche?q=" + encodeURIComponent(q)); };
  $(".rr-fermer", z).onclick = fermer;
  champ.onkeydown = e => { if (e.key === "Escape") fermer(); };
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !document.activeElement?.matches("input, textarea, select, [contenteditable]")) { e.preventDefault(); ouvrir(); }
  });
  // molette : il faut déjà être tout en haut, puis insister un peu vers le haut
  let cumul = 0, dernier = 0;
  window.addEventListener("wheel", e => {
    if (window.scrollY > 0 || e.deltaY >= 0 || pile.length) { cumul = 0; if (e.deltaY > 0 && ouverte && window.scrollY > 40) fermer(); return; }
    const t = Date.now(); if (t - dernier > 700) cumul = 0; dernier = t;
    cumul += -e.deltaY;
    if (cumul > 160) { cumul = 0; ouvrir(); }
  }, { passive: true });
  // doigt : tirer vers le bas alors qu'on est déjà en haut
  let y0 = null;
  window.addEventListener("touchstart", e => { y0 = window.scrollY <= 0 && !pile.length ? e.touches[0].clientY : null; }, { passive: true });
  window.addEventListener("touchmove", e => { if (y0 != null && e.touches[0].clientY - y0 > 80) { y0 = null; ouvrir(); } }, { passive: true });
  window.addEventListener("scroll", () => { if (ouverte && window.scrollY > 120 && document.activeElement !== champ) fermer(); }, { passive: true });
  window.addEventListener("hashchange", fermer);
})();
// l'appli revient au premier plan : dernières notes des amis (Letterboxd par l'extension sur le PC, synchro sur le téléphone)
let cachee = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { cachee = Date.now(); return; }
  if (!S.moi || Date.now() - cachee < 15000) return;
  S.api("/api/premier-plan").catch(() => {});
  window.dispatchEvent(new Event("silencio-amis"));
  setTimeout(() => S.chargerBase(true).then(() => S.rafraichirFond(true)).catch(() => {}), 9000);
});
// la base a changé en fond : dans une page d'affiches (Découvrir, une personne…), on met juste à jour les affiches
S.rafraichirDoux = () => {
  const nom = (location.hash.replace(/^#\/?/, "").split(/[/?]/)[0] || "accueil");
  if (["decouvrir", "personne", "recherche", "palmares", "filmos", "intelligentes", "stats"].includes(nom)) S.majTuiles([...new Set($$(".vignette[data-cle]").map(v => v.dataset.cle))]);
  else S.rafraichir(true);
};
// revenir à une position de défilement même si la page se remplit petit à petit (listes chargées après coup)
let restauration = 0;
S.restaurerScroll = y => {
  const n = ++restauration, t0 = Date.now();
  const essai = () => {
    if (n !== restauration) return;
    if (document.documentElement.scrollHeight >= y + window.innerHeight - 4 || Date.now() - t0 > 4000) { window.scrollTo(0, y); return; }
    window.scrollTo(0, y);
    setTimeout(essai, 80);
  };
  essai();
};
["wheel", "touchstart", "keydown"].forEach(ev => window.addEventListener(ev, () => { restauration++; }, { passive: true }));

// ------------------------------------------------------------------ composants
S.affiche = (m, o = {}) => {
  const t = S.nomTitre(m);
  const perso = m && m.k && S.moi?.titres?.[m.k]?.affiche;           // l'affiche que tu as choisie pour ce film
  const src = perso || (m && m.af) ? S.img(perso || m.af, o.taille || "w342") : "";
  const marques = [];
  return `<div class="affiche"${o.vt ? ` style="view-transition-name:${o.vt}"` : ""}>${src ? `<img loading="lazy" decoding="async" src="${src}" alt="" onload="this.classList.add('ok')" onerror="this.remove()">` : ""}<div class="sans"${src ? ' style="z-index:-1"' : ""}>${esc(t)}</div>${o.vu ? `<span class="vu-coin">Vu</span>` : ""}${marques.length ? `<div class="marques">${marques.join("")}</div>` : ""}</div>`;
};
// petites icônes dessinées (traits fins, sans police d'icônes)
S.ICONES = {
  coeur: `<svg class="ic ic-coeur" viewBox="0 0 24 24" aria-label="Coup de cœur"><path d="M12 20.5 4.2 12.9a4.9 4.9 0 0 1 6.9-6.9l.9.9.9-.9a4.9 4.9 0 0 1 6.9 6.9z"/></svg>`,
  revu: `<svg class="ic ic-revu" viewBox="0 0 24 24" aria-label="Revu"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7"/></svg>`,
  critique: `<svg class="ic ic-critique" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>`,
  cinema: `<svg class="ic ic-cinema" viewBox="0 0 24 24" aria-label="Au cinéma"><path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3zM9 4v12"/></svg>`,
};
// une note lisible : le chiffre et une jauge fine (sur 10)
S.noteJolie = (n, grand) => n == null ? "" : `<span class="nj${grand ? " nj-g" : ""}"><b>${S.fmtNote(n)}</b><i><u style="width:${Math.max(4, n * 10)}%"></u></i></span>`;
// priorité de watchlist : 1 avant 2 avant 3 avant rien (true = 1, ancien format)
S.rangPrio = e => { const p = e && e.prio === true ? 1 : +((e && e.prio) || 0); return p >= 1 && p <= 3 ? p : 9; };
S.trierWatchlist = (a, b) => S.rangPrio(a[1]) - S.rangPrio(b[1]) || (b[1].ajout || "").localeCompare(a[1].ajout || "") || (b[1].maj || 0) - (a[1].maj || 0);
S.vignette = (cle, o = {}) => {
  const m = S.info(cle) || { t: "…" };
  const t = S.monTitre(cle);
  const note = o.note !== undefined ? o.note : (o.sansNote ? null : t.note);
  const coeur = o.coeur ?? t.coeur;
  const bas = [note != null ? `<em>${S.fmtNote(note)}</em>` : "", coeur && note != null ? S.ICONES.coeur : "", o.info ? esc(o.info) : ""].filter(Boolean).join(" ");
  const md = o.note !== undefined && o.note !== t.note ? null : S.moyenneDetail(t.detail);
  const fmt1 = v => String(Math.round(v * 10) / 10).replace(".", ",");
  // dans les grilles (vues en affiches) : en haut l'année et la durée (ou une alerte), en bas les notes
  const cp = S.complements[cle] || {};
  const r = m.r || cp.r, dep = m.dep || cp.dep;
  const duree = (m.ty || cle[0]) === "t" ? (dep ? `${dep} min/ép.` : "") : (r ? S.duree(r) : "");
  const meta = [m.a, duree].filter(Boolean).join(" · ");
  const badge = o.badge || (String(o.sous || "").startsWith("n°") ? o.sous : "");
  const sur = `<div class="v-sur"><div class="v-haut">${o.alerte ? `<span class="v-alerte">${esc(o.alerte)}</span>` : meta ? `<span class="v-meta">${esc(meta)}</span>` : "<span></span>"}${badge ? `<span class="v-badge">${esc(badge)}</span>` : coeur ? `<span class="v-coeur">${S.ICONES.coeur}</span>` : ""}</div>
    <div class="v-bas">${o.info ? `<span class="v-info">${esc(o.info)}</span>` : ""}<div class="v-ligne">${note != null ? `<b class="v-note">${S.fmtNote(note)}</b>` : ""}${md != null ? `<span class="v-det" title="Moyenne de tes notes détaillées">◆ ${fmt1(md)}</span>` : ""}
      <span class="v-pub">${m.ir ? `<i>IMDb</i> ${fmt1(m.ir)}` : ""}${m.lb ? `${m.ir ? "<br>" : ""}<i>LB</i> ${fmt1(m.lb)}` : ""}</span></div></div></div>`;
  const pasVu = !t.vu && t.note == null && !o.sansWl;
  const nVis = !o.sansRevu && S.moi ? (S.numVis().n[cle] || 0) : 0;
  const wl = S.dansWatchlist(cle);
  const pred = pasVu && !o.sansPred && cp.pred != null && S.reglage("pred_affiches", true) !== false ? S.predAffiche(cp.pred, { ir: m.ir || cp.ir, lb: m.lb || cp.lb, vt: cp.vt ?? m.vt }) : "";
  const surFin = (pred ? sur.replace(/<span class="v-pub">[\s\S]*?<\/span><\/div>/, "</div>") : sur).replace('<div class="v-ligne">', `<div class="v-ligne">${pred}`).replace('<div class="v-haut">', `<div class="v-haut">${nVis >= 2 ? `<span class="v-revu">×${nVis}</span>` : ""}`)
    + (pasVu ? `<button type="button" class="v-wl ${wl ? "dedans" : ""}" data-wl-rapide="${cle}" title="${wl ? "Dans ta watchlist (modifier)" : "Ajouter à ta watchlist"}" aria-label="Watchlist">${wl ? "✓" : "+"}</button>` : "");
  const oj = Object.keys(o).length ? ` data-o="${esc(JSON.stringify(o))}"` : "";
  return `<a class="vignette" href="#/titre/${cle}" data-cle="${cle}"${oj}${o.sansPred ? " data-sans-pred" : ""} title="${esc(S.nomTitre(m))}${m.a ? " (" + m.a + ")" : ""}"><div class="v-img">${S.affiche(m, { vu: o.vu })}${surFin}</div>${o.legende === false ? "" : `<div class="legende"><b>${esc(S.nomTitre(m))}</b>${bas ? `<span>${bas}</span>` : ""}<small class="leg-meta">${esc(meta)}</small></div>`}</a>`;
};
// note prédite d'une affiche pas vue : en grand, et les notes du public en petit (IMDb · Letterboxd · TMDB)
S.predAffiche = (pred, pub = {}) => {
  const f = v => String(Math.round(v * 10) / 10).replace(".", ",");
  const l = [pub.ir ? `IMDb ${f(pub.ir)}` : "", pub.lb ? `LB ${f(pub.lb)}` : "", pub.vt ? `TMDB ${f(pub.vt)}` : ""].filter(Boolean).join(" · ");
  return `<span class="v-pred-bloc"><span class="v-pred" title="Ta note prédite">${f(pred)}</span>${l ? `<small class="v-pred-pub">${l}</small>` : ""}</span>`;
};
// compléments des affiches (durée des films hors de ta base, note prédite) : demandés par paquets au serveur
S.complements = {};
const tempsMv = mv => +String(mv || "").split("-").pop() || 0;
// une liste du serveur qui porte déjà des notes prédites (Découvrir, recommandations) : mêmes valeurs que les affiches et la fiche
S.primerPred = (l, mv) => {
  if (mv && tempsMv(mv) < tempsMv(S.modeleVu)) return;
  S.versionModele(mv);
  (l || []).forEach(x => { if (x.pred != null) S.complements[x.cle] = Object.assign(S.complements[x.cle] || {}, { pred: x.pred }, x.ir != null ? { ir: x.ir } : {}, x.lb != null ? { lb: x.lb } : {}, x.vt != null ? { vt: x.vt } : {}); });
};
// une seule version du modèle à l'écran : si le serveur en annonce une nouvelle, les notes prédites des affiches sont redemandées
S.modeleVu = "";
S.versionModele = mv => {
  if (!mv || mv === S.modeleVu || tempsMv(mv) < tempsMv(S.modeleVu)) return;
  const ancienne = S.modeleVu;
  S.modeleVu = mv;
  if (!ancienne) return;
  for (const c of Object.keys(S.complements)) if (S.complements[c].pred != null) delete S.complements[c].pred;
  Object.keys(S.memo || {}).filter(k => k.startsWith("predites_") || k === "filmosAimer").forEach(k => delete S.memo[k]);
  $$(".vignette[data-cle]").forEach(v => { if ($(".v-pred", v) && !("sansPred" in v.dataset)) { $(".v-pred-bloc", v)?.remove(); delete v.dataset.comp; compFile.add(v.dataset.cle); } });
  if (compFile.size && !compMinuterie) compMinuterie = setTimeout(demanderComp, 50);
};
let compFile = new Set(), compMinuterie = null, compEssais = {};
const peindreComp = (v, c) => {
  const x = S.complements[c]; if (!x || v.dataset.comp === "ok") return;
  v.dataset.comp = "ok";
  const meta = $(".v-meta", v);
  const m = S.info(c) || {};
  const d = c[0] === "t" ? (x.dep ? `${x.dep} min/ép.` : "") : (x.r ? S.duree(x.r) : "");
  if (d && !(m.r || m.dep)) {
    const txt = [m.a || x.a, d].filter(Boolean).join(" · ");
    const lm = $(".leg-meta", v); if (lm) lm.textContent = txt;
    if (meta) meta.textContent = txt;
    else { const h = $(".v-haut", v); if (h && !$(".v-alerte", h)) { const sp = h.firstElementChild; if (sp && sp.tagName === "SPAN" && !sp.className) sp.outerHTML = `<span class="v-meta">${esc(txt)}</span>`; } }
  }
  const t = S.monTitre(c);
  if (x.pred != null && !t.vu && t.note == null && !$(".v-pred", v) && !("sansPred" in v.dataset) && S.reglage("pred_affiches", true) !== false) {
    const l = $(".v-ligne", v);
    if (l) { $(".v-pub", l)?.remove(); l.insertAdjacentHTML("afterbegin", S.predAffiche(x.pred, { ir: m.ir || x.ir, lb: m.lb || x.lb, vt: x.vt ?? m.vt })); }
    const b = $(".v-bas", v); if (b) b.style.display = "block";
  }
};
const demanderComp = () => {
  compMinuterie = null;
  const cles = [...compFile]; compFile.clear();
  if (!cles.length) return;
  S.api("/api/complements?c=" + cles.join(",")).then(r => {
    // une réponse calculée avec un modèle plus ancien que celui déjà affiché : on garde les durées, on redemandera les notes
    const perime = r.mv && tempsMv(r.mv) < tempsMv(S.modeleVu);
    if (perime) { for (const x of Object.values(r.r || {})) delete x.pred; r.pred_attente = true; }
    else S.versionModele(r.mv);
    Object.assign(S.complements, r.r || {});
    $$(".vignette[data-cle]").forEach(v => { if (r.r?.[v.dataset.cle]) peindreComp(v, v.dataset.cle); });
    // la note prédite se calcule encore côté serveur : on redemande ces affiches un peu plus tard
    if (r.pred_attente && (compEssais._pred = (compEssais._pred || 0) + 1) <= 4) setTimeout(() => {
      for (const c of cles) { if (S.complements[c]?.pred == null) { delete S.complements[c]; $$(`.vignette[data-cle="${c}"]`).forEach(v => delete v.dataset.comp); compFile.add(c); } }
      if (!compMinuterie) compMinuterie = setTimeout(demanderComp, 50);
    }, 5000);
    const encore = (r.attente || []).filter(c => (compEssais[c] = (compEssais[c] || 0) + 1) <= 3);
    if (encore.length) setTimeout(() => { encore.forEach(c => compFile.add(c)); if (!compMinuterie) compMinuterie = setTimeout(demanderComp, 50); }, 5000);
  }).catch(() => {});
};
S.observerAffiches = () => {
  const voir = racine => $$(".vignette[data-cle]:not([data-comp])", racine).forEach(v => {
    const c = v.dataset.cle;
    v.dataset.comp = "vu";
    if (S.complements[c]) { peindreComp(v, c); return; }
    const m = S.info(c) || {}, t = S.monTitre(c);
    const besoin = !(m.r || m.dep) || (!t.vu && t.note == null);
    if (besoin && /^[mt]:\d+$/.test(c)) { compFile.add(c); if (!compMinuterie) compMinuterie = setTimeout(demanderComp, 150); }
  });
  let prevu = 0;
  new MutationObserver(ms => { if (!prevu && ms.some(x => x.addedNodes.length)) prevu = requestAnimationFrame(() => { prevu = 0; voir(document); }); }).observe(document.body, { childList: true, subtree: true });
  voir(document);
};
// le bouton watchlist des affiches : ouvre la fenêtre d'ajout (humeur, conseillé par, raison…)
document.addEventListener("click", e => {
  const b = e.target.closest("[data-wl-rapide]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  S.fenetreWatchlist(b.dataset.wlRapide);
}, true);
S.portrait = (chemin, nom) => `<div class="portrait">${chemin ? `<img loading="lazy" src="${S.img(chemin, "w185")}" alt="" onload="this.classList.add('ok')" onerror="this.remove()">` : ""}<span class="initiales" style="z-index:-1">${esc(S.initiales(nom))}</span></div>`;
S.ligneTitre = (cle, o = {}) => {
  const m = S.info(cle) || { t: "…" };
  const t = S.monTitre(cle);
  const sous = o.sous ?? [m.a, S.FORMATS[m.fmt] && m.fmt !== "long" ? S.FORMATS[m.fmt] : (m.ty === "t" ? "série" : "")].filter(Boolean).join(", ");
  const droite = o.droite ?? (t.note != null ? `<span class="note-txt ${t.coeur ? "cc" : ""}">${S.fmtNote(t.note)}</span>` : S.dansWatchlist(cle) ? `<span class="etat-txt">à voir</span>` : t.vu ? `<span class="etat-txt">vu</span>` : "");
  const ligne = `<a class="ligne" href="#/titre/${cle}" data-cle="${cle}">${o.avant || ""}${S.affiche(m, { taille: "w154" })}<div class="corps"><b>${esc(S.nomTitre(m))}</b><span>${esc(sous)}</span></div><div class="droite">${droite}</div></a>`;
  return o.glisse === false ? ligne : `<div class="glisse"><div class="fond-g">Vu</div><div class="fond-d">À voir</div>${ligne}</div>`;
};
S.vide = (titre, texte = "") => `<div class="vide"><b>${esc(titre)}</b>${texte}</div>`;
S.chargement = () => `<div class="chargement"></div>`;

// note sur 10, cliquable (moitié gauche d'une étoile = demi-point), aperçu au survol sur PC
S.etoiles = (valeur, onChange, o = {}) => {
  const n = 10;
  const w = el(`<div class="etoiles ${o.petites ? "petites" : ""} ${o.compact ? "compact" : ""}" role="slider" aria-valuemin="0" aria-valuemax="10" tabindex="0">${Array.from({ length: n }, (_, i) => `<span class="e" data-i="${i + 1}"><svg><use href="#i-etoile"/></svg><svg class="plein"><use href="#i-etoile"/></svg></span>`).join("")}${o.lecture ? "" : `<span class="valeur"></span><button class="effacer" title="Retirer la note">${ico("x")}</button>`}</div>`);
  let v = valeur ?? null;
  const peindre = x => {
    $$(".e", w).forEach((e, i) => { e.classList.toggle("pleine", x != null && x >= i + 1); e.classList.toggle("moitie", x != null && x >= i + .5 && x < i + 1); });
    const lab = $(".valeur", w); if (lab) lab.textContent = x == null ? "" : S.fmtNote(x);
    const ef = $(".effacer", w); if (ef) ef.style.visibility = v == null ? "hidden" : "visible";
    w.setAttribute("aria-valuenow", x ?? 0);
  };
  const lire = ev => { const e = ev.target.closest(".e"); if (!e) return null; const r = e.getBoundingClientRect(); const i = +e.dataset.i; return (ev.clientX - r.left) < r.width / 2 ? i - .5 : i; };
  if (!o.lecture) {
    w.addEventListener("pointermove", ev => { if (ev.pointerType === "mouse") { const x = lire(ev); if (x != null) peindre(x); } });
    w.addEventListener("pointerleave", () => peindre(v));
    w.addEventListener("click", ev => {
      if (ev.target.closest(".effacer")) { ev.preventDefault(); v = null; peindre(v); onChange && onChange(null); return; }
      const x = lire(ev); if (x == null) return; ev.preventDefault();
      v = x; peindre(v); onChange && onChange(v);
    });
    w.addEventListener("keydown", ev => {
      if (ev.key === "ArrowRight" || ev.key === "ArrowUp") { v = Math.min(10, (v || 0) + .5); peindre(v); onChange && onChange(v); ev.preventDefault(); }
      if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") { v = Math.max(.5, (v || 1) - .5); peindre(v); onChange && onChange(v); ev.preventDefault(); }
    });
  }
  w.fixer = x => { v = x; peindre(v); };
  peindre(v);
  return w;
};

// ------------------------------------------------------------------ toasts, infobulle, modales
function toast(texte, action, duree = 3000) {
  const t = el(`<div class="toast ${action ? "" : "sans-action"}"><span>${esc(texte)}</span>${action ? `<button>${esc(action.texte)}</button>` : ""}</div>`);
  if (action) $("button", t).onclick = () => { t.remove(); action.fn(); };
  $("#toasts").append(t);
  while ($("#toasts").children.length > 3) $("#toasts").firstElementChild.remove();
  setTimeout(() => { t.style.transition = "opacity .3s"; t.style.opacity = 0; setTimeout(() => t.remove(), 320); }, duree);
}
S.toast = toast;

const pile = [];
S.ouvrirModale = ({ titre = "", corps = "", pied = "", large = false, fermer } = {}) => {
  const m = el(`<div class="modale ${large ? "large" : ""}" role="dialog"><div class="poignee-m"></div><div class="tete-m"><h2>${esc(titre)}</h2><span class="espace"></span><button class="fermer-m" data-fermer>Fermer</button></div><div class="corps-m"></div>${pied !== null ? `<div class="pied-m"></div>` : ""}</div>`);
  const c = $(".corps-m", m);
  typeof corps === "string" ? (c.innerHTML = corps) : c.append(corps);
  if (pied && $(".pied-m", m)) typeof pied === "string" ? ($(".pied-m", m).innerHTML = pied) : $(".pied-m", m).append(pied);
  if (!pied && $(".pied-m", m)) $(".pied-m", m).remove();
  $("#modales").append(m);
  $("[data-fermer]", m).onclick = () => S.fermerModale();
  m.fermerCb = fermer;
  pile.push(m);
  history.pushState({ modale: pile.length }, "");
  requestAnimationFrame(() => { if (!pile.includes(m)) return; m.classList.add("ouverte"); $("#voile").classList.add("ouvert"); });   // v54 : fermée aussitôt ouverte → le voile ne reste pas
  // glisser vers le bas pour fermer (téléphone)
  let y0 = null;
  $(".poignee-m", m).addEventListener("pointerdown", e => { y0 = e.clientY; m.style.transition = "none"; m.setPointerCapture(e.pointerId); });
  m.addEventListener("pointermove", e => { if (y0 != null) m.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
  m.addEventListener("pointerup", e => { if (y0 == null) return; const dy = e.clientY - y0; y0 = null; m.style.transition = ""; m.style.transform = ""; if (dy > 90) S.fermerModale(); });
  return m;
};
S.fermerModale = (depuisHistorique) => {
  const m = pile.pop(); if (!m) return;
  m.classList.remove("ouverte");
  if (!pile.length) $("#voile").classList.remove("ouvert");
  setTimeout(() => m.remove(), 300);
  m.fermerCb && m.fermerCb();
  if (!depuisHistorique) { ignorerPop = true; history.back(); }
};
// petite question oui / non, par-dessus ce qui est ouvert : renvoie une promesse (true / false)
S.demander = (titre, texte, oui = "Oui", non = "Non") => new Promise(ok => {
  let fini = false;
  const finir = v => { if (fini) return; fini = true; ok(v); };
  const pied = el(`<div class="pied-question"><button class="bouton" data-non>${esc(non)}</button><button class="bouton principal" data-oui>${esc(oui)}</button></div>`);
  const m = S.ouvrirModale({ titre, corps: `<p class="question-texte">${texte}</p>`, pied, fermer: () => finir(false) });
  m.classList.add("question");
  $("[data-oui]", m).onclick = () => { finir(true); S.fermerModale(); };
  $("[data-non]", m).onclick = () => { finir(false); S.fermerModale(); };
});
// une réponse courte (texte) dans une petite fenêtre : renvoie le texte, ou null si annulé
S.saisir = (titre, valeur = "", exemple = "") => new Promise(ok => {
  let fini = false;
  const finir = v => { if (fini) return; fini = true; ok(v); };
  const pied = el(`<div class="pied-question"><button class="bouton" data-non>Annuler</button><button class="bouton principal" data-oui>Enregistrer</button></div>`);
  const m = S.ouvrirModale({ titre, corps: `<input class="champ" data-saisie value="${esc(valeur)}" placeholder="${esc(exemple)}" maxlength="120">`, pied, fermer: () => finir(null) });
  m.classList.add("question");
  const ch = $("[data-saisie]", m); setTimeout(() => ch.focus(), 50);
  const ok2 = () => { finir(ch.value); S.fermerModale(); };
  ch.onkeydown = e => { if (e.key === "Enter") ok2(); };
  $("[data-oui]", m).onclick = ok2;
  $("[data-non]", m).onclick = () => { finir(null); S.fermerModale(); };
});
let ignorerPop = false, navRetour = false, numNav = 0;
window.addEventListener("popstate", () => {
  if (ignorerPop) { ignorerPop = false; return; }
  if (pile.length) { S.fermerModale(true); return; }
  navRetour = true;
});
$("#voile").onclick = () => S.fermerModale();

const bulle = $("#infobulle");
S.infobulle = (html, ev) => {
  if (!html) { bulle.classList.remove("visible"); return; }
  bulle.innerHTML = html; bulle.classList.add("visible");
  const x = ev.clientX, y = ev.clientY, w = bulle.offsetWidth, h = bulle.offsetHeight;
  bulle.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14)) + "px";
  bulle.style.top = (y + h + 24 > window.innerHeight ? y - h - 12 : y + 14) + "px";
};
document.addEventListener("scroll", () => S.infobulle(null), { passive: true });

// les deux couleurs principales d'une affiche (halos de la page du film)
S.couleursAffiche = src => new Promise(ok => {
  const im = new Image(); im.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = 24; c.height = 36; const x = c.getContext("2d");
      x.drawImage(im, 0, 0, 24, 36); const d = x.getImageData(0, 0, 24, 36).data;
      const seaux = {};
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const sat = mx ? (mx - mn) / mx : 0; const k = `${r >> 5},${g >> 5},${b >> 5}`;
        const s = seaux[k] = seaux[k] || { n: 0, r: 0, g: 0, b: 0, sat: 0 };
        s.n++; s.r += r; s.g += g; s.b += b; s.sat += sat * (mx > 40 ? 1 : .2);
      }
      const eclaircir = s => { let [r, g, b] = [s.r / s.n, s.g / s.n, s.b / s.n]; const mx = Math.max(r, g, b, 1), f = Math.min(2.2, 190 / mx); return [r * f, g * f, b * f].map(v => Math.round(Math.min(255, v))); };
      const tries = Object.values(seaux).sort((a, b) => b.n * (.3 + b.sat / b.n) - a.n * (.3 + a.sat / a.n));
      const c1 = eclaircir(tries[0]);
      const loin = tries.slice(1).map(eclaircir).find(c2 => Math.hypot(c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2]) > 90);
      ok([c1, loin || c1.map(v => Math.round(v * .6))]);
    } catch { ok(null); }
  };
  im.onerror = () => ok(null); im.src = src;
});

// ------------------------------------------------------------------ tirer vers le bas pour actualiser (téléphone, accueil)
(() => {
  let y0 = null, dy = 0, ind = null;
  const accueil = () => /^#?\/?$/.test(location.hash) || location.hash === "#/";
  const indic = () => ind || (ind = document.body.appendChild(Object.assign(document.createElement("div"), { className: "tirer" })));
  addEventListener("touchstart", e => { y0 = (accueil() && scrollY <= 0 && !document.querySelector(".modale")) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  addEventListener("touchmove", e => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    const i = indic(); i.style.transform = `translate(-50%, ${Math.min(dy, 110) * .6 - 40}px)`; i.style.opacity = Math.min(1, dy / 80);
    i.textContent = dy > 80 ? "Relâche pour actualiser" : "Tire pour actualiser";
  }, { passive: true });
  addEventListener("touchend", async () => {
    if (y0 == null) return;
    y0 = null;
    const i = indic();
    if (dy <= 80) { i.style.opacity = 0; return; }
    i.textContent = "Actualisation…";
    try { await S.post("/api/synchroniser"); } catch { /* hors ligne */ }
    await S.chargerEtat().catch(() => {});
    await S.chargerBase(true).catch(() => {});
    S.memo.anniv = null; S.memo.sorties = null;
    S.rafraichir(true);
    setTimeout(() => { i.style.opacity = 0; }, 600);
  });
})();

// ------------------------------------------------------------------ navigation
function lireRoute() {
  const h = location.hash.replace(/^#\/?/, "");
  const [chemin, qs] = h.split("?");
  const morceaux = chemin.split("/").filter(Boolean).map(decodeURIComponent);
  return { nom: morceaux[0] || "accueil", args: morceaux.slice(1), params: Object.fromEntries(new URLSearchParams(qs || "")), cle: location.hash };
}
let rendus = 0;
async function rendre(garderPosition) {
  if (!S.moi && S.etat) { S.pages.choixProfil($("#vue")); return; }
  const r = lireRoute();
  const page = S.pages[r.nom] || S.pages.accueil;
  const vue = $("#vue");
  const n = ++rendus;
  const y = window.scrollY;
  if (garderPosition && vue.offsetHeight) { vue.style.minHeight = vue.offsetHeight + "px"; clearTimeout(rendre.hauteur); rendre.hauteur = setTimeout(() => { vue.style.minHeight = ""; }, 2500); }
  else vue.style.minHeight = "";
  // fondu court seulement quand on change de page (pas quand la même page se redessine)
  const nouvelle = rendre.derniere !== r.cle; rendre.derniere = r.cle;
  vue.className = (page.plein ? "plein" : "") + (nouvelle && !garderPosition ? " entree" : "");
  document.body.classList.remove("avec-barre-film");
  S.theme && S.theme(r.nom);
  try {
    const res = page(vue, r.args, r.params, r);
    if (res && res.then) await res;
  } catch (e) {
    console.error(e);
    if (n === rendus) {
      const reseau = e.horsLigne || /NetworkError|Failed to fetch|Load failed/i.test(e.message || "");
      vue.innerHTML = S.vide(reseau ? "Silencio ne répond pas pour l'instant" : "Cette page n'a pas pu s'afficher",
        `<div class="petit">${reseau ? "Nouvel essai dans un instant." : esc(e.message)}</div><button class="bouton" data-reessayer style="margin-top:14px">Réessayer</button>`);
      const b = $("[data-reessayer]", vue); if (b) b.onclick = () => rendre(true);
      if (reseau && !rendre.essai) { rendre.essai = 1; setTimeout(() => { if (n === rendus) rendre(true).finally(() => { rendre.essai = 0; }); }, 2000); }
    }
  }
  if (n !== rendus) return;
  activerGlisse(vue);
  if (garderPosition && y) S.restaurerScroll(y);
  majNav(r.nom);
}
// (le Wrapped en cours ne se redessine pas tout seul : il repartirait de la première carte)
S.rafraichir = (garder = true) => { if (S.pages.encours || location.hash.startsWith("#/wrapped")) return; rendre(garder); };
// v52 : un changement venu d'ailleurs (synchro, fiches chargées en fond) ne redessine pas la page pendant que tu la fais
// défiler ou que tu la touches : on attend que tout soit calme. Les pages « vivantes » (duels, jeux) ne se redessinent
// jamais toutes seules : elles perdraient le duel ou la partie en cours.
let derniereMain = 0, doigt = false, fondPrevu = null;
["wheel", "touchmove", "keydown", "pointerdown"].forEach(ev => window.addEventListener(ev, () => { derniereMain = Date.now(); }, { passive: true }));
window.addEventListener("touchstart", () => { doigt = true; derniereMain = Date.now(); }, { passive: true });
["touchend", "touchcancel"].forEach(ev => window.addEventListener(ev, () => { doigt = false; derniereMain = Date.now(); }, { passive: true }));
const PAGES_VIVANTES = /^#\/(duels|jeu|wrapped|tiers)/;
S.rafraichirFond = (doux = false) => {
  if (PAGES_VIVANTES.test(location.hash)) return;
  clearTimeout(fondPrevu);
  const calme = () => {
    if (doigt || Date.now() - derniereMain < 1800 || pile.length || document.activeElement?.matches("input, textarea, select") || document.querySelector(".modale")) { fondPrevu = setTimeout(calme, 900); return; }
    fondPrevu = null;
    if (doux) S.rafraichirDoux(); else S.rafraichir(true);
  };
  calme();
};
window.addEventListener("hashchange", () => {
  restauration++;                                   // une restauration de position en cours ne doit pas suivre sur la page suivante
  const ancien = S.routeActuelle;
  if (ancien) S.positions[ancien] = window.scrollY;
  S.routeActuelle = location.hash;
  // un retour (précédent/suivant) revient sur une entrée déjà marquée ; une nouvelle page n'a pas encore de marque
  const retour = history.state?.nav != null;
  navRetour = false;
  if (!retour) { try { history.replaceState({ nav: ++numNav }, ""); } catch (e) { /* rien */ } }
  const faire = async () => { await rendre(false); if (retour && S.positions[location.hash]) S.restaurerScroll(S.positions[location.hash]); else { restauration++; window.scrollTo(0, 0); } };
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const t = document.startViewTransition(faire);
    [t.ready, t.finished, t.updateCallbackDone].forEach(p => p && p.catch(() => {}));
  }
  else faire();
});
// naviguer juste après avoir fermé une fenêtre : attendre que son « retour » d'historique soit passé
S.aller = (h, essais = 0) => { if (ignorerPop && essais < 10) { setTimeout(() => S.aller(h, essais + 1), 50); return; } location.hash = h; };

function majNav(nom) {
  nom = { labo: "stats", objectifs: "decouvrir" }[nom] || nom;          // pages rangées sous une autre entrée du menu
  $$("[data-nav]").forEach(a => a.classList.toggle("actif", a.dataset.nav === nom || (nom === "recherche" && a.dataset.nav === "accueil" && a.closest("#barre-bas")) || (nom === "wrapped" && a.dataset.nav === "profil")));
}
function majChrome() {
  const e = S.etat; if (!e) return;
  const b = $("[data-badge]"); if (b) { b.textContent = e.notifs; b.classList.toggle("cache", !e.notifs); }
  const pied = $("[data-pied]");
  if (pied) {
    const s = e.sync || {}, f = e.file_tmdb || {};
    const heure = s.derniere ? new Date(s.derniere * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
    const lignes = [];
    if (e.en_ligne === false) lignes.push(`<span class="alerte">Hors ligne</span>`);
    if (!s.active) lignes.push("Synchro GitHub non réglée");
    else if (s.erreur) lignes.push(`<a class="alerte" href="#/reglages/amis" title="${esc(s.erreur)}">Synchro GitHub : ${esc(s.erreur.length > 60 ? s.erreur.slice(0, 58) + "…" : s.erreur)}</a>`);
    else lignes.push(heure ? `Synchronisé à ${heure}` : "Synchro en attente");
    if (e.appareil?.tmdb?.connecte && f.attente) lignes.push(`${S.pluriel(f.attente, "envoi")} TMDB en attente`);
    if (e.compte && !e.compte.connecte) lignes.push(`<a href="#/reglages/compte">Se connecter à ton compte</a>`);
    const nom = S.moi?.profil?.nom || "";
    pied.innerHTML = `${S.moi ? `<a href="#/profil" class="lat-profil">${S.avatar(e.appareil?.profil || "moi", nom, 32)}<span><b>${esc(nom)}</b></span></a>` : ""}<small class="lat-etat">${lignes.join("<br>")}</small>${S.moi ? `<button class="lat-sync" data-sync-global>Synchroniser maintenant</button>` : ""}`;
    const bs = $("[data-sync-global]", pied); if (bs) bs.onclick = () => S.synchroniser && S.synchroniser();
  }
  const wa = $("[data-menu-wa]"); if (wa) wa.classList.toggle("cache", !S.reglage("weather_liste"));   // ton suivi Weather Advice
  const ep = $("[data-epinglees]");
  if (ep && S.moi) {
    const l = Object.entries(S.vivants(S.moi.listes)).filter(([, v]) => v.epinglee);
    ep.innerHTML = l.map(([id, v]) => { const items = v.items || []; const m = items.map(c => S.info(c)).find(x => x?.af) || {}; return `<a href="#/liste/${id}" class="lat-liste"><span class="lat-vignette">${m.af ? `<img src="${S.img(m.af, "w92")}" alt="">` : ""}</span><span class="coupe"><b class="coupe">${esc(v.nom)}</b><small>${S.pluriel(items.length, "titre")}</small></span></a>`; }).join("");
    $("[data-epinglees-titre]").classList.toggle("cache", !l.length);
  }
}
S.majChrome = majChrome;

// ------------------------------------------------------------------ glisser pour agir (droite : vu, gauche : watchlist)
function activerGlisse(racine) {
  $$(".glisse", racine).forEach(g => {
    if (g.dataset.ok) return; g.dataset.ok = 1;
    const ligne = $(".ligne", g); const cle = ligne?.dataset.cle; if (!cle) return;
    let x0 = null, y0 = 0, dx = 0, actif = false;
    ligne.addEventListener("pointerdown", e => { if (e.pointerType === "mouse") return; x0 = e.clientX; y0 = e.clientY; dx = 0; actif = false; });
    ligne.addEventListener("pointermove", e => {
      if (x0 == null) return;
      const ddx = e.clientX - x0, ddy = e.clientY - y0;
      if (!actif) { if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { x0 = null; return; } if (Math.abs(ddx) > 12) { actif = true; g.classList.add("tire"); ligne.setPointerCapture(e.pointerId); } }
      if (actif) { dx = ddx; ligne.style.transform = `translateX(${dx}px)`; $(".fond-g", g).style.opacity = dx > 0 ? Math.min(1, dx / 90) : 0; $(".fond-d", g).style.opacity = dx < 0 ? Math.min(1, -dx / 90) : 0; }
    });
    const fin = () => {
      if (x0 == null) return; x0 = null; g.classList.remove("tire"); ligne.style.transform = "";
      if (!actif) return;
      ligne.addEventListener("click", ev => ev.preventDefault(), { once: true, capture: true });
      if (dx > 90) S.ouvrirAjout(cle);
      else if (dx < -90) S.agir("watchlist", { cle, val: !S.dansWatchlist(cle) }, { toast: S.dansWatchlist(cle) ? "Retiré de la watchlist" : "Ajouté à la watchlist" });
    };
    ligne.addEventListener("pointerup", fin); ligne.addEventListener("pointercancel", () => { x0 = null; g.classList.remove("tire"); ligne.style.transform = ""; });
  });
}
S.activerGlisse = activerGlisse;

// ------------------------------------------------------------------ recherche (partagée : page, ajout rapide, listes)
// ressemblance de deux textes (0 à 1), d'après la distance d'édition (fautes de frappe, lettres oubliées)
S.ressemblance = (a, b) => {
  if (!a || !b) return 0;
  b = b.slice(0, a.length + 3);
  const m = a.length, n = b.length; let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cour = [i];
    for (let j = 1; j <= n; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cour;
  }
  const d = Math.min(...prec.slice(Math.min(n, Math.max(0, m - 3))));
  return 1 - d / Math.max(m, 1);
};
S.rechercheLocale = (q, max = 8) => {
  const n = s => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const qq = n(q); if (!qq) return [];
  const vus = new Set(); const res = [];
  for (const [cle, m] of Object.entries({ ...S.infos, ...(S.base?.titres || {}) })) {
    if (vus.has(cle)) continue;
    if (n(m.t).includes(qq) || n(m.o).includes(qq)) { vus.add(cle); res.push(cle); }
  }
  // tolérance aux fautes : si presque rien, on garde les titres qui ressemblent (lettres communes dans l'ordre)
  if (res.length < 2 && qq.length >= 4) {
    const proches = [];
    for (const [cle, m] of Object.entries({ ...S.infos, ...(S.base?.titres || {}) })) {
      if (vus.has(cle)) continue;
      const sim = Math.max(S.ressemblance(qq, n(m.t)), S.ressemblance(qq, n(m.o)));
      if (sim >= 0.72) { vus.add(cle); proches.push([cle, sim]); }
    }
    res.push(...proches.sort((a, b) => b[1] - a[1]).slice(0, max).map(x => x[0]));
  }
  const score = c => (S.monTitre(c).vu ? 2 : 0) + (S.dansWatchlist(c) ? 1 : 0) + (n(S.info(c)?.t).startsWith(qq) ? 2 : 0);
  return res.sort((a, b) => score(b) - score(a)).slice(0, max);
};
let rechercheCtl = null;
S.rechercheTMDB = async q => {
  if (rechercheCtl) rechercheCtl.abort();
  rechercheCtl = new AbortController();
  const r = await api("/api/recherche?q=" + encodeURIComponent(q), { signal: rechercheCtl.signal });
  return r.r || [];
};

// ------------------------------------------------------------------ ajout rapide d'un visionnage
const PLATEFORMES = ["Netflix", "Prime Video", "Disney+", "Canal+", "MUBI", "Arte", "Max", "Apple TV+", "Paramount+", "France.tv", "OCS", "YouTube"];
const SUPPORTS = ["Blu-ray", "4K UHD", "DVD", "VHS", "Fichier", "Télévision"];
// le formulaire d'ajout est dans ui.js

// ajouter à une liste
S.choisirListe = cle => {
  const listes = Object.entries(S.vivants(S.moi.listes));
  const corps = el(`<div><div class="lignes">${listes.map(([id, l]) => `<label class="case" style="padding:10px 0;border-bottom:1px solid var(--ligne)"><input type="checkbox" data-l="${id}" ${(l.items || []).includes(cle) ? "checked" : ""}> <span class="espace">${esc(l.nom)}</span><span class="mini discret">${(l.items || []).length}</span></label>`).join("") || `<div class="vide petit">Aucune liste pour l'instant.</div>`}</div><div class="flex" style="margin-top:14px"><input class="champ" data-nouvelle placeholder="Nouvelle liste…"><button class="bouton" data-creer>${ico("plus")}</button></div></div>`);
  S.ouvrirModale({ titre: "Ajouter à une liste", corps });
  $$("[data-l]", corps).forEach(c => c.onchange = () => S.agir("liste_item", { id: c.dataset.l, cle, val: c.checked }, { toast: c.checked ? "Ajouté à la liste" : "Retiré de la liste" }));
  $("[data-creer]", corps).onclick = async () => { const nom = $("[data-nouvelle]", corps).value.trim(); if (!nom) return; await S.agir("liste", { liste: { nom, items: [cle] } }, { toast: `Liste « ${nom} » créée` }); S.fermerModale(); };
};

// ------------------------------------------------------------------ raccourcis clavier
document.addEventListener("keydown", e => {
  if (e.target.matches("input, textarea, select, [contenteditable]")) { if (e.key === "Escape") e.target.blur(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Escape" && pile.length) { S.fermerModale(); return; }
  if (pile.length) { const m = pile[pile.length - 1]; if (m.clavier && !m.contains(e.target)) m.clavier(e); return; }
  if (e.key === "/") return;                          // la barre de recherche rapide s'en charge
  else if (e.key === "n" || e.key === "a") { e.preventDefault(); S.ouvrirAjout(); }
  else if (e.key === "s") S.aller("#/stats");
  else if (e.key === "j") S.aller("#/journal");
  else if (e.key === "h") S.aller("#/");
  else if (e.key === "z") S.agir("annuler", {}, { toast: "Annulé" });
});
$$("[data-ajout]").forEach(b => b.onclick = () => S.ouvrirAjout());
{ const f = $("[data-lat-recherche]"); if (f) f.onsubmit = ev => { ev.preventDefault(); const q = $("input", f).value.trim(); if (q) S.aller("#/recherche?q=" + encodeURIComponent(q)); }; }

// ------------------------------------------------------------------ démarrage et mises à jour
// v49 : calculs en avance, quand l'appareil n'a rien d'autre à faire (stats de toi et de tes amis)
S.precalculer = () => {
  if (!S.stats?.donnees || !S.base) return;
  const ids = ["", ...Object.keys(S.amis || {})];
  const un = () => { const id = ids.shift(); if (id === undefined) return; try { S.stats.donnees(id || undefined); } catch { /* plus tard */ } (window.requestIdleCallback || setTimeout)(un, { timeout: 2000 }); };
  un();
};
S.demarrer = async () => {
  // ouverture instantanée : la dernière version connue d'abord (si c'est bien le même profil)
  let depuisCache = false, cacheMoi = "", cacheAmis = "", cacheBase = null;
  try {
    const [ce, cb] = await Promise.all([S.cache.lire("etat"), S.cache.lire("base")]);
    if (ce?.profil && cb?.titres) {
      S.etat = ce; S.moi = ce.profil; S.amis = ce.amis || {}; S.version = -1; S.base = cb; depuisCache = true;
      cacheMoi = JSON.stringify(ce.profil); cacheAmis = Object.keys(S.amis).sort().join(); cacheBase = cb;
      majChrome(); rendre(false);
    }
  } catch { /* pas de cache */ }
  if (!depuisCache) $("#vue").innerHTML = S.chargement();
  try { await chargerEtat(); } catch (e) { if (!depuisCache) $("#vue").innerHTML = S.vide("Silencio ne répond pas", "Relance l'application."); return; }
  S.observerAffiches();
  S.routeActuelle = location.hash;
  S._amisConnus = Object.keys(S.amis).sort().join();
  if (depuisCache) {
    // les vraies données : base vérifiée (« inchangée » le plus souvent), puis la page se redessine sans bruit
    // la page n'est redessinée que si quelque chose a vraiment changé depuis la copie gardée (sinon : rien ne bouge)
    const etatChange = JSON.stringify(S.moi) !== cacheMoi || Object.keys(S.amis).sort().join() !== cacheAmis;
    S.statsCache = null;
    S.chargerBase(true).then(b => {
      if (!etatChange && b === cacheBase) return;
      S.rafraichirFond();
    }).catch(() => {});
    return demarrerSuite();
  }
  if (S.moi) S.chargerBase().then(() => S.rafraichirFond()).catch(() => {});
  rendre(false);
  return demarrerSuite();
};
function demarrerSuite() {
  setInterval(async () => {
    try {
      const v = await api("/api/version");
      if (v.v !== S.version) {
        await chargerEtat();
        const amis = Object.keys(S.amis).sort().join();
        if (amis !== S._amisConnus) { S._amisConnus = amis; S.chargerBase(true).then(() => S.rafraichirFond()).catch(() => {}); }
        else if (S.moi) S.rafraichirFond();
      } else if (S.etat) { S.etat.notifs = v.notifs; S.etat.sync = Object.assign(S.etat.sync || {}, v.sync); majChrome(); }
    } catch { /* hors ligne */ }
  }, 7000);
  // fiches encore manquantes : on recharge la base, sans redessiner la page pendant que tu tapes
  setInterval(() => { if (S.base?.manquants) { const avant = S.base; S.chargerBase(true).then(b => { if (b !== avant) S.rafraichirFond(true); }).catch(() => {}); } }, 15000);
}
})();
