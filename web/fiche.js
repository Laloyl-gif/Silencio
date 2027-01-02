/* Silencio — fiche film enrichie : séances dans tes cinémas, bande originale, anecdotes, films similaires par
   critère précis, et image à partager. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc, el } = S;

S.ficheEnrichie = (vue, cle, d, m, equipe, o) => {
  if (!o.tv) seances($("[data-seances]", vue), cle, o);
  bandeOriginale($("[data-bo]", vue), d, m, equipe);
  anecdotes($("[data-anecdotes]", vue), cle);
  if (!o.tv) amisLb($("[data-amis-lb]", vue), cle, o.t);
  if (!o.tv) { repartition($("[data-repartition]", vue), cle, o.t); ficheTechnique($("[data-tech]", vue), cle); }
  classementFilm(vue, cle, m, o.t);
  predictionFiche(vue, cle, o.t);
  if (S.predCommune) S.predCommune($("[data-pred-commune]", vue), cle);     // « avec qui ? » : notes prédites des amis
  recosFilm($("[data-recos-film]", vue), cle);
  // les thèmes (mots-clés TMDB, en anglais) traduits en français ; chacun ouvre les films qui le partagent
  const mcs = $$(".ff-tags .mc", vue);
  if (mcs.length) S.post("/api/traduire", { textes: mcs.map(a => a.textContent) }).then(r => mcs.forEach((a, i) => { if (r.r[i]) { a.title = a.textContent; a.textContent = r.r[i].toLowerCase(); } })).catch(() => {});
  const aff = $(".ff-affiche", vue); if (aff) { aff.title = "Choisir une autre affiche"; aff.style.cursor = "pointer"; aff.onclick = () => choisirAffiche(cle); }
};

// ------------------------------------------------------------------ choisir l'affiche (et le fond) d'un film
S.choisirAffiche = cle => choisirAffiche(cle);
async function choisirAffiche(cle) {
  const m = S.ouvrirModale({ titre: "Choisir l'affiche", large: true, corps: S.chargement() });
  const corps = m.querySelector(".corps-m");
  let r; try { r = await S.api(`/api/images?cle=${encodeURIComponent(cle)}`); } catch { corps.innerHTML = S.vide("Indisponible hors ligne"); return; }
  const t = S.monTitre(cle);
  const peindre = onglet => {
    const l = onglet === "fonds" ? r.fonds : r.affiches;
    const choisi = onglet === "fonds" ? t.fond : t.affiche;
    corps.innerHTML = `<div class="segments" data-o style="margin-bottom:12px"><button data-v="affiches" class="${onglet === "affiches" ? "actif" : ""}">Affiches (${r.affiches.length})</button><button data-v="fonds" class="${onglet === "fonds" ? "actif" : ""}">Fonds (${r.fonds.length})</button></div>
      <div class="choix-images ${onglet}">${l.map(p => `<button data-p="${esc(p)}" class="${p === choisi ? "actif" : ""}"><img loading="lazy" src="${S.img(p, onglet === "fonds" ? "w300" : "w185")}" alt=""></button>`).join("") || `<p class="mini discret">Aucune autre image.</p>`}</div>
      ${choisi ? `<button class="lien" data-origine style="margin-top:12px">Revenir à l'image d'origine</button>` : ""}`;
    $$("[data-o] button", corps).forEach(b => b.onclick = () => peindre(b.dataset.v));
    $$("[data-p]", corps).forEach(b => b.onclick = async () => { await S.agir("titre", { cle, champs: { [onglet === "fonds" ? "fond" : "affiche"]: b.dataset.p } }, { toast: "Image choisie" }); S.fermerModale(); });
    const o = $("[data-origine]", corps); if (o) o.onclick = async () => { await S.agir("titre", { cle, champs: { [onglet === "fonds" ? "fond" : "affiche"]: null } }, { toast: "Image d'origine" }); S.fermerModale(); };
  };
  peindre("affiches");
}

// ------------------------------------------------------------------ prix : résumé, palmarès, statuettes
const COURT = [[/palme d.or/i, "Palme d'or", "Palmes d'or"], [/lion d.or|golden lion/i, "Lion d'or", "Lions d'or"], [/ours d.or|golden bear/i, "Ours d'or", "Ours d'or"]];
S.resumePrix = gagnes => {
  const r = [], parCer = {};
  for (const p of gagnes) {
    const special = COURT.find(([re]) => re.test(p.prix));
    const k = special ? special[1] : p.ceremonie;
    (parCer[k] = parCer[k] || { n: 0, special }).n++;
  }
  const NOMS = { Oscars: ["Oscar", "Oscars"], "César": ["César", "César"], "Golden Globes": ["Golden Globe", "Golden Globes"], BAFTA: ["BAFTA", "BAFTA"],
    Cannes: ["prix à Cannes", "prix à Cannes"], Venise: ["prix à Venise", "prix à Venise"], Berlin: ["prix à Berlin", "prix à Berlin"] };
  for (const [k, { n, special }] of Object.entries(parCer)) {
    const [un, plusieurs] = special ? [special[1], special[2]] : (NOMS[k] || [k, k]);
    r.push(n > 1 ? `${n} ${plusieurs}` : special ? un : `1 ${un}`);
  }
  return r;
};
S.palmaresFilm = r => {
  const groupe = l => { const g = {}; for (const p of l) (g[p.ceremonie] = g[p.ceremonie] || []).push(p); return g; };
  const bloc = (titre, l, etat) => !l.length ? "" : `<h3 class="palm-t">${titre}</h3>${Object.entries(groupe(l)).map(([c, ps]) => `<div class="palm-c"><b>${esc(c)}</b>${ps.map(p => `<div class="palm-l">${S.ICONE_STATUETTE(etat, c + " " + p.prix)}<span>${esc(p.prix)}${(p.qui || []).length ? ` · <b>${esc(p.qui.join(", "))}</b>` : ""}${p.annee ? ` <em>${p.annee}</em>` : ""}</span></div>`).join("")}</div>`).join("")}`;
  const pers = Object.entries(r.personnes || {});
  return bloc("Récompenses", r.gagnes, "gagne") + bloc("Nominations", r.nominations, "nomme") + (pers.length ? `<h3 class="palm-t">Pour ce film</h3>${pers.map(([id, e]) => {
    const p = S.base?.pers?.[id]; const nom = p?.n || document.querySelector(`.ff a[href="#/personne/${id}"] b, .ff a[href="#/personne/${id}"]`)?.textContent || "?";
    return `<div class="palm-c"><b><a href="#/personne/${id}">${esc(nom)}</a></b>${e.gagnes.map(x => `<div>${S.ICONE_STATUETTE("gagne", x.prix)} ${esc(x.prix)}${x.annee ? ` <em>${x.annee}</em>` : ""}</div>`).join("")}${e.nominations.map(x => `<div>${S.ICONE_STATUETTE("nomme", x.prix)} ${esc(x.prix)}${x.annee ? ` <em>${x.annee}</em>` : ""}</div>`).join("")}</div>`;
  }).join("")}` : "");
};
// v39 : un pictogramme par cérémonie, qui ressemble au vrai trophée (Oscar, Palme, Ours, Lion, César, BAFTA, Golden Globe)
const TROPHEES = {
  oscar: `<circle cx="6" cy="2.7" r="1.7"/><path d="M4.4 4.8h3.2l.5 2.4-1 .7.3 7H4.6l.3-7-1-.7z"/><rect x="3.2" y="15.3" width="5.6" height="1.3"/><rect x="2.4" y="17" width="7.2" height="1.3"/><rect x="2.9" y="18.7" width="6.2" height="3.6"/>`,
  palme: `<path d="M5.65 20.5 5.8 1.5h.4l.15 19z"/><path d="M6 4 3 2.6C4 4 5 4.6 6 5zM6 6.5 2.2 5.2C3.4 6.8 4.6 7.3 6 7.6zM6 9.2 1.8 8.2C3 9.8 4.5 10.3 6 10.4zM6 12 2 11.4C3.2 12.8 4.6 13.2 6 13.2zM6 4l3-1.4C8 4 7 4.6 6 5zM6 6.5l3.8-1.3C8.6 6.8 7.4 7.3 6 7.6zM6 9.2l4.2-1C9 9.8 7.5 10.3 6 10.4zM6 12l4-.6C8.8 12.8 7.4 13.2 6 13.2z"/><rect x="3" y="20.2" width="6" height="2.3"/>`,
  ours: `<circle cx="4.4" cy="1.9" r=".9"/><circle cx="7.6" cy="1.9" r=".9"/><circle cx="6" cy="3.6" r="2"/><path d="M3.6 5.6 1.2 3.7l-.6.8 2.4 2.6v4.6L1.9 16h1.7l1.3-3.4h2.2L8.4 16h1.7l-1.1-4.3V7.1l2.4-2.6-.6-.8-2.4 1.9z"/><rect x="2" y="18.8" width="8" height="3.6"/>`,
  lion: `<path d="M3.3 8.6.6 3.5l3.5 3zM8.7 8.6l2.7-5.1-3.5 3z"/><circle cx="6" cy="5.6" r="2.7"/><path d="M3.9 8.6h4.2l1 6.6H2.9z"/><path d="M2.6 15.4h6.8v1.4H2.6z"/><rect x="2.4" y="18.6" width="7.2" height="3.8"/>`,
  cesar: `<path d="M3 3.5 5 2.2l4 1.3-.4 4.2.6 4-.6 4.6.4 2H3.2l.3-2.6-.5-4.2.5-3.6z"/><path d="M3.4 7.6h5.4M3.3 12.2h5.6" fill="none" stroke="#121212" stroke-width=".5"/><rect x="2.4" y="19.4" width="7.2" height="3"/>`,
  bafta: `<path d="M2.2 3.5C4.6 2.2 7.4 2.2 9.8 3.5c.4 4.4-1 8.4-3.8 9.6-2.8-1.2-4.2-5.2-3.8-9.6z"/><path d="M5.4 13.2h1.2v5.6H5.4z"/><rect x="2.6" y="18.8" width="6.8" height="3.6"/>`,
  globe: `<circle cx="6" cy="6.2" r="4.4"/><path d="M5.4 10.5h1.2v3.4H5.4z"/><path d="M3.4 14h5.2l.8 4.5H2.6z"/><rect x="2" y="19" width="8" height="3.4"/>`,
};
const TROU = { lion: `<circle cx="6" cy="5.6" r="1.1" fill="#121212"/>`, bafta: `<circle cx="4.7" cy="6" r=".8" fill="#121212"/><circle cx="7.3" cy="6" r=".8" fill="#121212"/>`,
  globe: `<path d="M1.8 6.2h8.4M6 1.8c-2 2.6-2 6.2 0 8.8M6 1.8c2 2.6 2 6.2 0 8.8" fill="none" stroke="#121212" stroke-width=".5"/>` };
S.tropheeDe = txt => { const t = String(txt || "");
  return /palme|cannes|cam[ée]ra d/i.test(t) ? "palme" : /ours|bear|berlin|berlinale/i.test(t) ? "ours" : /lion|venise|venice|mostra|volpi/i.test(t) ? "lion"
    : /c[ée]sar/i.test(t) ? "cesar" : /bafta|british academy/i.test(t) ? "bafta" : /globe/i.test(t) ? "globe" : "oscar"; };
S.ICONE_STATUETTE = (etat, quoi) => { const k = S.tropheeDe(quoi);
  return `<svg class="statuette ${etat} tr-${k}" viewBox="0 0 12 24" aria-hidden="true">${TROPHEES[k]}${etat === "gagne" ? TROU[k] || "" : ""}</svg>`; };
// une statuette sur les personnes du casting et de l'équipe primées (dorée) ou nommées (contour) pour ce film
// qui a été primé (ou nommé) pour ce film : la statuette et le prix sous son nom, et en tête de fiche la liste des
// récompensés (les nommés seulement s'il n'y a aucun primé)
const prixCourt = p => String(p.prix || "").replace(/^Academy Award for /i, "Oscar : ").replace(/^Oscar (du |de la |de l'|des )/i, "Oscar $1").slice(0, 60);
S.statuettes = (vue, personnes) => {
  const leg = $("[data-legende]", vue); if (leg && Object.keys(personnes).length) leg.hidden = false;
  const primes = [];
  for (const [id, e] of Object.entries(personnes)) {
    const etat = e.gagnes.length ? "gagne" : e.nominations.length ? "nomme" : ""; if (!etat) continue;
    const texte = [...e.gagnes.map(x => `${x.prix}${x.annee ? " " + x.annee : ""}`), ...e.nominations.map(x => `Nommé : ${x.prix}${x.annee ? " " + x.annee : ""}`)].join("\n");
    const liens = $$(`.ff-cast a[href="#/personne/${id}"], .ff-equipe a[href="#/personne/${id}"]`, vue);
    for (const a of liens) {
      if (a.querySelector(".statuette-b")) continue;
      const b = document.createElement("span");
      b.className = "statuette-b"; b.title = texte; b.innerHTML = S.ICONE_STATUETTE(etat, (etat === "gagne" ? e.gagnes[0] : e.nominations[0])?.prix);
      b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); S.toast(texte.replace(/\n/g, " · ")); };
      (a.querySelector(".tete-acteur") || a).append(b);
      // le prix écrit sous le nom (casting)
      if (a.closest(".ff-cast") && !a.querySelector(".prix-sous")) a.insertAdjacentHTML("beforeend", `<small class="prix-sous ${etat}">${esc(etat === "gagne" ? prixCourt(e.gagnes[0]) : "Nommé : " + prixCourt(e.nominations[0]))}</small>`);
      a.classList.add("prime-" + etat);
    }
    const nom = liens[0] ? ($("b", liens[0]) || liens[0]).textContent.trim() : "";
    if (nom) primes.push({ id, nom, etat, prix: etat === "gagne" ? e.gagnes : e.nominations });
  }
  // les primés remontent en tête du casting
  const cast = $(".ff-cast", vue);
  if (cast) [...cast.children].filter(a => a.classList.contains("prime-gagne")).reverse().forEach(a => cast.prepend(a));
  const z = $("[data-primes]", vue);
  const gagnes = primes.filter(p => p.etat === "gagne"), montres = gagnes.length ? gagnes : primes;
  if (z && montres.length) {
    z.hidden = false;
    z.innerHTML = `<span class="primes-titre">${gagnes.length ? "Primés pour ce film" : "Nommés pour ce film"}</span>${montres.slice(0, 8).map(p => `<a href="#/personne/${p.id}">${S.ICONE_STATUETTE(p.etat)}<b>${esc(p.nom)}</b><span>${esc(p.prix.slice(0, 2).map(prixCourt).join(", "))}</span></a>`).join("")}`;
  }
};

// ------------------------------------------------------------------ séances
const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
async function seances(z, cle, o) {
  if (!z) return;
  const sortie = o.sortieFR || o.date || "";
  const ecart = sortie ? (Date.now() - new Date(sortie + "T12:00").getTime()) / 864e5 : 9999;
  if (ecart > 400 || ecart < -45) return;                 // ni à l'affiche, ni sur le point de sortir
  let r; try { r = await S.api(`/api/seances?cle=${encodeURIComponent(cle)}`); } catch { return; }
  const avec = r.cinemas.filter(c => (c.jours || []).length);
  if (!avec.length) return;
  z.hidden = false;
  z.innerHTML = `<h2>Séances</h2>${avec.map(c => `<div class="sc-cine"><h3>${esc(c.nom)}</h3>${c.jours.map(j => {
    const dt = new Date(j.date + "T12:00");
    const auj = j.date === S.aujourdhui();
    return `<div class="sc-jour"><span class="sc-date">${auj ? "Aujourd'hui" : `${JOURS[dt.getDay()]} ${dt.getDate()}`}</span><span class="sc-h">${j.seances.map(s => `<b>${esc(s.h)}${s.v || s.imax ? ` <small>${[s.v, s.imax ? "IMAX" : ""].filter(Boolean).join(" ")}</small>` : ""}</b>`).join("")}</span></div>`;
  }).join("")}</div>`).join("")}<p class="mini discret">Programme Allociné, à vérifier auprès du cinéma.</p>`;
}

// ------------------------------------------------------------------ bande originale
function bandeOriginale(z, d, m, equipe) {
  if (!z) return;
  const compo = equipe["Musique"] || [];
  const titre = d.original_title || d.original_name || d.title || d.name || "";
  const an = (d.release_date || d.first_air_date || "").slice(0, 4);
  const q = `${titre} ${an} soundtrack`.trim();
  z.hidden = false;
  z.innerHTML = `<h2>Bande originale</h2>
    ${compo.length ? `<p class="bo-compo">Musique de ${compo.map(p => `<a href="#/personne/${p.id}">${esc(p.nom)}</a>`).join(", ")}</p>` : ""}
    <div class="bo-liens"><a class="bouton" target="_blank" rel="noopener" href="https://music.youtube.com/search?q=${encodeURIComponent(q)}">YouTube Music</a><a class="bouton" target="_blank" rel="noopener" href="https://open.spotify.com/search/${encodeURIComponent(q)}">Spotify</a></div>`;
}

// ------------------------------------------------------------------ anecdotes (IMDb)
async function anecdotes(z, cle) {
  if (!z) return;
  let r; try { r = await S.api(`/api/anecdotes?cle=${encodeURIComponent(cle)}`); } catch { return; }
  if (!r.r.length) return;
  z.hidden = false;
  const peindre = tout => {
    z.innerHTML = `<h2>Anecdotes</h2><ul class="anec">${r.r.slice(0, tout ? 15 : 4).map(a => `<li>${esc(a.texte)}</li>`).join("")}</ul>
      <p class="mini discret">D'après IMDb${r.r.some(a => a.vo) ? ", traduit automatiquement" : ""} (sans divulgâchage).${r.r.length > 4 && !tout ? ` <button class="lien" data-plus>Voir les ${r.r.length}</button>` : ""}</p>`;
    const b = $("[data-plus]", z); if (b) b.onclick = () => peindre(true);
  };
  peindre(false);
}

// ------------------------------------------------------------------ films similaires, critère par critère
function similaires(z, cle, equipe, tv) {
  if (!z) return;
  const CRIT = [["real", tv ? "Création" : "Réalisation", true], ["image", "Photographie", equipe["Image"]], ["musique", "Musique", equipe["Musique"]],
    ["scen", "Scénario", equipe["Scénario"]], ["montage", "Montage", equipe["Montage"]], ["decors", "Décors", equipe["Décors"]], ["acteurs", "Acteurs", true], ["themes", "Thèmes", true]]
    .filter(([, , ok]) => ok && (ok === true || ok.length));
  let par = S.filtresMemo.sim_par && CRIT.some(c => c[0] === S.filtresMemo.sim_par) ? S.filtresMemo.sim_par : CRIT[0][0];
  z.innerHTML = `<div class="section-titre" style="margin-bottom:8px"><h2>Similaires par…</h2></div><div class="segments defile-x sim-crit">${CRIT.map(([k, l]) => `<button data-v="${k}">${l}</button>`).join("")}</div><div data-sim class="sim-l"></div>`;
  const charger = async () => {
    $$(".sim-crit button", z).forEach(b => b.classList.toggle("actif", b.dataset.v === par));
    const l = $("[data-sim]", z); l.innerHTML = S.chargement();
    let r; try { r = await S.api(`/api/similaires?cle=${encodeURIComponent(cle)}&par=${par}`); } catch { l.innerHTML = `<p class="mini discret">Indisponible hors ligne.</p>`; return; }
    if (!r.r.length) { l.innerHTML = `<p class="mini discret">Rien trouvé${r.qui.length ? ` pour ${esc(r.qui.join(", "))}` : ""}.</p>`; return; }
    const tous = r.r.map(f => ({ f, c: S.retenir({ id: +f.cle.slice(2), title: f.t, name: f.t, original_title: f.o, release_date: f.ds, poster_path: f.af, vote_average: f.vt }, f.cle[0] === "t" ? "tv" : "movie") }));
    // v54 : sans les titres déjà vus, triés par ta note prédite (calculée à la demande)
    const vu = c => { const t = S.monTitre(c); return !!(t.vu || t.note != null); };
    const peindre = () => {
      const l2 = tous.filter(x => !vu(x.c)).sort((a, b) => (S.complements[b.c]?.pred ?? -1) - (S.complements[a.c]?.pred ?? -1));
      const nbVus = tous.length - l2.length;
      l.innerHTML = `${r.qui.length ? `<p class="mini discret" style="margin:0 0 8px">Avec ${esc(r.qui.join(", "))}${nbVus ? ` · ${S.pluriel(nbVus, "titre déjà vu", "titres déjà vus")} masqué${nbVus > 1 ? "s" : ""}` : ""}</p>` : ""}${l2.length ? `<div class="prog-rangee">${l2.map(x => S.vignette(x.c, { info: par === "themes" ? "" : x.f.raison })).join("")}</div>` : `<p class="mini discret">Tu as déjà tout vu.</p>`}`;
      S.majTuiles?.(l2.map(x => x.c));
    };
    peindre();
    const manque = tous.filter(x => !vu(x.c) && S.complements[x.c]?.pred == null).map(x => x.c);
    if (manque.length) S.api("/api/complements?calc=1&c=" + manque.slice(0, 60).join(",")).then(rr => { Object.assign(S.complements, rr.r || {}); if (l.isConnected) peindre(); }).catch(() => {});
  };
  $$(".sim-crit button", z).forEach(b => b.onclick = () => { par = S.filtresMemo.sim_par = b.dataset.v; charger(); });
  // chargé quand la section devient visible (évite des requêtes pour rien)
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); charger(); } });
  io.observe(z);
}

// ------------------------------------------------------------------ image à partager
S.partagerFilm = (cle, d, m, o) => {
  const t = S.monTitre(cle), j = (o.journal || [])[0];
  const critique = (j && j.critique) || "";
  const modale = S.ouvrirModale({ titre: "Partager", corps: `
    <div class="partage-apercu"><canvas data-canvas width="1080" height="1350"></canvas></div>
    <div class="aj-lignes">
      <div class="aj-ligne"><span>Ma note</span><label class="interrupteur"><input type="checkbox" data-o="note" ${t.note != null ? "checked" : "disabled"}><span></span></label></div>
      <div class="aj-ligne"><span>Ma critique</span><label class="interrupteur"><input type="checkbox" data-o="critique" ${critique && !j.critique_privee ? "checked" : ""} ${critique ? "" : "disabled"}><span></span></label></div>
      <div class="aj-ligne"><span>Date et lieu du visionnage</span><label class="interrupteur"><input type="checkbox" data-o="vis" ${j ? "checked" : "disabled"}><span></span></label></div>
    </div>
    <div class="flex" style="margin-top:12px;flex-wrap:wrap"><button class="bouton principal" data-envoyer>Partager</button><button class="bouton" data-enregistrer>Enregistrer l'image</button></div>` });
  const cv = $("[data-canvas]", modale);
  const opts = () => Object.fromEntries($$("[data-o]", modale).map(x => [x.dataset.o, x.checked]));
  const dessiner = () => dessinerCarte(cv, { d, m, t, j, critique, o: opts(), cle });
  $$("[data-o]", modale).forEach(x => x.onchange = dessiner);
  dessiner();
  const fichier = () => new Promise(ok => cv.toBlob(b => ok(new File([b], `silencio-${(d.title || d.name || "film").replace(/[^\w]+/g, "-").toLowerCase()}.png`, { type: "image/png" })), "image/png"));
  $("[data-envoyer]", modale).onclick = async () => {
    const f = await fichier();
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: d.title || d.name }); } catch { /* annulé */ } }
    else enregistrer(f);
  };
  $("[data-enregistrer]", modale).onclick = async () => enregistrer(await fichier());
  function enregistrer(f) {
    const url = URL.createObjectURL(f);
    const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
    document.body.append(a); a.click(); a.remove();
    S.toast("Image enregistrée (sinon : appui long sur l'aperçu)");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
};

