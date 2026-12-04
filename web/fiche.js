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
  const bloc = (titre, l, etat) => !l.length ? "" : `<h3 class="palm-t">${titre}</h3>${Object.entries(groupe(l)).map(([c, ps]) => `<div class="palm-c"><b>${esc(c)}</b>${ps.map(p => `<div class="palm-l">${S.ICONE_STATUETTE(etat)}<span>${esc(p.prix)}${p.annee ? ` <em>${p.annee}</em>` : ""}</span></div>`).join("")}</div>`).join("")}`;
  const pers = Object.entries(r.personnes || {});
  return bloc("Récompenses", r.gagnes, "gagne") + bloc("Nominations", r.nominations, "nomme") + (pers.length ? `<h3 class="palm-t">Pour ce film</h3>${pers.map(([id, e]) => {
    const p = S.base?.pers?.[id]; const nom = p?.n || document.querySelector(`.ff a[href="#/personne/${id}"] b, .ff a[href="#/personne/${id}"]`)?.textContent || "?";
    return `<div class="palm-c"><b><a href="#/personne/${id}">${esc(nom)}</a></b>${e.gagnes.map(x => `<div>${S.ICONE_STATUETTE("gagne")} ${esc(x.prix)}${x.annee ? ` <em>${x.annee}</em>` : ""}</div>`).join("")}${e.nominations.map(x => `<div>${S.ICONE_STATUETTE("nomme")} nommé : ${esc(x.prix)}${x.annee ? ` <em>${x.annee}</em>` : ""}</div>`).join("")}</div>`;
  }).join("")}` : "");
};
S.ICONE_STATUETTE = etat => `<svg class="statuette ${etat}" viewBox="0 0 12 24" aria-hidden="true"><circle cx="6" cy="3" r="2.4"/><path d="M4 6h4l-.6 7h-.8l.4 6H5l.4-6h-.8z"/><rect x="2.5" y="19.5" width="7" height="3" rx=".5"/></svg>`;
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
      b.className = "statuette-b"; b.title = texte; b.innerHTML = S.ICONE_STATUETTE(etat);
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
    const cles = r.r.map(f => S.retenir({ id: +f.cle.slice(2), title: f.t, name: f.t, original_title: f.o, release_date: f.ds, poster_path: f.af, vote_average: f.vt }, f.cle[0] === "t" ? "tv" : "movie"));
    l.innerHTML = `${r.qui.length ? `<p class="mini discret" style="margin:0 0 8px">Avec ${esc(r.qui.join(", "))}</p>` : ""}<div class="prog-rangee">${cles.map((c, i) => S.vignette(c, { info: par === "themes" ? "" : r.r[i].raison })).join("")}</div>`;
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
  langue: "langue", motcle: "thème", societe: "société", saga: "saga", prix: "prix", duree: "durée", fmt: "format", annee: "année de sortie",
  popularite: "notoriété", format: "film ou série", critere: "tes notes détaillées", semblables: "films qui ressemblent", ami: "ami",
  synopsis: "histoires proches", reco_vers: "recommandé par", reco_de: "recommande", ia: "IA", calibrage: "ta façon de noter" };
const DUREES = { court: "moins d'1 h 25", normal: "1 h 25 à 1 h 55", long: "1 h 55 à 2 h 25", tres_long: "plus de 2 h 25" };
const nomTrait = x => x.famille === "genre" ? (S.GENRES[x.id] || "genre") : x.famille === "pays" ? S.pays(x.id) : x.famille === "langue" ? S.langue(x.id)
  : x.famille === "decennie" ? `années ${String(x.id).slice(2)}` : x.famille === "saga" ? "cette saga" : x.famille === "duree" ? (x.id ? `durée ${DUREES[x.id] || ""}` : "sa durée")
  : x.famille === "annee" ? "son année" : x.famille === "popularite" ? "sa notoriété" : x.famille === "format" ? "film ou série" : x.famille === "fmt" ? ({ long: "long métrage", court: "court métrage", docu: "documentaire", docu_serie: "série documentaire", mini: "mini-série", serie: "série", telefilm: "téléfilm" }[x.id] || "format")
  : x.famille === "critere" ? `ta note ${(S.LIB_CRITERES[x.id] || x.id).toLowerCase()}` : x.famille === "semblables" ? "les films qui y ressemblent"
  : x.famille === "synopsis" ? "les histoires qui y ressemblent" : x.famille === "reco_vers" ? "les films qui le recommandent" : x.famille === "reco_de" ? "les films qu'il recommande"
  : x.famille === "ia" ? "l'IA (combinaisons de tes goûts)" : x.famille === "calibrage" ? (x.prudence ? "prudence : on sait peu de choses" : "recalage sur tes vraies notes")
  : x.famille === "ami" ? x.nom : (x.nom || FAM[x.famille]);
