/* Silencio — éléments d'interface : note (anneau + rangée 1 à 10), sons, couleurs par page, ajout d'un visionnage. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc, ico, el } = S;

// ------------------------------------------------------------------ couleurs selon la page
const ROUGE = new Set(["profil", "journal", "annee", "mois", "wrapped"]);
S.theme = nom => {
  document.body.dataset.theme = nom === "titre" ? "film" : ROUGE.has(nom) ? "rouge" : "bleu";
  if (nom !== "titre") { document.body.style.removeProperty("--accent-film"); document.body.style.removeProperty("--accent-film-fort"); }
};
// une couleur d'affiche, éclaircie pour rester lisible sur fond sombre
S.accentLisible = ([r, g, b]) => {
  const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
  const f = l < .62 ? .62 / Math.max(l, .05) : 1;
  return [r, g, b].map(v => Math.round(Math.min(255, v * f + (f > 1 ? 18 : 0))));
};

// ------------------------------------------------------------------ sons (synthèse WebAudio, rien à télécharger)
let ctx = null;
const contexte = () => { if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } } if (ctx && ctx.state === "suspended") ctx.resume(); return ctx; };
const actif = () => S.reglage("sons", true) !== false;
function note(freq, debut, duree, volume = .12, type = "sine") {
  const c = contexte(); if (!c) return;
  const t = c.currentTime + debut;
  const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
  o.type = type; o.frequency.value = freq;
  f.type = "lowpass"; f.frequency.value = 2400;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + duree);
  o.connect(f); f.connect(g); g.connect(c.destination); o.start(t); o.stop(t + duree + .05);
}
const GAMME = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];   // pentatonique
S.son = (type, valeur) => {
  if (!actif()) return;
  if (type === "note") {                              // un son qui monte avec la note
    const i = Math.max(0, Math.min(10, Math.round(valeur || 0)));
    note(GAMME[i], 0, .5, .11, "triangle"); note(GAMME[i] * 2, .015, .35, .03);
  } else if (type === "ajout") {                      // validation : deux notes
    note(523.25, 0, .4, .1, "triangle"); note(783.99, .09, .6, .1, "triangle"); note(1046.5, .09, .5, .025);
  } else if (type === "carte") {                      // Wrapped : un accord qui change à chaque carte
    const accords = [[261.63, 329.63, 392], [220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66]];
    const a = accords[(valeur || 0) % accords.length];
    a.forEach((f, k) => { note(f, k * .06, 1.6, .045, "sine"); note(f * 2, .3 + k * .12, .5, .02, "triangle"); });
  } else if (type === "fin") {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => note(f, k * .08, .8, .06, "triangle"));
  }
};

// ------------------------------------------------------------------ la note : rangée 1 à 10 (un appui = la note, deux appuis rapides = moins 0,5)
S.rangee = (valeur, onChange, o = {}) => {
  const w = el(`<div class="rangee-note ${o.grande ? "grande" : ""}" role="radiogroup" aria-label="Ta note">${Array.from({ length: 10 }, (_, i) => `<button type="button" class="case-note" data-n="${i + 1}" aria-label="${i + 1}">${i + 1}</button>`).join("")}<button type="button" class="effacer-note" aria-label="Retirer la note">×</button></div>`);
  let v = valeur ?? null, dernier = { n: 0, t: 0 }, minuteur = null;
  const peindre = () => {
    $$(".case-note", w).forEach(b => { const n = +b.dataset.n; b.classList.toggle("pleine", v != null && n <= v); b.classList.toggle("moitie", v != null && n === Math.ceil(v) && v % 1 !== 0); b.classList.toggle("choisie", v != null && n === Math.ceil(v)); });
    $(".effacer-note", w).style.visibility = v == null ? "hidden" : "visible";
  };
  const changer = nv => { v = nv; peindre(); S.son("note", v); clearTimeout(minuteur); minuteur = setTimeout(() => onChange && onChange(v), o.delai ?? 380); };
  $$(".case-note", w).forEach(b => b.addEventListener("click", () => {
    const n = +b.dataset.n, t = Date.now();
    const double = dernier.n === n && t - dernier.t < 400;
    dernier = { n, t: double ? 0 : t };
    changer(double ? n - .5 : n);
    b.classList.remove("rebond"); void b.offsetWidth; b.classList.add("rebond");
  }));
  $(".effacer-note", w).onclick = () => { v = null; peindre(); clearTimeout(minuteur); onChange && onChange(null); };
  w.fixer = x => { v = x; peindre(); };
  w.valeur = () => v;
  peindre();
  return w;
};

// ------------------------------------------------------------------ l'anneau (page du film) : toucher → la rangée apparaît
S.anneau = (valeur, onChange, o = {}) => {
  const R = 44, C = 2 * Math.PI * R;
  const w = el(`<div class="anneau-bloc"><button type="button" class="anneau" aria-label="Ta note"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" class="fond-anneau"/><circle cx="50" cy="50" r="${R}" class="plein-anneau" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><span class="chiffre-anneau"></span><span class="sous-anneau">${o.libelle || "ta note"}</span></button><div class="zone-rangee"></div></div>`);
  let v = valeur ?? null;
  const peindre = (anim = true) => {
    const c = $(".plein-anneau", w); if (!anim) c.style.transition = "none";
    c.style.strokeDashoffset = v == null ? C : C * (1 - v / 10);
    if (!anim) requestAnimationFrame(() => c.style.transition = "");
    $(".chiffre-anneau", w).textContent = v == null ? "–" : S.fmtNote(v);
    w.classList.toggle("vide", v == null && !w.dataset.touche);
  };
  if (o.lecture) { $(".anneau", w).disabled = true; peindre(false); requestAnimationFrame(() => peindre()); return w; }
  const rangee = S.rangee(v, nv => { w.dataset.touche = 1; v = nv; peindre(); onChange && onChange(nv); }, { delai: 450 });
  rangee.addEventListener("click", () => { w.classList.add("ouvert"); v = rangee.valeur(); peindre(); $(".anneau", w).classList.remove("pop"); void w.offsetWidth; $(".anneau", w).classList.add("pop"); });
  $(".zone-rangee", w).append(rangee);
  $(".anneau", w).onclick = () => w.classList.toggle("ouvert");
  w.fixer = x => { v = x; rangee.fixer(x); peindre(); };
  // o.fenetre : la rangée de notes n'est pas sous l'anneau ; toucher l'anneau ouvre une petite fenêtre pour noter
  if (o.fenetre) {
    w.classList.add("anneau-fenetre");
    $(".anneau", w).onclick = () => {
      const r2 = S.rangee(v, nv => { v = nv; peindre(); onChange && onChange(nv); setTimeout(() => S.fermerModale(), 350); }, { delai: 450, grande: true });
      const corps = el(`<div class="note-fen"><p class="mini discret">Touche une note ; touche-la deux fois pour le demi-point.</p><div data-r></div>${v != null ? `<button class="lien" data-retirer>Retirer ta note</button>` : ""}</div>`);
      $("[data-r]", corps).append(r2);
      S.ouvrirModale({ titre: "Ta note", corps });
      const ret = $("[data-retirer]", corps); if (ret) ret.onclick = () => { v = null; peindre(); onChange && onChange(null); S.fermerModale(); };
    };
  }
  peindre(false); requestAnimationFrame(() => requestAnimationFrame(() => peindre()));
  return w;
};

// ------------------------------------------------------------------ logos des plateformes de notes (dessinés, sans texte autour)
S.LOGOS = {
  imdb: `<svg class="logo-plateforme" viewBox="0 0 64 32" aria-label="IMDb"><rect width="64" height="32" rx="5" fill="#f5c518"/><text x="32" y="22.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="17" fill="#000">IMDb</text></svg>`,
  tmdb: `<svg class="logo-plateforme" viewBox="0 0 64 32" aria-label="TMDB"><defs><linearGradient id="gt" x1="0" x2="1"><stop offset="0" stop-color="#90cea1"/><stop offset=".55" stop-color="#3cbec9"/><stop offset="1" stop-color="#00b3e5"/></linearGradient></defs><rect width="64" height="32" rx="16" fill="#0d253f"/><text x="32" y="21.5" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="15" fill="url(#gt)">TMDB</text></svg>`,
  amis: `<svg class="logo-plateforme rond" viewBox="0 0 32 32" aria-label="Amis"><circle cx="16" cy="16" r="16" fill="#3a1d3a"/><circle cx="12" cy="13" r="4" fill="#ffc5e3"/><circle cx="21" cy="14" r="3.2" fill="#ffc5e3" opacity=".7"/><path d="M5 25c1.3-4 4-6 7-6s5.7 2 7 6z" fill="#ffc5e3"/></svg>`,
};

// ------------------------------------------------------------------ les plateformes de streaming : ouvrir le titre directement
const RECHERCHE_PLATEFORMES = {
  8: q => `https://www.netflix.com/search?q=${q}`, 119: q => `https://www.primevideo.com/search/ref=atv_nb_sug?phrase=${q}`,
  337: q => `https://www.disneyplus.com/search?q=${q}`, 381: q => `https://www.canalplus.com/recherche/?q=${q}`,
  11: q => `https://mubi.com/fr/search/films?query=${q}`, 234: q => `https://www.arte.tv/fr/search/?q=${q}`,
  1899: q => `https://play.max.com/search?q=${q}`, 350: q => `https://tv.apple.com/fr/search?term=${q}`,
  531: q => `https://www.paramountplus.com/fr/search/?q=${q}`, 236: q => `https://www.france.tv/recherche/?q=${q}`,
  283: q => `https://www.crunchyroll.com/fr/search?q=${q}`, 2: q => `https://tv.apple.com/fr/search?term=${q}`,
  3: q => `https://play.google.com/store/search?q=${q}&c=movies`, 192: q => `https://www.youtube.com/results?search_query=${q}`,
};
S.lienPlateforme = (id, titre, secours) => (RECHERCHE_PLATEFORMES[id] ? RECHERCHE_PLATEFORMES[id](encodeURIComponent(titre)) : secours);

// ------------------------------------------------------------------ dates partielles (« 2019 », « 2019-03 », « 2019-03-12 »)
S.fmtDateP = (d, court) => !d ? "Date inconnue" : d.length === 4 ? d : d.length === 7 ? S.fmtDate(d, court) : S.fmtDate(d, court);

// ------------------------------------------------------------------ ajout d'un visionnage
S.ouvrirAjout = (cle, ex, o) => {
  const corps = el(`<div></div>`);
  const m = S.ouvrirModale({ titre: ex ? "Modifier" : "Ajouter", corps, pied: null });
  if (cle) return formulaire(m, corps, cle, ex, o);
  corps.innerHTML = `<input class="champ champ-grand" type="search" placeholder="Titre d'un film ou d'une série" autocomplete="off" enterkeyhint="search"><div class="res-recherche" style="margin-top:10px"></div>`;
  const champ = $("input", corps), res = $(".res-recherche", corps);
  let sel = 0, cles = [];
  const peindre = () => $$(".ligne", res).forEach((l, i) => l.classList.toggle("sel", i === sel));
  const afficher = liste => {
    cles = liste;
    res.innerHTML = liste.map(c => { const mm = S.info(c) || {}; const t = S.monTitre(c); return `<div class="ligne" data-cle="${c}">${S.affiche(mm, { taille: "w154" })}<div class="corps"><b>${esc(S.nomTitre(mm))}</b><span>${[mm.a, c[0] === "t" ? "Série" : ""].filter(Boolean).join(", ")}</span></div>${t.note != null ? `<span class="note-txt">${S.fmtNote(t.note)}</span>` : t.vu ? `<span class="etat-txt">vu</span>` : ""}</div>`; }).join("");
    sel = 0; peindre();
    $$(".ligne", res).forEach(l => l.onclick = () => formulaire(m, corps, l.dataset.cle));
  };
  const chercher = S.debounce(async () => {
    const q = champ.value.trim(); if (!q) return afficher([]);
    const locaux = S.rechercheLocale(q, 4); afficher(locaux);
    try { const r = await S.rechercheTMDB(q); afficher([...new Set([...locaux, ...r.map(x => S.retenir(x)).filter(Boolean)])].slice(0, 12)); } catch { /* hors ligne */ }
  }, 160);
  champ.addEventListener("input", chercher);
  champ.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { sel = Math.min(cles.length - 1, sel + 1); peindre(); e.preventDefault(); }
    if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); peindre(); e.preventDefault(); }
    if (e.key === "Enter" && cles[sel]) { e.preventDefault(); formulaire(m, corps, cles[sel]); }
  });
  champ.focus({ preventScroll: true }); setTimeout(() => champ.focus({ preventScroll: true }), 80);
};