S.chargerImage = src => chargerImage(src);
S.enregistrerFichier = f => enregistrerFichier(f);
function enregistrerFichier(f) {
  const url = URL.createObjectURL(f);
  const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
  document.body.append(a); a.click(); a.remove();
  S.toast("Image enregistrée (sinon : appui long sur l'aperçu)");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function chargerImage(src) {
  return new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}
function lignes(ctx, texte, largeur, max) {
  const mots = String(texte).split(/\s+/), r = []; let l = "";
  for (const w of mots) { const essai = l ? l + " " + w : w; if (ctx.measureText(essai).width > largeur && l) { r.push(l); l = w; if (r.length === max) break; } else l = essai; }
  if (r.length < max && l) r.push(l);
  if (r.length === max && mots.join(" ").length > r.join(" ").length) r[max - 1] = r[max - 1].replace(/\s*\S*$/, "") + " …";
  return r;
}
async function dessinerCarte(cv, x) {
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
  const police = getComputedStyle(document.documentElement).getPropertyValue("--titre").trim() || "system-ui, sans-serif";
  ctx.fillStyle = "#121212"; ctx.fillRect(0, 0, W, H);
  const fond = await chargerImage((x.t.fond || x.d.backdrop_path) ? S.img(x.t.fond || x.d.backdrop_path, "w780") : null);
  if (fond) { ctx.globalAlpha = .28; const h = W * fond.height / fond.width; ctx.drawImage(fond, 0, 0, W, h); ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(0, h * .3, 0, h); g.addColorStop(0, "rgba(18,18,18,0)"); g.addColorStop(1, "#121212"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, h); }
  const aff = await chargerImage((x.t.affiche || x.d.poster_path) ? S.img(x.t.affiche || x.d.poster_path, "w500") : null);
  const ax = 72, ay = 120, aw = 400, ah = 600;
  if (aff) ctx.drawImage(aff, ax, ay, aw, ah); else { ctx.fillStyle = "#2a2a2a"; ctx.fillRect(ax, ay, aw, ah); }
  ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 2; ctx.strokeRect(ax, ay, aw, ah);
  // titre, année, réalisation
  const tx = ax + aw + 48, tw = W - tx - 72;
  ctx.fillStyle = "#fff"; ctx.font = `700 60px ${police}`;
  const tl = lignes(ctx, S.nomTitre(x.m), tw, 4); tl.forEach((l, i) => ctx.fillText(l, tx, ay + 58 + i * 70));
  let y = ay + 58 + tl.length * 70;
  ctx.fillStyle = "rgba(255,255,255,.65)"; ctx.font = `400 32px ${police}`;
  const an = (x.d.release_date || x.d.first_air_date || "").slice(0, 4);
  const reals = (x.d.credits?.crew || []).filter(c => c.job === "Director").map(c => c.name).slice(0, 2).join(", ") || (x.d.created_by || []).map(c => c.name).slice(0, 2).join(", ");
  ctx.fillText([an, reals].filter(Boolean).join(" · ").slice(0, 60), tx, y + 10); y += 70;
  // note : un anneau
  if (x.o.note && x.t.note != null) {
    const cx = tx + 80, cy = y + 90, R = 74;
    ctx.lineWidth = 12; ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * x.t.note / 10); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = `700 64px ${police}`; ctx.textAlign = "center"; ctx.fillText(S.fmtNote(x.t.note), cx, cy + 22); ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = `400 26px ${police}`; ctx.fillText("ma note sur 10", cx + R + 30, cy + 10);
    if (x.t.coeur) { ctx.fillStyle = "#f0505f"; ctx.font = `400 44px ${police}`; ctx.fillText("♥", cx + R + 30, cy - 30); }
    y = cy + R + 40;
  }
  // visionnage
  if (x.o.vis && x.j) {
    ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.font = `400 28px ${police}`;
    const ou = x.j.ou?.type === "cinema" ? `au ${x.j.ou.cinema || "cinéma"}${x.j.imax ? " en IMAX" : ""}` : x.j.ou?.nom ? `sur ${x.j.ou.nom}` : "";
    lignes(ctx, `Vu le ${S.fmtDateP(x.j.date)}${ou ? " " + ou : ""}${x.j.revision ? ", revu" : ""}`, tw, 2).forEach((l, i) => ctx.fillText(l, tx, y + i * 38));
  }
  // critique
  let cy2 = Math.max(ay + ah + 90, y + 90);
  if (x.o.critique && x.critique) {
    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.font = `700 90px Georgia, serif`; ctx.fillText("“", 60, cy2 + 30);
    ctx.fillStyle = "#fff"; ctx.font = `400 36px ${police}`;
    const max = Math.max(2, Math.floor((H - 120 - cy2) / 50));
    lignes(ctx, x.critique, W - 2 * 110, max).forEach((l, i) => ctx.fillText(l, 110, cy2 + i * 50));
  }
  ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.font = `600 26px ${police}`; ctx.fillText("Silencio", 72, H - 56);
}

