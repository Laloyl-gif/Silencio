/* Silencio — quiz cinéma (rubrique Jeux) : « Qui veut gagner des millions », « Sélectionne les bons »,
   « Le duel » (le plus ancien, le mieux noté…). Les questions sont fabriquées à l'infini à partir des films choisis
   (tes films vus, ceux de tes amis, les plus votés) : années, réalisateurs, acteurs, musique, image, durée, box-office,
   notes IMDb, tes notes et tes notes détaillées. Chaque réponse s'explique, pour apprendre en jouant. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc } = S;
const hasard = l => l[Math.floor(Math.random() * l.length)];
const melanger = l => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const nomP = id => S.base?.pers?.[id]?.n || null;
const titre = c => S.nomTitre(S.info(c) || {});
const PALIERS = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];

// ------------------------------------------------------------------ les fiches utilisables
function fiches(cles) {
  const titres = S.vivants(S.moi?.titres);
  return cles.map(c => ({ c, m: S.info(c) || {}, t: titres[c] || {} })).filter(x => x.m.t && x.m.a && x.c.startsWith("m:"));
}

// ------------------------------------------------------------------ les générateurs de questions (d = difficulté 0 → 1)
// chacun rend { q, options: [texte…], bonne: index, expl, cle? } ou null s'il n'a pas de quoi faire
const GEN = {
  annee(F, d) {
    const x = hasard(F); const a = x.m.a; const ecart = d < .35 ? 8 : d < .7 ? 3 : 1;
    const opts = new Set([a]); let k = 0;
    while (opts.size < 4 && k++ < 50) { const v = a + (Math.floor(Math.random() * 7) - 3) * ecart; if (v !== a && v > 1890 && v <= new Date().getFullYear()) opts.add(v); }
    if (opts.size < 4) return null;
    const o = melanger([...opts]);
    return { q: `En quelle année est sorti « ${titre(x.c)} » ?`, options: o.map(String), bonne: o.indexOf(a), expl: `« ${titre(x.c)} » est sorti en ${a}${x.m.re?.[0] && nomP(x.m.re[0]) ? `, réalisé par ${nomP(x.m.re[0])}` : ""}.`, cle: x.c };
  },
  real(F, d) {
    const avec = F.filter(x => x.m.re?.length && nomP(x.m.re[0])); if (avec.length < 6) return null;
    const x = hasard(avec), bon = x.m.re[0];
    // difficile : des réalisateurs de la même décennie ou du même genre
    const proches = avec.filter(y => y.m.re[0] !== bon && (d < .5 || Math.abs(y.m.a - x.m.a) <= 12 || (y.m.g || []).some(g => (x.m.g || []).includes(g))));
    const autres = [...new Set(melanger(proches.length >= 3 ? proches : avec.filter(y => y.m.re[0] !== bon)).map(y => y.m.re[0]))].slice(0, 3);
    if (autres.length < 3) return null;
    const o = melanger([bon, ...autres]);
    return { q: `Qui a réalisé « ${titre(x.c)} » (${x.m.a}) ?`, options: o.map(nomP), bonne: o.indexOf(bon), expl: `C'est ${nomP(bon)}.${(() => { const autresF = avec.filter(y => y.m.re[0] === bon && y.c !== x.c).slice(0, 2); return autresF.length ? ` On lui doit aussi ${autresF.map(y => `« ${titre(y.c)} »`).join(" et ")}.` : ""; })()}`, cle: x.c };
  },
  filmDe(F, d) {
    const avec = F.filter(x => x.m.re?.length && nomP(x.m.re[0])); if (avec.length < 6) return null;
    const x = hasard(avec), r = x.m.re[0];
    const autres = melanger(avec.filter(y => !(y.m.re || []).includes(r) && (d < .5 || Math.abs(y.m.a - x.m.a) <= 10))).slice(0, 3);
    if (autres.length < 3) return null;
    const o = melanger([x, ...autres]);
    return { q: `Lequel de ces films a été réalisé par ${nomP(r)} ?`, options: o.map(y => `${titre(y.c)} (${y.m.a})`), bonne: o.indexOf(x), expl: `« ${titre(x.c)} » est de ${nomP(r)}. Les autres : ${autres.map(y => `${titre(y.c)} (${nomP(y.m.re?.[0]) || "?"})`).join(", ")}.`, cle: x.c };
  },
  acteur(F, d) {
    const avec = F.filter(x => (x.m.ca || []).filter(nomP).length >= 2); if (avec.length < 6) return null;
    const x = hasard(avec), bon = (x.m.ca || []).filter(nomP)[d < .5 ? 0 : Math.min(2, x.m.ca.filter(nomP).length - 1)];
    const pool = [...new Set(avec.filter(y => y.c !== x.c).flatMap(y => (y.m.ca || []).slice(0, 3)).filter(id => nomP(id) && !(x.m.ca || []).includes(id)))];
    const autres = melanger(pool).slice(0, 3); if (autres.length < 3) return null;
    const o = melanger([bon, ...autres]);
    return { q: `Qui joue dans « ${titre(x.c)} » (${x.m.a}) ?`, options: o.map(nomP), bonne: o.indexOf(bon), expl: `${nomP(bon)} est au générique de « ${titre(x.c)} »${(x.m.ca || []).filter(id => id !== bon && nomP(id)).slice(0, 2).map(nomP).join(", ") ? `, avec ${(x.m.ca || []).filter(id => id !== bon && nomP(id)).slice(0, 2).map(nomP).join(" et ")}` : ""}.`, cle: x.c };
  },
  equipe(F, d) {
    const role = hasard([["musique", "a composé la musique de", "la musique"], ["image", "a signé l'image (directeur photo) de", "l'image"], ["scen", "a écrit le scénario de", "le scénario"]]);
    const avec = F.filter(x => (x.m.eq?.[role[0]] || []).some(nomP)); if (avec.length < 5) return null;
    const x = hasard(avec), bon = x.m.eq[role[0]].find(nomP);
    const autres = [...new Set(melanger(F.flatMap(y => y.c === x.c ? [] : (y.m.eq?.[role[0]] || []))).filter(id => nomP(id) && id !== bon))].slice(0, 3);
    if (autres.length < 3) return null;
    const o = melanger([bon, ...autres]);
    return { q: `Qui ${role[1]} « ${titre(x.c)} » ?`, options: o.map(nomP), bonne: o.indexOf(bon), expl: `${nomP(bon)} signe ${role[2]} de « ${titre(x.c)} » (${x.m.a}).`, cle: x.c };
  },
  // les comparaisons à 4 : plus d'écart = plus facile ; difficile = valeurs serrées
  comparer(F, d, k) {
    const C = {
      imdb: { q: "Lequel est le mieux noté sur IMDb ?", v: x => x.m.ir, f: v => S.fmtNote(v), lib: "IMDb" },
      ancien: { q: "Lequel est sorti en premier ?", v: x => -(+new Date(x.m.ds || `${x.m.a}-07-01`)), f: (v, x) => x.m.ds ? S.fmtDate(x.m.ds) : String(x.m.a), lib: "sortie" },
      long: { q: "Lequel est le plus long ?", v: x => x.m.r, f: v => S.duree(v), lib: "durée" },
      recettes: { q: "Lequel a rapporté le plus au box-office ?", v: x => x.m.rc, f: v => S.fmtArgent ? S.fmtArgent(v) : `${Math.round(v / 1e6)} M$`, lib: "recettes" },
      manote: { q: "Lequel as-tu le mieux noté ?", v: x => x.t.note, f: v => S.fmtNote(v), lib: "ta note" },
    };
    const cle = k || hasard(Object.keys(C)), c = C[cle];
    const avec = F.filter(x => c.v(x) != null && c.v(x) !== 0 && !isNaN(c.v(x))); if (avec.length < 6) return null;
    const tri = [...avec].sort((a, b) => c.v(a) - c.v(b));
    // difficile : 4 films voisins dans le classement ; facile : 4 films éloignés
    let choix;
    if (d >= .5) { const i = Math.floor(Math.random() * (tri.length - 4)); const pas = d > .8 ? 1 : 2; choix = [0, 1, 2, 3].map(j => tri[Math.min(tri.length - 1, i + j * pas)]); }
    else choix = [0, 1, 2, 3].map(j => tri[Math.min(tri.length - 1, Math.floor((j + Math.random() * .8) * tri.length / 4))]);
    if (new Set(choix.map(x => x.c)).size < 4 || new Set(choix.map(c.v)).size < 4) return null;
    const best = choix.reduce((a, b) => c.v(b) > c.v(a) ? b : a), o = melanger(choix);
    return { q: c.q, options: o.map(x => `${titre(x.c)} (${x.m.a})`), bonne: o.indexOf(best), expl: o.map(x => `${titre(x.c)} : ${c.f(c.v(x), x)}`).join(" · "), cle: best.c };
  },
  critere(F, d) {
    const ks = [...new Set(F.flatMap(x => Object.keys(x.t.detail || {}).filter(k => x.t.detail[k] > 0)))];
    if (!ks.length) return null;
    const k = hasard(ks), avec = F.filter(x => (x.t.detail || {})[k] > 0); if (avec.length < 4) return null;
    const choix = melanger(avec).slice(0, 4); if (new Set(choix.map(x => x.t.detail[k])).size < 2) return null;
    const best = choix.reduce((a, b) => b.t.detail[k] > a.t.detail[k] ? b : a);
    if (choix.filter(x => x.t.detail[k] === best.t.detail[k]).length > 1) return null;
    return { q: `D'après tes notes détaillées, lequel est le meilleur en « ${S.libCritere ? S.libCritere(k) : k} » ?`, options: choix.map(x => titre(x.c)), bonne: choix.indexOf(best), expl: choix.map(x => `${titre(x.c)} : ${x.t.detail[k]}`).join(" · "), cle: best.c };
  },
};

function question(F, d, deja) {
  const noms = Object.keys(GEN);
  for (let essai = 0; essai < 40; essai++) {
    const g = hasard(noms), x = g === "comparer" ? GEN.comparer(F, d) : GEN[g](F, d);
    if (x && !deja.has(x.q + x.options.join())) { deja.add(x.q + x.options.join()); return x; }
  }
  return null;
}

// ------------------------------------------------------------------ « Qui veut gagner des millions »
function millionnaire(z, F) {
  let n = 0, jokers = { moitie: true, public: true, ami: true }; const deja = new Set();
  const gains = k => k ? PALIERS[k - 1] : 0, assures = k => k >= 10 ? PALIERS[9] : k >= 5 ? PALIERS[4] : 0;
  const fin = (texte, gagne) => { z.innerHTML = `<div class="qz-fin"><h3>${texte}</h3><p class="qz-gain">${S.fmtNombre(gagne)} points</p><button class="bouton principal" data-rejouer>Rejouer</button></div>`; $("[data-rejouer]", z).onclick = () => millionnaire(z, F); };
  const poser = () => {
    const d = Math.min(1, n / 13);
    const x = question(F, d, deja);
    if (!x) return fin("Plus assez de films pour continuer : ajoute des sources.", gains(n));
    let cachees = new Set();
    const rendre = (aide = "") => {
      z.innerHTML = `<div class="qz-mil"><div class="qz-echelle">${PALIERS.map((p, i) => `<span class="${i === n ? "actuel" : i < n ? "fait" : ""}${i === 4 || i === 9 ? " palier" : ""}">${S.fmtNombre(p)}</span>`).reverse().join("")}</div>
        <div class="qz-jeu"><p class="mini discret">Question ${n + 1} sur 15 · pour ${S.fmtNombre(PALIERS[n])} points</p><h3 class="qz-q">${esc(x.q)}</h3>
        <div class="qz-opts">${x.options.map((o, i) => `<button data-o="${i}" ${cachees.has(i) ? "disabled class=\"cache\"" : ""}><b>${"ABCD"[i]}</b> ${esc(o)}</button>`).join("")}</div>
        ${aide ? `<div class="qz-aide">${aide}</div>` : ""}
        <div class="qz-jokers"><button data-j="moitie" ${jokers.moitie ? "" : "disabled"}>50 / 50</button><button data-j="public" ${jokers.public ? "" : "disabled"}>Le public</button><button data-j="ami" ${jokers.ami ? "" : "disabled"}>Appel à un ami</button><button data-stop>Partir avec ${S.fmtNombre(gains(n))}</button></div></div></div>`;
      $$("[data-o]", z).forEach(b => b.onclick = () => repondre(+b.dataset.o));
      $$("[data-j]", z).forEach(b => b.onclick = () => joker(b.dataset.j));
      $("[data-stop]", z).onclick = () => fin("Tu repars avec tes gains.", gains(n));
    };
    const joker = j => {
      jokers[j] = false;
      if (j === "moitie") { const faux = melanger([0, 1, 2, 3].filter(i => i !== x.bonne)).slice(0, 2); cachees = new Set(faux); rendre(); }
      else if (j === "public") {
        // le public se trompe davantage quand c'est dur
        const fiab = .75 - .45 * d, p = [0, 1, 2, 3].map(i => cachees.has(i) ? 0 : i === x.bonne ? fiab + Math.random() * .15 : Math.random() * (1 - fiab));
        const tot = p.reduce((a, b) => a + b, 0);
        rendre(`<div class="qz-public">${p.map((v, i) => `<div><i style="height:${Math.round(100 * v / tot)}%"></i><span>${"ABCD"[i]} · ${Math.round(100 * v / tot)} %</span></div>`).join("")}</div>`);
      } else {
        const ami = hasard(Object.values(S.amis || {}).map(a => a?.profil?.nom).filter(Boolean)) || "Ton ami";
        const sur = Math.random() < .85 - .5 * d, rep = sur ? x.bonne : hasard([0, 1, 2, 3].filter(i => !cachees.has(i)));
        rendre(`<p>${esc(ami)} : « ${sur ? "Je suis presque sûr" : "Je dirais, sans certitude,"} que c'est la ${"ABCD"[rep]}, ${esc(x.options[rep])}. »</p>`);
      }
    };
    const repondre = i => {
      $$("[data-o]", z).forEach(b => { b.disabled = true; const k = +b.dataset.o; b.classList.toggle("bon", k === x.bonne); b.classList.toggle("faux", k === i && i !== x.bonne); });
      const ok = i === x.bonne;
      const p = el(`<div class="qz-expl ${ok ? "ok" : "ko"}"><b>${ok ? "Bonne réponse." : "Perdu."}</b> ${esc(x.expl)} ${x.cle ? `<a href="#/titre/${x.cle}">Voir la fiche</a>` : ""}<div><button class="bouton principal" data-suite>${ok ? (n === 14 ? "Voir mes gains" : "Question suivante") : "Voir mes gains"}</button></div></div>`);
      $(".qz-jeu", z).append(p);
      $("[data-suite]", z).onclick = () => { if (!ok) return fin("Raté !", assures(n)); n++; if (n === 15) return fin("Un million ! Tu es une encyclopédie du cinéma.", PALIERS[14]); poser(); };
    };
    rendre();
  };
  poser();
}
const el = html => { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstElementChild; };

// ------------------------------------------------------------------ « Sélectionne les bons »
function selection(z, F) {
  let score = 0, manches = 0;
  const conditions = () => {
    const l = [];
    const reals = {}; F.forEach(x => (x.m.re || []).slice(0, 1).forEach(r => { if (nomP(r)) (reals[r] = reals[r] || []).push(x); }));
    Object.entries(reals).filter(([, v]) => v.length >= 2).forEach(([r, v]) => l.push({ lib: `réalisés par ${nomP(+r)}`, ok: x => (x.m.re || []).includes(+r) }));
    const acts = {}; F.forEach(x => (x.m.ca || []).slice(0, 5).forEach(a => { if (nomP(a)) (acts[a] = acts[a] || []).push(x); }));
    Object.entries(acts).filter(([, v]) => v.length >= 2).forEach(([a]) => l.push({ lib: `avec ${nomP(+a)}`, ok: x => (x.m.ca || []).slice(0, 8).includes(+a) }));
    [...new Set(F.map(x => Math.floor(x.m.a / 10) * 10))].forEach(dc => l.push({ lib: `sortis dans les années ${String(dc).slice(2)}`, ok: x => Math.floor(x.m.a / 10) * 10 === dc }));
    [...new Set(F.flatMap(x => x.m.g || []))].forEach(g => S.GENRES[g] && l.push({ lib: `classés « ${S.GENRES[g]} »`, ok: x => (x.m.g || []).includes(g) }));
    l.push({ lib: "notés 8 ou plus sur IMDb", ok: x => x.m.ir >= 8 }, { lib: "qui durent plus de 2 h 15", ok: x => x.m.r > 135 }, { lib: "que tu as notés 8 ou plus", ok: x => x.t.note >= 8 }, { lib: "sortis avant 1980", ok: x => x.m.a < 1980 });
    return l;
  };
  const C = conditions();
  const manche = () => {
    let cond, grille;
    for (let essai = 0; essai < 60; essai++) {
      cond = hasard(C); const bons = melanger(F.filter(cond.ok)), mauvais = melanger(F.filter(x => !cond.ok(x)));
      const nb = 2 + Math.floor(Math.random() * 3);
      if (bons.length >= 2 && mauvais.length >= 6) { grille = melanger([...bons.slice(0, Math.min(nb, bons.length)), ...mauvais.slice(0, 9 - Math.min(nb, bons.length))]); break; }
    }
    if (!grille) { z.innerHTML = S.vide("Pas assez de films variés : ajoute des sources (les plus votés, tes amis)."); return; }
    const coches = new Set();
    z.innerHTML = `<div class="qz-sel"><p class="mini discret">Manche ${manches + 1} · score ${score}</p><h3 class="qz-q">Sélectionne tous les films ${esc(cond.lib)}</h3>
      <div class="qz-grille">${grille.map(x => `<button data-c="${x.c}">${S.affiche(x.m, { taille: "w154" })}<span>${esc(titre(x.c))}</span></button>`).join("")}</div>
      <button class="bouton principal" data-valider>Valider</button><div data-res></div></div>`;
    $$("[data-c]", z).forEach(b => b.onclick = () => { if (z.dataset.fini) return; b.classList.toggle("coche"); b.classList.contains("coche") ? coches.add(b.dataset.c) : coches.delete(b.dataset.c); });
    delete z.dataset.fini;
    $("[data-valider]", z).onclick = () => {
      if (z.dataset.fini) return; z.dataset.fini = "1";
      let pts = 0;
      $$("[data-c]", z).forEach(b => { const x = grille.find(y => y.c === b.dataset.c), bon = cond.ok(x), c = coches.has(x.c); b.classList.add(bon ? "est-bon" : "est-faux"); if (bon && c) pts += 2; else if (c && !bon) pts -= 2; else if (bon && !c) pts -= 1; });
      score += Math.max(0, pts); manches++;
      $("[data-res]", z).innerHTML = `<p class="qz-expl ${pts > 0 ? "ok" : "ko"}"><b>${pts > 0 ? `+${pts} points` : "Raté"}</b> · les bons étaient : ${grille.filter(cond.ok).map(x => esc(titre(x.c))).join(", ")}.</p><button class="bouton principal" data-suite>Manche suivante</button>`;
      $("[data-valider]", z).hidden = true;
      $("[data-suite]", z).onclick = manche;
    };
  };
  manche();
}

// ------------------------------------------------------------------ « Le duel » : deux films, lequel… ? (série infinie, de plus en plus serré)
function duel(z, F) {
  let serie = 0, record = +(S.reglage("quiz_record_duel", 0) || 0);
  const TYPES = [
    ["ancien", "Lequel est sorti en premier ?", x => -(+new Date(x.m.ds || `${x.m.a}-07-01`)), x => x.m.ds ? S.fmtDate(x.m.ds) : String(x.m.a)],
    ["imdb", "Lequel est le mieux noté sur IMDb ?", x => x.m.ir, x => S.fmtNote(x.m.ir)],
    ["long", "Lequel est le plus long ?", x => x.m.r, x => S.duree(x.m.r)],
    ["recettes", "Lequel a rapporté le plus ?", x => x.m.rc, x => `${S.fmtNombre(Math.round(x.m.rc / 1e6))} M$`],
    ["manote", "Lequel as-tu le mieux noté ?", x => x.t.note, x => S.fmtNote(x.t.note)],
  ];
  const tour = () => {
    const d = Math.min(1, serie / 15);
    let paire, T;
    for (let essai = 0; essai < 60 && !paire; essai++) {
      T = hasard(TYPES); const avec = F.filter(x => T[2](x) != null && T[2](x) && !isNaN(T[2](x))); if (avec.length < 4) continue;
      const tri = [...avec].sort((a, b) => T[2](a) - T[2](b)); const i = Math.floor(Math.random() * tri.length);
      // plus la série est longue, plus les deux films sont proches (même année, notes voisines…)
      const ecart = Math.max(1, Math.round(tri.length * (0.5 - 0.48 * d) * Math.random()) + 1);
      const j = Math.min(tri.length - 1, i + ecart), k = i === j ? Math.max(0, i - 1) : i;
      if (k !== j && T[2](tri[k]) !== T[2](tri[j])) paire = melanger([tri[k], tri[j]]);
    }
    if (!paire) { z.innerHTML = S.vide("Pas assez de films : ajoute des sources."); return; }
    z.innerHTML = `<div class="qz-duel"><p class="mini discret">Série : ${serie} · record : ${record}</p><h3 class="qz-q">${T[1]}</h3>
      <div class="qz-duo">${paire.map((x, i) => `<button data-i="${i}">${S.affiche(x.m, { taille: "w342" })}<b>${esc(titre(x.c))}</b><span data-v></span></button>`).join(`<span class="qz-ou">ou</span>`)}</div><div data-res></div></div>`;
    $$("[data-i]", z).forEach(b => b.onclick = () => {
      if (z.dataset.fini === "1") return; z.dataset.fini = "1";
      const choix = paire[+b.dataset.i], autre = paire[1 - b.dataset.i], ok = T[2](choix) > T[2](autre);
      $$("[data-i]", z).forEach((x, i) => { $("[data-v]", x).textContent = T[3](paire[i]); x.classList.add(T[2](paire[i]) > T[2](paire[1 - i]) ? "est-bon" : "est-faux"); });
      if (ok) { serie++; if (serie > record) { record = serie; S.agir("profil", { champs: { reglages: { quiz_record_duel: record } } }, { toast: false, sansRendu: true, sansAnnuler: true }).catch(() => {}); } }
      $("[data-res]", z).innerHTML = `<p class="qz-expl ${ok ? "ok" : "ko"}"><b>${ok ? "Oui !" : `Perdu, série de ${serie}.`}</b></p><button class="bouton principal" data-suite>${ok ? "Suivant" : "Recommencer"}</button>`;
      if (!ok) serie = 0;
      $("[data-suite]", z).onclick = () => { z.dataset.fini = ""; tour(); };
      setTimeout(() => $("[data-suite]", z)?.focus(), 30);
    });
  };
  tour();
}

S.quiz = { lancer(mode, cles, z) {
  const F = fiches(cles);
  if (F.length < 8) { z.innerHTML = S.vide("Il faut au moins 8 films pour jouer : coche plus de sources."); return; }
  z.dataset.fini = "";
  ({ millionnaire, selection, duel })[mode](z, F);
  z.scrollIntoView({ behavior: "smooth", block: "start" });
} };
})();