function formulaire(modale, corps, cle, ex, o = {}) {
  const m = S.info(cle) || {};
  const t = S.monTitre(cle);
  const dejaVu = !!(t.vu || S.journalDe(cle).length);
  if ((o.suite || o.sansDate) && !ex) ex = { date: S.aujourdhui().slice(0, 4), revision: false };   // vu sans date : à toi de la retrouver
  const e = Object.assign({ cle, date: S.aujourdhui(), note: t.note ?? null, coeur: !!t.coeur, revision: dejaVu, critique: "", critique_privee: true, prive: false, ou: null, prix: null, avec: [], version: "" }, ex || {});
  e.coeur = !!(t.coeur || (ex && ex.coeur));          // le cœur du film, même si ce visionnage ne le portait pas
  let coeurChoisi = false;
  const detail = Object.assign({}, t.detail || {});
  $("h2", modale).textContent = o.suite ? `Compléter, ${o.position}` : ex?.id ? "Modifier" : "J'ai vu";
  // boutons de cinémas : seulement ceux où tu as vu au moins 5 films (les autres : par la recherche)
  const nbCine = S.filmsParCinema(), assez = nom => (nbCine[nom] || 0) >= 5;
  const habituels = S.mesCinemas();
  const recents = [...new Map(Object.values(S.vivants(S.moi.journal)).filter(j => j.ou?.type === "cinema" && j.ou.cinema).sort((a, b) => (b.date || "").localeCompare(a.date || "")).map(j => [j.ou.cinema, j.ou])).values()]
    .filter(c => !habituels.some(h => h.nom === c.cinema) && assez(c.cinema)).slice(0, 3);
  const mesCinemas = [...habituels.filter(h => assez(h.nom) || (e.ou?.type === "cinema" && e.ou.cinema === h.nom)).map(h => ({ cinema: h.nom, habituel: h })), ...recents];
  const precisionInit = !e.date ? "inconnue" : e.date.length === 4 ? "annee" : e.date.length === 7 ? "mois" : "jour";
  const moment = o.suite || o.sansDate || !e.date ? "autre" : e.date === S.aujourdhui() ? "auj" : e.date === S.hier() ? "hier" : "autre";
  let cinema = e.ou?.type === "cinema" ? { nom: e.ou.cinema || "", salle: e.ou.salle || "" } : null;
  // compagnons récurrents (Réglages) qui ne sont pas déjà des amis Silencio
  const prenomsAmis = Object.values(S.amis).map(a => (a.profil?.nom || "").split(" ")[0].toLowerCase());
  const persos = S.mesPersonnes().filter(p => !prenomsAmis.includes(p.toLowerCase()));
  corps.innerHTML = `
    <div class="aj-film">${S.affiche(m, { taille: "w154" })}<div style="min-width:0"><h3>${esc(S.nomTitre(m))}</h3><div class="aj-sous">${[m.a, dejaVu && !ex ? "déjà dans ton journal" : "", o.sansDate ? "vu, sans date dans ton journal" : "", o.suite && ex?.approx ? "date approximative (importée)" : "", o.suite && !ex?.id ? "vu, sans date dans ton journal" : ""].filter(Boolean).join(", ")}</div>${!ex ? `<button class="aj-changer" data-retour>Changer de film</button>` : ""}</div></div>
    <section class="panneau aj-panneau">
      <div class="pan-etats deux"><button data-coeur class="${e.coeur ? "actif" : ""}" style="--c:#f0505f">Coup de cœur</button><button data-rev class="${e.revision ? "actif" : ""}" style="--c:#4cc46f">Revisionnage</button></div>
      <div class="prog-note"><div class="pan-tete"><span>Ta note</span><b data-chiffre-aj></b></div><div data-note></div></div>
    </section>
    <div class="aj-lignes">
      <div class="aj-ligne"><span>Date</span><div class="aj-choix" data-moment><button data-v="auj">Aujourd'hui</button><button data-v="hier">Hier</button><button data-v="autre">Autre</button></div></div>
      <div class="aj-ligne aj-sous-ligne cache" data-autre><span></span><div><div class="aj-choix" data-precision><button data-v="jour">Jour</button><button data-v="mois">Mois</button><button data-v="annee">Année</button><button data-v="inconnue">Je ne sais plus</button></div><div data-saisie-date></div></div></div>
      <div class="aj-ligne"><span>Version</span><div class="aj-choix" data-version><button data-v="VO">VO</button><button data-v="VF">VF</button><button data-imax-puce class="${e.imax ? "actif" : ""}">IMAX</button></div></div>
      <div class="aj-ligne"><span>Au cinéma</span><label class="interrupteur"><input type="checkbox" data-cine ${cinema ? "checked" : ""}><span></span></label></div>
      <div class="bloc-cine ${cinema ? "" : "cache"}" data-bloc-cine>
        ${mesCinemas.length ? `<div class="aj-tags" data-mes-cines>${mesCinemas.map(c => `<button class="${cinema?.nom === c.cinema ? "actif" : ""}" data-cine-nom="${esc(c.cinema)}">${esc(c.cinema)}</button>`).join("")}</div>` : ""}
        <input class="aj-champ" data-cine-recherche placeholder="${mesCinemas.length ? "Un autre cinéma" : "Nom du cinéma"}" value="${cinema && !mesCinemas.some(c => c.cinema === cinema.nom) ? esc(cinema.nom) : ""}" autocomplete="off">
        <div class="res-recherche" data-cine-res></div>
        <label class="aj-ligne"><span>Salle</span><input class="aj-valeur" data-salle value="${esc(cinema?.salle || "")}" inputmode="numeric" placeholder="–"></label>
        <label class="aj-ligne"><span>Prix payé <small class="discret">(supplément si abonné)</small></span><span class="aj-euros"><input class="aj-valeur" data-prix type="number" step="0.1" min="0" inputmode="decimal" value="${e.prix ?? ""}" placeholder="–"> €</span></label>
      </div>
      <div class="aj-ligne aj-avec"><span>Avec</span><div class="aj-tags">${Object.entries(S.amis).map(([id, a]) => `<button class="${(e.avec || []).includes(id) ? "actif" : ""}" data-ami="${esc(id)}">${esc((a.profil?.nom || id).split(" ")[0])}</button>`).join("")}${persos.map(p => `<button class="${(e.avec || []).some(x => S.normNom(x) === S.normNom(p)) ? "actif" : ""}" data-perso="${esc(p)}">${esc(p)}</button>`).join("")}${S.mesCompagnons().map((g, i) => `<button class="groupe" data-groupe="${i}">${esc(g.nom)}</button>`).join("")}</div></div>
      <input class="aj-champ" data-avec-libre placeholder="Quelqu'un d'autre ? Son nom (virgules entre plusieurs)" value="${esc((e.avec || []).filter(x => !S.amis[x] && !persos.some(p => S.normNom(p) === S.normNom(x))).join(", "))}">
      <div class="aj-ligne aj-avec"><span>Listes</span><div class="aj-tags" data-aj-listes>${Object.entries(S.vivants(S.moi.listes || {})).filter(([, v]) => !v.auto && !v.regles && (v.items || []).includes(cle)).map(([id, v]) => `<button type="button" class="actif" data-aj-l="${id}">${esc(v.nom)}</button>`).join("")}<button type="button" class="aj-plus-mot aj-plus-liste" data-aj-plus-liste>+ Liste</button></div></div>
      <div class="aj-listes-choix" data-aj-listes-choix hidden></div>
      <div class="aj-ligne aj-avec"><span>Mots-clés</span><div class="aj-tags" data-mots>${S.motsClesAjout(t.etiquettes).map(k => `<button type="button" class="${(t.etiquettes || []).includes(k) ? "actif" : ""}" data-mot="${esc(k)}">${esc(k)}</button>`).join("")}<button type="button" class="aj-plus-mot" data-mot-plus aria-label="Autre mot-clé">+</button></div></div>
    </div>
    <div class="plus-details" data-plus>
      <button type="button" class="aj-plus">Critique et notes détaillées</button>
      <div class="cache" data-details>
        <textarea class="aj-champ aj-critique" data-critique placeholder="Ta critique">${esc(e.critique || "")}</textarea>
        <div class="aj-lignes">
          <div class="aj-ligne"><span>Critique privée</span><label class="interrupteur"><input type="checkbox" data-critique-privee ${e.critique_privee ? "checked" : ""}><span></span></label></div>
          <div class="aj-ligne"><span>Cacher ce visionnage à tes amis</span><label class="interrupteur"><input type="checkbox" data-prive ${e.prive ? "checked" : ""}><span></span></label></div>
        </div>
        <p class="mini discret mini-notes-aide">Touche le nom d'un critère pour dire que tu ne le notes pas sur ce film.</p>
        <div class="mini-notes" data-mini-notes></div>
        <div class="crit-ajout"><button type="button" class="lien" data-crit-ajout>+ Ajouter un critère</button><div data-crit-choix class="cache"></div></div>
      </div>
    </div>`;
  const pied = el(o.suite
    ? `<div class="pied-m pied-completer"><button class="aj-supprimer" data-passer>Passer</button><button class="aj-supprimer" data-garder>Garder tel quel</button><button class="bouton principal grand" data-ok>Enregistrer</button></div>`
    : `<div class="pied-m">${ex?.id ? `<button class="aj-supprimer" data-suppr>Supprimer</button>` : ""}<button class="bouton principal grand" data-ok>${ex?.id ? "Enregistrer" : "Ajouter au journal"}</button></div>`);
  $(".pied-m", modale)?.remove(); modale.append(pied);
  const chiffreAj = $("[data-chiffre-aj]", corps);
  const ecrireNote = () => { chiffreAj.textContent = e.note == null ? "" : S.fmtNote(e.note); };
  let rev = !!e.revision;
  $("[data-rev]", corps).onclick = ev => { rev = !rev; ev.currentTarget.classList.toggle("actif", rev); };
  const rangee = S.rangee(e.note, v => { e.note = v; ecrireNote(); }, { grande: true, delai: 0 });
  rangee.addEventListener("click", () => { e.note = rangee.valeur(); ecrireNote(); });
  $("[data-note]", corps).append(rangee); ecrireNote();
  $("[data-coeur]", corps).onclick = ev => { e.coeur = !e.coeur; coeurChoisi = true; ev.currentTarget.classList.toggle("actif", e.coeur); };
  // date : aujourd'hui / hier / autre (jour exact, mois ou année)
  let mo = moment, precision = precisionInit, date = e.date;
  const saisie = () => {
    const z = $("[data-saisie-date]", corps);
    const an = (date || S.aujourdhui()).slice(0, 4), mois = ((date || "").length >= 7 ? date : S.aujourdhui()).slice(0, 7);
    if (precision === "inconnue") {
      z.innerHTML = `<span class="mini discret">Il compte dans ton journal, sans entrer dans les stats par mois ni par année. Il passe avant tes autres visionnages (c'est le premier).</span>`; date = "";
      if (!ex && typeof rev !== "undefined") { rev = false; const b = $("[data-rev]", corps); if (b) b.classList.remove("actif"); }
      return;
    }
    z.innerHTML = precision === "jour" ? `<input class="champ" type="date" value="${(date || "").length === 10 ? date : S.aujourdhui()}" max="${S.aujourdhui()}">`
      : precision === "mois" ? `<input class="champ" type="month" value="${mois}" max="${S.aujourdhui().slice(0, 7)}">`
      : `<input class="champ" type="number" min="1900" max="${S.aujourdhui().slice(0, 4)}" value="${an}" inputmode="numeric">`;
    const i = $("input", z); const lire = () => { date = i.value || date; }; i.oninput = lire; lire();
  };
  const majDate = () => {
    $$("[data-moment] button", corps).forEach(b => b.classList.toggle("actif", b.dataset.v === mo));
    $$("[data-precision] button", corps).forEach(b => b.classList.toggle("actif", b.dataset.v === precision));
    $("[data-autre]", corps).classList.toggle("cache", mo !== "autre");
    if (mo === "auj") date = S.aujourdhui(); else if (mo === "hier") date = S.hier(); else saisie();
  };
  $$("[data-moment] button", corps).forEach(b => b.onclick = () => { mo = b.dataset.v; majDate(); });
  $$("[data-precision] button", corps).forEach(b => b.onclick = () => { precision = b.dataset.v; majDate(); });
  majDate();
  let version = e.version === "VF" ? "VF" : e.version ? "VO" : "";
  const majVersion = () => $$("[data-version] button", corps).forEach(b => b.classList.toggle("actif", b.dataset.v === version));
  $$("[data-version] button", corps).forEach(b => b.onclick = () => { version = version === b.dataset.v ? "" : b.dataset.v; majVersion(); });
  majVersion();
  // cinéma : tes cinémas d'abord, puis la recherche (OpenStreetMap)
  const blocCine = $("[data-bloc-cine]", corps);
  $("[data-cine]", corps).onchange = ev => { blocCine.classList.toggle("cache", !ev.target.checked); cinema = ev.target.checked ? (cinema || { nom: mesCinemas[0]?.cinema || "", salle: "" }) : null; peindreCines(); majPrix && majPrix(); };
  const peindreCines = () => $$("[data-cine-nom]", corps).forEach(b => b.classList.toggle("actif", cinema?.nom === b.dataset.cineNom));
  // prix par défaut du cinéma habituel (prix IMAX si IMAX est coché), sauf si tu as tapé un autre prix
  let imax = !!e.imax, prixAuto = e.prix == null;
  const prixDe = nom => { const h = habituels.find(x => x.nom === nom); if (!h) return null; return imax && h.prix_imax != null ? h.prix_imax : h.prix ?? null; };
  const majPrix = () => { if (!prixAuto || !cinema) return; const p = prixDe(cinema.nom); if (p != null) $("[data-prix]", corps).value = p; };
  $("[data-prix]", corps).oninput = () => { prixAuto = $("[data-prix]", corps).value === ""; };
  $("[data-imax-puce]", corps).onclick = ev => { ev.preventDefault(); imax = !imax; ev.currentTarget.classList.toggle("actif", imax);
    if (imax && !$("[data-cine]", corps).checked) { $("[data-cine]", corps).checked = true; $("[data-cine]", corps).onchange({ target: $("[data-cine]", corps) }); } majPrix(); };
  $$("[data-cine-nom]", corps).forEach(b => b.onclick = ev => { ev.preventDefault(); cinema = { nom: b.dataset.cineNom, salle: $("[data-salle]", corps).value }; $("[data-cine-recherche]", corps).value = ""; peindreCines(); majPrix(); });
  const rech = $("[data-cine-recherche]", corps), resC = $("[data-cine-res]", corps);
  rech.oninput = S.debounce(async () => {
    const q = rech.value.trim(); cinema = { nom: q, salle: $("[data-salle]", corps).value }; peindreCines();
    if (q.length < 2) { resC.innerHTML = ""; return; }
    try {
      const r = (await S.api("/api/cinemas?q=" + encodeURIComponent(q))).r;
      resC.innerHTML = r.map(c => `<div class="ligne" data-n="${esc(c.nom)}"><div class="corps"><b>${esc(c.nom)}</b><span>${esc(c.ville)}</span></div></div>`).join("");
      $$(".ligne", resC).forEach(l => l.onclick = () => { cinema = { nom: l.dataset.n, salle: $("[data-salle]", corps).value }; rech.value = mesCinemas.some(c => c.cinema === l.dataset.n) ? "" : l.dataset.n; resC.innerHTML = ""; peindreCines(); });
    } catch { resC.innerHTML = ""; }
  }, 350);
  if (cinema && mesCinemas.some(c => c.cinema === cinema.nom)) peindreCines();
  $$("[data-ami]", corps).forEach(b => b.onclick = () => b.classList.toggle("actif"));
  // compagnons habituels : un bouton ajoute (ou retire) toutes ses personnes
  const champAvec = $("[data-avec-libre]", corps);
  // qui était là : amis Silencio, compagnons récurrents (puces), et les autres (champ libre)
  const libres = () => champAvec.value.split(",").map(x => x.trim()).filter(Boolean);
  const noms = () => [...$$("[data-perso].actif", corps).map(b => b.dataset.perso), ...libres()];
  const present = p => noms().some(x => S.normNom(x) === S.normNom(p)) || $$("[data-ami].actif", corps).some(a => (S.amis[a.dataset.ami]?.profil?.nom || "").split(" ")[0].toLowerCase() === p.toLowerCase());
  const majGroupes = () => $$("[data-groupe]", corps).forEach(b => { const g = S.mesCompagnons()[+b.dataset.groupe]; b.classList.toggle("actif", g.personnes.every(present)); });
  $$("[data-perso]", corps).forEach(b => b.onclick = ev => { ev.preventDefault(); b.classList.toggle("actif"); majGroupes(); });
  $$("[data-ami]", corps).forEach(b => b.addEventListener("click", () => setTimeout(majGroupes)));
  $$("[data-groupe]", corps).forEach(b => b.onclick = ev => {
    ev.preventDefault(); const g = S.mesCompagnons()[+b.dataset.groupe];
    let l = libres(); const mettre = !b.classList.contains("actif");
    for (const p of g.personnes) {
      const ami = Object.entries(S.amis).find(([, a]) => (a.profil?.nom || "").split(" ")[0].toLowerCase() === p.toLowerCase());
      const puce = $$("[data-perso]", corps).find(x => x.dataset.perso.toLowerCase() === p.toLowerCase());
      if (ami) { const bb = $(`[data-ami="${CSS.escape(ami[0])}"]`, corps); if (bb) bb.classList.toggle("actif", mettre); }
      else if (puce) puce.classList.toggle("actif", mettre);
      else l = mettre ? (l.includes(p) ? l : [...l, p]) : l.filter(x => x !== p);
    }
    champAvec.value = l.join(", "); majGroupes();
  });
  champAvec.oninput = majGroupes; majGroupes();
  // v49 : « + Liste » : cocher une ou plusieurs listes sans quitter la fenêtre (l'ajout part tout de suite)
  const zl = $("[data-aj-listes]", corps), zc = $("[data-aj-listes-choix]", corps);
  zl.onclick = ev => {
    const b = ev.target.closest("button"); if (!b) return; ev.preventDefault();
    if (b.dataset.ajPlusListe != null) {
      const ls = Object.entries(S.vivants(S.moi.listes || {})).filter(([, v]) => !v.auto && !v.regles).sort((x, y) => String(y[1].maj || "").localeCompare(String(x[1].maj || "")));
      zc.innerHTML = `${ls.map(([id, v]) => `<label class="case"><input type="checkbox" data-aj-lc="${id}" ${(v.items || []).includes(cle) ? "checked" : ""}> ${esc(v.nom)} <small class="discret">${(v.items || []).length}</small></label>`).join("")}
        <div class="flex" style="gap:8px;margin-top:8px"><input class="champ" data-aj-nl placeholder="Nouvelle liste" style="height:34px"><button type="button" class="bouton petit" data-aj-creer>Créer</button></div>`;
      zc.hidden = !zc.hidden; return;
    }
    if (b.dataset.ajL) { S.agir("liste_item", { id: b.dataset.ajL, cle, val: false }, { toast: "Retiré de la liste", sansRendu: true }); b.remove(); }
  };
  zc.onchange = ev => {
    const c = ev.target.closest("[data-aj-lc]"); if (!c) return;
    S.agir("liste_item", { id: c.dataset.ajLc, cle, val: c.checked }, { toast: c.checked ? "Ajouté à la liste" : "Retiré de la liste", sansRendu: true });
    const deja = $(`[data-aj-l="${c.dataset.ajLc}"]`, zl);
    if (c.checked && !deja) zl.insertAdjacentHTML("afterbegin", `<button type="button" class="actif" data-aj-l="${c.dataset.ajLc}">${esc(S.moi.listes[c.dataset.ajLc]?.nom || "")}</button>`);
    if (!c.checked && deja) deja.remove();
  };
  zc.onclick = async ev => {
    if (!ev.target.closest("[data-aj-creer]")) return; ev.preventDefault();
    const nom = $("[data-aj-nl]", zc).value.trim(); if (!nom) return;
    await S.agir("liste", { liste: { nom, items: [cle] } }, { toast: `Liste « ${nom} » créée`, sansRendu: true });
    zl.insertAdjacentHTML("afterbegin", `<button type="button" class="actif">${esc(nom)}</button>`); zc.hidden = true;
  };
  // mots-clés (étiquettes) : ceux choisis dans Réglages › Affichage, et « + » pour un nouveau
  $("[data-mots]", corps).onclick = ev => {
    const b = ev.target.closest("button"); if (!b) return; ev.preventDefault();
    if (b.dataset.motPlus != null) {
      const k = (prompt("Nouveau mot-clé") || "").trim().slice(0, 40); if (!k) return;
      const liste = S.reglage("mots_cles", null) || S.motsClesAjout();
      if (!liste.includes(k)) S.agir("profil", { champs: { reglages: { mots_cles: [...liste, k] } } }, { toast: false, sansRendu: true, sansAnnuler: true });
      b.insertAdjacentHTML("beforebegin", `<button type="button" class="actif" data-mot="${esc(k)}">${esc(k)}</button>`); return;
    }
    b.classList.toggle("actif");
  };
  const plus = $("[data-plus]", corps);
  $("button", plus).onclick = () => { plus.classList.toggle("ouvert"); $("[data-details]", plus).classList.toggle("cache"); };
  if (ex && (ex.critique || ex.prive)) $("button", plus).click();
  // critères proposés selon le genre du film, plus ceux que tu ajoutes ; toucher un nom = « pas noté sur ce film »
  const crit = S.criteresDe(m, detail);
  const peindreCriteres = () => {
    $("[data-mini-notes]", corps).innerHTML = crit.actifs.map(k => `<button type="button" class="mn-lib ${detail[k] === 0 ? "exclu" : ""}" data-exclu="${esc(k)}" title="Noter / ne pas noter ce critère">${esc(S.libCritere(k))}</button><div class="points10 ${detail[k] === 0 ? "exclu" : ""}" data-detail="${esc(k)}">${Array.from({ length: 10 }, (_, i) => `<button type="button" class="${(detail[k] || 0) >= i + 1 ? "ok" : ""}" data-v="${i + 1}">${i + 1}</button>`).join("")}</div>`).join("");
    $$("[data-detail]", corps).forEach(g => $$("button", g).forEach(b => b.onclick = () => { const k = g.dataset.detail; const v = +b.dataset.v; detail[k] = detail[k] === v ? null : v; peindreCritere(k); }));
    $$("[data-exclu]", corps).forEach(b => b.onclick = () => { const k = b.dataset.exclu; detail[k] = detail[k] === 0 ? null : 0; peindreCritere(k); });
  };
  $("[data-crit-ajout]", corps).onclick = () => {
    const z = $("[data-crit-choix]", corps); z.classList.toggle("cache");
    const dispo = [...crit.suggeres, ...S.CRITERES_TOUS.map(x => x[0]).filter(k => !crit.actifs.includes(k) && !crit.suggeres.includes(k))];
    z.innerHTML = `<div class="aj-tags">${dispo.map(k => `<button type="button" data-crit="${k}" class="${crit.suggeres.includes(k) ? "suggere" : ""}">${esc(S.libCritere(k))}</button>`).join("")}<button type="button" data-crit-perso>Autre…</button></div>`;
    $$("[data-crit]", z).forEach(b => b.onclick = () => { crit.actifs.push(b.dataset.crit); z.classList.add("cache"); peindreCriteres(); });
    $("[data-crit-perso]", z).onclick = () => { const nom = (prompt("Nom du critère (ex. « Scène finale »)") || "").trim().slice(0, 40); if (!nom) return; crit.actifs.push("perso:" + nom); z.classList.add("cache"); peindreCriteres(); };
  };
  const peindreCritere = k => {
    const g = $(`[data-detail="${CSS.escape(k)}"]`, corps);
    $$("button", g).forEach(x => x.classList.toggle("ok", !!detail[k] && +x.dataset.v <= detail[k]));
    g.classList.toggle("exclu", detail[k] === 0); $(`[data-exclu="${CSS.escape(k)}"]`, corps).classList.toggle("exclu", detail[k] === 0);
  };
  peindreCriteres();
  const valider = async () => {
    const ou = cinema && cinema.nom !== undefined && $("[data-cine]", corps).checked ? { type: "cinema", cinema: cinema.nom, salle: $("[data-salle]", corps).value.trim() } : (ex?.ou && ex.ou.type !== "cinema" ? ex.ou : null);
    const avec = [...new Set([...$$("[data-ami].actif", corps).map(b => b.dataset.ami), ...$$("[data-perso].actif", corps).map(b => b.dataset.perso), ...$("[data-avec-libre]", corps).value.split(",").map(s => S.nomCanonique(s.trim())).filter(Boolean)])];
    const prix = ou?.type === "cinema" && $("[data-prix]", corps).value !== "" ? +$("[data-prix]", corps).value : null;
    const critique = $("[data-critique]", corps).value.trim(), privee = $("[data-critique-privee]", corps).checked;
    const dejaPublique = ex && ex.critique_privee === false && (ex.critique || "").trim() === critique;
    if (critique && !privee && !dejaPublique) {
      const oui = await S.demander("Critique publique", "Cette critique sera visible par tes amis et publiée sur Letterboxd et IMDb. Tu confirmes ?", "Publier", "La garder privée");
      if (!oui) { $("[data-critique-privee]", corps).checked = true; return; }
    }
    const entree = { id: ex?.id, cle, date: (mo === "autre" ? date : mo === "hier" ? S.hier() : S.aujourdhui()), note: e.note, coeur: e.coeur, coeur_choisi: coeurChoisi, revision: rev, critique: $("[data-critique]", corps).value.trim(), critique_privee: $("[data-critique-privee]", corps).checked, prive: $("[data-prive]", corps).checked, ou, prix, avec, version, imax: ou?.type === "cinema" && imax };
    if (o.suite) entree.approx = false;
    if (mo === "autre" && precision === "inconnue") { entree.date = ""; entree.approx = true; entree.date_inconnue = true; }
    else if (ex && !ex.date) entree.approx = false;
    $("[data-ok]", pied).disabled = true;
    try {
      await S.agir("journal", { entree }, { toast: ex ? "Modifié" : "Ajouté au journal", sansRendu: true });
      const mots = $$("[data-mot].actif", corps).map(b => b.dataset.mot), avant = t.etiquettes || [];
      const proposes = $$("[data-mot]", corps).map(b => b.dataset.mot);
      const etiq = [...new Set([...avant.filter(k => !proposes.includes(k)), ...mots])];
      if (JSON.stringify(etiq) !== JSON.stringify(avant)) await S.agir("titre", { cle, champs: { etiquettes: etiq } }, { toast: false, sansRendu: true });
      const d = Object.fromEntries(Object.entries(detail).filter(([, v]) => v != null));
      if (JSON.stringify(d) !== JSON.stringify(t.detail || {})) await S.agir("titre", { cle, champs: { detail: d } }, { toast: false, sansRendu: true });
      S.son("ajout");
      if (o.suite) return o.suite(true);
      S.fermerModale(); S.rafraichir(true);
    } catch { $("[data-ok]", pied).disabled = false; }
  };
  $("[data-ok]", pied).onclick = valider;
  const pas = $("[data-passer]", pied); if (pas) pas.onclick = () => o.suite(false);
  const gar = $("[data-garder]", pied); if (gar) gar.onclick = () => o.suite(true);
  const ret = $("[data-retour]", corps); if (ret) ret.onclick = () => { S.fermerModale(); setTimeout(() => S.ouvrirAjout(), 320); };
  const sup = $("[data-suppr]", pied); if (sup) sup.onclick = async () => { await S.agir("suppr_journal", { id: ex.id }, { toast: "Supprimé", sansRendu: true }); S.fermerModale(); S.rafraichir(true); };
  const clavier = ev => {
    if (ev.target.matches("textarea, input:not([type=checkbox])")) { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) valider(); return; }
    if (/^[0-9]$/.test(ev.key)) { e.note = ev.key === "0" ? 10 : +ev.key; rangee.fixer(e.note); ecrireNote(); S.son("note", e.note); ev.preventDefault(); }
    if (ev.key === "." || ev.key === ",") { if (e.note) { e.note = Math.max(.5, e.note - .5); rangee.fixer(e.note); ecrireNote(); } ev.preventDefault(); }
    if (ev.key === "Enter") { ev.preventDefault(); valider(); }
  };
  corps.onkeydown = clavier;
  corps.tabIndex = -1; corps.focus({ preventScroll: true });
  modale.clavier = clavier;
}
})();