// ------------------------------------------------------------------ notes du public, fiche technique, ton classement
// la répartition des notes du public, comme sur Letterboxd : IMDb (1 à 10) et Letterboxd (½ à 5), ta note marquée
let ficheImdb = {};
const chargerFicheImdb = cle => ficheImdb[cle] || (ficheImdb[cle] = S.api("/api/fiche-imdb/" + cle).catch(() => ({})));
function histo(valeurs, libelles, marque, titre, total) {
  const max = Math.max(...valeurs, 1);
  return `<div class="histo"><div class="histo-tete"><b>${titre}</b><span>${S.fmtNombre(total)} notes</span></div><div class="histo-barres">${valeurs.map((v, i) => `<i class="${i === marque ? "toi" : ""}" style="height:${Math.max(2, Math.round(v / max * 100))}%" title="${esc(libelles[i])} : ${S.fmtNombre(v)}"></i>`).join("")}</div>
    <div class="histo-axe"><span>${libelles[0]}</span><span>${libelles[libelles.length - 1]}</span></div></div>`;
}
S.histoLb = null;
function repartition(z, cle, t) {
  if (!z) return;
  const parties = {};
  const peindre = () => {
    const h = Object.values(parties).filter(Boolean);
    if (!h.length) return;
    z.hidden = false;
    z.innerHTML = `<h2>Notes du public</h2><div class="histos">${h.join("")}</div>${t && t.note != null ? `<p class="mini discret">La barre blanche : ta note (${S.fmtNote(t.note)}).</p>` : ""}`;
  };
  chargerFicheImdb(cle).then(f => {
    const v = Array.from({ length: 10 }, (_, i) => +(f.histo || {})[String(i + 1)] || 0);
    if (!v.some(Boolean)) return;
    parties.imdb = histo(v, Array.from({ length: 10 }, (_, i) => String(i + 1)), t && t.note != null ? Math.min(9, Math.max(0, Math.round(t.note) - 1)) : -1, "IMDb", v.reduce((a, b) => a + b, 0));
    peindre();
  });
  // Letterboxd : arrive avec la section des amis (lue par l'extension)
  S.histoLb = (c, valeurs) => {
    if (c !== cle || !(valeurs || []).some(Boolean)) return;
    parties.lb = histo(valeurs, ["½", "★", "★½", "★★", "★★½", "★★★", "★★★½", "★★★★", "★★★★½", "★★★★★"], t && t.note != null ? Math.min(9, Math.max(0, Math.round(t.note) - 1)) : -1, "Letterboxd", valeurs.reduce((a, b) => a + b, 0));
    peindre();
  };
}
// fiche technique : à l'ouverture, le format, le son, la couleur, les caméras et les lieux de tournage (IMDb)
function ficheTechnique(det, cle) {
  if (!det) return;
  det.addEventListener("toggle", () => {
    if (!det.open || det.dataset.charge) return;
    det.dataset.charge = 1;
    chargerFicheImdb(cle).then(f => {
      const l = [["Format", f.ratio], ["Son", f.son], ["Couleur", f.couleur], ["Caméras", f.cameras], ["Tournage", f.lieux]].filter(([, v]) => (v || []).length);
      const ancre = $("[data-tech-imdb]", det);
      if (l.length && ancre) ancre.outerHTML = l.map(([k, v]) => `<dt>${k}</dt><dd>${v.map(esc).join(", ")}</dd>`).join("");
    });
  });
}
// note prédite : pas vu → l'estimation et le « pourquoi » ; noté → ce que Silencio t'aurait prédit
const FAM = { real: "réalisation", scen: "scénario", acteur: "acteur·ice", musique: "musique", image: "photographie", montage: "montage", decors: "décors",
  costumes: "costumes", son: "son", vfx: "effets", prod: "production", casting: "casting", pers: "personne", genre: "genre", decennie: "décennie", pays: "pays",
  langue: "langue", motcle: "thème", societe: "société", saga: "saga", prix: "prix gagné", nom: "nomination", duree: "durée", fmt: "format", niveau: "niveau du public",
  semblables: "films qui ressemblent", ami: "ami", synopsis: "histoires proches", reco_vers: "recommandé par", reco_de: "recommande", ia: "IA", affinite: "plateforme",
  facon: "ta façon de noter", amplif: "tes goûts tranchés", coeurs: "tes coups de cœur", conseil: "conseillé par", cinephile: "cinéphile", type: "ce type de film", repartition: "répartition", notoriete: "notoriété",
  "motcle*decennie": "thème × époque",
  "genre*niveau": "genre × niveau du public", "genre*decennie": "genre × époque", "genre*genre": "deux genres ensemble", "real*genre": "réalisateur × genre",
  "genre*duree": "genre × durée", "pays*genre": "pays × genre" };
