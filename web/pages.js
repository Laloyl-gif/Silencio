/* Silencio — pages : choix du profil, accueil, recherche, film / série, personne. */
(function () {
"use strict";
const S = window.Silencio, P = S.pages, G = S.graph, St = S.stats;
const { $, $$, esc, ico, el } = S;
const moyenne = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

// ------------------------------------------------------------------ choisir un titre (pour listes, « Vu en … »)
S.choisirTitre = (cb, titre = "Ajouter un titre") => {
  const corps = el(`<div><input class="champ" type="search" placeholder="Titre…" autocomplete="off"><div class="res-recherche" style="margin-top:10px"></div></div>`);
  S.ouvrirModale({ titre, corps });
  const champ = $("input", corps), res = $(".res-recherche", corps);
  const afficher = cles => { res.innerHTML = cles.map(c => { const m = S.info(c) || {}; return `<div class="ligne" data-cle="${c}">${S.affiche(m, { taille: "w154" })}<div class="corps"><b>${esc(S.nomTitre(m))}</b><span>${m.a || ""}, ${c[0] === "t" ? "Série" : "Film"}</span></div></div>`; }).join(""); $$(".ligne", res).forEach(l => l.onclick = () => { S.fermerModale(); cb(l.dataset.cle); }); };
  champ.oninput = S.debounce(async () => {
    const q = champ.value.trim(); if (!q) return afficher([]);
    const loc = S.rechercheLocale(q, 5); afficher(loc);
    try { const r = await S.rechercheTMDB(q); afficher([...new Set([...loc, ...r.map(x => S.retenir(x)).filter(Boolean)])].slice(0, 12)); } catch { /* hors ligne */ }
  }, 160);
  setTimeout(() => champ.focus(), 80);
};

// ------------------------------------------------------------------ premier lancement : connexion ou création de compte
// Le mot de passe ne quitte pas l'appareil : il sert à chiffrer ta partie privée (et tes clés) sur GitHub.
const CHAMPS_FICHIER = ["nom", "identifiant", "letterboxd_pseudo", "imdb_pseudo", "imdb_watchlist", "refract_cle", "jeton_github"];
function lireFichierCompte(input, form) {
  const f = input.files && input.files[0]; if (!f) return;
  f.text().then(t => {
    let d; try { d = JSON.parse(t); } catch { S.toast("Ce fichier n'est pas un fichier de compte Silencio"); return; }
    let n = 0;
    for (const k of CHAMPS_FICHIER) { const x = form.querySelector(`[name="${k}"]`); if (x && d[k]) { x.value = d[k]; n++; } }
    const plus = form.querySelector("details"); if (plus) plus.open = true;
    S.toast(n ? `${n} champ${n > 1 ? "s" : ""} rempli${n > 1 ? "s" : ""}` : "Rien à remplir dans ce fichier");
  });
}
S.lireFichierCompte = lireFichierCompte;
S.champsRelies = (v = {}) => `
  <label class="etiquette">Pseudo Letterboxd</label><input class="champ" name="letterboxd_pseudo" value="${esc(v.letterboxd_pseudo || "")}" autocomplete="off" spellcheck="false">
  <label class="etiquette">Pseudo IMDb</label><input class="champ" name="imdb_pseudo" value="${esc(v.imdb_pseudo || "")}" autocomplete="off" spellcheck="false">
  <label class="etiquette">Lien de ta watchlist IMDb</label><input class="champ" name="imdb_watchlist" value="${esc(v.imdb_watchlist || "")}" placeholder="https://www.imdb.com/user/…/watchlist" autocomplete="off" spellcheck="false">
  <label class="etiquette">Clé Refract</label><input class="champ" name="refract_cle" type="password" placeholder="rfk_…" autocomplete="off">
  <label class="etiquette">Jeton GitHub</label><input class="champ" name="jeton_github" type="password" placeholder="${S.etat?.appareil?.github?.jeton ? "déjà enregistré sur cet appareil" : "github_pat_…"}" autocomplete="off">`;

P.choixProfil = async (vue, onglet) => {
  document.body.classList.add("sans-profil");
  $("#lateral").style.display = "none"; $("#barre-bas").style.display = "none";
  vue.className = "plein";
  const d = await S.api("/api/profils").catch(() => ({ locaux: [], github: [], twin_picks: [] }));
  if (S.moi) return;
  onglet = onglet || "connexion";
  const e = S.etat || {};
  const sansDepot = !(e.compte && e.compte.depot);
  vue.innerHTML = `<div class="accueil-profil"><div class="boite compte-boite">
    <h1>Silencio</h1><div class="devise">No hay banda. Il n'y a pas d'orchestre.</div>
    <nav class="compte-onglets"><button data-o="connexion" class="${onglet === "connexion" ? "actif" : ""}">Se connecter</button><button data-o="creer" class="${onglet === "creer" ? "actif" : ""}">Créer un compte</button></nav>
    <form data-form autocomplete="on">${onglet === "connexion" ? `
      <label class="etiquette">Identifiant</label><input class="champ" name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label class="etiquette">Mot de passe</label><input class="champ" name="mot_de_passe" type="password" autocomplete="current-password" required>
      <p class="compte-note">Cet appareil restera connecté jusqu'à ce que tu te déconnectes dans Réglages.</p>
      <button class="bouton principal large" type="submit">Se connecter</button>` : `
      <label class="etiquette">Ton prénom</label><input class="champ" name="nom" autocomplete="given-name" required>
      <label class="etiquette">Identifiant</label><input class="champ" name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="lettres, chiffres, tirets" required>
      <label class="etiquette">Mot de passe</label><input class="champ" name="mot_de_passe" type="password" autocomplete="new-password" minlength="10" required>
      <label class="etiquette">Encore une fois</label><input class="champ" name="mot_de_passe2" type="password" autocomplete="new-password" required>
      <p class="compte-note">Garde-le bien : il chiffre ta partie privée et tes clés. Sans lui, personne ne peut les relire, pas même toi.</p>
      <details class="compte-plus"><summary>Comptes reliés (facultatif, modifiables ensuite)</summary>${S.champsRelies()}
        <label class="compte-fichier">Remplir depuis un fichier de compte<input type="file" accept=".json,application/json" data-fichier hidden></label></details>
      <button class="bouton principal large" type="submit">Créer le compte</button>`}
      ${sansDepot ? `<details class="compte-plus"><summary>Dépôt GitHub des profils</summary><input class="champ" name="depot" placeholder="compte/silencio"></details>` : ""}
      <p class="compte-erreur" data-erreur role="alert"></p>
    </form>
    ${d.locaux.length ? `<div class="compte-locaux"><p class="compte-note">Profils sans compte sur cet appareil</p>${d.locaux.map(p => `<button class="choix-profil" data-id="${esc(p.id)}" data-nomp="${esc(p.nom)}">${S.avatar(p.id, p.nom)}<span class="espace"><b>${esc(p.nom)}</b><br><span class="mini discret">${S.pluriel(p.nb, "titre")}</span></span></button>`).join("")}</div>` : ""}
  </div></div>`;
  $$("[data-o]", vue).forEach(b => b.onclick = () => P.choixProfil(vue, b.dataset.o));
  const form = $("[data-form]", vue), err = $("[data-erreur]", vue);
  form.oninput = () => { err.textContent = ""; };
  const fic = $("[data-fichier]", vue); if (fic) fic.onchange = () => lireFichierCompte(fic, form);
  $$(".choix-profil", vue).forEach(b => b.onclick = () => choisir(b.dataset.id, b.dataset.nomp));
  form.onsubmit = async ev => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    err.textContent = "";
    if (onglet === "creer" && v.mot_de_passe !== v.mot_de_passe2) { err.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
    const bouton = form.querySelector("[type=submit]"); bouton.disabled = true; bouton.textContent = onglet === "creer" ? "Création…" : "Connexion…";
    try {
      if (v.depot) await S.post("/api/reglages", { github: { depot: v.depot } });
      delete v.mot_de_passe2; delete v.depot;
      await S.post(onglet === "creer" ? "/api/compte/creer" : "/api/compte/connexion", v);
      entrer();
    } catch (er) {
      err.textContent = er.horsLigne ? "Pas d'Internet : la première connexion sur un appareil en a besoin." : er.message === "inconnu" ? "Silencio a été mis à jour mais tourne encore avec l'ancienne version : ferme-le complètement et relance-le." : er.message;
      bouton.disabled = false; bouton.textContent = onglet === "creer" ? "Créer le compte" : "Se connecter";
    }
  };
  async function choisir(id, nom) {
    try { await S.post("/api/profil/choisir", { id, nom }); entrer(); } catch (er) { err.textContent = er.message; }
  }
  async function entrer() {
    vue.innerHTML = S.chargement();
    await S.chargerEtat();
    document.body.classList.remove("sans-profil");
    $("#lateral").style.display = ""; $("#barre-bas").style.display = "";
    S.chargerBase(true).then(() => S.rafraichir(true)).catch(() => {});
    location.hash = "#/"; S.rafraichir(false);
  }
};

// ------------------------------------------------------------------ tableau de bord : tes derniers films et leur envoi
const PLATS = [["lb", "Letterboxd"], ["imdb", "IMDb"], ["rf", "Refract"], ["tmdb", "TMDB"]];
// l'icône de chaque site (son favicon, chargé depuis le site lui-même) ; sans réseau, ses initiales
const FAVICONS = { lb: "https://letterboxd.com/favicon.ico", imdb: "https://www.imdb.com/favicon.ico", rf: "https://getrefract.app/favicon.ico", tmdb: "https://www.themoviedb.org/favicon.ico" };
const INITIALES = { lb: "LB", imdb: "IM", rf: "RF", tmdb: "TM" };
S.iconePlateforme = (p, nom, e, detail) => `<span class="plo plo-${e}" title="${esc(nom)} : ${ETATS[e] || e}${detail ? " (" + esc(detail) + ")" : ""}"><img src="${FAVICONS[p]}" alt="${esc(nom)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('b'),{textContent:'${INITIALES[p]}'}))"></span>`;
const ETATS = { ok: "envoyé", attente: "en attente", clic: "attend ton clic", erreur: "erreur", off: "non relié", na: "rien à envoyer" };
S.synchroniser = async () => {
  try { await S.post("/api/synchroniser"); S.toast("Synchronisation lancée : Refract et GitHub tout de suite, Letterboxd et IMDb dans la minute"); }
  catch (er) { S.toast(er.message); }
};
async function tableauDeBord(z) {
  let d;
  try { d = await S.api("/api/tableau"); } catch { return; }
  d.r = d.r.slice(0, 3);                                   // 1 à 3 films : de quoi vérifier que la synchro passe
  if (!d.r.length) return;
  z.innerHTML = `<div class="section-titre"><h2>Synchro de tes derniers films</h2><a class="lien" href="#/envois" style="margin-right:16px">Historique</a><button class="lien" data-sync-tout>Synchroniser</button></div>
    <div class="tdb">${d.r.map(x => { const m = S.info(x.cle) || {}; return `<a class="tdb-ligne" href="#/titre/${x.cle}">
      ${S.affiche(m, { taille: "w92" })}
      <div class="tdb-corps"><b>${esc(S.nomTitre(m))}</b>
        <div class="tdb-infos">${S.noteJolie(x.note)}${x.coeur ? S.ICONES.coeur : ""}${x.revu ? S.ICONES.revu : ""}${x.critique ? `<span class="ic-crit ${x.critique_privee ? "privee" : "publique"}" title="Critique ${x.critique_privee ? "privée" : "publique"}">${S.ICONES.critique}</span>` : ""}${x.cinema ? S.ICONES.cinema : ""}<span class="tdb-date">${x.date ? esc(S.fmtDate(x.date, true)) : ""}</span></div>
        <div class="tdb-plats">${PLATS.map(([p, nom]) => { const e = x.plateformes[p] || { e: "na" }; return S.iconePlateforme(p, nom, e.e, e.m); }).join("")}</div>
      </div></a>`; }).join("")}</div>
    <p class="tdb-legende"><span class="pl pl-ok">envoyé</span><span class="pl pl-attente">en attente</span><span class="pl pl-erreur">erreur</span><span class="pl pl-na">rien à envoyer ou non relié</span></p>`;
  $("[data-sync-tout]", z).onclick = async ev => { ev.preventDefault(); await S.synchroniser(); setTimeout(() => tableauDeBord(z), 6000); setTimeout(() => tableauDeBord(z), 75000); };
}

// sorties de la semaine (mercredi → mardi) : ta watchlist d'abord, et ce qui passe dans tes cinémas
async function sortiesSemaine(z) {
  let d;
  try { d = S.memo.semaine && Date.now() - S.memo.semaine.t < 3600e3 ? S.memo.semaine.d : await S.api("/api/semaine"); } catch { return; }
  S.memo.semaine = { t: Date.now(), d };
  if (!d.films.length) return;
  const cles = d.films.map(f => S.retenir({ id: +f.cle.slice(2), title: f.t, original_title: f.o, release_date: f.ds, poster_path: f.af }, "movie"));
  z.innerHTML = `<div class="section-titre"><h2>Sorties de la semaine</h2><span class="mini discret">du ${esc(S.fmtDateP(d.du))} au ${esc(S.fmtDateP(d.au))}</span></div>
    <div class="rangee">${d.films.map((f, i) => S.vignette(cles[i], { info: f.wl ? "Dans ta watchlist" : f.ici ? `Au ${f.ici[0]}` : (S.fmtDateP(f.ds) || "") })).join("")}</div>`;
}

// les dernières notes des comptes que tu suis sur Letterboxd (lues par l'extension, toutes les 3 heures au plus)
// tes amis : Letterboxd (par l'extension), Refract (si son API le propose) et Silencio, réunis du plus récent au plus ancien
function itemsAmisSilencio() {
  const depuis = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10), l = [];
  for (const [id, a] of Object.entries(S.amis || {})) {
    const titres = a.titres || {};
    for (const e of Object.values(S.vivants(a.journal))) {
      if (!e.cle || e.prive || !e.date || e.date < depuis) continue;
      const t = titres[e.cle] || {}, note = e.note ?? t.note;
      l.push({ source: "silencio", u: id, nom: a.profil?.nom || id, titre: S.nomTitre(S.info(e.cle) || {}), cle: e.cle, note10: note ?? null,
        coeur: !!t.coeur, revu: !!e.revision, critique: e.critique_privee === false ? (e.critique || "") : "", quand: e.date });
    }
  }
  return l;
}
function filAmis(z, essais = 0) {
  const lb = S.api("/api/amis-lb-fil").catch(() => ({ indispo: true }));
  const rf = S.memo.rfFil ? Promise.resolve(S.memo.rfFil) : S.api("/api/amis-refract-fil").then(r => (S.memo.rfFil = r)).catch(() => ({ indispo: true }));
  Promise.all([lb, rf]).then(([r, rr]) => {
    if (!z.isConnected) return;
    const l = [...(r.indispo ? [] : (r.items || []).map(x => ({ ...x, source: "lb" }))), ...(rr.indispo ? [] : (rr.items || []).map(x => ({ ...x, cle: x.cle || (x.tmdb ? "m:" + x.tmdb : "") }))), ...itemsAmisSilencio()]
      .sort((a, b) => (b.quand || "").localeCompare(a.quand || "")).slice(0, 40);
    if (r.attente && essais === 0) window.dispatchEvent(new Event("silencio-amis"));
    if (r.attente && !l.length && essais < 20) { setTimeout(() => filAmis(z, essais + 1), 6000); return; }
    if (!l.length) return;
    z.hidden = false;
    const SRC = { lb: "Letterboxd", silencio: "Silencio", refract: "Refract" };
    const sources = [...new Set(l.map(x => SRC[x.source]))];
    // comme l'activité de Letterboxd : qui, quelle note, quel film, et sa critique s'il en a écrit une
    const ligne = (x, i) => { const m = x.cle && S.info(x.cle);
      const lien = x.cle ? `#/titre/${x.cle}` : esc(x.lien || "#");
      const aff = m ? S.affiche(m, { taille: "w92" }) : `<div class="affiche">${x.affiche ? `<img loading="lazy" src="${esc(x.affiche)}" alt="" onload="this.classList.add('ok')">` : ""}</div>`;
      const note = x.note10 != null ? `<b class="act-note10">${S.fmtNote(x.note10)}</b>` : `<span class="lb-note">${S.etoilesLb(x.note) || "<em>vu</em>"}</span>`;
      return `<div class="act-ami ${i >= 6 ? "cache" : ""}"><a class="act-aff" href="${lien}" ${x.cle || !x.lien ? "" : `target="_blank" rel="noopener"`}>${aff}</a>
        <div class="act-corps"><div class="act-tete">${(() => { const ph = x.avatar || S.photoDe(x.source === "silencio" ? x.u : null, x.source === "silencio" ? null : x.u);
          return ph ? `<img class="act-pp" src="${esc(ph)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="act-pp vide" style="background:${S.couleurProfil(x.u || x.nom)}">${esc(S.initiales(x.nom))}</span>`; })()}<b>${esc(x.nom)}</b>${note}${x.coeur ? `<span class="lb-coeur">♥</span>` : ""}${x.revu ? `<span class="lb-revu" title="Revu">↻</span>` : ""}${sources.length > 1 ? `<span class="act-src">${SRC[x.source]}</span>` : ""}<time>${esc(S.fmtDateP(x.quand) || "")}</time></div>
        <a class="act-titre" href="${lien}">${esc(x.titre)}${x.annee ? ` <span>${esc(x.annee)}</span>` : ""}</a>
        ${x.critique ? `<p class="act-critique" data-deplier>${esc(x.critique)}</p>` : ""}</div></div>`; };
    z.innerHTML = `<div class="section-titre"><h2>Dernières notes de tes amis</h2><span class="mini discret">${esc(sources.join(", "))}</span></div>
      <div class="act-amis">${l.map(ligne).join("")}</div>${l.length > 6 ? `<button class="lien plus-grille-b" data-plus-amis>Afficher plus (${l.length - 6})</button>` : ""}`;
    const b = $("[data-plus-amis]", z); if (b) b.onclick = () => { $$(".act-ami.cache", z).forEach(x => x.classList.remove("cache")); b.remove(); };
    $$("[data-deplier]", z).forEach(p => p.onclick = () => p.classList.toggle("ouvert"));
  });
}

// au cinéma : ce qui passe cette semaine dans tes cinémas proches (ta watchlist d'abord, puis ce que tu n'as pas vu)
async function auCinema(z) {
  let d;
  try { d = S.memo.auCine && Date.now() - S.memo.auCine.t < 30 * 60e3 ? S.memo.auCine.d : await S.api("/api/aucinema"); } catch { return; }
  S.memo.auCine = { t: Date.now(), d };
  const l = d.r.slice(0, 18);
  if (!l.length || !z.isConnected) return;
  const auj = S.aujourdhui(), dem = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const quand = x => `${x.date === auj ? "Auj." : x.date === dem ? "Demain" : S.fmtDateP(x.date)} ${x.h.replace(":", "h")}${x.imax ? " IMAX" : ""}${x.v ? " " + x.v : ""}`;
  const cinemas = [...new Set(l.flatMap(f => f.cinemas))];
  z.hidden = false;
  z.innerHTML = `<div class="section-titre"><h2>Au cinéma</h2><span class="mini discret">${esc(cinemas.join(", "))}</span></div>
    <div class="rangee">${l.map(f => { const c = f.cle ? S.retenir({ id: +f.cle.slice(2), title: f.t, original_title: f.o, release_date: f.ds, poster_path: f.af }, "movie") : null;
      const info = `${f.wl ? "Watchlist · " : f.vu ? "Déjà vu · " : ""}${quand(f.prochaine)}${cinemas.length > 1 ? ` · ${f.prochaine.cinema.split(" ")[0]}` : ""}`;
      return c ? S.vignette(c, { info }) : `<div class="vignette"><div class="affiche"></div><div class="legende"><b>${esc(f.t)}</b><span>${esc(info)}</span></div></div>`; }).join("")}</div>`;
  if (S.ranger) S.ranger(z);
}

// ------------------------------------------------------------------ accueil
const bonjour = () => { const h = new Date().getHours(); return h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir"; };
S.prochainEpisode = (cle) => {
  const m = S.info(cle); const s = S.moi.series?.[cle];
  if (!m?.sa || !s || s.x) return null;
  const vus = new Set(s.episodes || []);
  const auj = S.aujourdhui();
  for (const [n, nb, date] of m.sa) {
    if (!n) continue;
    for (let e = 1; e <= nb; e++) if (!vus.has(`${n}x${e}`)) {
      if (m.pr && (n > m.pr[0] || (n === m.pr[0] && e >= m.pr[1]))) return { s: n, e, date: m.pr[2], futur: true };
      if (date && date > auj) return { s: n, e, date, futur: true };
      return { s: n, e };
    }
  }
  return m.pr ? { s: m.pr[0], e: m.pr[1], date: m.pr[2], futur: true } : null;
};
P.accueil = async (vue) => {
  const moi = S.moi;
  const journal = Object.entries(S.vivants(moi.journal)).map(([id, e]) => ({ id, ...e })).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.maj || 0) - (a.maj || 0));
  const auj = S.aujourdhui(), an = auj.slice(0, 4), md = auj.slice(5);
  const ceJour = journal.filter(e => e.date && e.date.length === 10 && e.date.slice(5) === md && !e.date.startsWith(an) && !e.approx);
  const wl = Object.entries(S.vivants(moi.watchlist)).sort(S.trierWatchlist).map(([c]) => c);
  const enCours = Object.entries(S.vivants(moi.series)).filter(([c, s]) => (s.episodes || []).length).sort((a, b) => (b[1].derniere || b[1].maj || 0) - (a[1].derniere || a[1].maj || 0)).map(([c]) => ({ c, p: S.prochainEpisode(c) })).filter(x => x.p).slice(0, 8);
  const e = S.etat;
  const duree = c => { const m = S.info(c) || {}; return m.ty === "t" ? (m.dep ? `${m.dep} min / ép.` : "Série") : S.duree(m.r) || ""; };
  vue.innerHTML = `
    <div class="entete bonjour"><h1>${bonjour()}, <i>${esc(moi.profil.nom.split(" ")[0])}</i></h1>
      <nav class="liens-tete tel"><a href="#/notifs">Notifications${e.notifs ? ` <b>${e.notifs}</b>` : ""}</a><a href="#/reglages">Réglages</a></nav></div>
    <div class="recherche-accueil"><input type="search" placeholder="Un film, une personne, ou « vus au cinéma en 2025 notés 8+ »" autocomplete="off" enterkeyhint="search" data-recherche><a class="lien rech-avancee" href="#/avancee">Recherche avancée</a></div>
    <div data-resultats class="cache"></div>
    <div data-blocs>
    ${journal.length ? `<div class="section" data-tableau></div>` : ""}
    <div class="section" data-alertes-pred hidden></div>
    <div class="section" data-avec-toi hidden></div>
    <div class="section" data-fil-amis hidden></div>
    <div class="section" data-anniv hidden></div>
    <div class="section" data-au-cine hidden></div>
    ${wl.length ? `<div class="section"><div class="section-titre"><h2>Watchlist</h2><button class="lien" data-tirage>Au hasard</button><a class="lien" href="#/watchlist" style="margin-left:16px">Watchlist</a></div><div class="rangee">${wl.slice(0, 14).map(c => S.vignette(c, { info: duree(c) })).join("")}</div></div>` : ""}
    ${journal.length ? `<div class="section"><div class="section-titre"><h2>Derniers vus</h2><a class="lien" href="#/journal">Tout le journal</a></div><div class="rangee">${journal.slice(0, 14).map(j => S.vignette(j.cle, { note: j.note })).join("")}</div></div>`
      : `<div class="vide"><b>Ton journal est vide</b>Le bouton + ajoute ton premier film.</div>`}
    </div>`;
  const t = $("[data-tirage]", vue); if (t) t.onclick = () => tirage();
  const tb = $("[data-tableau]", vue); if (tb) tableauDeBord(tb);
  filAmis($("[data-fil-amis]", vue));
  if (S.vusAvecToi) S.vusAvecToi($("[data-avec-toi]", vue));
  auCinema($("[data-au-cine]", vue));
  // à surveiller : les films très bien prédits de tes suivis et de tes sagas, annoncés ou qui sortent bientôt
  S.api("/api/alertes-pred").then(d => {
    const z = $("[data-alertes-pred]", vue); if (!z || !d.r?.length) return;
    (d.r || []).forEach(x => { S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a }; });
    S.primerPred(d.r, d.mv);
    z.hidden = false;
    z.innerHTML = `<div class="section-titre"><h2>À surveiller</h2><a class="lien" href="#/decouvrir/predites?liste=avenir">À venir</a></div>
      <div class="rangee">${d.r.map(x => S.vignette(x.cle, { info: `${x.alerte === "annoncé" ? "Annoncé" : "Sort"}${x.ds ? " le " + S.fmtDateP(x.ds) : ""} · ${(x.pour || [])[0] || ""}` })).join("")}</div>`;
  }).catch(() => {});
  // recherche en haut : les résultats remplacent les blocs pendant qu'on tape
  const champ = $("[data-recherche]", vue), res = $("[data-resultats]", vue), blocs = $("[data-blocs]", vue);
  const chercher = S.debounce(async () => {
    const q = champ.value.trim();
    res.classList.toggle("cache", !q); blocs.classList.toggle("cache", !!q);
    if (!q) { recentes(); return; }
    const sp = S.statsPhrase && S.statsPhrase(q);         // une question de stats : la réponse en tête
    const ph = !sp && S.recherchePhrase && S.recherchePhrase(q);
    // une phrase (« vus au cinéma en 2025 notés 8+ ») : ce que Silencio a compris, au-dessus des résultats habituels
    const blocPhrase = ph && ph.cles.length ? `<div class="phrase"><p class="phrase-compris">${ph.compris.map(c => `<span>${esc(c)}</span>`).join("")}<em>${S.pluriel(ph.cles.length, "titre")}</em></p>
        <div class="grille">${ph.cles.slice(0, 120).map(c => S.vignette(c, { note: ph.notes[c] })).join("")}</div></div>` : "";
    if (sp) { res.innerHTML = `<div data-sp></div>`; S.afficherStatsPhrase($("[data-sp]", res), sp); return; }
    const loc = S.rechercheLocale(q, 4);
    const peindre = (r = []) => {
      // résultats rangés : Films, Séries, Personnes, Tes listes ; ce que tu as vu est marqué
      const titres = [...new Set([...loc, ...r.filter(x => x.media_type !== "person").map(x => S.retenir(x)).filter(Boolean)])].slice(0, 24);
      const films = titres.filter(c => c.startsWith("m:")).slice(0, 12), series = titres.filter(c => c.startsWith("t:")).slice(0, 8);
      const pers = r.filter(x => x.media_type === "person").slice(0, 10);
      const nq = S.normNom(q);
      const listes = Object.entries(S.vivants(S.moi.listes)).filter(([, l]) => S.normNom(l.nom).includes(nq)).slice(0, 5);
      const ligne = c => S.ligneTitre(c, { avant: S.monTitre(c).vu ? `<span class="pastille-vu" title="Vu">Vu</span>` : "" });
      const bloc = (titre, n, html) => n ? `<section class="res-bloc"><h3>${titre} <span>${n}</span></h3>${html}</section>` : "";
      res.innerHTML = blocPhrase
        + bloc("Films", films.length, `<div class="lignes">${films.map(ligne).join("")}</div>`)
        + bloc("Séries", series.length, `<div class="lignes">${series.map(ligne).join("")}</div>`)
        + bloc("Personnes", pers.length, `<div class="res-pers">${pers.map(p => `<a class="personne-v" href="#/personne/${p.id}">${S.portrait(p.profile_path, p.name)}<b>${esc(p.name)}</b><span>${esc(p.known_for_department === "Directing" ? "Réalisation" : p.known_for_department === "Acting" ? "Jeu" : p.known_for_department || "")}</span></a>`).join("")}</div>`)
        + bloc("Tes listes", listes.length, `<div class="lignes">${listes.map(([id, l]) => `<a class="ligne" href="#/liste/${id}"><div class="corps"><b>${esc(l.nom)}</b><span>${S.pluriel((l.items || []).length, "titre")}</span></div></a>`).join("")}</div>`)
        || S.vide("Rien trouvé");
      S.activerGlisse(res);
    };
    peindre();
    try { peindre(await S.rechercheTMDB(q)); } catch { /* hors ligne : tes films seulement */ }
  }, 180);
  champ.oninput = chercher;
  // recherches récentes : affichées quand le champ est vide ; gardées à chaque recherche ouverte
  const recentes = () => {
    const l = S.recherchesRecentes();
    if (champ.value.trim() || !l.length || document.activeElement !== champ) { if (!champ.value.trim()) { res.classList.add("cache"); blocs.classList.remove("cache"); } return; }
    res.classList.remove("cache");
    res.innerHTML = `<div class="recentes"><span class="mini discret">Recherches récentes</span>${l.map(q => `<button class="puce" data-rq="${esc(q)}">${esc(q)}</button>`).join("")}<button class="lien" data-rq-vider>Effacer</button></div>`;
    $$("[data-rq]", res).forEach(b => b.onmousedown = ev => { ev.preventDefault(); champ.value = b.dataset.rq; chercher(); });
    $("[data-rq-vider]", res).onmousedown = ev => { ev.preventDefault(); S.retenirRecherche(null); res.classList.add("cache"); };
  };
  champ.onfocus = recentes;
  champ.onblur = () => setTimeout(() => { if (!champ.value.trim()) { res.classList.add("cache"); blocs.classList.remove("cache"); } }, 150);
  champ.onkeydown = ev => { if (ev.key === "Enter" && champ.value.trim()) S.retenirRecherche(champ.value.trim()); };
  res.addEventListener("click", ev => { if (ev.target.closest("a") && champ.value.trim()) S.retenirRecherche(champ.value.trim()); });
  // anniversaires : les personnes nées ce jour, et les films que tu as vus un jour comme aujourd'hui
  const remplirAnniv = r => {
    const auj = r.filter(p => p.dans === 0);              // seulement ceux dont c'est l'anniversaire aujourd'hui
    const z = $("[data-anniv]", vue);
    if (!z || (!auj.length && !ceJour.length)) return;
    z.hidden = false;
    z.innerHTML = `<div class="section-titre"><h2>Anniversaires</h2></div>
      ${ceJour.length ? `<p class="sous-titre-bloc">Vus un ${esc(jourMois)}</p><div class="rangee">${ceJour.map(j => S.vignette(j.cle, { note: j.note, info: `il y a ${+an - +j.date.slice(0, 4)} an${+an - +j.date.slice(0, 4) > 1 ? "s" : ""}` })).join("")}</div>` : ""}
      ${auj.length ? `${ceJour.length ? `<p class="sous-titre-bloc">Nés un ${esc(jourMois)}</p>` : ""}<div class="rangee rangee-anniv">${auj.slice(0, 12).map(p => `<a class="personne-v anniv" href="#/personne/${p.id}">${S.portrait(p.photo, p.nom)}<b>${esc(p.nom)}</b><span>${p.deces ? `aurait eu ${p.age} ans` : `${p.age} ans`}</span></a>`).join("")}</div>` : ""}`;
    if (S.ranger) S.ranger(z);
  };
  const jourMois = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  if (ceJour.length) remplirAnniv([]);
  if (S.memo.anniv) remplirAnniv(S.memo.anniv); else S.api("/api/anniversaires").then(d => { S.memo.anniv = d.r; remplirAnniv(d.r); }).catch(() => {});
};

// tirage au sort dans la watchlist (ou dans des recos)
function tirage() {
  const wlE = S.vivants(S.moi.watchlist), wl = Object.keys(wlE);
  if (!wl.length) { S.toast("Ta watchlist est vide."); return; }
  const f = S.filtresMemo.tirage = S.filtresMemo.tirage || { type: "", duree: 0, genre: "", plateforme: "", humeur: "", tag: "" };
  const mesPlat = S.reglage("plateformes", []) || [];
  const humeurs = [...new Set(wl.flatMap(c => S.humeursDe(wlE[c])))];
  const tags = [...new Set(wl.flatMap(c => S.monTitre(c).etiquettes || []))];
  const sel = (k, defaut, opts) => `<select class="champ" data-t="${k}">${[["", defaut], ...opts].map(([v, l]) => `<option value="${esc(v)}" ${String(f[k]) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const corps = el(`<div><div class="tirage-f">
    <div class="segments" data-type><button data-v="">Tout</button><button data-v="m">Film</button><button data-v="t">Série</button></div>
    ${sel("duree", "Toutes durées", [[100, "Moins de 1 h 40"], [120, "Moins de 2 h"], [150, "Moins de 2 h 30"]])}
    ${sel("genre", "Tous genres", Object.entries(S.GENRES).filter(([k]) => +k < 10759))}
    ${sel("plateforme", "Partout", [["miens", "Sur mes abonnements"], ...(S.memo.nomsPlat ? mesPlat.map(id => [id, S.memo.nomsPlat[id] || "Plateforme " + id]) : [])])}
    ${humeurs.length ? sel("humeur", "Toutes humeurs", humeurs.map(h => [h, h])) : ""}
    ${tags.length ? sel("tag", "Toutes étiquettes", tags.map(t => [t, t])) : ""}
  </div><div data-res style="margin-top:14px"></div></div>`);
  S.ouvrirModale({ titre: "Tirage au sort", corps, pied: `<button class="bouton principal" data-relancer>Relancer</button>` });
  // les plateformes : il faut savoir où est chaque film (chargé une fois)
  const besoinDispo = () => f.plateforme && !S.memo.dispo;
  if (!S.memo.nomsPlat) S.api("/api/fournisseurs_liste").then(d => {
    S.memo.nomsPlat = Object.fromEntries((d.results || []).map(p => [p.provider_id, p.provider_name]));
    const sp = $("[data-t=plateforme]", corps); if (sp) sp.insertAdjacentHTML("beforeend", mesPlat.map(id => `<option value="${id}">${esc(S.memo.nomsPlat[id] || "Plateforme " + id)}</option>`).join(""));
  }).catch(() => {});
  const tirer = () => {
    const z = $("[data-res]", corps);
    if (besoinDispo()) { z.innerHTML = S.chargement(); S.api("/api/dispo").then(d => { S.memo.dispo = d; tirer(); }).catch(() => { z.innerHTML = S.vide("Hors ligne : impossible de savoir où sont les films"); }); return; }
    const dispo = S.memo.dispo || {};
    const surPlat = c => { const l = dispo[c] || []; return f.plateforme === "miens" ? l.some(id => mesPlat.includes(id)) : l.includes(+f.plateforme); };
    const cands = wl.filter(c => { const m = S.info(c) || {};
      return (!f.type || m.ty === f.type) && (!+f.duree || (m.r && m.r <= +f.duree && m.ty === "m")) && (!f.genre || (m.g || []).includes(+f.genre))
        && (!f.plateforme || surPlat(c)) && (!f.humeur || S.humeursDe(wlE[c]).includes(f.humeur)) && (!f.tag || (S.monTitre(c).etiquettes || []).includes(f.tag)); });
    if (!cands.length) { z.innerHTML = S.vide("Aucun titre ne correspond", "Enlève un critère."); return; }
    const c = cands[Math.floor(Math.random() * cands.length)]; const m = S.info(c) || {};
    const e = wlE[c] || {};
    z.innerHTML = `<p class="mini discret" style="margin:0 0 8px">${S.pluriel(cands.length, "titre possible", "titres possibles")}</p><a class="tirage" href="#/titre/${c}">${m.fd ? `<img class="fond" src="${S.img(m.fd, "w780")}" alt="">` : ""}<div class="flex haut" style="gap:14px">${S.affiche(m, { taille: "w185" }).replace('class="affiche"', 'class="affiche" style="width:110px;flex:none"')}<div><h3>${esc(S.nomTitre(m))}</h3><p class="mini">${[m.a, m.r ? S.duree(m.r) : ""].filter(Boolean).join(" · ")}</p>${S.humeursDe(e).length ? `<p class="mini discret">${esc(S.humeursDe(e).join(", "))}</p>` : ""}${e.note ? `<p class="mini discret">« ${esc(e.note)} »</p>` : ""}</div></div></a>`;
    $("a", z).onclick = () => S.fermerModale(true);
  };
  $$("[data-type] button", corps).forEach(b => { b.classList.toggle("actif", b.dataset.v === f.type); b.onclick = () => { f.type = b.dataset.v; $$("[data-type] button", corps).forEach(x => x.classList.toggle("actif", x === b)); tirer(); }; });
  $$("[data-t]", corps).forEach(x => x.onchange = () => { f[x.dataset.t] = x.value; tirer(); });
  $("[data-relancer]", corps.closest(".modale")).onclick = tirer;
  tirer();
}
S.tirage = tirage;

// ------------------------------------------------------------------ recherche
P.recherche = (vue, args, params) => {
  const etat = S.filtresMemo.recherche = S.filtresMemo.recherche || { q: "", onglet: "tout", res: [] };
  if (params.q && params.q !== etat.q) { etat.q = params.q; etat.res = []; setTimeout(() => $("input", vue)?.dispatchEvent(new Event("input")), 0); }
  vue.innerHTML = `<div class="entete"><h1>Recherche</h1></div>
    <input class="champ" type="search" placeholder="Film, série, personne…" value="${esc(etat.q)}" autocomplete="off" enterkeyhint="search" style="height:48px;font-size:16px">
    <div class="onglets" data-onglets>${[["tout", "Tout"], ["movie", "Films"], ["tv", "Séries"], ["person", "Personnes"]].map(([k, l]) => `<button data-v="${k}" class="${etat.onglet === k ? "actif" : ""}">${l}</button>`).join("")}</div>
    <div data-res></div>`;
  const champ = $("input", vue), zone = $("[data-res]", vue);
  const peindre = () => {
    const res = etat.res.filter(r => etat.onglet === "tout" || r.media_type === etat.onglet);
    if (!etat.q) {
      const reals = new Map(); const doc = S.moi;
      for (const [c] of Object.entries(S.vivants(doc.titres))) for (const id of (S.info(c)?.re || [])) reals.set(id, (reals.get(id) || 0) + 1);
      const fav = Object.entries(S.vivants(doc.favoris));
      zone.innerHTML = `${fav.length ? `<div class="section-titre"><h2>Tes personnes favorites</h2></div><div class="rangee">${fav.map(([id, p]) => `<a class="personne-v" href="#/personne/${id}">${S.portrait(p.photo, p.nom)}${esc(p.nom)}</a>`).join("")}</div>` : ""}
        <div class="section-titre section"><h2>Explorer</h2></div><div class="puces"><a class="puce" href="#/decouvrir/explorer">Explorer par genre, pays, décennie</a><a class="puce" href="#/decouvrir">Pour toi</a><a class="puce" href="#/decouvrir/soir">Ce soir entre amis</a><a class="puce" href="#/decouvrir/palmares">Palmarès</a></div>`;
      return;
    }
    const loc = etat.onglet === "person" ? [] : S.rechercheLocale(etat.q, 4).filter(c => etat.onglet === "tout" || (etat.onglet === "movie" ? c[0] === "m" : c[0] === "t"));
    const titres = res.filter(r => r.media_type !== "person").map(r => S.retenir(r)).filter(c => c && !loc.includes(c));
    const personnes = res.filter(r => r.media_type === "person");
    zone.innerHTML = `${personnes.length && etat.onglet !== "movie" && etat.onglet !== "tv" ? `<div class="rangee" style="margin-bottom:10px">${personnes.slice(0, 12).map(p => `<a class="personne-v" href="#/personne/${p.id}">${S.portrait(p.profile_path, p.name)}${esc(p.name)}<span>${esc({ Directing: "Réalisation", Acting: "Interprétation", Writing: "Scénario", Camera: "Image", Sound: "Musique", Editing: "Montage" }[p.known_for_department] || p.known_for_department || "")}</span></a>`).join("")}</div>` : ""}
      <div class="lignes">${[...loc, ...titres].map(c => S.ligneTitre(c)).join("") || (etat.charge ? S.chargement() : S.vide("Rien trouvé", "Essaie le titre original."))}</div>`;
    S.activerGlisse(zone);
  };
  const chercher = S.debounce(async () => {
    etat.q = champ.value.trim();
    if (!etat.q) { etat.res = []; peindre(); return; }
    etat.charge = true; peindre();
    try { etat.res = await S.rechercheTMDB(etat.q); } catch (e) { if (e.name === "AbortError") return; etat.res = []; if (e.horsLigne) S.toast("Hors ligne : recherche dans tes films seulement"); }
    etat.charge = false; peindre();
  }, 180);
  champ.oninput = chercher;
  $$("[data-onglets] button", vue).forEach(b => b.onclick = () => { etat.onglet = b.dataset.v; $$("[data-onglets] button", vue).forEach(x => x.classList.toggle("actif", x === b)); peindre(); });
  peindre();
  if (matchMedia("(min-width: 900px)").matches || !etat.q) setTimeout(() => champ.focus({ preventScroll: true }), 50);
};

// ------------------------------------------------------------------ page d'un film ou d'une série
P.titre = async (vue, args) => {
  const cle = args[0];
  if (!/^[mt]:\d+$/.test(cle || "")) { vue.innerHTML = S.vide("Titre inconnu"); return; }
  const m0 = S.info(cle) || {};
  const memo = S.memo["titre:" + cle];
  if (!memo) {
    vue.innerHTML = `<div class="titre-page"><div class="fiche"><div class="fiche-fond">${m0.fd ? `<img src="${S.img(m0.fd, "w1280")}" alt="">` : ""}</div><div class="fiche-grille"><div class="cover">${S.affiche(m0, { vt: "affiche-" + cle.replace(":", "-") })}</div><div><span class="pastille-type">${cle[0] === "t" ? "Série" : "Film"}</span><h1>${esc(S.nomTitre(m0))}</h1><div class="vo">${m0.a || ""}</div></div></div></div><div class="titre-corps">${S.chargement()}</div></div>`;
    try {
      S.memo["titre:" + cle] = await S.api("/api/titre/" + cle);
    } catch (e) {
      vue.querySelector(".titre-corps").innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Impossible de charger ce titre", e.horsLigne ? "Cette fiche n'a jamais été ouverte : il faut Internet la première fois." : esc(e.message));
      return;
    }
    if (location.hash !== "#/titre/" + cle) return;
  }
  rendreTitre(vue, cle, S.memo["titre:" + cle]);
};

function rendreTitre(vue, cle, data) {
  const d = data.d, meta = data.meta || {}, tv = cle[0] === "t";
  const m = Object.assign({}, S.info(cle) || {}, meta, { k: cle, t: d.title || d.name, o: d.original_title || d.original_name, af: d.poster_path, fd: d.backdrop_path });
  if (!S.base?.titres?.[cle]) S.infos[cle] = Object.assign(S.infos[cle] || {}, m);
  const t = S.monTitre(cle), journal = S.journalDe(cle), wl = S.dansWatchlist(cle);
  const date = d.release_date || d.first_air_date || "";
  const reals = tv ? (d.created_by || []) : (d.credits?.crew || []).filter(c => c.job === "Director");
  const duree = tv ? (d.episode_run_time?.[0] ? `${d.episode_run_time[0]} min par épisode` : "") : S.duree(d.runtime);
  const pays = [...new Set((d.production_countries || []).map(p => p.iso_3166_1).concat(tv ? d.origin_country || [] : []))];
  const amis = Object.entries(data.amis || {}).sort((a, b) => (b[1].note ?? -1) - (a[1].note ?? -1));
  const sortieFR = !tv && (d.release_dates?.results || []).find(r => r.iso_3166_1 === "FR")?.release_dates?.find(x => x.type === 3)?.release_date?.slice(0, 10);
  const fourn = data.fournisseurs || {};
  const cast = tv ? (d.aggregate_credits?.cast || []).slice(0, 30) : (d.credits?.cast || []).slice(0, 30);
  const crewBrut = tv ? (d.aggregate_credits?.crew || []).flatMap(c => (c.jobs || []).map(j => ({ ...c, job: j.job }))) : (d.credits?.crew || []);
  const METIERS = [["Director", tv ? "Réalisation (épisodes)" : "Réalisation"], ["Screenplay", "Scénario"], ["Writer", "Scénario"], ["Novel", "Roman"], ["Director of Photography", "Image"], ["Original Music Composer", "Musique"], ["Editor", "Montage"], ["Production Design", "Décors"], ["Costume Design", "Costumes"], ["Sound Designer", "Son"], ["Casting", "Casting"], ["Producer", "Production"]];
  const equipe = {};
  for (const [job, lib] of METIERS) for (const c of crewBrut.filter(x => x.job === job)) { const l = equipe[lib] = equipe[lib] || []; if (!l.some(x => x.id === c.id) && l.length < 3) l.push({ id: c.id, nom: c.name }); }

  const motscles = ((tv ? d.keywords?.results : d.keywords?.keywords) || []).slice(0, 24);
  const ratio = d.budget > 1000 && d.revenue ? d.revenue / d.budget : null;
  const verdict = ratio == null ? null : ratio < 1 ? ["Un échec", "mauvais"] : ratio < 2.5 ? ["Juste rentable", "moyen"] : ratio < 5 ? ["Un succès", "bon"] : ["Un triomphe", "bon"];
  // où le voir : seulement tes abonnements (Réglages → Affichage) ; sinon, gratuit s'il y en a
  const mesPlat = new Set(S.reglage("plateformes", []) || []);
  const chezToi = [...(fourn.flatrate || []), ...(fourn.ads || []), ...(fourn.free || [])].filter((p, i, l) => mesPlat.has(p.provider_id) && l.findIndex(x => x.provider_id === p.provider_id) === i);
  const lienP = p => esc(S.lienPlateforme(p.provider_id, titreRecherche, fourn.link || "#"));
  const titreRecherche = d.title || d.name;
  const vt = "affiche-" + cle.replace(":", "-");
  const annees = date ? date.slice(0, 4) + (tv && d.last_air_date && d.status !== "Returning Series" && d.last_air_date.slice(0, 4) !== date.slice(0, 4) ? "–" + d.last_air_date.slice(0, 4) : "") : "";
  const vuDeja = journal.length || t.vu;
  vue.className = "";
  vue.innerHTML = `<div class="fond-film">${d.poster_path ? `<img src="${S.img(d.poster_path, "w342")}" alt="">` : ""}</div>
  <article class="ff">
    <header class="ff-tete">
      <div class="ff-affiche">${S.affiche(m, { taille: "w500", vt })}</div>
      <div class="ff-titres">
        <h1>${esc(S.nomTitre(m))}</h1>
        ${S.autreTitre(m) ? `<div class="ff-vo">${esc(S.autreTitre(m))}</div>` : ""}
        <div class="ff-ligne">${annees ? `<span>${annees}</span>` : ""}${duree ? `<span>${duree}</span>` : ""}${reals.length ? `<span>${tv ? "créée par " : "de "}${reals.map(r => `<a href="#/personne/${r.id}">${esc(r.name)}</a>`).join(", ")}</span>` : ""}</div>
        <div class="ff-tags ff-defile">${(d.genres || []).map(g => `<a href="#/decouvrir/explorer?genre=${g.id}&type=${tv ? "tv" : "movie"}">${esc(S.GENRES[g.id] || g.name)}</a>`).join("")}</div>
        ${motscles.length ? `<div class="ff-mc" aria-label="Thèmes">${motscles.map(k => `<a class="mc" href="#/motcle/${k.id}">${esc(k.name)}</a>`).join("")}</div>` : ""}
        <div class="ff-notes">${data.imdb ? `<span>${S.LOGOS.imdb}<b>${S.fmtNote(data.imdb[0])}</b></span>` : ""}${d.vote_count ? `<span>${S.LOGOS.tmdb}<b>${S.fmtNote(d.vote_average)}</b></span>` : ""}${data.letterboxd ? `<span title="Note moyenne Letterboxd, sur 5">${S.iconePlateforme("lb", "Letterboxd", "brut")}<b>${String(Math.round(data.letterboxd * 10) / 10).replace(".", ",")}</b><small>sur 5</small></span>` : ""}</div>
      </div>
    </header>
    ${d.hors_ligne ? `<p class="ff-hors-ligne">Hors ligne : fiche simplifiée, gardée sur l'appareil. Tout revient avec le réseau.</p>` : ""}
    <div class="ff-prix" data-prix></div>
    <div class="ff-primes" data-primes hidden></div>
    <section class="ff-cartes">
      <div class="ff-carte ff-note"><div data-anneau></div>
        <div class="ff-detail-moy" data-detail-moy>${(() => { const md = S.moyenneDetail(t.detail); return md != null ? `<b>${S.fmtNote(Math.round(md * 10) / 10)}</b><span>détail</span>` : ""; })()}</div>
        <div class="ff-etats"><button data-etat-vu class="${vuDeja ? "actif" : ""}">${vuDeja ? "Vu" : "Pas vu"}</button><button data-coeur class="${t.coeur ? "actif" : ""}">Coup de cœur</button><button data-modifier-tout>Modifier</button></div></div>
      <div class="ff-boutons"><button data-synopsis>Synopsis</button><button data-palmares-b>Palmarès</button><button data-envie title="Les films qui ressemblent à celui-ci montent dans tes notes prédites">Je cherche des films dans ce genre</button></div>
      ${tv ? `<div class="ff-carte"><span>Épisodes</span><b>${d.number_of_episodes || "–"}</b><small>${S.pluriel(d.number_of_seasons || 0, "saison")}</small></div>` : ""}
      ${d.budget || d.revenue || !tv ? `<div class="ff-carte ff-argent"><div class="ff-argent-l"><div><span>Budget</span><b>${d.budget ? S.argent(d.budget) : "–"}</b></div><div><span>Box-office</span><b>${d.revenue ? S.argent(d.revenue) : "–"}</b></div></div>${ratio != null ? `<div class="ff-jauge ${verdict[1]}"><i style="width:${Math.min(100, ratio / 6 * 100)}%"></i><em style="left:${2.5 / 6 * 100}%"></em></div><small>×${S.fmtNote(Math.round(ratio * 10) / 10)}</small>` : `<small>${d.budget || d.revenue ? "Rentabilité inconnue" : "Pas communiqués"}</small>`}</div>` : ""}
      <div class="ff-carte ff-ou"><span>Sur tes abonnements</span>${chezToi.length ? `<div class="ff-ou-l">${chezToi.map(p => `<a href="${lienP(p)}" target="_blank" rel="noopener" title="${esc(p.provider_name)}"><img src="${S.img(p.logo_path, "w92")}" alt=""><b>${esc(p.provider_name)}</b></a>`).join("")}</div>` : `<small>${mesPlat.size ? "—" : `<a class="lien-souligne" href="#/reglages/affichage">Choisir mes abonnements</a>`}</small>`}</div>
      ${(() => { const det = Object.entries(t.detail || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
        return det.length ? `<div class="ff-carte ff-crit-c"><span>Tes notes détaillées</span><div class="ff-crit-l">${det.slice(0, 8).map(([k, v]) => `<div><em>${esc(S.libCritere(k))}</em><i><u style="width:${v * 10}%"></u></i><b>${v}</b></div>`).join("")}</div></div>` : ""; })()}
    </section>

    <section class="ff-section" data-envoi></section>
    ${!tv ? `<section class="ff-section" data-seances hidden></section>` : ""}
    ${tv ? `<section class="ff-section" data-saisons></section>` : ""}
    ${cast.length ? `<section class="ff-section"><h2>Casting<span class="statuettes-legende" data-legende hidden>${S.ICONE_STATUETTE ? S.ICONE_STATUETTE("gagne") : ""} primé pour ce film · ${S.ICONE_STATUETTE ? S.ICONE_STATUETTE("nomme") : ""} nommé</span></h2><div class="ff-cast">${cast.map(c => `<a href="#/personne/${c.id}"><div class="tete-acteur">${c.profile_path ? `<img loading="lazy" src="${S.img(c.profile_path, "w185")}" alt="">` : `<span>${esc(S.initiales(c.name))}</span>`}</div><b>${esc(c.name)}</b><em>${esc(tv ? (c.roles || []).map(r => r.character).filter(Boolean)[0] || "" : c.character || "")}</em></a>`).join("")}</div></section>` : ""}
    ${Object.keys(equipe).length ? `<section class="ff-section"><h2>Équipe</h2><div class="ff-equipe">${Object.entries(equipe).map(([lib, l]) => `<div><span>${lib}</span>${l.map(p => `<a href="#/personne/${p.id}">${esc(p.nom)}</a>`).join("")}</div>`).join("")}</div></section>` : ""}
    <section class="ff-section"><div class="ff-onglets"><button data-o="toi" class="actif">Toi</button>${amis.length ? `<button data-o="amis">Amis <span>${amis.length}</span></button>` : ""}</div><div data-onglet-toi></div><div data-onglet-amis class="cache"></div></section>
    ${data.collection?.parts?.length > 1 ? (() => { // la saga : combien tu en as vu, et le prochain à voir
      const auj = new Date().toISOString().slice(0, 10);
      const parts = data.collection.parts.filter(p => p.release_date && p.release_date <= auj).sort((a, b) => a.release_date.localeCompare(b.release_date));
      const vus = parts.filter(p => S.monTitre("m:" + p.id).vu || S.monTitre("m:" + p.id).note != null).length;
      const suivant = parts.find(p => !(S.monTitre("m:" + p.id).vu || S.monTitre("m:" + p.id).note != null));
      return `<section class="ff-section"><div class="section-titre"><h2>${esc(data.collection.name)}</h2><span class="mini discret">${vus}/${parts.length}</span></div>
        ${parts.length ? `<i class="pc-barre saga-barre"><u style="width:${Math.round(vus / parts.length * 100)}%"></u></i>` : ""}
        ${suivant && vus ? `<p class="mini" style="margin:6px 0 10px">Suivant : <a href="#/titre/m:${suivant.id}"><b>${esc(suivant.title)}</b></a> (${suivant.release_date.slice(0, 4)})</p>` : ""}
        <div class="prog-rangee">${data.collection.parts.sort((a, b) => (a.release_date || "9").localeCompare(b.release_date || "9")).map(p => S.vignette(S.retenir(p, "movie"), { vu: S.monTitre("m:" + p.id).vu })).join("")}</div></section>`; })() : ""}
    <section class="ff-section" data-prediction hidden></section>
    <section class="ff-section" data-pred-commune hidden></section>
    <section class="ff-section" data-bo hidden></section>
    ${!tv ? `<section class="ff-section" data-repartition hidden></section>` : ""}
    ${!tv ? `<section class="ff-section" data-amis-lb hidden></section>` : ""}
    <section class="ff-section" data-anecdotes hidden></section>
    <section class="ff-section" data-recos-film hidden></section>
    <details class="ff-section ff-tech" data-tech><summary><h2>Fiche technique</h2></summary><dl class="tableau-infos">
      ${date ? `<dt>${tv ? "Première diffusion" : "Sortie"}</dt><dd>${S.fmtDate(date)}</dd>` : ""}${sortieFR && sortieFR !== date ? `<dt>En France</dt><dd>${S.fmtDate(sortieFR)}</dd>` : ""}
      ${tv && d.status ? `<dt>Statut</dt><dd>${esc({ "Returning Series": "En cours", Ended: "Terminée", Canceled: "Annulée", "In Production": "En production" }[d.status] || d.status)}</dd>` : ""}
      ${d.runtime ? `<dt>Durée</dt><dd>${S.duree(d.runtime)}</dd>` : ""}
      ${pays.length ? `<dt>Pays</dt><dd>${pays.map(p => esc(S.pays(p))).join(", ")}</dd>` : ""}
      ${(d.spoken_languages || []).length ? `<dt>Langues</dt><dd>${d.spoken_languages.map(l => esc(l.name || l.english_name)).join(", ")}</dd>` : ""}
      ${d.budget ? `<dt>Budget</dt><dd>${S.argent(d.budget)}</dd>` : ""}${d.revenue ? `<dt>Box-office</dt><dd>${S.argent(d.revenue)}</dd>` : ""}
      ${(d.production_companies || []).length ? `<dt>Production</dt><dd>${d.production_companies.slice(0, 6).map(c => esc(c.name)).join(", ")}</dd>` : ""}
      ${tv && (d.networks || []).length ? `<dt>Chaîne</dt><dd>${d.networks.map(n => esc(n.name)).join(", ")}</dd>` : ""}
      <dt data-tech-imdb hidden></dt></dl></details>

  </article>
  <nav class="barre-film">
    <button class="bouton principal" data-vu>${vuDeja ? "Revu" : "J'ai vu"}</button>
    <button class="texte-action ${wl ? "actif" : ""}" data-wl>${wl ? "Dans ta watchlist" : "Watchlist"}</button>
    <button class="texte-action" data-plus-film>Plus</button>
  </nav>`;
  S.couleurAffiche(d.poster_path);
  document.body.classList.add("avec-barre-film");
  if (d.poster_path) S.couleursAffiche(S.img(d.poster_path, "w92")).then(c => {
    if (!c || !location.hash.includes(cle)) return;
    document.body.style.setProperty("--accent-film", S.accentLisible(c[0]).join(","));
  });
  // ta note : l'anneau, toucher pour noter
  const an = S.anneau(t.note, v => { if (v != null) { const b = $("[data-etat-vu]", vue); if (b) { b.classList.add("actif"); b.textContent = "Vu"; } } S.agir("noter", { cle, note: v }, { toast: v == null ? "Note retirée" : `Noté ${S.fmtNote(v)}`, sansRendu: true }); }, { fenetre: true });
  $("[data-anneau]", vue).append(an);
  $("[data-coeur]", vue).onclick = ev => { const b = ev.currentTarget; const nv = !b.classList.contains("actif"); b.classList.toggle("actif", nv); S.agir("coeur", { cle, val: nv }, { toast: nv ? "Coup de cœur" : "Cœur retiré", sansRendu: true }); };
  $("[data-etat-vu]", vue).onclick = () => S.agir("vu", { cle, val: !vuDeja }, { toast: vuDeja ? "Marqué pas vu" : "Marqué vu" });
  $("[data-vu]", vue).onclick = () => S.ouvrirAjout(cle);
  // « Modifier » : tout d'un coup (ta note, le cœur, les notes détaillées, la séance : date, cinéma, salle, prix, version…)
  $("[data-modifier-tout]", vue).onclick = () => {
    const dernier = [...journal].sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
    if (dernier) S.ouvrirAjout(cle, dernier); else S.ouvrirAjout(cle, null, vuDeja ? { sansDate: true } : {});
  };
  const cc = $(".ff-crit-c", vue); if (cc) cc.onclick = () => S.editerDetail(cle, m);
  $("[data-wl]", vue).onclick = () => S.fenetreWatchlist(cle);

  // les actions moins courantes, dans « Plus » : la barre reste lisible sur téléphone
  $("[data-plus-film]", vue).onclick = () => {
    const mm = S.ouvrirModale({ titre: S.nomTitre(m), corps: `<nav class="menu-tel">
      <a href="#" data-a="liste">Ajouter à une liste</a><a href="#" data-a="partager">Partager une image</a>${!tv ? `<a href="#" data-a="collection">${t.collection ? "Dans ta collection : modifier" : "Ajouter à ta collection"}</a>` : ""}
      <a href="#" data-a="affiche">Choisir l'affiche</a><a href="#" data-a="filmo">Finir la filmo du réalisateur</a>${S.reglage("weather_liste") ? `<a href="#" data-a="wa">Recommander à… (Weather Advice)</a>` : ""}</nav>` });
    $$("[data-a]", mm).forEach(a => a.onclick = ev => {
      ev.preventDefault(); const k = a.dataset.a; S.fermerModale();
      setTimeout(() => {
        if (k === "liste") S.choisirListe(cle);
        if (k === "partager") S.partagerFilm(cle, d, m, { journal, date, tv });
        else if (k === "collection") collection(cle);
        else if (k === "affiche") S.choisirAffiche(cle);
        else if (k === "wa") S.recommanderWA(cle);
        else if (k === "filmo" && reals[0]) S.objectifFilmo({ pid: reals[0].id, nom: reals[0].name, photo: reals[0].profile_path, role: "real" });
      }, 350);
    });
  };
  // v50 : « Je cherche des films dans ce genre » : une envie du moment, prise en compte par les notes prédites
  const be = $("[data-envie]", vue);
  const peindreEnvie = () => { const on = (S.reglage("envies", []) || []).some(e => e.cle === cle); be.classList.toggle("actif", on); be.textContent = on ? "Tu cherches des films dans ce genre" : "Je cherche des films dans ce genre"; };
  peindreEnvie();
  be.onclick = () => {
    const l = S.reglage("envies", []) || [], on = l.some(e => e.cle === cle);
    const mm = m || {};
    const env = { cle, t: d.title || d.name || mm.t || "", a: mm.a || +(String(d.release_date || d.first_air_date || "").slice(0, 4)) || null,
      g: (mm.g?.length ? mm.g : (d.genres || []).map(x => x.id)).slice(0, 4), mc: (mm.mc?.length ? mm.mc : ((d.keywords?.keywords || d.keywords?.results || []).map(k => k.id))).slice(0, 25),
      date: new Date().toISOString().slice(0, 10) };
    const nl = on ? l.filter(e => e.cle !== cle) : [env, ...l].slice(0, 12);
    S.agir("profil", { champs: { reglages: { envies: nl } } }, { toast: on ? "Envie retirée" : "Noté : les films qui ressemblent à celui-ci vont monter dans tes notes prédites", sansAnnuler: true, sansRendu: true }).then(peindreEnvie);
  };
  { const bp = $("[data-palmares-b]", vue); if (bp) bp.onclick = () => S.ouvrirModale({ titre: "Palmarès", corps: S.memo["prix:" + cle] && (S.memo["prix:" + cle].gagnes?.length || S.memo["prix:" + cle].nominations?.length) ? S.palmaresFilm(S.memo["prix:" + cle]) : `<p class="muet">Aucun prix ni nomination connus pour ce titre.</p>` }); }
  $("[data-synopsis]", vue).onclick = () => S.ouvrirModale({ titre: "Synopsis", corps: `${d.tagline ? `<p class="ff-accroche">${esc(d.tagline)}</p>` : ""}<p class="ff-synopsis">${esc(d.overview || d.overview_en || "Pas de synopsis.")}</p>` });

  const toi = $("[data-onglet-toi]", vue), am = $("[data-onglet-amis]", vue);
  monJournal(toi, cle, t, journal);
  am.innerHTML = amis.map(([pid, a]) => `<div class="ami-ligne"><b>${esc(a.nom)}</b>${a.note != null ? `<span class="n">${S.fmtNote(a.note)}</span>` : "<span></span>"}<small>${a.vu ? (a.coeur ? "coup de cœur" : "l'a vu") : a.watchlist ? "veut le voir" : ""}</small>${a.critiques.map(c => `<p>${esc(c.texte)}</p>`).join("")}</div>`).join("");
  $$("[data-o]", vue).forEach(b => b.onclick = () => { $$("[data-o]", vue).forEach(x => x.classList.toggle("actif", x === b)); toi.classList.toggle("cache", b.dataset.o !== "toi"); am.classList.toggle("cache", b.dataset.o !== "amis"); });
  if (tv) saisons($("[data-saisons]", vue), cle, d);
  envoiTitre($("[data-envoi]", vue), cle);
  if (S.ficheEnrichie) S.ficheEnrichie(vue, cle, d, m, equipe, { date, sortieFR, tv, t, journal });
  const pz = $("[data-prix]", vue);
  const peindrePrix = r => {
    if (!r || (!r.gagnes.length && !r.nominations.length && !Object.keys(r.personnes || {}).length)) return;
    // en résumé : « 2 Oscars », « Palme d'or »… ; tout le palmarès s'ouvre d'un clic
    // v54 : les étiquettes (« 8 Oscars ») restent, cliquables ; le détail est dans le bouton « Palmarès » sous la note
    pz.innerHTML = `${S.resumePrix(r.gagnes).map(t => `<button class="ff-prix-e" data-palmares>${S.ICONE_STATUETTE("gagne", t)}${esc(t)}</button>`).join("")}${r.nominations.length ? `<button class="ff-prix-e nomination" data-palmares>${S.ICONE_STATUETTE("nomme")}${S.pluriel(r.nominations.length, "nomination")}</button>` : ""}`;
    $$("[data-palmares]", pz).forEach(b => { b.onclick = () => S.ouvrirModale({ titre: "Palmarès", corps: S.palmaresFilm(r) }); });
    const bp = $("[data-palmares-b]", vue);                 // v50 : aussi à côté de « Synopsis »
    if (bp && (r.gagnes.length || r.nominations.length)) { bp.hidden = false; bp.textContent = "Palmarès"; bp.onclick = () => S.ouvrirModale({ titre: "Palmarès", corps: S.palmaresFilm(r) }); }
    S.statuettes(vue, r.personnes || {});
  };
  if (S.memo["prix:" + cle]) peindrePrix(S.memo["prix:" + cle]);
  else S.api("/api/prix/titre/" + cle).then(r => { S.memo["prix:" + cle] = r; if (location.hash.includes(cle)) peindrePrix(r); }).catch(() => {});
}

// sur la page d'un film : ce qui est parti sur chaque plateforme, en détail
async function envoiTitre(z, cle) {
  let d; try { d = await S.api("/api/envoi/" + encodeURIComponent(cle)); } catch { return; }
  const ordre = ["lb", "imdb", "rf", "tmdb"].filter(p => d[p] && (d[p].lignes.length || d[p].reliee));
  if (!ordre.some(p => d[p].lignes.length)) return;
  const LIB = { ok: "envoyé", attente: "en attente", clic: "attend ton clic dans l'extension", erreur: "erreur", off: "non relié" };
  const resume = x => !x.reliee ? "off" : x.lignes.some(l => l.e === "erreur") ? "erreur" : x.lignes.some(l => l.e === "clic") ? "clic" : x.lignes.some(l => l.e === "attente") ? "attente" : x.lignes.length ? "ok" : "na";
  const quand = t => t ? new Date(t * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  z.innerHTML = `<div class="ff-envoi-tete"><h2>Sur tes plateformes</h2><button class="lien" data-sync-film>Synchroniser</button></div>
    <div class="ff-envoi">${ordre.map(p => { const x = d[p], r = resume(x); return `<details class="ff-pf" ${r === "erreur" ? "open" : ""}>
      <summary>${S.iconePlateforme(p, x.nom, r === "na" ? "na" : r)}<b class="ff-pf-nom">${esc(x.nom)}</b><em>${r === "na" ? "rien à envoyer" : LIB[r]}</em></summary>
      <ul>${x.lignes.map(l => `<li><span class="pl pl-${l.e}"></span><span>${esc(l.libelle)}${l.m ? `<small>${esc(l.m)}</small>` : ""}</span><em>${LIB[l.e] || ""}</em></li>`).join("") || `<li><span>Rien à envoyer pour ce titre.</span></li>`}</ul>
      <p>${x.passage ? `Dernier passage : ${quand(x.passage.quand)}` : ""}${p === "imdb" && x.mode !== "auto" ? `${x.passage ? ", " : ""}envoi d'un clic depuis l'extension` : ""}${r === "erreur" ? ` <button class="lien" data-reessayer-pf="${p}">Réessayer</button>` : ""}</p></details>`; }).join("")}</div>`;
  $("[data-sync-film]", z).onclick = async () => { await S.synchroniser(); setTimeout(() => envoiTitre(z, cle), 6000); };
  $$("[data-reessayer-pf]", z).forEach(b => b.onclick = async () => { await S.post("/api/plateformes/reessayer", { plateforme: b.dataset.reessayerPf }); await S.synchroniser(); setTimeout(() => envoiTitre(z, cle), 6000); });
}

function monJournal(z, cle, t, journal) {
  const cit = t.citations || [], et = t.etiquettes || [];
  const det = Object.entries(t.detail || {}).filter(([, v]) => v > 0);
  const LIB = new Proxy({}, { get: (_, k) => S.libCritere(String(k)) });
  const moyDet = S.moyenneDetail(t.detail);
  const ou = j => j.ou?.type === "cinema" ? `au ${esc(j.ou.cinema || "cinéma")}${j.ou.salle ? `, salle ${esc(j.ou.salle)}` : ""}` : j.ou?.nom ? `sur ${esc(j.ou.nom)}` : "";
  z.innerHTML = `${journal.length ? journal.map(j => `<button class="toi-vis" data-j="${j.id}"><span class="toi-date">${esc(S.fmtDateP(j.date))}</span><span class="toi-det">${[(n => n === 1 ? "1er visionnage" : n ? `${n}e visionnage` : "")(S.numVis().j[j.id]), ou(j), j.version, (j.avec || []).length ? "avec " + esc(j.avec.map(a => S.amis[a]?.profil?.nom || a).join(", ")) : ""].filter(Boolean).join(", ")}${!j.ou || (j.approx && j.date) ? `<em class="toi-completer">${j.approx && j.date ? "date approximative, " : ""}ajouter le lieu, la version…</em>` : ""}</span>${j.note != null ? `<span class="toi-note">${S.fmtNote(j.note)}</span>` : ""}<span class="toi-modifier">Modifier</span>${j.critique ? `<span class="toi-critique">${esc(j.critique)}</span>` : ""}</button>`).join("")
      : t.vu ? `<button class="toi-vis" data-sans-date><span class="toi-date">Vu</span><span class="toi-det">sans date dans ton journal<em class="toi-completer">ajouter la date, le cinéma, la version…</em></span><span class="toi-modifier">Compléter</span></button>` : `<p class="toi-vide">Pas encore dans ton journal.</p>`}
    ${det.length && !document.querySelector(".ff-crit-c") ? `<dl class="prog-equipe" style="margin-top:10px">${det.map(([k, v]) => `<dt>${esc(LIB[k] || k)}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}
    ${et.length ? `<p class="toi-etiquettes">${et.map(e => `<span><a href="#/etiquette/${encodeURIComponent(e)}">${esc(e)}</a> <button data-et-suppr="${esc(e)}" aria-label="Retirer">×</button></span>`).join(", ")}</p>` : ""}
    <div class="toi-actions"><button data-et>+ Étiquette</button><button data-prive>${t.prive ? "Montrer aux amis" : "Cacher aux amis"}</button>${t.vu || journal.length || t.note != null ? `<button data-suppr-titre>Retirer</button>` : ""}</div>`;
  $$("[data-j]", z).forEach(l => l.onclick = () => S.ouvrirAjout(cle, journal.find(j => j.id === l.dataset.j)));
  const sd = $("[data-sans-date]", z); if (sd) sd.onclick = () => S.ouvrirAjout(cle, null, { sansDate: true });
  $$("[data-et-suppr]", z).forEach(b => b.onclick = () => S.agir("titre", { cle, champs: { etiquettes: et.filter(e => e !== b.dataset.etSuppr) } }, { toast: "Étiquette retirée" }));
  $("[data-et]", z).onclick = () => {
    const toutes = [...new Set(Object.values(S.vivants(S.moi.titres)).flatMap(x => x.etiquettes || []))].filter(e => !et.includes(e));
    const c = el(`<div><input class="champ" placeholder="Nouvelle étiquette" list="etq"><datalist id="etq">${toutes.map(e => `<option value="${esc(e)}">`).join("")}</datalist><p class="toi-etiquettes">${toutes.slice(0, 30).map(e => `<button data-v="${esc(e)}">${esc(e)}</button>`).join(", ")}</p></div>`);
    S.ouvrirModale({ titre: "Étiquette", corps: c, pied: `<button class="bouton principal" data-ok>Ajouter</button>` });
    const ajouter = async v => { v = v.trim(); if (!v) return; await S.agir("titre", { cle, champs: { etiquettes: [...et, v] } }, { toast: "Étiquette ajoutée", sansRendu: true }); S.fermerModale(); S.rafraichir(true); };
    $$("[data-v]", c).forEach(b => b.onclick = () => ajouter(b.dataset.v));
    $("[data-ok]", c.closest(".modale")).onclick = () => ajouter($("input", c).value);
    $("input", c).onkeydown = e => { if (e.key === "Enter") ajouter(e.target.value); };
  };
  const st = $("[data-suppr-titre]", z);
  if (st) st.onclick = async () => {
    if (!(await S.demander("Retirer ce film de ton profil ?", "Ses visionnages, ta note et ton coup de cœur sont retirés, ici et sur tes plateformes (Letterboxd, IMDb, Refract, TMDB).", "Retirer", "Annuler"))) return;
    await S.agir("suppr_titre", { cle }, { toast: "Film retiré de ton profil" }); S.rafraichir(true);
  };
  $("[data-prive]", z).onclick = () => S.agir("titre", { cle, champs: { prive: !t.prive } }, { toast: t.prive ? "Film visible par tes amis" : "Film caché à tes amis" });
}

function collection(cle) {
  const t = S.monTitre(cle), c = t.collection || {};
  const corps = el(`<div><label class="etiquette" style="margin-top:0">Format</label><div class="puces" data-f>${["Blu-ray", "4K UHD", "DVD", "VHS", "Coffret", "Laserdisc", "Numérique"].map(f => `<button class="puce ${c.format === f ? "actif" : ""}" data-v="${f}">${f}</button>`).join("")}</div><label class="etiquette">Édition</label><input class="champ" data-ed placeholder="Criterion, Carlotta, steelbook…" value="${esc(c.edition || "")}"><label class="etiquette">Rangement / note</label><input class="champ" data-note placeholder="Étagère du salon" value="${esc(c.note || "")}"></div>`);
  let f = c.format || "";
  S.ouvrirModale({ titre: "Ta collection", corps, pied: `${t.collection ? `<button class="bouton danger" data-retirer>Retirer</button>` : ""}<button class="bouton principal" data-ok>Enregistrer</button>` });
  $$("[data-f] button", corps).forEach(b => b.onclick = () => { f = b.dataset.v; $$("[data-f] button", corps).forEach(x => x.classList.toggle("actif", x === b)); });
  const m = corps.closest(".modale");
  $("[data-ok]", m).onclick = async () => { await S.agir("titre", { cle, champs: { collection: { format: f || "Blu-ray", edition: $("[data-ed]", corps).value.trim(), note: $("[data-note]", corps).value.trim(), ajout: c.ajout || S.aujourdhui() } } }, { toast: "Ajouté à ta collection", sansRendu: true }); S.fermerModale(); S.rafraichir(true); };
  const r = $("[data-retirer]", m); if (r) r.onclick = async () => { await S.agir("titre", { cle, champs: { collection: null } }, { toast: "Retiré de ta collection", sansRendu: true }); S.fermerModale(); S.rafraichir(true); };
}

function saisons(z, cle, d) {
  const s = S.moi.series?.[cle] && !S.moi.series[cle].x ? S.moi.series[cle] : { episodes: [], saisons: {} };
  const vus = new Set(s.episodes || []);
  const liste = (d.seasons || []).filter(x => x.episode_count).sort((a, b) => (a.season_number || 99) - (b.season_number || 99));
  const total = liste.filter(x => x.season_number).reduce((n, x) => n + x.episode_count, 0);
  const nbVus = [...vus].filter(e => !e.startsWith("0x")).length;
  const p = S.prochainEpisode(cle);
  // temps passé devant la série, et temps qu'il reste pour la finir
  const parEp = d.episode_run_time?.[0] || S.info(cle)?.dep || 0;
  const h = min => min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, "0") : ""}` : `${min} min`;
  const bilan = total ? `<div class="serie-bilan"><div><b>${nbVus}</b><span>épisode${nbVus > 1 ? "s" : ""} vu${nbVus > 1 ? "s" : ""}</span></div><div><b>${Math.max(0, total - nbVus)}</b><span>restant${total - nbVus > 1 ? "s" : ""}</span></div>${parEp ? `<div><b>${h(nbVus * parEp)}</b><span>passées devant</span></div><div><b>${h(Math.max(0, total - nbVus) * parEp)}</b><span>pour finir</span></div>` : ""}</div>` : "";
  z.innerHTML = `${bilan}<div class="section-titre"><h2>Saisons<span class="compte">${liste.filter(x => x.season_number).length}</span></h2><span class="mini discret">${nbVus}/${total} épisodes vus${p ? `, prochain : S${p.s} É${p.e}${p.futur && p.date ? " le " + S.fmtDate(p.date, true) : ""}` : ""}</span></div>
    ${liste.map(x => { const n = x.season_number; const v = Array.from({ length: x.episode_count }, (_, i) => `${n}x${i + 1}`).filter(e => vus.has(e)).length; const note = (s.saisons || {})[n]; return `<div class="saison" data-s="${n}"><div class="tete">${S.affiche({ af: x.poster_path, t: x.name }, { taille: "w92" }).replace('class="affiche"', 'class="affiche" style="width:42px"')}<div class="espace"><b style="font-weight:550">${esc(x.name || "Saison " + n)}</b><div class="mini discret">${v}/${x.episode_count} épisodes${x.air_date ? ", " + x.air_date.slice(0, 4) : ""}${note ? `, ta note ${S.fmtNote(note)}` : ""}</div><div class="barre"><i style="width:${100 * v / x.episode_count}%"></i></div></div><button class="coche ${v === x.episode_count ? "ok" : ""}" data-tout="${n}" data-nb="${x.episode_count}" title="Toute la saison"></button></div><div class="episodes cache"></div></div>`; }).join("")}
    <div data-courbe style="margin-top:12px"></div>`;
  $$(".saison", z).forEach(b => {
    const n = +b.dataset.s;
    $(".tete", b).onclick = async ev => {
      if (ev.target.closest("[data-tout]")) return;
      const eps = $(".episodes", b);
      if (!eps.classList.contains("cache")) { eps.classList.add("cache"); return; }
      eps.classList.remove("cache"); eps.innerHTML = S.chargement();
      try {
        const sa = S.memo[`saison:${cle}:${n}`] = S.memo[`saison:${cle}:${n}`] || await S.api(`/api/saison/${d.id}/${n}`);
        const auj = S.aujourdhui();
        eps.innerHTML = `<div class="flex" style="padding:10px 12px;border-bottom:1px solid var(--ligne)"><span class="petit muet">Ta note de la saison</span><span data-note-s></span></div>` + (sa.episodes || []).map(e => `<div class="episode"><span class="num">É${e.episode_number}</span><span class="espace"><span style="${e.air_date > auj ? "color:var(--texte-3)" : ""}">${esc(e.name || "")}</span><br><span class="mini discret">${e.air_date ? S.fmtDate(e.air_date, true) : ""}${e.runtime ? ", " + e.runtime + " min" : ""}${e.vote_count ? ", TMDB " + S.fmtNote(e.vote_average) : ""}</span></span><button class="coche ${vus.has(`${n}x${e.episode_number}`) ? "ok" : ""}" data-ep="${n}x${e.episode_number}"></button></div>`).join("");
        $("[data-note-s]", eps).append(S.rangee((s.saisons || {})[n], v => S.agir("note_saison", { cle, saison: n, note: v }, { toast: `Saison ${n} : ${v == null ? "note retirée" : S.fmtNote(v)}`, sansRendu: true }), { petites: true }));
        $$("[data-ep]", eps).forEach(c => c.onclick = () => { const ok = !c.classList.contains("ok"); c.classList.toggle("ok", ok); ok ? vus.add(c.dataset.ep) : vus.delete(c.dataset.ep); S.agir("episodes", { cle, episodes: [c.dataset.ep], val: ok }, { toast: false, sansRendu: true }); });
      } catch (e) { eps.innerHTML = `<div class="vide petit">${esc(e.horsLigne ? "Hors ligne" : e.message)}</div>`; }
    };
  });
  $$("[data-tout]", z).forEach(c => c.onclick = () => { const n = c.dataset.tout, nb = +c.dataset.nb; const ok = !c.classList.contains("ok"); S.agir("episodes", { cle, episodes: Array.from({ length: nb }, (_, i) => `${n}x${i + 1}`), val: ok }, { toast: ok ? `Saison ${n} vue` : `Saison ${n} décochée` }); });
  const notesS = Object.entries(s.saisons || {}).filter(([, v]) => v != null).map(([k, v]) => ({ x: +k, y: v }));
  if (notesS.length > 1) G.points($("[data-courbe]", z), { series: [{ nom: "Tes notes par saison", couleur: S.COULEURS[0], relier: true, points: notesS.map(p => ({ ...p, lib: "Saison " + p.x })) }], x: { type: "cat", domaine: liste.filter(x => x.season_number).map(x => x.season_number), titre: "Saison" }, y: { domaine: [0, 10] }, hauteur: 180 });
}

// ------------------------------------------------------------------ page d'une personne
P.personne = async (vue, args) => {
  const pid = +args[0];
  if (!S.memo["pers:" + pid]) {
    vue.innerHTML = S.chargement();
    try { S.memo["pers:" + pid] = await S.api("/api/personne/" + pid); } catch (e) { vue.innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Introuvable", e.horsLigne ? "Cette page n'a jamais été ouverte : il faut Internet la première fois." : ""); return; }
    if (location.hash !== "#/personne/" + pid) return;
    setTimeout(() => S.api("/api/personne/" + pid).then(r => { S.memo["pers:" + pid] = r; }).catch(() => {}), 6000);  // formats complétés en arrière-plan
  }
  const { d, formats } = S.memo["pers:" + pid];
  const cr = d.combined_credits || { cast: [], crew: [] };
  const DEPT = { Directing: "Réalisation", Acting: "Interprétation", Writing: "Scénario", Camera: "Image", Sound: "Musique", Editing: "Montage", Production: "Production", Art: "Décors", "Costume & Make-Up": "Costumes", Crew: "Équipe", "Visual Effects": "Effets visuels", Lighting: "Lumière" };
  // filmographie par département
  const parDept = {};
  const ajout = (dept, r, role) => {
    if (r.media_type === "tv" && (r.episode_count || 0) < 3 && dept !== "Directing" && dept !== "Writing") return;
    if (r.media_type === "tv" && /talk|news|reality/i.test((r.genre_ids || []).join(",")) ) return;
    const c = S.retenir(r); if (!c) return;
    const l = parDept[dept] = parDept[dept] || new Map();
    const e = l.get(c) || { cle: c, roles: new Set(), date: r.release_date || r.first_air_date || "", pop: r.popularity || 0, votes: r.vote_count || 0, tmdb: r.vote_count >= 20 ? r.vote_average : null,
      doc: (r.genre_ids || []).includes(99), tvfilm: (r.genre_ids || []).includes(10770),
      raw: { id: r.id, media_type: r.media_type, genre_ids: r.genre_ids || [], video: r.video, character: null, job: null, episode_count: 0 } };
    // v54 : de quoi juger « long métrage » ou « série importante » (le rôle le plus fort l'emporte)
    if (r.character != null && (e.raw.character == null || /self|archive|uncredited/i.test(e.raw.character))) e.raw.character = r.character;
    if (r.job === "Creator" || !e.raw.job) e.raw.job = r.job || e.raw.job;
    e.raw.episode_count = Math.max(e.raw.episode_count, r.episode_count || 0);
    if (role) e.roles.add(role); l.set(c, e);
  };
  cr.cast.forEach(r => { if (![10767, 10763, 10764].some(g => (r.genre_ids || []).includes(g))) ajout("Acting", r, r.character); });
  cr.crew.forEach(r => ajout(r.department, r, r.job));
  const depts = Object.keys(parDept).sort((a, b) => (a === d.known_for_department ? -1 : b === d.known_for_department ? 1 : parDept[b].size - parDept[a].size));
  const st = S.filtresMemo["pers_" + pid] = S.filtresMemo["pers_" + pid] || { dept: depts[0], vu: "tous", tri: "date" };
  if (!parDept[st.dept]) st.dept = depts[0];
  const vus = new Set(Object.entries(S.vivants(S.moi.titres)).filter(([, t]) => t.vu || t.note != null).map(([c]) => c));
  const auj = S.aujourdhui();
  const filmo = [...(parDept[st.dept]?.values() || [])].sort((a, b) => (b.date || "9999").localeCompare(a.date || "9999"));
  const sortis = filmo.filter(f => f.date && f.date <= auj);
  const fmtDe = c => formats?.[c]?.fmt || S.info(c)?.fmt || (c[0] === "t" ? "serie" : null);
  // v54 : « sa filmo » = longs métrages + séries importantes, corrigés à la main (Corriger)
  const corr = S.filmoCorr(pid);
  const dansFilmo = (f, dept = st.dept) => corr.in.has(f.cle) ? true : corr.out.has(f.cle) ? false
    : f.cle[0] === "m" ? S.creditLong(f.raw || {}, fmtDe(f.cle)) : S.serieImportante(f.raw || {}, dept);
  const compte = f => { const l = sortis.filter(x => (f === "long" ? dansFilmo(x) : f === "docu" ? (fmtDe(x.cle) === "docu" || (!fmtDe(x.cle) && x.doc)) : fmtDe(x.cle) === f)); return { n: l.length, v: l.filter(x => vus.has(x.cle)).length }; };
  const parMetier = ["Directing", "Writing", "Acting", "Camera", "Sound", "Editing"].filter(dp => parDept[dp]).map(dp => {
    const l = [...parDept[dp].values()].filter(f => f.date && f.date <= auj && dansFilmo(f, dp));
    return { dp, n: l.length, v: l.filter(f => vus.has(f.cle)).length };
  }).filter(x => x.n >= 2);
  const finies = S.reglage("filmo_finie", {}) || {}, finie = finies[pid];
  const nouveauxDepuis = finie ? [...(parDept[finie.dept || st.dept]?.values() || [])].filter(f => f.date && f.date <= auj && f.date > finie.d && !vus.has(f.cle) && dansFilmo(f, finie.dept || st.dept)) : [];
  const cLong = compte("long"), cCourt = compte("court"), cDocu = compte("docu"), cSerie = { n: sortis.filter(x => x.cle[0] === "t").length, v: sortis.filter(x => x.cle[0] === "t" && vus.has(x.cle)).length };
  const mesNotes = sortis.filter(x => S.monTitre(x.cle).note != null);
  const fav = S.vivants(S.moi.favoris)[pid];
  const classement = (S.moi.classements?.[pid] && !S.moi.classements[pid].x ? S.moi.classements[pid].items : []).filter(c => vus.has(c));
  const tousVus = [...new Set(depts.flatMap(dp => [...parDept[dp].values()]).map(f => f.cle).filter(c => vus.has(c)))];
  const ordre = [...classement, ...tousVus.filter(c => !classement.includes(c)).sort((a, b) => (S.monTitre(b).note ?? -1) - (S.monTitre(a).note ?? -1))];
  const age = (n, m) => { if (!n) return ""; const f = m ? new Date(m) : new Date(); const a = f.getFullYear() - +n.slice(0, 4) - ((f.getMonth() + 1) * 100 + f.getDate() < +n.slice(5, 7) * 100 + +n.slice(8, 10) ? 1 : 0); return `${a} ans`; };
  const ongletP = S.filtresMemo["pers_o_" + pid] = S.filtresMemo["pers_o_" + pid] || "filmo";
  // la complétion compte les longs métrages ; « Tout » compte aussi documentaires, courts et séries
  const tout100 = S.filtresMemo["pers_tout"] === true;
  const vusN = tout100 ? cLong.v + cDocu.v + cCourt.v + cSerie.v : cLong.v, totN = tout100 ? cLong.n + cDocu.n + cCourt.n + cSerie.n : cLong.n;
  const notesP = mesNotes.map(x => S.monTitre(x.cle).note);
  const moyP = notesP.length ? Math.round(moyenne(notesP) * 10) / 10 : null;
  const ligneCompte = (lib, c) => c.n ? `<dt>${lib}</dt><dd><b>${c.v}</b> sur ${c.n}</dd>` : "";
  vue.innerHTML = `
    <div class="pers-page">
    <header class="pers-banniere">
      <div class="pers-photo-r">${S.portrait(d.profile_path, d.name)}</div>
      <h1>${esc(d.name)}</h1>
      <div class="pers-sous">${[DEPT[d.known_for_department] || d.known_for_department || "", d.birthday ? (d.deathday ? d.birthday.slice(0, 4) + "–" + d.deathday.slice(0, 4) : age(d.birthday)) : "", d.place_of_birth ? d.place_of_birth.split(",").pop().trim() : ""].filter(Boolean).join(" · ")}</div>
      <div class="pers-niveaux" data-niveaux>${[[3, "★★★"], [2, "★★"], [1, "★"], [0, "À suivre"]].map(([n, l]) => `<button data-niveau="${n}" class="${fav && (fav.niveau ?? 3) === n ? "actif" : ""}" title="${["À suivre", "J'aime bien", "J'adore", "Panthéon"][n]}">${l}</button>`).join("")}</div>
      <button class="lien pers-objectif ${S.vivants(S.moi.objectifs || {})["p" + pid] ? "actif" : ""}" data-objectif>${S.vivants(S.moi.objectifs || {})["p" + pid] ? "Filmo à finir ✓" : "Finir sa filmo"}</button>
      <button class="lien pers-finie ${finie && !nouveauxDepuis.length ? "actif" : ""}" data-finie>${!finie ? "Marquer sa filmo comme finie" : nouveauxDepuis.length ? `Plus finie : ${esc(S.nomTitre(S.info(nouveauxDepuis[0].cle) || {}))} est sorti` : "Filmo finie"}</button>
    </header>
    ${totN ? (() => { const tri = mesNotes.map(x => ({ c: x.cle, n: S.monTitre(x.cle).note })).sort((a, b) => b.n - a.n); const best = tri[0], pire = tri.length > 1 ? tri[tri.length - 1] : null;
      const mini = (x, lib) => x ? `<a class="pc-film" href="#/titre/${x.c}">${S.affiche(S.info(x.c) || {}, { taille: "w92" })}<span><em>${lib}</em><b>${esc(S.nomTitre(S.info(x.c) || {}))}</b><i>${S.fmtNote(x.n)}</i></span></a>` : "";
      return `<section class="pers-chiffres"><div class="pc-vus"><span>Vus <button class="lien pc-mode" data-pc-tout title="Compter aussi documentaires, courts et séries">${tout100 ? "tout" : "longs métrages"}</button></span><b>${vusN}<small> / ${totN}</small></b><i class="pc-barre"><u style="width:${Math.round(vusN / totN * 100)}%"></u></i></div>
        <div class="pc-moy"><span>Ta moyenne</span><b>${moyP != null ? S.fmtNote(moyP) : "–"}</b><small>${S.pluriel(mesNotes.length, "film noté", "films notés")}</small></div>
        ${mini(best, "Ton meilleur")}${mini(pire, "Ton moins aimé")}</section>
        ${parMetier.length > 1 ? `<div class="pc-metiers">${parMetier.map(x => `<button data-dept="${esc(x.dp)}" class="${x.dp === st.dept ? "actif" : ""}"><span>${esc(DEPT[x.dp] || x.dp)}</span><b>${x.v}<small> / ${x.n}</small></b><i class="pc-barre"><u style="width:${Math.round(x.v / x.n * 100)}%"></u></i></button>`).join("")}</div>` : ""}`; })() : ""}
    ${(() => { const connus = [...(parDept[d.known_for_department]?.values() || parDept[depts[0]]?.values() || [])].filter(f => f.date).sort((a, b) => b.votes - a.votes).slice(0, 4);
      return connus.length ? `<section class="pers-connu"><h2>Connu${d.gender === 1 ? "e" : ""} pour</h2><div class="grille grille-4">${connus.map(f => S.vignette(f.cle, { vu: vus.has(f.cle) })).join("")}</div></section>` : ""; })()}
    ${d.biography ? `<p class="prog-synopsis" data-bio>${esc(d.biography)}</p>` : ""}
    <div class="onglets onglets-film" style="margin-top:26px">${[["filmo", "Filmographie"], ["classement", "Classement"], ["courbe", "Ta frise"], ["prix", "Prix"], ["collab", "Collaborateurs"]].map(([k, l]) => `<button data-op="${k}" class="${ongletP === k ? "actif" : ""}">${l}</button>`).join("")}</div>
    <div data-panneau="filmo"><div class="onglets">${depts.map(dp => `<button data-dept="${esc(dp)}" class="${dp === st.dept ? "actif" : ""}">${esc(DEPT[dp] || dp)}</button>`).join("")}</div>
      <div class="filtres"><div class="segments" data-fmt-f><button data-v="long" title="Longs métrages et séries importantes">Sa filmo</button><button data-v="tout">Tout</button></div><button class="bouton petit" data-corriger>${st.corr ? "Terminer" : "Corriger"}</button><div class="segments" data-vu><button data-v="tous">Tous</button><button data-v="vus">Vus</button><button data-v="pasvus">Pas vus</button></div>
        <select class="champ" data-tri-filmo style="width:auto;height:36px;font-size:13px">${[["date", "Plus récents"], ["ancien", "Plus anciens"], ["note", "Ta note"], ["pred", "Ta note prédite (pas vus)"], ["imdb", "Note IMDb"], ["tmdb", "Note TMDB"], ["pop", "Popularité"], ["votes", "Nombre de votes"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
      <div class="grille" data-filmo></div></div>
    <div data-panneau="classement">${ordre.length ? `<div class="lignes classement" data-classement>${ordre.map((c, i) => `<div class="ligne" data-cle="${c}"><span class="rang">${i + 1}</span>${S.affiche(S.info(c) || {}, { taille: "w92" })}<a class="corps" href="#/titre/${c}"><b>${esc(S.nomTitre(S.info(c)))}</b><span>${S.info(c)?.a || ""}</span></a><span class="note-txt">${S.fmtNote(S.monTitre(c).note)}</span><span class="poignee" aria-label="Déplacer"></span></div>`).join("")}</div>` : S.vide("Aucun titre vu")}</div>
    <div data-panneau="courbe">${mesNotes.length > 1 ? `<div data-courbe></div>` : ""}${ordre.length ? `<div class="frise">${ordre.slice().sort((a, b) => (S.info(a)?.a || 0) - (S.info(b)?.a || 0)).map(c => `<a class="frise-film" href="#/titre/${c}"><span class="frise-an">${S.info(c)?.a || ""}</span>${S.affiche(S.info(c) || {}, { taille: "w92" })}<span class="note-txt">${S.fmtNote(S.monTitre(c).note)}</span></a>`).join("")}</div>${mesNotes.length > 1 ? `<a class="lien-souligne" data-labo href="#/labo">Comparer dans le labo</a>` : ""}` : S.vide("Aucun de ses films vu")}</div>
    <div data-panneau="prix"><div data-prix>${S.chargement()}</div></div>
    <div data-panneau="collab"><div data-collab></div></div>
    </div>`;
  const montrerP = k => { S.filtresMemo["pers_o_" + pid] = k; $$("[data-op]", vue).forEach(b => b.classList.toggle("actif", b.dataset.op === k)); $$("[data-panneau]", vue).forEach(x => x.classList.toggle("cache", x.dataset.panneau !== k)); if (k === "courbe") dessinerCourbe(); };
  $$("[data-op]", vue).forEach(b => b.onclick = () => montrerP(b.dataset.op));
  const bio = $("[data-bio]", vue); if (bio) bio.onclick = () => bio.classList.toggle("ouvert");
  let courbeFaite = false;
  const dessinerCourbe = () => {
    const cz = $("[data-courbe]", vue); if (!cz || courbeFaite) return; courbeFaite = true;
    const pts = mesNotes.map(x => { const m = S.info(x.cle) || {}; return { x: +(x.date || "0").slice(0, 4), y: S.monTitre(x.cle).note, ir: m.ir, lib: `${S.nomTitre(m)} (${(x.date || "").slice(0, 4)})`, cle: x.cle }; }).sort((a, b) => a.x - b.x);
    const series = [{ nom: "Ta note", couleur: S.COULEURS[0], relier: true, lisse: false, points: pts }, { nom: "IMDb", couleur: S.COULEURS[3], pointille: true, relier: true, lisse: false, points: pts.filter(p => p.ir).map(p => ({ ...p, y: p.ir })) }];
    cz.innerHTML = G.legende(series) + "<div></div>";
    requestAnimationFrame(() => G.points(cz.lastElementChild, { series, x: { format: d3.format("d") }, y: { domaine: [0, 10] }, hauteur: 260 }));
  };
  const remplirFilmo = () => {
    const l = filmo.filter(f => (st.corr || st.fmt === "tout" || dansFilmo(f)) && (st.vu === "tous" || (st.vu === "vus" ? vus.has(f.cle) : !vus.has(f.cle))));
    // tri : date, ta note, IMDb, TMDB, popularité, votes (les titres sans valeur vont à la fin)
    const val = f => ({ note: S.monTitre(f.cle).note, imdb: S.info(f.cle)?.ir, tmdb: f.tmdb, pop: f.pop, votes: f.votes })[st.tri];
    if (st.tri === "ancien") l.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    else if (st.tri === "note") l.sort((a, b) => S.comparerNotes(a.cle, b.cle));
    else if (st.tri === "pred") l.sort((a, b) => (vus.has(a.cle) - vus.has(b.cle)) || ((S.complements[b.cle]?.pred ?? -1) - (S.complements[a.cle]?.pred ?? -1)));
    else if (st.tri !== "date") l.sort((a, b) => (val(b) ?? -1) - (val(a) ?? -1));
    // l'année et la durée sont en haut de l'affiche ; en bas, seulement ce qui sert au tri choisi
    const info = f => { const v = val(f);
      return !f.date ? "à venir" : st.tri === "tmdb" && v ? `TMDB ${S.fmtNote(Math.round(v * 10) / 10)}` : st.tri === "votes" && v ? `${S.fmtNombre(v)} votes` : st.tri === "pop" && v ? `popularité ${Math.round(v)}` : ""; };
    $("[data-filmo]", vue).innerHTML = (st.corr
      ? l.map(f => { const dedans = dansFilmo(f); return `<div class="fc-l${dedans ? "" : " exclu"}">${S.vignette(f.cle, { vu: vus.has(f.cle), info: f.cle[0] === "t" ? "série" : info(f) })}<button class="fc-b" data-fc="${f.cle}" data-dedans="${dedans ? 1 : 0}">${dedans ? "Exclure" : "Inclure"}</button></div>`; }).join("")
      : l.map(f => S.vignette(f.cle, { vu: vus.has(f.cle), info: info(f) })).join("")) || S.vide("Rien ici");
    $$("[data-fc]", vue).forEach(b => b.onclick = async e => {
      e.preventDefault(); const c = b.dataset.fc, etait = b.dataset.dedans === "1";
      const f = filmo.find(x => x.cle === c); corr.in.delete(c); corr.out.delete(c);
      const defaut = f.cle[0] === "m" ? S.creditLong(f.raw || {}, fmtDe(c)) : S.serieImportante(f.raw || {}, st.dept);
      const veut = !etait; if (veut !== defaut) (veut ? corr.in : corr.out).add(c);
      await S.corrigerFilmo(pid, c, veut === defaut ? null : veut);
      remplirFilmo();
    });
    $$("[data-vu] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === st.vu));
    $$("[data-fmt-f] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === (st.fmt || "long")));
    // tri par note prédite : on attend les prédictions des titres pas vus, puis on retrie
    if (st.tri === "pred" && l.some(f => !vus.has(f.cle) && S.complements[f.cle]?.pred == null) && !remplirFilmo.attente) {
      remplirFilmo.attente = true;
      const manque = l.filter(f => !vus.has(f.cle) && S.complements[f.cle]?.pred == null).map(f => f.cle).slice(0, 250);
      S.api("/api/complements?calc=1&c=" + manque.join(",")).then(r => { Object.assign(S.complements, r.r || {}); setTimeout(() => { remplirFilmo.attente = false; if (vue.isConnected) remplirFilmo(); }, r.pred_attente ? 4000 : 0); }).catch(() => { remplirFilmo.attente = false; });
    }
  };
  $$("[data-fmt-f] button", vue).forEach(b => b.onclick = () => { st.fmt = b.dataset.v; remplirFilmo(); });
  $("[data-corriger]", vue).onclick = () => { st.corr = !st.corr; S.rafraichir(true); };
  $("[data-finie]", vue).onclick = async () => {
    const tout = { ...(S.reglage("filmo_finie", {}) || {}) };
    if (finie && !nouveauxDepuis.length) { if (!confirm("Ne plus considérer cette filmo comme finie ?")) return; delete tout[pid]; }
    else tout[pid] = { d: auj, dept: st.dept, nom: d.name, photo: d.profile_path };
    await S.agir("profil", { champs: { reglages: { filmo_finie: tout } } }, { toast: tout[pid] ? "Filmo finie : tu seras prévenu à la sortie d'un nouveau film" : "Filmo plus marquée comme finie", sansAnnuler: true });
  };
  { const bt = $("[data-pc-tout]", vue); if (bt) bt.onclick = () => { S.filtresMemo["pers_tout"] = !tout100; S.rafraichir(true); }; }
  $$("[data-vu] button", vue).forEach(b => b.onclick = () => { st.vu = b.dataset.v; remplirFilmo(); });
  const triF = $("[data-tri-filmo]", vue); triF.value = st.tri || "date"; triF.onchange = () => { st.tri = triF.value; remplirFilmo(); };
  $$("[data-dept]", vue).forEach(b => b.onclick = () => { st.dept = b.dataset.dept; S.rafraichir(true); });
  remplirFilmo();
  $("[data-objectif]", vue).onclick = () => S.objectifFilmo({ pid, nom: d.name, photo: d.profile_path, role: d.known_for_department === "Acting" ? "acteur" : "real" });
  // favori à 4 niveaux (★★★, ★★, ★, à suivre) ; toucher le niveau actif le retire
  const metier = { Directing: "real", Acting: "acteur", Camera: "image", Sound: "musique", Writing: "scen", Editing: "montage" }[d.known_for_department] || "acteur";
  $$("[data-niveau]", vue).forEach(b => b.onclick = () => {
    const n = +b.dataset.niveau, actif = b.classList.contains("actif");
    S.agir("favori", actif ? { personne: { id: pid }, val: false } : { personne: { id: pid, nom: d.name, photo: d.profile_path, metier }, niveau: n, val: true },
      { toast: actif ? "Retiré de tes favoris" : n ? `Favori ${"★".repeat(n)}` : "À suivre" });
  });
  const lab = $("[data-labo]", vue); if (lab) lab.onclick = () => { S.filtresMemo.labo = { mode: "personnes", vue: "courbe", dim: "annee", mes: "moy_note", series: "aucune", profils: [""], personnes: [{ id: pid, nom: d.name }], role: st.dept === "Acting" ? "acteur" : st.dept === "Directing" ? "real" : "tous", x: "annee", y: "note", imdb: true, filtres: {}, top: 15 }; S.filtresMemo.laboId = null; };
  montrerP(ongletP);
  // classement : glisser-déposer par la poignée
  const cl = $("[data-classement]", vue);
  if (cl) {
    let tire = null, y0 = 0;
    $$(".poignee", cl).forEach(p => p.addEventListener("pointerdown", e => { tire = p.closest(".ligne"); y0 = e.clientY; tire.classList.add("saisie"); p.setPointerCapture(e.pointerId); e.preventDefault(); }));
    cl.addEventListener("pointermove", e => {
      if (!tire) return;
      const lignes = $$(".ligne", cl).filter(l => l !== tire);
      const apres = lignes.find(l => { const r = l.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      apres ? cl.insertBefore(tire, apres) : cl.append(tire);
    });
    const fin = () => { if (!tire) return; tire.classList.remove("saisie"); tire = null; $$(".rang", cl).forEach((r, i) => r.textContent = i + 1); S.agir("classement", { pid, items: $$(".ligne", cl).map(l => l.dataset.cle) }, { toast: "Classement enregistré", sansRendu: true }); };
    cl.addEventListener("pointerup", fin); cl.addEventListener("pointercancel", fin);
  }
  // prix (Wikidata)
  const pz = $("[data-prix]", vue);
  S.api("/api/prix/personne/" + pid).then(r => {
    if (!r.prix.length) { pz.innerHTML = S.vide("Aucun prix connu"); return; }
    const grands = r.prix.filter(p => /oscar|academy award|palme|césar|cesar|lion d|ours d|golden|bafta|prix d'interprétation|grand prix|goya|emmy/i.test(p.prix));
    const l = (grands.length ? grands : r.prix).slice(0, 30);
    pz.innerHTML = `<p class="mini discret" style="margin:0 0 8px">${S.ICONE_STATUETTE("gagne")} récompensé · ${S.ICONE_STATUETTE("nomme")} nommé</p><div class="lignes">${l.map(p => `<div class="ligne prix-ligne"><span class="annee-prix">${p.annee || ""}</span>${S.ICONE_STATUETTE(p.type === "nomme" ? "nomme" : "gagne")}<div class="corps"><b style="white-space:normal">${p.type === "nomme" ? "Nommé : " : ""}${esc(p.prix)}</b>${p.oeuvre ? `<span>${p.cle ? `<a href="#/titre/${p.cle}">${esc(p.oeuvre)}</a>` : esc(p.oeuvre)}</span>` : ""}</div></div>`).join("")}</div>`;
  }).catch(() => { pz.innerHTML = S.vide("Hors ligne"); });
  // collaborateurs (d'après les films vus)
  const collab = new Map();
  for (const c of tousVus) {
    const m = S.base?.titres?.[c]; if (!m) continue;
    const roles = [["real", m.eq?.real || m.re || []], ["acteur", (m.ca || []).slice(0, 8)], ["image", m.eq?.image || []], ["musique", m.eq?.musique || []], ["montage", m.eq?.montage || []], ["scen", m.eq?.scen || []]];
    for (const [role, ids] of roles) for (const id of ids) { if (id === pid) continue; const k = id; const e = collab.get(k) || { id, roles: new Set(), films: new Set() }; e.roles.add(role); e.films.add(c); collab.set(k, e); }
  }
  const tops = [...collab.values()].filter(e => e.films.size >= 2).sort((a, b) => b.films.size - a.films.size).slice(0, 12);
  $("[data-collab]", vue).innerHTML = S.vide("Pas encore assez de titres vus");
  if (tops.length) { $("[data-collab]", vue).innerHTML = `<div class="classement-p">${tops.map(e => { const p = S.base.pers[e.id] || {}; const notes = [...e.films].map(c => S.monTitre(c).note).filter(n => n != null); return `<a href="#/personne/${e.id}"><span class="n"></span>${S.portrait(p.ph, p.n)}<span><b style="font-weight:550">${esc(p.n || "")}</b><br><span class="mini discret">${[...e.roles].map(r => S.METIERS[r]).join(", ")}, ${e.films.size} titres ensemble</span></span><span class="valeurs"><span class="note-txt">${S.fmtNote(moyenne(notes))}</span><small>ta moyenne</small></span></a>`; }).join("")}</div>`; }
};
})();