// ------------------------------------------------------------------ petite carte à tuiles OpenStreetMap (sans bibliothèque)
// points : [{ lat, lon, r, titre }] ; cadrée automatiquement, zoom + / −, fond assombri pour la DA
(function () {
const S = window.Silencio;
const lon2x = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * 2 ** z; };
S.carteTuiles = (el, points, o = {}) => {
  const H = o.hauteur || 320;
  el.innerHTML = `<div class="tuiles" style="height:${H}px"><div class="tuiles-fond"></div><div class="tuiles-pts"></div>
    <div class="tuiles-zoom"><button data-z="1" aria-label="Zoomer">+</button><button data-z="-1" aria-label="Dézoomer">−</button></div>
    <span class="tuiles-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span></div>`;
  const boite = el.firstElementChild;
  const W = () => boite.clientWidth || 600;
  // le zoom qui fait tenir tous les points
  let z = 15;
  const lats = points.map(p => p.lat), lons = points.map(p => p.lon);
  const cLat = (Math.min(...lats) + Math.max(...lats)) / 2, cLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  while (z > 3 && (lon2x(Math.max(...lons), z) - lon2x(Math.min(...lons), z) > W() - 80 || lat2y(Math.min(...lats), z) - lat2y(Math.max(...lats), z) > H - 80)) z--;
  if (points.length === 1) z = 14;
  let centre = { lat: cLat, lon: cLon };
  const dessiner = () => {
    const w = W(), cx = lon2x(centre.lon, z), cy = lat2y(centre.lat, z);
    const x0 = cx - w / 2, y0 = cy - H / 2, n = 2 ** z;
    let html = "";
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w) / 256); tx++)
      for (let ty = Math.max(0, Math.floor(y0 / 256)); ty <= Math.min(n - 1, Math.floor((y0 + H) / 256)); ty++)
        html += `<img alt="" draggable="false" src="https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png" style="left:${Math.round(tx * 256 - x0)}px;top:${Math.round(ty * 256 - y0)}px">`;
    boite.querySelector(".tuiles-fond").innerHTML = html;
    boite.querySelector(".tuiles-pts").innerHTML = points.map((p, i) => `<i data-i="${i}" style="left:${lon2x(p.lon, z) - x0}px;top:${lat2y(p.lat, z) - y0}px;width:${2 * p.r}px;height:${2 * p.r}px"></i>`).join("");
    boite.querySelectorAll(".tuiles-pts i").forEach(pt => {
      pt.onpointerenter = pt.onclick = ev => S.infobulle && S.infobulle(points[+pt.dataset.i].titre, ev);
      pt.onpointerleave = () => S.infobulle && S.infobulle(null);
    });
  };
  boite.querySelectorAll("[data-z]").forEach(b => b.onclick = () => { z = Math.max(3, Math.min(18, z + +b.dataset.z)); dessiner(); });
  // glisser pour déplacer
  let dep = null;
  boite.addEventListener("pointerdown", e => { if (e.target.closest("button, a, i")) return; dep = { x: e.clientX, y: e.clientY, cx: lon2x(centre.lon, z), cy: lat2y(centre.lat, z) }; boite.setPointerCapture(e.pointerId); });
  boite.addEventListener("pointermove", e => { if (!dep) return; const x = dep.cx - (e.clientX - dep.x), y = dep.cy - (e.clientY - dep.y), n = 256 * 2 ** z;
    centre = { lon: x / n * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI }; dessiner(); });
  boite.addEventListener("pointerup", () => { dep = null; });
  dessiner();
};
})();