const DUREES = { court: "moins d'1 h 25", normal: "1 h 25 à 1 h 55", long: "1 h 55 à 2 h 25", tres_long: "plus de 2 h 25" };
const NIVEAUX = { bas: "notés moins de 6 par le public", moyen: "notés 6 à 6,8 par le public", bon: "notés 6,8 à 7,4 par le public", tres_bon: "notés 7,4 à 8 par le public", excellent: "notés 8 ou plus par le public" };
const NOTORIETES = { confidentiel: "films confidentiels (moins de 10 000 votes IMDb)", peu_connu: "films peu connus (10 000 à 75 000 votes)", connu: "films connus (75 000 à 400 000 votes)", blockbuster: "très gros films (plus de 400 000 votes)" };
const ETOILES = ["à suivre", "★", "★★", "★★★"];
const CINEPHILE = { fort: "films de cinéphiles (Letterboxd bien au-dessus d'IMDb)", modere: "films plutôt cinéphiles", grand_public: "films grand public (IMDb au-dessus de Letterboxd)", neutre: "films où IMDb et Letterboxd sont d'accord" };
const FMTS = { long: "long métrage", court: "court métrage", docu: "documentaire", docu_serie: "série documentaire", mini: "mini-série", serie: "série", telefilm: "téléfilm" };
const nomSimple = (fam, id, nom) => fam === "genre" ? (S.GENRES[id] || "genre") : fam === "pays" ? S.pays(id) : fam === "langue" ? S.langue(id)
  : fam === "decennie" ? `années ${String(id).slice(2)}` : fam === "duree" ? `durée ${DUREES[id] || ""}` : fam === "niveau" ? `films ${NIVEAUX[id] || ""}`
  : fam === "notoriete" ? (NOTORIETES[id] || "notoriété") : fam === "cinephile" ? (CINEPHILE[id] || "cinéphile") : fam === "conseil" ? `conseillé par ${id}` : fam === "motcle" ? (nom ? `thème « ${nom} »` : "un thème")
  : fam === "fmt" ? (FMTS[id] || "format") : fam === "saga" ? (nom || "cette saga") : fam === "nom" ? `nommé : ${nom || "un prix"}` : fam === "prix" ? `primé : ${nom || "un prix"}` : (nom || FAM[fam] || fam);