const sousTrait = x => {
  if (x.famille === "critere") return x.via?.length ? `avec ${x.via.join(", ")}` : "";
  if (["semblables", "synopsis", "reco_vers", "reco_de"].includes(x.famille)) return (x.films || []).slice(0, 3).map(f => `${f.t}${f.note != null ? ` (${S.fmtNote(f.note)})` : ""}`).join(", ");
  if (x.famille === "ia") return "arbres de décision entraînés sur tes notes";
  if (x.famille === "ami") return `l'a noté ${S.fmtNote(x.note)}`;
  if (x.roles?.length) return x.roles.map(r => FAM[r]).join(", ") + `, ${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}`;
  if (["motcle", "societe", "prix", "genre", "pays", "langue", "decennie", "saga"].includes(x.famille)) return `${FAM[x.famille]}${x.n ? `, ${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}` : ""}`;
  if (["real", "scen", "acteur", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting", "pers"].includes(x.famille)) return `${FAM[x.famille]}, ${S.pluriel(x.n, "titre")} vu${x.n > 1 ? "s" : ""}`;
  return "";
};
const signe = v => (v > 0 ? "+" : "−") + String(Math.abs(v).toFixed(1)).replace(".", ",");
function predictionFiche(vue, cle, t) {
  const z = $("[data-prediction]", vue);
  const note = t && t.note != null;
  if (!z && !note) return;
  S.api("/api/prediction/" + cle).then(p => {
    if (!vue.isConnected || p.indispo || p.peu != null) {
      if (z && p.peu != null) { z.hidden = false; z.innerHTML = `<h2>Ta note prédite</h2><p class="mini discret">Note encore ${10 - p.peu} titre${10 - p.peu > 1 ? "s" : ""} pour que Silencio puisse prédire tes notes.</p>`; }
      return;
    }
    if (note && p.avant != null) {
      const zn = $(".ff-note", vue); if (!zn || $(".ff-avant", zn)) return;
      const ec = t.note - p.avant;
      zn.insertAdjacentHTML("beforeend", `<p class="ff-avant" title="Prédiction calculée sans ta note">Silencio t'aurait prédit <b>${S.fmtNote(p.avant)}</b>${Math.abs(ec) >= 0.25 ? ` · ${ec > 0 ? "tu as aimé plus" : "tu as aimé moins"} (${signe(ec)})` : " · vu juste"}</p>`);
      return;
    }
    if (!z) return;
    const pos = p.pourquoi.filter(x => x.c > 0), neg = p.pourquoi.filter(x => x.c < 0);
    const max = Math.max(...p.pourquoi.map(x => Math.abs(x.c)), 0.3);
    const ligne = x => { const sous = sousTrait(x); return `<div class="pr-l ${x.c > 0 ? "plus" : "moins"}"><span class="pr-v">${signe(x.c)}</span><span class="pr-n">${esc(nomTrait(x))}${sous ? `<small>${esc(sous)}</small>` : ""}</span><i class="pr-b"><u style="width:${Math.round(Math.abs(x.c) / max * 100)}%"></u></i></div>`; };
    z.hidden = false;
    z.innerHTML = `<h2>Ta note prédite</h2><div class="pr-tete"><b class="pr-note">≈ ${S.fmtNote(p.pred)}</b><p class="mini">${p.public != null ? `Point de départ : <b>${S.fmtNote(p.base)}</b>, d'après le public (${String(p.public).replace(".", ",")}) et ta façon de noter par rapport à lui. Puis chaque signal ajoute ou retire des points, selon le poids qu'il a dans tes notes :` : `Point de départ : ta moyenne, <b>${S.fmtNote(p.base)}</b>.`}
      ${p.fiab?.mae != null ? `<br><span class="discret">En moyenne, Silencio se trompe de ${String(p.fiab.mae).replace(".", ",")} point sur tes ${p.fiab.n} titres notés. <a href="#/stats?o=chiffres#prediction">Fiabilité</a></span>` : ""}</p></div>
      ${pos.length ? `<h4 class="pr-t">Ce qui fait monter</h4><div class="pr-pourquoi">${pos.map(ligne).join("")}</div>` : ""}
      ${neg.length ? `<h4 class="pr-t">Pourquoi pas plus haut ?</h4><div class="pr-pourquoi">${neg.map(ligne).join("")}</div>` : ""}
      ${!p.pourquoi.length ? `<p class="mini discret">Aucune personne ou genre que tu connais assez pour ajuster.</p>` : ""}`;
  }).catch(() => {});
}

// « Si tu aimes ce film » : recommandations TMDB, IMDb, Letterboxd, classées par ta note prédite
function recosFilm(z, cle, essais = 0) {
  if (!z) return;
  S.api("/api/recos-film/" + cle).then(d => {
    if (!z.isConnected) return;
    (d.r || []).forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a });
    if (d.r?.length) {
      z.hidden = false;
      z.innerHTML = `<div class="section-titre"><h2>Si tu aimes ce film</h2><span class="mini discret">TMDB, IMDb, Letterboxd · classés par ta note prédite</span></div>
        <div class="grille grille-recos">${d.r.map(x => S.vignette(x.cle, { sansPred: true, vu: x.vu, badge: x.pred != null ? `≈ ${S.fmtNote(x.pred)}` : undefined, info: x.src.join(", ") })).join("")}</div>`;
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
  const e = n => `${n}<sup>${n === 1 ? "er" : "e"}</sup>`;
  const bouts = [];
  if (memeAn.length > 2) { const x = rang(memeAn); bouts.push(`${e(x.r)} sur ${x.n} de tes films de ${m.a}`); }
  if (memeReal.length > 1) { const x = rang(memeReal); bouts.push(`${e(x.r)} sur ${x.n} de tes films ${S.base.pers?.[reals[0]]?.n ? "de " + esc(S.base.pers[reals[0]].n) : "du même réalisateur"}`); }
  if (g.n >= 20) bouts.push(pct <= 50 ? `top ${pct} % de tes ${cle[0] === "t" ? "séries" : "films"}` : `dans la moitié basse de tes ${cle[0] === "t" ? "séries" : "films"}`);
  const ancien = $(".ff-rang", z); if (ancien) ancien.remove();
  if (bouts.length) z.insertAdjacentHTML("beforeend", `<p class="ff-rang" title="Classé sur ${S.moyenneDetail(t.detail) != null ? "la moyenne de tes notes détaillées" : "ta note"}">${bouts.join(" · ")}</p>`);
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
  const avatar = a => a.avatar ? `<img src="${esc(a.avatar)}" alt="" loading="lazy">` : `<span class="lb-ini">${esc((a.nom || "?")[0])}</span>`;
  // comme sur Letterboxd : les visages en grille, la note en étoiles dessous ; puis leurs critiques
  const peindre = r => {
    const amis = r.amis || [], crit = r.critiques || [];
    if (!amis.length && !crit.length) {
      if (r.attente) { z.hidden = false; z.innerHTML = `<h2>Tes amis Letterboxd</h2><p class="mini discret">Lecture de Letterboxd par l'extension…</p>`; return; }
      z.hidden = true; return;
    }
    const notes = amis.map(a => a.note).filter(Boolean);
    const moy = notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : null;
    const tri = [...amis].sort((a, b) => (b.note || 0) - (a.note || 0));
    z.hidden = false;
    z.innerHTML = `<div class="lb-tete"><h2>Tes amis Letterboxd</h2>${moy != null ? `<span class="lb-moy"><span class="lb-note">${S.etoilesLb(Math.round(moy * 2) / 2)}</span> ${S.fmtNote(Math.round(moy * 20) / 10)} sur 10${t && t.note != null ? ` · toi ${S.fmtNote(t.note)}` : ""}</span>` : ""}</div>
      <div class="lb-grille">${tri.map(a => `<a class="lb-g" href="https://letterboxd.com/${esc(a.u)}/" target="_blank" rel="noopener" title="${esc(a.nom)}"><span class="lb-av">${avatar(a)}</span><span class="lb-note">${a.note ? S.etoilesLb(a.note) : `<em>vu</em>`}</span><span class="lb-icones">${a.coeur ? `<span class="lb-coeur">♥</span>` : ""}${a.critique ? `<span title="A écrit une critique">≡</span>` : ""}${a.revu ? `<span title="Revu">↻</span>` : ""}</span><small>${esc(a.nom)}</small></a>`).join("")}</div>
      ${crit.length ? `<h3 class="lb-h3">Leurs critiques</h3><div class="lb-critiques">${crit.map((c, i) => `<article class="lb-critique"><header><span class="lb-av petit">${avatar(c)}</span><div><span class="lb-qui">Critique de <b>${esc(c.nom)}</b></span><span class="lb-note">${S.etoilesLb(c.note)}</span>${amis.find(a => a.u === c.u)?.coeur ? ` <span class="lb-coeur">♥</span>` : ""}</div>${c.date ? `<time>${S.fmtDateP(c.date)}</time>` : ""}</header>
        ${c.spoiler ? `<button type="button" class="lien" data-spoiler="${i}">Contient des révélations : afficher</button><p class="cache" data-texte="${i}">${esc(c.texte).replace(/\n/g, "<br>")}</p>` : `<p data-texte="${i}" class="${c.texte.length > 420 ? "lb-court" : ""}">${esc(c.texte).replace(/\n/g, "<br>")}</p>${c.texte.length > 420 ? `<button type="button" class="lien" data-tout="${i}">Lire la suite</button>` : ""}`}
        ${c.lien ? `<a class="lb-lire" href="${esc(c.lien)}" target="_blank" rel="noopener">Sur Letterboxd</a>` : ""}</article>`).join("")}</div>` : ""}`;
    $$("[data-spoiler]", z).forEach(b => b.onclick = () => { $(`[data-texte="${b.dataset.spoiler}"]`, z).classList.remove("cache"); b.remove(); });
    $$("[data-tout]", z).forEach(b => b.onclick = () => { $(`[data-texte="${b.dataset.tout}"]`, z).classList.remove("lb-court"); b.remove(); });
  };
  const demander = () => S.api("/api/amis-lb/" + cle).then(r => {
    if (r.indispo || !z.isConnected) { if (r.indispo) z.hidden = true; return; }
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