const nomTrait = x => {
  if (x.famille.includes("*")) {                     // combinaison de deux traits
    const [fa, fb] = x.famille.split("*"), [ia, ib] = String(x.id).split("|"), [na, nb] = String(x.nom || "").split("|");
    const A = nomSimple(fa, ia, na), B = fb === "niveau" ? NIVEAUX[ib] || "" : fb === "decennie" ? `des années ${String(ib).slice(2)}` : fb === "duree" ? `de ${DUREES[ib] || ""}` : nomSimple(fb, ib, nb);
    return fb === "niveau" || fb === "decennie" || fb === "duree" ? `${A} ${B}` : `${A} + ${B}`;
  }
  return x.famille === "coeurs" ? "il ressemble à tes coups de cœur" : x.famille === "semblables" ? "les films qui y ressemblent" : x.famille === "synopsis" ? "les histoires qui y ressemblent"
    : x.famille === "reco_vers" ? "les films qui le recommandent" : x.famille === "reco_de" ? "les films qu'il recommande"
    : x.famille === "ia" ? "l'IA (ce que le reste n'explique pas)" : x.famille === "affinite" ? `tu suis plutôt ${x.id === "imdb" ? "IMDb" : "Letterboxd"} sur ce type de films`
    : x.famille === "facon" ? (x.id === "etirement" ? ((x.pente || 1) >= 1 ? (x.c > 0 ? "le public l'adore, et toi encore plus" : "le public le trouve moyen, et toi encore moins") : (x.c > 0 ? "le public est sévère, toi moins" : "le public l'adore, toi un peu moins")) : (x.c > 0 ? "tu notes plus haut que le public" : "tu notes plus bas que le public"))
    : x.famille === "type" ? "ce type de film"
    : x.famille === "suivis" ? (x.c > 0 ? "les gens que tu suis aiment ce genre de films" : "les gens que tu suis aiment peu ce genre de films")
    : x.famille === "priorites" ? "tes priorités et tes envies"
    : x.famille === "repartition" ? (x.c > 0 ? "tes goûts tranchés : ce qui te plaît monte" : "tes goûts tranchés : ce qui te plaît moins descend")
    : x.famille === "amplif" ? (x.c > 0 ? "tes goûts sont tranchés : ce qui te plaît monte franchement" : "tes goûts sont tranchés : ce qui te déplaît descend franchement")
    : x.famille === "ami" ? x.nom : nomSimple(x.famille, x.id, x.nom);
};
const PERS = ["real", "scen", "acteur", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting", "pers"];
const sousTrait = x => {
  if (["semblables", "synopsis", "reco_vers", "reco_de", "coeurs"].includes(x.famille)) return (x.films || []).slice(0, 3).map(f => `${f.t}${f.note != null ? ` (${S.fmtNote(f.note)})` : ""}`).join(", ");
  if (x.famille === "ami") return `l'a noté ${S.fmtNote(x.note)}`;
  if (x.famille === "facon") return x.id === "etirement" ? `quand le public monte d'1 point, tu montes de ${n2(x.pente)}` : `ta moyenne ${n2(x.ta_moy)}, le public ${n2(x.pub_moy)} sur tes films`;
  if (x.famille === "amplif") return `×${n2(x.facteur)} autour de ta moyenne (${n2(x.ta_moy)})`;
  if (x.famille === "type") return (x.types || []).slice(0, 3).map(t => `${nomTrait(t)} ${signe(t.ecart)}`).join(" · ");
  if (x.famille === "suivis") return (x.types || []).slice(0, 3).map(t => `${nomTrait(t)} ${signe(t.ecart)}`).join(" · ");
  if (x.famille === "priorites") return (x.parts || []).map(d => d.lib).join(" · ");
  if (x.famille === "repartition") return `la somme donnait ${n2(x.somme)}`;
  if (x.roles?.length || x.etoiles != null) return [x.etoiles != null ? ETOILES[x.etoiles] : "", ...(x.roles || []).map(r => FAM[r])].filter(Boolean).join(", ") + (x.n ? `, ${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}` : ", pas encore vu·e");
  if (x.famille.includes("*")) return FAM[x.famille] + (x.n ? `, ${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}` : "");
  if (x.n) return `${FAM[x.famille] || ""}${FAM[x.famille] ? ", " : ""}${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}`;
  return "";
};
const signe = v => (v > 0 ? "+" : "−") + Math.abs(v).toFixed(Math.abs(v) < 0.095 ? 2 : 1).replace(".", ",");
const n2 = v => String(Math.round(v * 100) / 100).replace(".", ",");
const pct = v => Math.round(v * 100) + " %";
// le détail du calcul d'une ligne, en langage simple
const detailCalcul = (x, p) => {
  const part = d => {
    const ec = d.ecart, conf = d.confiance;
    return `<li>Tu as vu <b>${S.pluriel(d.n, "titre")}</b> ${d.famille && PERS.includes(d.famille) && d.famille !== "pers" ? `où il·elle est à la ${FAM[d.famille]}` : d.famille === "pers" ? "avec cette personne (tous rôles confondus)" : "qui ont ce point commun"}.
      Tu leur as mis <b>${n2(d.ta_moy)}</b> en moyenne, le public <b>${n2(d.pub_moy)}</b> : un écart brut de <b>${signe(ec)}</b>.</li>
      <li>Confiance : avec ${S.pluriel(d.n, "titre")}, on retient environ <b>${pct(conf)}</b> d'un écart (plus tu en vois, plus on le croit).</li>
      ${d.importance ? `<li>Ton réglage d'importance pour ce métier : <b>×${n2(d.importance)}</b> (déjà compté ci-dessous).</li>` : ""}
      ${d.coef != null ? `<li>Coefficient du métier (${FAM[d.famille]}) : <b>${n2(d.coef)}</b>, appris sur tes notes (on ne garde que cette part de l'écart).</li>` : ""}
      <li>Effet propre, une fois tous les autres traits ajustés ensemble (les mêmes films ont d'autres points communs : on ne compte pas deux fois) : <b>${signe(d.effet)}</b>${d.poids != null && Math.abs(d.poids - 1) > 0.01 ? `, compté ici à <b>${pct(d.poids)}</b> (${d.famille === "acteur" ? "selon sa place au générique" : "selon son importance dans ce film"})` : ""} → <b>${signe(d.c)}</b>.</li>`;
  };
  const fin = (x.plafond ? `<p class="pr-note-calc">Plafond doux : à elle seule, une personne ne peut pas dépasser ±${n2(x.plafond)} (le calcul donnait ${signe(x.brut)}).</p>` : "")
    + (x.minimum_etoiles ? `<p class="pr-note-calc">Tu l'as mise en ${ETOILES[x.etoiles]} : elle garde toujours au moins <b>${signe(x.minimum_etoiles)}</b>, même si le calcul donnait ${signe(x.brut)}.</p>` : "");
  const partEt = d => d.etoiles != null ? `<li>Tu l'as mise en <b>${ETOILES[d.etoiles]}</b> : elle part d'un bonus de <b>${signe(d.depart)}</b>, appris sur toutes tes personnes ${ETOILES[d.etoiles]} (de combien leurs films dépassent ce que le reste prévoit). ${d.n ? `Ses ${S.pluriel(d.n, "film")} l'ajustent ensuite` : "Tu n'as encore vu aucun de ses films : c'est ce bonus tel quel"}${d.coef != null ? `, coefficient ${n2(d.coef)}` : ""}. Minimum garanti : ${signe(d.minimum)}.</li>` : "";
  if (x.parts) return `<ul>${x.parts.sort((a, b) => Math.abs(b.c) - Math.abs(a.c)).map(d => `<li class="pr-sous"><b>${d.famille === "pers" ? "Toutes fonctions confondues" : FAM[d.famille]}</b> : ${signe(d.c)}<ul>${partEt(d)}${d.n ? part(d) : ""}</ul></li>`).join("")}</ul>${fin}`;
  if (x.famille === "type") return `<p>Ton écart au public, mesuré type de film par type de film, puis combiné : un type précis et vu souvent pèse plus (confiance), ta moyenne générale (${signe(x.global)}) ne compte que pour ${pct(x.poids_global)}.</p>
    <table class="pr-types"><tr><th>Type</th><th>Films</th><th>Toi / public</th><th>Écart</th><th>Poids</th></tr>${(x.types || []).map(t => `<tr><td>${esc(nomTrait(t))}<small>${FAM[t.famille] || ""}${t.ecart < 0 && t.hautes > 0.05 ? ` · ${pct(t.hautes)} de 8,5+ : malus ${t.hautes >= 0.4 ? "effacé" : "adouci"}` : ""}${t.amortis ? ` · ${t.amortis > 1 ? `${t.amortis} notes très basses isolées comptées` : "1 note très basse isolée comptée"} à 30 %` : ""}</small></td><td>${t.n}</td><td>${n2(t.ta_moy)} / ${n2(t.pub_moy)}</td><td>${signe(t.ecart)}</td><td>${pct(t.poids)}</td></tr>`).join("")}</table>
    ${x.importance && x.importance !== 1 ? `<p>Ton réglage d'importance « Ce type de film » : ×${n2(x.importance)}.</p>` : ""}
    <p>Un malus s'adoucit quand tu as aussi beaucoup de 8,5+ dans ce type (20 % de 8,5+ : malus divisé par deux). Somme pondérée → <b>${signe(x.c)}</b>.</p>`;
  if (x.famille === "repartition") return `<p>Trois étapes, qui ne changent jamais l'ordre des films :</p><ul>
    <li>la somme des lignes (<b>${n2(x.somme)}</b>) est calquée sur la répartition de tes vraies notes (autant de 8 et de 9, en proportion) ;</li>
    <li>puis l'écart à ta moyenne (${n2(x.ta_moy)}) est amplifié ×${n2(x.contraste || 1)}, vers le haut comme vers le bas (réglable dans Réglages → Tes notes : cohérence, égalités, prédiction) ;</li>
    <li>enfin, au-dessus de ${n2((x.haut || [8.2])[0])}, l'écart est encore étiré ×${n2((x.haut || [0, 1.6])[1])} pour les films qui se détachent.</li></ul>
    <p>Résultat : <b>${S.fmtNote(p.pred)}</b> → <b>${signe(x.c)}</b>.</p>`;
  if (x.n != null && x.ta_moy != null) return `<ul>${part(x)}</ul>`;
  if (x.famille === "affinite") return `<p>Sur ce type de films (même genre, réalisateur, époque, pays ou langue), tes notes collent mieux à ${x.id === "imdb" ? "IMDb" : "Letterboxd"} qu'à la moyenne des deux. La base (${p.imdb != null ? `IMDb ${n2(p.imdb)}` : ""}${p.lb != null ? `, Letterboxd ${n2(p.lb)} → ${n2(p.lb * 2)}/10` : ""}) est donc déplacée de <b>${signe(x.c)}</b> vers cette plateforme.</p>`;
  if (x.famille === "facon" && x.id === "etirement") return `<p>Tes notes s'écartent plus que celles du public : quand le public monte d'un point, tu montes en moyenne de <b>${n2(x.pente)}</b>.
    Concrètement, d'après tes films : ${(x.exemples || []).map(([pub, toi]) => `public ${n2(pub)} → toi ${S.fmtNote(toi)}`).join(" · ")}.
    Ici le public est à ${n2(x.public)} (ta moyenne de public : ${n2(x.pub_moy)}) → <b>${signe(x.c)}</b>. La base IMDb/Letterboxd n'est pas retouchée : c'est une ligne à part.</p>`;
  if (x.famille === "facon") return `<p>Sur tes films, tu mets en moyenne <b>${n2(x.ta_moy)}</b> et le public <b>${n2(x.pub_moy)}</b>. Une fois tout le reste pris en compte, ton décalage propre vaut <b>${signe(x.c)}</b>, sur tous les films.
    Cette ligne évite que ce décalage aille se cacher dans « anglais » ou « long métrage ».</p>`;
  if (x.famille === "amplif") return `<p>Mesuré sur tes notes passées (chaque film prédit sans sa propre note) : quand la somme s'éloigne d'1 point de ta moyenne (${n2(x.ta_moy)}) ${x.id === "haut" ? "vers le haut" : "vers le bas"}, tu t'en éloignes en réalité de <b>${n2(x.facteur)}</b> point.
    La somme donne ${n2(x.somme)}, l'écart à ta moyenne est donc multiplié par ${n2(x.facteur)} → <b>${signe(x.c)}</b>. Jamais de recentrage : ce facteur ne descend pas sous 1.</p>`;
  if (x.famille === "ami") return `<p>${esc(x.nom)} l'a noté <b>${S.fmtNote(x.note)}</b>, alors que sa moyenne est de <b>${n2(x.moy)}</b> : ${x.note >= x.moy ? "au-dessus de sa moyenne" : "sous sa moyenne"}.
    Sur ${S.pluriel(x.n, "titre")} en commun, et surtout sur ces genres-là, quand ${esc(x.nom)} s'écarte de sa moyenne d'un point, tu t'écartes de ta prédiction de <b>${n2(x.accord)}</b> point${Math.abs(x.accord) >= 2 ? "s" : ""} ${x.accord < 0 ? "(dans l'autre sens : vos goûts s'opposent ici)" : ""}. → <b>${signe(x.c)}</b>.</p>`;
  if (x.famille === "coeurs") return `<p>Parmi les films qui lui ressemblent le plus (mêmes personnes, thèmes, saga), beaucoup sont tes 9, tes 10 ou tes coups de cœur :
    ${(x.films || []).map(f => `${esc(f.t)}${f.note != null ? ` (${S.fmtNote(f.note)})` : ""}`).join(", ")}. Plus la part de coups de cœur autour de lui dépasse ton habitude, plus le bonus monte ; son poids est appris sur tes notes → <b>${signe(x.c)}</b>.</p>`;
  if (x.famille === "conseil") return `<p>${esc(x.id)} t'a conseillé ${S.pluriel(x.n, "film")} que tu as vus : tu leur as mis <b>${n2(x.ta_moy)}</b> en moyenne, le public <b>${n2(x.pub_moy)}</b>. Avec la confiance (${pct(x.confiance)}), ses conseils valent <b>${signe(x.c)}</b>.</p>`;
  if (["semblables", "synopsis", "reco_vers", "reco_de"].includes(x.famille)) return `<p>${x.famille === "synopsis" ? "Les films dont le résumé partage le plus de mots rares avec celui-ci" : x.famille === "semblables" ? "Les films qui partagent le plus de personnes, de thèmes et de sagas avec celui-ci" : x.famille === "reco_vers" ? "Les films que tu as vus et qui recommandent celui-ci (TMDB, IMDb, Letterboxd)" : "Les films que celui-ci recommande et que tu as vus"} :
    ${(x.films || []).map(f => `${esc(f.t)}${f.note != null ? ` (${S.fmtNote(f.note)})` : ""}`).join(", ")}. Tu les as ${x.c > 0 ? "plus" : "moins"} aimés que ce que le reste du calcul prévoyait ; le poids de ce signal est appris sur tes notes → <b>${signe(x.c)}</b>.</p>`;
  if (x.famille === "suivis") return `<p>Ce que tes amis Silencio et les gens que tu suis sur Letterboxd pensent de ce genre de films, même ceux qu'ils n'ont pas notés ici. Chacun compte selon son accord avec toi sur les films que vous avez vus tous les deux : ceux qui ne te ressemblent pas ne comptent pas. Plafonné à ±0,45.</p>
    <table class="pr-types"><tr><th>Type</th><th>Notes</th><th>Personnes</th><th>Écart</th></tr>${(x.types || []).map(t => `<tr><td>${esc(nomTrait(t))}</td><td>${t.n}</td><td>${t.qui}</td><td>${signe(t.ecart)}</td></tr>`).join("")}</table>`;
  if (x.famille === "priorites") return `<p>Ce que tu as choisi de privilégier (Réglages › Tes notes › Priorités) et les films marqués « Je cherche des films dans ce genre ». Ce n'est pas appris : un coup de pouce que tu règles toi-même.</p>
    <ul>${(x.parts || []).map(d => `<li>${esc(d.lib)} : <b>${signe(d.c)}</b></li>`).join("")}</ul>`;
  if (x.famille === "ia") return `<p>Des arbres de décision entraînés sur ce qui restait d'erreur après tout le reste (notes du public, durée, année, genres, langue…). Ils captent des combinaisons que les lignes ci-dessus ne voient pas → <b>${signe(x.c)}</b>.</p>`;
  return "";
};
function predictionFiche(vue, cle, t) {
  const z = $("[data-prediction]", vue);
  const note = t && t.note != null;
  if (!z && !note) return;
  S.api("/api/prediction/" + cle).then(p => {
    if (!vue.isConnected || p.indispo || p.peu != null) {
      if (z && p.peu != null) { z.hidden = false; z.innerHTML = `<h2>Ta note prédite</h2><p class="mini discret">Note encore ${10 - p.peu} titre${10 - p.peu > 1 ? "s" : ""} pour que Silencio puisse prédire tes notes.</p>`; }
      return;
    }
    S.versionModele(p.mv);
    if (note && p.avant != null) {
      const zn = $(".ff-note", vue);
      if (zn && !$(".ff-avant", zn)) zn.insertAdjacentHTML("beforeend", `<p class="ff-avant" title="Prédiction calculée sans ta note">prédit <b>${S.fmtNote(p.avant)}</b></p>`);
    }
    if (!z) return;
    if (!note) S.complements[cle] = Object.assign(S.complements[cle] || {}, { pred: p.pred });     // la même note sur les affiches
    const pos = p.pourquoi.filter(x => x.c > 0), neg = p.pourquoi.filter(x => x.c < 0);
    const max = Math.max(...p.pourquoi.map(x => Math.abs(x.c)), 0.3);
    const ligne = x => { const sous = sousTrait(x), det = detailCalcul(x, p);
      const tete = `<span class="pr-v">${signe(x.c)}</span><span class="pr-n">${esc(nomTrait(x))}${sous ? `<small>${esc(sous)}</small>` : ""}</span><i class="pr-b"><u style="width:${Math.round(Math.abs(x.c) / max * 100)}%"></u></i>`;
      return det ? `<details class="pr-l ${x.c > 0 ? "plus" : "moins"}"><summary>${tete}</summary><div class="pr-calc">${det}</div></details>` : `<div class="pr-l ${x.c > 0 ? "plus" : "moins"}"><div class="pr-ligne">${tete}</div></div>`; };
    const somme = l => l.reduce((a, x) => a + x.c, 0);
    const reste = Math.round((p.pred - p.base - somme(p.pourquoi)) * 100) / 100;
    const pubs = [p.imdb != null ? `<span>IMDb <b>${n2(p.imdb)}</b></span>` : "", p.lb != null ? `<span>Letterboxd <b>${n2(p.lb)}</b><small> (${n2(p.lb * 2)}/10)</small></span>` : "", p.tmdb != null ? `<span>TMDB <b>${n2(p.tmdb)}</b></span>` : ""].filter(Boolean).join("");
    z.hidden = false;
    if (note) z.classList.add("pr-vu");
    z.innerHTML = `${note ? `<details class="pr-replie"><summary><h2>Pourquoi ${S.fmtNote(p.avant ?? p.pred)} ?</h2></summary>` : ""}<h2${note ? " hidden" : ""}>Ta note prédite</h2>
      <div class="pr-tete"><b class="pr-note">${S.fmtNote(p.pred)}</b><div class="pr-pubs">${pubs || `<span class="discret">Pas encore de note du public</span>`}${p.coeur != null ? `<span class="pr-coeur">${S.ICONES.coeur} coup de cœur probable : <b>${pct(p.coeur)}</b></span>` : ""}</div></div>
      ${p.estime ? `<details class="pr-l pr-estime"><summary class="mini">Départ estimé : <b>${n2(p.base)}</b>, la note probable du public d'après ce qu'on sait du film</summary><div class="pr-calc"><table class="pr-types"><tr><th>D'après</th><th>Films</th><th>Public</th><th>Poids</th></tr>${(p.sources || []).map(y => `<tr><td>${esc(y.nom || nomSimple(y.famille, y.id, y.nom))}<small>${FAM[y.famille] || ""}</small></td><td>${y.n}</td><td>${n2(y.moy)}</td><td>${pct(y.poids)}</td></tr>`).join("")}</table></div></details>` : ""}
      ${p.fiabilite ? `<p class="pr-fiab">Fiabilité <b>${{ elevee: "élevée", moyenne: "moyenne", faible: "faible" }[p.fiabilite.niveau]}</b>${p.fiabilite.erreur != null ? ` (sur tes films à ce niveau, écart moyen de ±${n2(p.fiabilite.erreur)})` : ""} : ${[p.fiabilite.realisateur >= 0.5 ? "réalisateur bien connu" : p.fiabilite.realisateur > 0 ? "réalisateur peu vu" : "réalisateur jamais vu", p.fiabilite.personnes ? `${S.pluriel(p.fiabilite.personnes, "personne")} que tu connais` : "", p.fiabilite.types >= 2 ? "type de film bien connu" : "type de film peu vu", p.fiabilite.amis ? `${S.pluriel(p.fiabilite.amis, "ami")} l'${p.fiabilite.amis > 1 ? "ont" : "a"} noté` : "", p.fiabilite.estime ? "note du public estimée" : ""].filter(Boolean).join(", ")}.</p>` : ""}
      <p class="pr-somme mini">Départ ${p.estime ? "estimé " : ""}<b>${n2(p.base)}</b>${p.imdb != null && p.lb != null ? " (moyenne IMDb et Letterboxd)" : ""} ${pos.length ? `+ <b>${n2(somme(pos))}</b> de bonus` : ""} ${neg.length ? `− <b>${n2(-somme(neg))}</b> de malus` : ""}${Math.abs(reste) >= 0.05 ? ` ${reste > 0 ? "+" : "−"} ${n2(Math.abs(reste))} de petits effets${p.pred >= 10 || p.pred <= 0.5 ? " et la borne de l'échelle" : ""}` : ""} = <b>${S.fmtNote(p.pred)}</b>.
        <span class="discret">Touche une ligne pour voir son calcul.${p.fiab?.mae != null ? ` En moyenne, Silencio se trompe de ${String(p.fiab.mae).replace(".", ",")} point sur tes ${p.fiab.n} titres notés. <a href="#/stats?o=chiffres#prediction">Fiabilité</a>` : ""}</span></p>
      ${p.pourquoi.length ? `<div class="pr-colonnes">
        <div><h4 class="pr-t">Ce qui fait monter</h4><div class="pr-pourquoi">${pos.map(ligne).join("") || `<p class="mini discret">Rien de notable.</p>`}</div></div>
        <div><h4 class="pr-t">Pourquoi pas plus haut ?</h4><div class="pr-pourquoi">${neg.map(ligne).join("") || `<p class="mini discret">Rien ne tire vers le bas.</p>`}</div></div></div>`
      : `<p class="mini discret">Aucune personne ou genre que tu connais assez pour ajuster : c'est la note du public.</p>`}${note ? "</details>" : ""}`;
    // la même note sur les affiches déjà à l'écran
    if (!note) $$(`.vignette[data-cle="${cle}"] .v-pred`).forEach(e => e.textContent = String(p.pred).replace(".", ","));
  }).catch(() => {});
}

// « Si tu aimes ce film » : recommandations TMDB, IMDb, Letterboxd, classées par ta note prédite
function recosFilm(z, cle, essais = 0) {
  if (!z) return;
  S.api("/api/recos-film/" + cle).then(d => {
    if (!z.isConnected) return;
    (d.r || []).forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a });
    S.primerPred(d.r, d.mv);
    if (d.r?.length) {
      z.hidden = false;
      z.innerHTML = `<div class="section-titre"><h2>Si tu aimes ce film</h2><span class="mini discret">TMDB, IMDb, Letterboxd · classés par ta note prédite</span></div>
        <div class="grille grille-recos">${d.r.map(x => S.vignette(x.cle, { vu: x.vu, info: x.src.join(", ") })).join("")}</div>`;
    }
    if (d.attente && essais < 2) setTimeout(() => recosFilm(z, cle, essais + 1), 8000);
  }).catch(() => {});
}

// ton classement de ce film : parmi tes films de la même année, du même réalisateur, et dans toutes tes notes
function classementFilm(vue, cle, m, t) {
  // sur la moyenne de tes notes détaillées (sinon ta note) ; égalités départagées comme dans tes réglages
  if (!t || S.noteEff(t) == null || !S.base) return;
  const z = $(".ff-note", vue); if (!z) return;
  const tous = Object.entries(S.vivants(S.moi.titres)).filter(([c, x]) => S.noteEff(x) != null && c[0] === cle[0]).map(([c]) => c);
  const rang = l => { const tri = [...l].sort((a, b) => S.comparerNotes(a, b)); return { r: tri.indexOf(cle) + 1, n: tri.length }; };
  const memeAn = m.a ? tous.filter(c => (S.info(c) || {}).a === m.a) : [];
  const reals = m.re || m.eq?.real || [];
  const memeReal = reals.length ? tous.filter(c => ((S.info(c) || {}).re || (S.info(c) || {}).eq?.real || []).some(id => reals.includes(id))) : [];
  const g = rang(tous), pct = Math.max(1, Math.ceil(g.r / g.n * 100));
  const bouts = [];
  if (memeAn.length > 2) { const x = rang(memeAn); bouts.push(`<b>${x.r}</b>/${x.n} · ${m.a}`); }
  if (memeReal.length > 1) { const x = rang(memeReal); bouts.push(`<b>${x.r}</b>/${x.n} · ${S.base.pers?.[reals[0]]?.n ? esc(S.base.pers[reals[0]].n.split(" ").slice(-1)[0]) : "réal."}`); }
  if (g.n >= 20) bouts.push(`top ${pct} %`);
  const ancien = $(".ff-rang", z); if (ancien) ancien.remove();
  if (bouts.length) z.insertAdjacentHTML("beforeend", `<p class="ff-rang" title="Ton classement (${S.moyenneDetail(t.detail) != null ? "moyenne de tes notes détaillées" : "ta note"}) : dans l'année, chez ce réalisateur, parmi tous tes ${cle[0] === "t" ? "séries" : "films"}">${bouts.join("<i>·</i>")}</p>`);
}

// ------------------------------------------------------------------ notes détaillées, modifiables d'un coup depuis la fiche
S.editerDetail = (cle, m) => {
  const t = S.monTitre(cle), detail = Object.assign({}, t.detail || {});
  const crit = S.criteresDe(m, detail);
  const corps = el(`<div class="edit-detail"><p class="mini discret" style="margin-top:0">Touche une note pour la changer, le nom d'un critère pour ne pas le noter sur ce film.</p><div class="mini-notes" data-mn></div><p class="det-moy-live" data-moy></p>
    <div class="crit-ajout"><button type="button" class="lien" data-ajout>+ Ajouter un critère</button><div data-choix class="cache"></div></div></div>`);
  const mo = S.ouvrirModale({ titre: "Notes détaillées", corps, pied: `<button class="bouton principal" data-ok>Enregistrer</button>` });
  const moy = () => { const v = S.moyenneDetail(detail); $("[data-moy]", corps).innerHTML = v != null ? `Moyenne <b>${S.fmtNote(Math.round(v * 10) / 10)}</b>${t.note != null ? ` · ta note ${S.fmtNote(t.note)}` : ""}` : ""; };
  const peindre = () => {
    $("[data-mn]", corps).innerHTML = crit.actifs.map(k => `<button type="button" class="mn-lib ${detail[k] === 0 ? "exclu" : ""}" data-exclu="${esc(k)}">${esc(S.libCritere(k))}</button><div class="points10 ${detail[k] === 0 ? "exclu" : ""}" data-d="${esc(k)}">${Array.from({ length: 10 }, (_, i) => `<button type="button" class="${(detail[k] || 0) >= i + 1 ? "ok" : ""}" data-v="${i + 1}">${i + 1}</button>`).join("")}</div>`).join("");
    $$("[data-d]", corps).forEach(g => $$("button", g).forEach(b => b.onclick = () => { const k = g.dataset.d, v = +b.dataset.v; detail[k] = detail[k] === v ? null : v; peindre(); }));
    $$("[data-exclu]", corps).forEach(b => b.onclick = () => { const k = b.dataset.exclu; detail[k] = detail[k] === 0 ? null : 0; peindre(); });
    moy();
  };
  $("[data-ajout]", corps).onclick = () => {
    const z = $("[data-choix]", corps); z.classList.toggle("cache");
    const dispo = [...crit.suggeres, ...S.CRITERES_TOUS.map(x => x[0]).filter(k => !crit.actifs.includes(k) && !crit.suggeres.includes(k))];
    z.innerHTML = `<div class="aj-tags">${dispo.map(k => `<button type="button" data-c="${k}">${esc(S.libCritere(k))}</button>`).join("")}<button type="button" data-perso>Autre…</button></div>`;
    $$("[data-c]", z).forEach(b => b.onclick = () => { crit.actifs.push(b.dataset.c); z.classList.add("cache"); peindre(); });
    $("[data-perso]", z).onclick = () => { const n = (prompt("Nom du critère (ex. « Scène finale »)") || "").trim().slice(0, 40); if (n) { crit.actifs.push("perso:" + n); z.classList.add("cache"); peindre(); } };
  };
  $("[data-ok]", mo).onclick = async () => {
    const propre = Object.fromEntries(Object.entries(detail).filter(([, v]) => v != null));
    await S.agir("titre", { cle, champs: { detail: propre } }, { toast: "Notes détaillées enregistrées" });
    S.fermerModale();
  };
  peindre();
};

// ------------------------------------------------------------------ les comptes que tu suis sur Letterboxd
// Lu seulement quand tu ouvres la page : Silencio le demande à l'extension Silencio Sync, qui va lire Letterboxd.
S.etoilesLb = n => n ? "★".repeat(Math.floor(n)) + (n % 1 ? "½" : "") : "";
function amisLb(z, cle, t) {
  if (!z) return;
  let essais = 0;
  // v49 : tes amis Silencio aussi, avec leur photo (la note sur 10 devient des étoiles sur 5, comme Letterboxd)
  const sil = Object.entries(S.amis || {}).map(([id, a]) => { const x = (a.titres || {})[cle];
    if (!x || x.x || (!x.vu && x.note == null)) return null;
    return { source: "silencio", u: id, nom: a.profil?.nom || id, avatar: S.photoDe(id), note: x.note != null ? Math.round(x.note) / 2 : null, coeur: !!x.coeur }; }).filter(Boolean);
  const avatar = a => a.avatar ? `<img src="${esc(a.avatar)}" alt="" loading="lazy">` : `<span class="lb-ini">${esc((a.nom || "?")[0])}</span>`;
  // comme sur Letterboxd : les visages en grille, la note en étoiles dessous ; puis leurs critiques
  const peindre = r => {
    const amis = [...sil, ...(r.amis || []).filter(a => !sil.some(s2 => s2.nom === a.nom))], crit = r.critiques || [];
    if (!amis.length && !crit.length) {
      if (r.attente) { z.hidden = false; z.innerHTML = `<h2>Tes amis Letterboxd</h2><p class="mini discret">Lecture de Letterboxd par l'extension…</p>`; return; }
      z.hidden = true; return;
    }
    const notes = amis.map(a => a.note).filter(Boolean);
    const moy = notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : null;
    const tri = [...amis].sort((a, b) => (b.note || 0) - (a.note || 0));
    z.hidden = false;
    z.innerHTML = `<div class="lb-tete"><h2>${amis.some(a => a.source !== "lb" && a.source) ? "Tes amis" : "Tes amis Letterboxd"}</h2>${moy != null ? `<span class="lb-moy"><span class="lb-note">${S.etoilesLb(Math.round(moy * 2) / 2)}</span> ${S.fmtNote(Math.round(moy * 20) / 10)}</span>` : ""}</div>
      <div class="lb-grille">${tri.map(a => `<a class="lb-g${a.source === "silencio" ? " lb-sil" : ""}" href="${a.source === "silencio" ? `#/profil/${esc(a.u)}` : a.source === "refract" ? "https://getrefract.app/" : `https://letterboxd.com/${esc(a.u)}/`}"${a.source === "silencio" ? "" : ` target="_blank" rel="noopener"`} title="${esc(a.nom)}"><span class="lb-av">${avatar(a)}</span><span class="lb-note">${a.note ? S.etoilesLb(a.note) : `<em>vu</em>`}</span><span class="lb-icones">${a.coeur ? `<span class="lb-coeur">♥</span>` : ""}${a.critique ? `<span title="A écrit une critique">≡</span>` : ""}${a.revu ? `<span title="Revu">↻</span>` : ""}</span><small>${esc(a.nom)}</small></a>`).join("")}</div>
      ${crit.length ? `<h3 class="lb-h3">Leurs critiques</h3><div class="lb-critiques">${crit.map((c, i) => `<article class="lb-critique"><header><span class="lb-av petit">${avatar(c)}</span><div><span class="lb-qui">Critique de <b>${esc(c.nom)}</b></span><span class="lb-note">${S.etoilesLb(c.note)}</span>${amis.find(a => a.u === c.u)?.coeur ? ` <span class="lb-coeur">♥</span>` : ""}</div>${c.date ? `<time>${S.fmtDateP(c.date)}</time>` : ""}</header>
        ${c.spoiler ? `<button type="button" class="lien" data-spoiler="${i}">Contient des révélations : afficher</button><p class="cache" data-texte="${i}">${esc(c.texte).replace(/\n/g, "<br>")}</p>` : `<p data-texte="${i}" class="${c.texte.length > 420 ? "lb-court" : ""}">${esc(c.texte).replace(/\n/g, "<br>")}</p>${c.texte.length > 420 ? `<button type="button" class="lien" data-tout="${i}">Lire la suite</button>` : ""}`}
        ${c.lien ? `<a class="lb-lire" href="${esc(c.lien)}" target="_blank" rel="noopener">Sur Letterboxd</a>` : ""}</article>`).join("")}</div>` : ""}`;
    $$("[data-spoiler]", z).forEach(b => b.onclick = () => { $(`[data-texte="${b.dataset.spoiler}"]`, z).classList.remove("cache"); b.remove(); });
    $$("[data-tout]", z).forEach(b => b.onclick = () => { $(`[data-texte="${b.dataset.tout}"]`, z).classList.remove("lb-court"); b.remove(); });
  };
  if (sil.length) peindre({});
  const demander = () => S.api("/api/amis-lb/" + cle).then(r => {
    if (r.indispo || !z.isConnected) { if (r.indispo && !sil.length) z.hidden = true; return; }
    if (r.histo && S.histoLb) S.histoLb(cle, r.histo);
    peindre(r);
    if (r.attente && essais++ < 30) {
      if (essais === 1) window.dispatchEvent(new Event("silencio-amis"));        // l'extension de ce Firefox, tout de suite
      setTimeout(demander, essais < 6 ? 3000 : 6000);
    }
  }).catch(() => {});
  demander();
}
})();
