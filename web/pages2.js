/* Silencio — pages : profil, journal, listes, watchlist, amis, découvrir, palmarès, mots-clés, notifications, réglages. */
(function () {
"use strict";
const S = window.Silencio, P = S.pages, G = S.graph, St = S.stats;
const { $, $$, esc, ico, el } = S;
const moyenne = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const estMoi = pid => !pid || pid === S.etat.appareil.profil;

// ------------------------------------------------------------------ profil
P.profil = async (vue, args, params) => {
  const pid = args[0] && !estMoi(args[0]) ? args[0] : "";
  const doc = S.docDe(pid);
  if (!doc) { vue.innerHTML = S.vide("Profil inconnu"); return; }
  if (!S.base) S.chargerBase().then(() => S.rafraichir(true)).catch(() => {});
  const onglet = params.o || "films";
  const nom = doc.profil?.nom || pid;
  const d = St.donnees(pid || undefined);
  const T = d.T, V = d.V;
  const heures = Math.round(T.reduce((s, t) => s + (t.m?.r || 0) * (t.part ?? 1), 0) / 60);
  const ban = doc.profil?.banniere;
  const compat = pid ? St.compat("", pid) : null;
  const base = `#/profil${pid ? "/" + encodeURIComponent(pid) : ""}`;
  const ONGLETS = [...(pid ? [["cote", "Toi et " + nom.split(" ")[0]]] : []), ["films", "Films"], ["journal", "Journal"], ["watchlist", "Watchlist"], ["listes", "Listes"], ["critiques", "Critiques"], ["wrapped", "Wrapped"], ["personnes", "Personnes"], ["collection", "Collection"], ["seances", "Séances"], ["etiquettes", "Étiquettes"]];
  // ton année en direct : où tu en es, et à ce rythme où tu finiras
  const an = S.aujourdhui().slice(0, 4);
  const Va = V.filter(v => v.date?.startsWith(an) && !v.approx);
  const anneeDirect = (() => {
    if (pid || !Va.length) return "";
    const debut = new Date(+an, 0, 1), fin = new Date(+an + 1, 0, 1), maintenant = new Date();
    const part = Math.max(.02, (maintenant - debut) / (fin - debut));
    const titresAn = [...new Set(Va.map(v => v.cle))];
    const notes = Va.map(v => v.note).filter(n => n != null);
    const top = titresAn.map(c => [c, S.monTitre(c).note]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const min = titresAn.reduce((s2, c) => s2 + ((S.info(c) || {}).ty === "m" ? ((S.info(c) || {}).r || 0) : 0), 0);
    return `<a class="annee-direct" href="#/wrapped/${an}"><div class="ad-tete"><b>${an}</b><span>→</span></div>
      <div class="ad-chiffres"><span><b>${titresAn.length}</b> titres</span><span><b>${S.fmtNombre(Math.round(min / 60))}</b> h</span><span><b>${notes.length ? S.fmtNote(Math.round(notes.reduce((a, b) => a + b, 0) / notes.length * 10) / 10) : "–"}</b> moy.</span><span><b>${Va.filter(v => v.ou?.type === "cinema").length}</b> au ciné</span></div>
      ${top.length ? `<div class="ad-top">${top.map(([c, n]) => `<span>${S.affiche(S.info(c) || {}, { taille: "w92" })}<em>${S.fmtNote(n)}</em></span>`).join("")}</div>` : ""}</a>`;
  })();
  vue.innerHTML = `
    <div class="banniere">${ban?.image ? `<img src="${S.img(ban.image, "w1280")}" alt="">` : ""}</div>
    <div class="profil-tete">${S.avatar(pid || S.etat.appareil.profil, nom)}<div class="espace" style="min-width:0"><h1>${esc(nom)}</h1>${doc.profil?.bio ? `<div class="muet petit">${esc(doc.profil.bio)}</div>` : ""}${compat?.n ? `<div class="petit" style="color:var(--accent)">${compat.accord} % d'accord avec toi</div>` : ""}</div>
      ${pid ? "" : `<nav class="liens-tete"><button data-editer>Modifier</button><button class="tel" data-menu>Menu</button><a href="#/reglages">Réglages</a></nav>`}</div>
    <div class="chiffres-ligne"><span><b>${S.fmtNombre(T.filter(t => t.m?.ty !== "t").length)}</b> film${T.filter(t => t.m?.ty !== "t").length > 1 ? "s" : ""}</span><span><b>${S.fmtNombre(T.filter(t => t.m?.ty === "t").length)}</b> série${T.filter(t => t.m?.ty === "t").length > 1 ? "s" : ""}</span><span><b>${S.fmtNombre(heures)}</b> h</span><span><b>${S.fmtNote(moyenne(T.map(t => t.note).filter(n => n != null)))}</b> moy.</span></div>
    ${(() => { // la répartition de tes notes, comme sur ton profil Letterboxd
      const notes = T.map(t => t.note).filter(n => n != null); if (notes.length < 5) return "";
      const cats = Array.from({ length: 20 }, (_, i) => (i + 1) / 2), cpt = cats.map(c => notes.filter(n => n === c).length), max = Math.max(...cpt, 1);
      const mode = cats[cpt.indexOf(Math.max(...cpt))];
      return `<a class="profil-histo" href="#/stats?o=chiffres" title="Tes notes"><div class="ph-barres">${cpt.map((v, i) => `<i style="height:${Math.max(3, Math.round(v / max * 100))}%" title="${S.fmtNote(cats[i])} : ${v}"></i>`).join("")}</div>
        <div class="ph-axe"><span>½</span><span><b>${S.fmtNote(Math.round(moyenne(notes) * 10) / 10)}</b> moy.</span><span>10</span></div></a>`; })()}
    <div data-twinpicks hidden></div>
    ${pid ? "" : anneeDirect || `<a class="bouton principal bouton-wrapped" href="#/wrapped/${an}">Ton année ${an}</a>`}
    <div class="onglets">${(() => {
      // ton profil : Journal, Watchlist et Listes ouvrent les mêmes pages que le menu (mêmes boutons, mêmes actions)
      const MENU = pid ? {} : { journal: "#/journal", watchlist: "#/watchlist", listes: "#/listes" };
      const PRINCIPAUX = ["cote", "films", "journal", "watchlist", "listes", "critiques"];
      const autres = ONGLETS.filter(([k]) => !PRINCIPAUX.includes(k)), ouvert = autres.some(([k]) => k === onglet);
      const b = ([k, l]) => `<a href="${MENU[k] || `${base}?o=${k}`}"><button class="${onglet === k ? "actif" : ""}">${l}</button></a>`;
      return ONGLETS.filter(([k]) => PRINCIPAUX.includes(k)).map(b).join("") + (ouvert ? autres.map(b).join("") : `<button class="onglets-plus" data-plus-onglets aria-label="Plus d'onglets">⋯</button><span class="cache" data-autres-onglets>${autres.map(b).join("")}</span>`);
    })()}</div>
    <div data-contenu></div>`;
  const z = $("[data-contenu]", vue);
  const po = $("[data-plus-onglets]", vue); if (po) po.onclick = () => { $("[data-autres-onglets]", vue).classList.remove("cache"); $("[data-autres-onglets]", vue).style.display = "contents"; po.remove(); };
  const ed = $("[data-editer]", vue); if (ed) ed.onclick = editerProfil;
  palmaresTwinPicks($("[data-twinpicks]", vue), pid);
  ({ cote: () => coteACote(z, pid, nom), films: () => ongletFilms(z, pid, T), journal: () => rendreJournal(z, doc, pid), watchlist: () => ongletWatchlist(z, doc, pid),
    listes: () => cartesListes(z, doc, pid), critiques: () => critiques(z, V), citations: () => citations(z, doc), personnes: () => personnesFavorites(z, doc), wrapped: () => pid ? (z.innerHTML = S.vide("Le Wrapped est sur ton profil")) : wrappedMois(z, V, ""),
    collection: () => { const c = Object.entries(S.vivants(doc.titres)).filter(([, t]) => t.collection); const fmts = [...new Set(c.map(([, t]) => t.collection.format))]; z.innerHTML = c.length ? `<div class="puces" style="margin-bottom:12px">${fmts.map(f => `<span class="puce">${esc(f)}, ${c.filter(([, t]) => t.collection.format === f).length}</span>`).join("")}</div><div class="grille">${c.map(([k, t]) => S.vignette(k, { sous: [t.collection.format, t.collection.edition].filter(Boolean).join(", ") })).join("")}</div>` : S.vide("Ta collection est vide", "Bouton « Collection » sur la page d'un film (Blu-ray, DVD, 4K…)."); },
    seances: () => seances(z, V), annees: () => annees(z, V),
    etiquettes: () => { const par = {}; T.forEach(t => (t.etiquettes || []).forEach(e => (par[e] = par[e] || []).push(t)));
      const l = Object.entries(par).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      z.innerHTML = l.length ? `<div class="lignes">${l.map(([e, ts]) => { const n = ts.map(t => t.note).filter(x => x != null); return `<a class="ligne ligne-liste" href="#/etiquette/${encodeURIComponent(e)}${pid ? "?p=" + encodeURIComponent(pid) : ""}">${S.affiche(ts[0].m || {}, { taille: "w92" })}<div class="corps"><b>${esc(e)}</b><span>${S.pluriel(ts.length, "titre")}${n.length ? `, moyenne ${S.fmtNote(Math.round(n.reduce((a, b) => a + b, 0) / n.length * 10) / 10)}` : ""}</span></div></a>`; }).join("")}</div>`
        : S.vide("Aucune étiquette", "Ajoute des étiquettes depuis la page d'un film (« Toi » → Étiquettes)."); },
  }[onglet] || (() => {}))();
};

function editerProfil() {
  const p = S.moi.profil;
  const corps = el(`<div><div class="flex" style="gap:14px;align-items:center;margin-bottom:6px"><span data-photo-ap>${S.avatar(S.etat.appareil.profil, p.nom, 64)}</span><button class="bouton petit" data-photo>Photo de profil</button>${p.photo_perso ? `<button class="lien" data-photo-suppr>Retirer</button>` : ""}</div><label class="etiquette" style="margin-top:0">Nom</label><input class="champ" data-nom value="${esc(p.nom)}"><label class="etiquette">Une phrase sur toi</label><input class="champ" data-bio value="${esc(p.bio || "")}" placeholder="« Ceci n'est pas une pipe. »"><label class="etiquette">Bannière</label><div class="mini discret" style="margin-bottom:8px">Une image tirée d'un des films que tu as vus</div><div class="grille" data-bans style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))"></div></div>`);
  S.ouvrirModale({ titre: "Ton profil", corps, large: true, pied: `<button class="bouton principal" data-ok>Enregistrer</button>` });
  let ban = p.banniere, photo;
  $("[data-photo]", corps).onclick = async () => { const d = await S.choisirPhoto(); if (!d) return; photo = d; $("[data-photo-ap]", corps).innerHTML = `<img class="avatar avatar-img" src="${d}" style="width:64px;height:64px" alt="">`; };
  const ps = $("[data-photo-suppr]", corps); if (ps) ps.onclick = () => { photo = ""; $("[data-photo-ap]", corps).innerHTML = S.avatar("", p.nom, 64); };
  const films = Object.entries(S.vivants(S.moi.titres)).filter(([c, t]) => (t.note ?? 0) >= 7 || t.coeur).map(([c]) => c).filter(c => S.info(c)?.fd).sort((a, b) => (S.monTitre(b).note || 0) - (S.monTitre(a).note || 0)).slice(0, 60);
  $("[data-bans]", corps).innerHTML = films.map(c => `<button data-c="${c}" style="border-radius:8px;overflow:hidden;aspect-ratio:16/9;outline:${ban?.cle === c ? "2px solid var(--accent)" : "none"}"><img src="${S.img(S.info(c).fd, "w300")}" alt="${esc(S.nomTitre(S.info(c)))}" loading="lazy" style="width:100%;height:100%;object-fit:cover"></button>`).join("") || `<div class="mini discret">Note quelques films 7 ou plus pour choisir une bannière.</div>`;
  $$("[data-c]", corps).forEach(b => b.onclick = () => { ban = { cle: b.dataset.c, image: S.info(b.dataset.c).fd }; $$("[data-c]", corps).forEach(x => x.style.outline = x === b ? "2px solid var(--accent)" : "none"); });
  $("[data-ok]", corps.closest(".modale")).onclick = async () => { await S.agir("profil", { champs: { nom: $("[data-nom]", corps).value.trim() || p.nom, bio: $("[data-bio]", corps).value.trim(), banniere: ban, ...(photo !== undefined ? { photo_perso: photo } : {}) } }, { toast: "Profil enregistré", sansRendu: true }); S.fermerModale(); S.rafraichir(true); };
}

// onglet Films : filtres combinés, grille / liste / tableau
function ongletFilms(z, pid, T) {
  const f = S.filtresMemo["films_" + pid] = S.filtresMemo["films_" + pid] || { q: "", genre: "", decennie: "", pays: "", note: "", format: "", type: "", etiquette: "", coeur: false, tri: "vu", vue: "grille", sens: -1 };
  const genres = [...new Set(T.flatMap(t => t.m?.g || []))].sort((a, b) => (S.GENRES[a] || "").localeCompare(S.GENRES[b] || ""));
  const decs = [...new Set(T.map(t => t.m?.a ? Math.floor(t.m.a / 10) * 10 : null).filter(Boolean))].sort().reverse();
  const pays = [...new Set(T.flatMap(t => t.m?.p || []))].map(p => [p, S.pays(p)]).sort((a, b) => a[1].localeCompare(b[1]));
  const etqs = [...new Set(T.flatMap(t => t.etiquettes || []))].sort();
  z.innerHTML = `<div class="filtres">
      <input class="champ recherche-l" data-f="q" placeholder="Titre, personne…" value="${esc(f.q)}">
      <button class="puce ${f.plus ? "actif" : ""}" data-filtres-plus>Filtres</button>
      <div class="filtres-plus ${f.plus ? "" : "cache"}" style="display:contents">
      <select class="champ" data-f="type"><option value="">Films et séries</option><option value="m">Films</option><option value="t">Séries</option></select>
      <select class="champ" data-f="format"><option value="">Formats</option>${Object.entries(S.FORMATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
      <select class="champ" data-f="genre"><option value="">Genres</option>${genres.map(g => `<option value="${g}">${esc(S.GENRES[g] || g)}</option>`).join("")}</select>
      <select class="champ" data-f="decennie"><option value="">Décennies</option>${decs.map(d => `<option value="${d}">années ${String(d).slice(2)}</option>`).join("")}</select>
      <select class="champ" data-f="pays"><option value="">Pays</option>${pays.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select>
      <select class="champ" data-f="note"><option value="">Notes</option><option value="9">9 et plus</option><option value="8">8 et plus</option><option value="7">7 et plus</option><option value="-5">5 et moins</option><option value="sans">Sans note</option></select>
      ${etqs.length ? `<select class="champ" data-f="etiquette"><option value="">Étiquettes</option>${etqs.map(e => `<option>${esc(e)}</option>`).join("")}</select>` : ""}
      <button class="puce ${f.coeur ? "actif" : ""}" data-coeur>Coups de cœur</button>
      </div>
      <span class="espace"></span>
      <select class="champ" data-f="tri"><option value="vu">Vu récemment</option><option value="note">Ta note</option><option value="annee">Année</option><option value="titre">Titre</option><option value="imdb">IMDb</option><option value="ecart">Écart avec IMDb</option><option value="duree">Durée</option><option value="pop">Popularité (votes IMDb)</option></select>
      <div class="segments" data-vue><button data-v="grille">Grille</button><button data-v="liste">Liste</button><button data-v="tableau">Tableau</button></div>
    </div><div class="mini discret" data-compte style="margin-bottom:10px"></div><div data-res></div>`;
  $$("[data-f]", z).forEach(c => { c.value = f[c.dataset.f] ?? ""; c.oninput = c.onchange = () => { f[c.dataset.f] = c.value; peindre(); }; });
  $("[data-filtres-plus]", z).onclick = e => { f.plus = !f.plus; e.currentTarget.classList.toggle("actif", f.plus); $(".filtres-plus", z).classList.toggle("cache", !f.plus); };
  $("[data-coeur]", z).onclick = e => { f.coeur = !f.coeur; e.currentTarget.classList.toggle("actif", f.coeur); peindre(); };
  $$("[data-vue] button", z).forEach(b => b.onclick = () => { f.vue = b.dataset.v; peindre(); });
  const norm = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const peindre = () => {
    $$("[data-vue] button", z).forEach(b => b.classList.toggle("actif", b.dataset.v === f.vue));
    const q = norm(f.q);
    let l = T.filter(t => {
      const m = t.m || {};
      if (f.type && m.ty !== f.type) return false;
      if (f.format && m.fmt !== f.format) return false;
      if (f.genre && !(m.g || []).includes(+f.genre)) return false;
      if (f.decennie && Math.floor((m.a || 0) / 10) * 10 !== +f.decennie) return false;
      if (f.pays && !(m.p || []).includes(f.pays)) return false;
      if (f.note === "sans" ? t.note != null : f.note && (+f.note > 0 ? (t.note ?? -1) < +f.note : (t.note ?? 99) > -f.note)) return false;
      if (f.etiquette && !(t.etiquettes || []).includes(f.etiquette)) return false;
      if (f.coeur && !t.coeur) return false;
      if (q) { const noms = [m.t, m.o, ...[...(m.re || []), ...(m.ca || []).slice(0, 6), ...Object.values(m.eq || {}).flat()].map(id => S.base?.pers?.[id]?.n)]; if (!noms.some(n => norm(n).includes(q))) return false; }
      return true;
    });
    const cle = { vu: t => t.dates[t.dates.length - 1] || "", note: t => t.note ?? -1, annee: t => t.m?.a || 0, titre: t => norm(S.nomTitre(t.m)), imdb: t => t.m?.ir || 0, ecart: t => t.note != null && t.m?.ir ? t.note - t.m.ir : -99, duree: t => t.m?.r || 0 }[f.tri] || (t => 0);
    const sens = f.tri === "titre" ? 1 : -1;
    if (f.tri === "note") l.sort((a, b) => S.comparerNotes(a.cle, b.cle, estMoi(pid) ? S.moi : doc));
    else if (f.tri === "pop") l.sort((a, b) => (b.m?.iv || 0) - (a.m?.iv || 0));
    else l.sort((a, b) => { const x = cle(a), y = cle(b); return (x > y ? 1 : x < y ? -1 : 0) * sens; });
    $("[data-compte]", z).textContent = `${S.pluriel(l.length, "titre")}${l.length !== T.length ? ` sur ${T.length}` : ""}`;
    const r = $("[data-res]", z);
    const max = S.filtresMemo["films_max_" + pid] || 240;
    const plus = l.length > max ? `<div class="centre" style="margin:16px"><button class="bouton" data-plus>Afficher plus (${l.length - max})</button></div>` : "";
    if (f.vue === "grille") r.innerHTML = `<div class="grille">${l.slice(0, max).map(t => S.vignette(t.cle, { note: t.note, coeur: t.coeur, notes: !pid, sous: t.m?.a || "" })).join("")}</div>` + plus;
    else if (f.vue === "liste") { r.innerHTML = `<div class="lignes">${l.slice(0, max).map(t => S.ligneTitre(t.cle, { glisse: estMoi(pid), droite: `<span class="note-txt ${t.coeur ? "cc" : ""}">${S.fmtNote(t.note)}</span>` })).join("")}</div>` + plus; S.activerGlisse(r); }
    else {
      const cols = [["titre", "Titre"], ["annee", "Année", 1], ["note", "Note", 1], ["imdb", "IMDb", 1], ["ecart", "Écart", 1], ["duree", "Durée", 1], ["", "Réalisation"], ["vu", "Vu le", 1]];
      r.innerHTML = `<div class="defile-x"><table class="tableau"><thead><tr>${cols.map(([k, lb, n]) => `<th class="${n ? "num" : ""} ${k === f.tri ? "tri" : ""}" data-tri="${k}">${lb}</th>`).join("")}</tr></thead><tbody>${l.slice(0, max).map(t => { const m = t.m || {}; const ec = t.note != null && m.ir ? t.note - m.ir : null; return `<tr><td><a href="#/titre/${t.cle}">${esc(S.nomTitre(m))}</a></td><td class="num">${m.a || ""}</td><td class="num note-txt ${t.coeur ? "cc" : ""}">${S.fmtNote(t.note)}</td><td class="num">${m.ir ? S.fmtNote(m.ir) : "–"}</td><td class="num" style="color:${ec == null ? "" : ec >= 0 ? "var(--vert)" : "var(--c8)"}">${ec == null ? "–" : (ec > 0 ? "+" : "") + S.fmtNote(ec)}</td><td class="num">${m.ty === "m" ? S.duree(m.r) : ""}</td><td>${(m.re || []).slice(0, 2).map(id => `<a href="#/personne/${id}">${esc(S.base?.pers?.[id]?.n || "")}</a>`).join(", ")}</td><td class="num nowrap">${t.dates.length ? S.fmtDate(t.dates[t.dates.length - 1], true) : ""}</td></tr>`; }).join("")}</tbody></table></div>` + plus;
      $$("[data-tri]", r).forEach(th => th.onclick = () => { if (th.dataset.tri) { f.tri = th.dataset.tri; $("[data-f=tri]", z).value = f.tri; peindre(); } });
    }
    const bp = $("[data-plus]", r); if (bp) bp.onclick = () => { S.filtresMemo["films_max_" + pid] = max + 480; peindre(); };
  };
  if (!S.base) { $("[data-res]", z).innerHTML = S.chargement(); return; }
  peindre();
}

function grilleCles(z, cles, vide) { z.innerHTML = cles.length ? `<div class="grille">${cles.map(c => S.vignette(c)).join("")}</div>` : S.vide(vide); }

function critiques(z, V) {
  const l = V.filter(v => v.critique).reverse();
  z.innerHTML = l.length ? l.map(v => `<div class="critique"><a class="flex" href="#/titre/${v.cle}">${S.affiche(S.info(v.cle) || {}, { taille: "w92" }).replace('class="affiche"', 'class="affiche" style="width:36px"')}<span class="espace"><b style="font-weight:550">${esc(S.nomTitre(S.info(v.cle)))}</b><br><span class="mini discret">${S.fmtDate(v.date)}</span></span>${v.note != null ? `<span class="note-txt">${S.fmtNote(v.note)}</span>` : ""}</a><p>${esc(v.critique)}</p></div>`).join("") : S.vide("Aucune critique");
}
// Wrapped : une carte par mois (et par année), qui lance le récap en plein écran
function wrappedMois(z, V, pid) {
  const mois = {};
  for (const v of V) if (v.date && v.date.length >= 7 && !v.approx) (mois[v.date.slice(0, 7)] = mois[v.date.slice(0, 7)] || []).push(v);
  const codes = Object.keys(mois).sort().reverse();
  if (!codes.length) { z.innerHTML = S.vide("Rien à résumer", "Ton journal est vide."); return; }
  const carte = (code, l) => {
    const cles = [...new Set(l.map(v => v.cle))];
    const notes = cles.map(c => (pid ? S.docDe(pid).titres?.[c]?.note : S.monTitre(c).note)).filter(n => n != null);
    const best = cles.map(c => [c, pid ? S.docDe(pid).titres?.[c]?.note : S.monTitre(c).note]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1])[0];
    const m = S.info(best ? best[0] : cles[0]) || {};
    const min = cles.reduce((s, c) => s + ((S.info(c) || {}).ty === "m" ? (S.info(c) || {}).r || 0 : 0), 0);
    return `<a class="wm-carte" href="#/wrapped/${code}?retour=profil">${m.fd || m.af ? `<img src="${S.img(m.fd || m.af, m.fd ? "w780" : "w342")}" alt="" loading="lazy">` : ""}<div class="wm-voile"></div>
      <div class="wm-txt"><b>${esc(code.length === 4 ? code : S.fmtDate(code))}</b><span>${S.pluriel(cles.length, "titre")} · ${S.fmtNombre(Math.round(min / 60))} h${notes.length ? ` · ${S.fmtNote(Math.round(notes.reduce((a, b) => a + b, 0) / notes.length * 10) / 10)}` : ""}</span>${best ? `<em>${esc(S.nomTitre(m))}</em>` : ""}</div></a>`;
  };
  const annees = [...new Set(codes.map(c => c.slice(0, 4)))];
  z.innerHTML = annees.map(a => `<section class="wm-annee"><h2>${a}</h2><div class="wm-grille">${carte(a, codes.filter(c => c.startsWith(a)).flatMap(c => mois[c]))}${codes.filter(c => c.startsWith(a)).map(c => carte(c, mois[c])).join("")}</div></section>`).join("");
}

// tes personnes favorites, rangées par niveau (★★★, ★★, ★, à suivre) puis par métier principal
function personnesFavorites(z, doc) {
  const fav = Object.entries(S.vivants(doc.favoris));
  if (!fav.length) { z.innerHTML = S.vide("Aucune personne favorite", "Sur la fiche d'une personne, choisis ★★★, ★★, ★ ou « À suivre »."); return; }
  const METIERS = [["acteur", "Acteurs et actrices"], ["real", "Réalisation"], ["scen", "Scénario"], ["image", "Image"], ["musique", "Musique"], ["montage", "Montage"]];
  const NIV = [[3, "★★★", "Panthéon"], [2, "★★", "J'adore"], [1, "★", "J'aime bien"], [0, "À suivre", "Tu les suis pour leurs sorties"]];
  z.innerHTML = NIV.map(([n, l, sous]) => {
    const ici = fav.filter(([, p]) => (p.niveau ?? 3) === n);
    if (!ici.length) return "";
    const parMetier = METIERS.map(([k, lib]) => [lib, ici.filter(([, p]) => (p.metier || "acteur") === k)]).filter(([, x]) => x.length);
    return `<section class="fav-niveau"><h2><span class="fav-etoiles">${l}</span> <small>${sous} · ${ici.length}</small></h2>${parMetier.map(([lib, x]) => `<h3>${lib}</h3><div class="fav-grille">${x.sort((a, b) => (a[1].nom || "").localeCompare(b[1].nom || "")).map(([id, p]) => `<a class="personne-v" href="#/personne/${id}">${S.portrait(p.photo, p.nom)}<b>${esc(p.nom)}</b></a>`).join("")}</div>`).join("")}</section>`;
  }).join("") + `<section class="fav-niveau"><h2>Leurs prochaines sorties <small>tous niveaux, « À suivre » compris</small></h2><div data-fav-sorties>${S.chargement()}</div></section>`;
  // les films et séries à venir de ces personnes, en tête ceux des favoris les mieux classés
  const niv = id => (doc.favoris[id]?.niveau ?? 3);
  const peindre = r => {
    const zs = $("[data-fav-sorties]", z); if (!zs) return;
    const l = (r || []).filter(x => !x.sortie && !x.vu).sort((a, b) => Math.max(...b.personnes.map(p => niv(p.id))) - Math.max(...a.personnes.map(p => niv(p.id))) || (a.date || "9").localeCompare(b.date || "9")).slice(0, 12);
    l.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, fd: x.fd, a: x.date ? +x.date.slice(0, 4) : null });
    zs.innerHTML = l.length ? `<div class="grille">${l.map(x => S.vignette(x.cle, { info: `${x.personnes.map(p => p.nom).slice(0, 2).join(", ")}${x.date ? " · " + S.fmtDate(x.date, true) : ""}` })).join("")}</div>`
      : `<p class="mini discret">Rien d'annoncé pour l'instant.</p>`;
  };
  if (S.memo.sorties) peindre(S.memo.sorties);
  else S.api("/api/sorties").then(d => { S.memo.sorties = d.r; peindre(d.r); }).catch(() => peindre([]));
}

function citations(z, doc) {
  const l = Object.entries(S.vivants(doc.titres)).flatMap(([c, t]) => (t.citations || []).map(x => [c, x]));
  z.innerHTML = l.length ? l.map(([c, x]) => `<div class="citation">${esc(x)}<div class="mini" style="font-family:var(--sans);font-style:normal;margin-top:6px"><a href="#/titre/${c}" style="color:var(--texte-2)">— ${esc(S.nomTitre(S.info(c)))}</a></div></div>`).join("") : S.vide("Aucune citation", "Ajoute tes répliques préférées depuis la page d'un film.");
}
function seances(z, V) {
  const l = V.filter(v => v.ou?.type === "cinema").reverse();
  z.innerHTML = l.length ? `<div class="defile-x"><table class="tableau"><thead><tr><th>Date</th><th>Film</th><th>Cinéma</th><th>Salle</th><th class="num">Prix</th><th>Avec</th></tr></thead><tbody>${l.map(v => `<tr><td class="nowrap">${S.fmtDate(v.date, true)}</td><td><a href="#/titre/${v.cle}">${esc(S.nomTitre(v.m || S.info(v.cle)))}</a></td><td>${esc(v.ou.cinema || "")}</td><td>${esc(v.ou.salle || "")}</td><td class="num">${v.prix != null ? S.fmtNote(v.prix) + " €" : ""}</td><td>${esc((v.avec || []).map(a => S.amis[a]?.profil?.nom || a).join(", "))}</td></tr>`).join("")}</tbody></table></div><p class="mini discret">${l.length} séances, ${S.fmtNote(l.reduce((s, v) => s + (v.prix || 0), 0))} € au total</p>` : S.vide("Aucune séance", "Choisis « Cinéma » dans les détails d'un visionnage.");
}
function annees(z, V) {
  const parAn = d3.rollup(V, l => l.length, v => v.date?.slice(0, 4));
  const l = [...parAn.entries()].filter(([a]) => a).sort((a, b) => b[0].localeCompare(a[0]));
  z.innerHTML = l.length ? `<div class="cartes-listes">${l.map(([a, n]) => { const c = [...new Set(V.filter(v => v.date?.startsWith(a)).map(v => v.cle))].slice(-4); return `<a class="carte-liste" href="#/annee/${a}"><div class="collage">${c.map(k => S.affiche(S.info(k) || {}, { taille: "w185" })).join("")}</div><b>Vu en ${a}</b><span>${S.pluriel(n, "visionnage")}</span></a>`; }).join("")}</div>` : S.vide("Ton journal est vide");
}

// ------------------------------------------------------------------ journal
function rendreJournal(z, doc, pid) {
  const f = S.filtresMemo["journal_" + pid] = S.filtresMemo["journal_" + pid] || { an: "", q: "" };
  const l = Object.entries(S.vivants(doc.journal)).map(([id, e]) => ({ id, ...e })).filter(e => e.cle).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.maj || 0) - (a.maj || 0));
  const ans = [...new Set(l.map(e => e.date?.slice(0, 4)).filter(Boolean))];
  z.innerHTML = `<div class="filtres"><select class="champ" data-an><option value="">Toutes les années</option>${ans.map(a => `<option ${a === f.an ? "selected" : ""}>${a}</option>`).join("")}</select><input class="champ recherche-l" data-q placeholder="Chercher…" value="${esc(f.q)}"></div><div data-l></div>`;
  const peindre = () => {
    const q = f.q.toLowerCase();
    const res = l.filter(e => (!f.an || e.date?.startsWith(f.an)) && (!q || S.nomTitre(S.info(e.cle)).toLowerCase().includes(q)));
    let mois = "", html = "";
    for (const e of res.slice(0, 600)) {
      const mo = e.date?.slice(0, 7) || "";
      if (mo !== mois) { mois = mo; html += `<div class="mois-titre">${esc(S.fmtDate(mo) || "Date inconnue")}</div>`; }
      const m = S.info(e.cle) || {};
      html += `<div class="glisse"><div class="fond-g">Revu</div><div class="fond-d">À voir</div><a class="ligne" href="#/titre/${e.cle}" data-cle="${e.cle}" data-j="${e.id}"><div class="jour"><b>${+(e.date || "").slice(8, 10) || ""}</b><span>${e.date ? S.JOURS[new Date(e.date + "T12:00").getDay()].slice(0, 3) : ""}</span></div>${S.affiche(m, { taille: "w154" })}<div class="corps"><b>${esc(S.nomTitre(m))}${S.badgeRevu(S.numVis(doc).j[e.id] || 0)}</b><span>${esc([m.a, !e.date ? "date inconnue" : "", e.ou?.type === "cinema" ? (e.ou.cinema ? "au " + e.ou.cinema : "au cinéma") : e.ou?.nom ? "sur " + e.ou.nom : "", e.critique ? "critique" : "", e.prive ? "caché" : ""].filter(Boolean).join(", "))}</span></div><div class="droite">${e.note != null ? `<span class="note-txt ${(doc.titres?.[e.cle] || {}).coeur ? "cc" : ""}">${S.fmtNote(e.note)}</span>` : ""}${estMoi(pid) ? `<button class="modif-j" data-editer="${e.id}">modifier</button>` : ""}</div></a></div>`;
    }
    $("[data-l]", z).innerHTML = html || S.vide("Rien au journal", "Le bouton + ajoute un visionnage en deux secondes.");
    $$("[data-editer]", z).forEach(b => b.onclick = ev => { ev.preventDefault(); const e = l.find(x => x.id === b.dataset.editer); S.ouvrirAjout(e.cle, e); });
    if (estMoi(pid)) S.activerGlisse(z); else $$(".glisse", z).forEach(g => g.dataset.ok = 1);
  };
  $("[data-an]", z).onchange = e => { f.an = e.target.value; peindre(); };
  $("[data-q]", z).oninput = e => { f.q = e.target.value; peindre(); };
  peindre();
}
P.journal = (vue) => {
  vue.innerHTML = `<div class="entete"><h1>Journal</h1><span class="espace"></span><nav class="liens-tete"><button data-selection>Sélectionner</button><button class="bt-plus" data-ajout2 title="Ajouter un visionnage" aria-label="Ajouter un visionnage">+</button></nav></div><div data-z></div>`;
  $("[data-ajout2]", vue).onclick = () => S.ouvrirAjout();
  rendreJournal($("[data-z]", vue), S.moi, "");
  const sel = S.selectionnable($("[data-z]", vue), { attr: "j", actions: ["suppr", "liste", "wl"] });
  $("[data-selection]", vue).onclick = () => sel.commencer();
};

// ------------------------------------------------------------------ page d'une étiquette
P.etiquette = (vue, args, params) => {
  const e = decodeURIComponent(args[0] || ""), pid = params.p || "";
  const doc = S.docDe(pid);
  const cles = Object.entries(S.vivants(doc?.titres)).filter(([, t]) => (t.etiquettes || []).includes(e)).sort((a, b) => (b[1].note ?? -1) - (a[1].note ?? -1)).map(([c]) => c);
  vue.innerHTML = `<a class="fil" href="#/profil${pid ? "/" + encodeURIComponent(pid) : ""}?o=etiquettes">Étiquettes</a><div class="entete"><div><h1>${esc(e)}</h1><div class="mini discret">Étiquette${pid ? ` de ${esc(S.nomDe(pid))}` : ""}</div></div><span class="espace"></span><nav class="liens-tete"><button data-mosaique>Mosaïque</button></nav></div><div data-filtres></div><div data-g></div>`;
  let vis = cles;
  const g = $("[data-g]", vue);
  const rendre = l => { vis = l; g.innerHTML = l.length ? `<div class="grille">${l.map(c => S.vignette(c, pid ? { note: doc.titres[c]?.note } : { notes: true })).join("")}</div>` : S.vide("Aucun titre"); };
  if (!pid && cles.length) S.filtresListe($("[data-filtres]", vue), cles, "fl_et_" + e, rendre); else rendre(cles);
  $("[data-mosaique]", vue).onclick = () => S.mosaique(vis, e);
};

// ------------------------------------------------------------------ listes
function collage(cles) { return `<div class="collage">${cles.slice(0, 4).map(c => S.affiche(S.info(c) || {}, { taille: "w185" })).join("")}</div>`; }
function cartesListes(z, doc, pid) {
  const listes = Object.entries(S.vivants(doc.listes)).sort((a, b) => (b[1].maj || 0) - (a[1].maj || 0));
  const wl = Object.keys(S.vivants(doc.watchlist));
  const q = pid ? `?p=${encodeURIComponent(pid)}` : "";
  const ligne = (href, items, nom, prive, id) => { const vus = items.filter(c => S.monTitre(c).vu).length; return `<a class="ligne ligne-liste" href="${href}"${id && !pid ? ` data-l="${id}"` : ""}>${S.affiche(S.info(items[0]) || {}, { taille: "w92" })}<div class="corps"><b>${esc(nom)}</b><span>${S.pluriel(items.length, "titre")}</span></div>${items.length ? `<div class="part-vue"><b>${Math.round(100 * vus / items.length)} %</b><span>vu</span></div>` : ""}</a>`; };
  z.innerHTML = `<div class="lignes">${ligne(pid ? `#/profil/${encodeURIComponent(pid)}?o=watchlist` : "#/watchlist", wl, "Watchlist")}${listes.map(([id, l]) => ligne(`#/liste/${id}${q}`, l.items || [], l.nom, l.privee, id)).join("")}</div>`;
  if (!pid) S.selectionnable(z, { attr: "l", actions: ["epingler", "suppr_listes"] });     // appui long : plusieurs listes d'un coup
}
// listes toujours à jour, calculées depuis ton journal
S.LISTES_AUTO = [
  ["cinema", "Vus au cinéma", j => j.ou?.type === "cinema"],
  ["imax", "Vus en IMAX", j => j.imax],
  ["watchlist", "Watchlist", null],
  ["coeur", "Coups de cœur", null],
  ["vo", "Vus en VO", j => j.version === "VO"],
  ["vf", "Vus en VF", j => j.version === "VF"],
  ["revus", "Revus", j => j.revision],
  ["critiques", "Avec ta critique", j => (j.critique || "").trim()],
  ["plateforme", "Vus en streaming", j => j.ou?.type === "plateforme"],
  ["neuf", "Tes 9 et plus", null],
  ["collection", "Ta collection", null],
];
// listes par année : « Vus en 2026 » (tout ce que tu as vu cette année-là) et « Vus en salle en 2026 »
S.defListeAuto = id => {
  let m = /^an:(\d{4})$/.exec(id || "");
  if (m) return [id, `Vus en ${m[1]}`, j => (j.date || "").startsWith(m[1])];
  m = /^salle:(\d{4})$/.exec(id || "");
  if (m) return [id, `Vus en salle en ${m[1]}`, j => (j.date || "").startsWith(m[1]) && j.ou?.type === "cinema"];
  return S.LISTES_AUTO.find(x => x[0] === id);
};
S.listeAuto = id => {
  const journal = Object.values(S.vivants(S.moi.journal)).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const titres = S.vivants(S.moi.titres);
  if (id === "watchlist") return Object.entries(S.vivants(S.moi.watchlist)).sort((a, b) => (b[1].ajout || "").localeCompare(a[1].ajout || "")).map(([c]) => c);
  if (id === "coeur") return [...new Set([...journal.filter(j => titres[j.cle]?.coeur).map(j => j.cle), ...Object.keys(titres).filter(c => titres[c].coeur)])];
  if (id === "neuf") return Object.keys(titres).filter(c => (titres[c].note ?? 0) >= 9).sort((a, b) => titres[b].note - titres[a].note);
  if (id === "collection") return Object.keys(titres).filter(c => titres[c].collection);
  const def = S.defListeAuto(id);
  return def && def[2] ? [...new Set(journal.filter(def[2]).map(j => j.cle))] : [];
};

P.listes = (vue, args = []) => {
  if (args[0] === "auto") {
    const def = S.defListeAuto(args[1]);
    const items = def ? S.listeAuto(def[0]) : [];
    const vraie = Object.entries(S.vivants(S.moi.listes)).find(([, l]) => l.auto === args[1]);
    const an = /:(\d{4})$/.exec(args[1] || "");
    vue.innerHTML = `<a class="fil" href="#/listes">Listes</a><div class="entete"><div><h1>${esc(def ? def[1] : "Liste")}</h1><div class="mini discret">${items.length}</div></div><span class="espace"></span>
      <nav class="liens-tete"><button data-mosaique>Mosaïque</button>${items.length > 2 ? `<a href="#/duels/${encodeURIComponent("auto:" + args[1])}">Classer par duels</a>` : ""}<button data-selection>Sélectionner</button>${an ? `<a href="#/annee/${an[1]}">Stats de ${an[1]}</a>` : ""}${vraie ? `<a href="#/liste/${vraie[0]}">Voir la vraie liste</a>` : `<button data-vraie>En faire une vraie liste</button>`}</nav></div>
      <div data-filtres></div><div data-g></div>`;
    let courants = items;
    const g = $("[data-g]", vue);
    if (items.length) S.filtresListe($("[data-filtres]", vue), items, "fl_auto_" + args[1], l => { courants = l; g.innerHTML = l.length ? `<div class="grille">${l.map(c => S.vignette(c, { vu: S.monTitre(c).vu, notes: true })).join("")}</div>` : S.vide("Aucun titre avec ces filtres"); }, { journal: def && def[2] });
    else g.innerHTML = S.vide("Rien pour l'instant", "Elle se remplit toute seule avec ton journal.");
    const sel = S.selectionnable(g); $("[data-selection]", vue).onclick = () => sel.commencer();
    $("[data-mosaique]", vue).onclick = () => S.mosaique(courants, def ? def[1] : "Liste");
    const bv = $("[data-vraie]", vue);
    if (bv) bv.onclick = async () => { await S.agir("liste", { liste: { nom: def[1], auto: def[0], items, privee: false } }, { toast: "Vraie liste créée : elle suivra ton journal" }); S.rafraichir(true); };
    return;
  }
  const ans = [...new Set(Object.values(S.vivants(S.moi.journal)).map(e => e.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  vue.innerHTML = `<div class="entete"><h1>Listes</h1><span class="espace"></span><nav class="liens-tete"><button data-intelligente title="Nouvelle liste intelligente (se remplit seule)">+ ✦</button><button class="bt-plus" data-nouvelle title="Nouvelle liste" aria-label="Nouvelle liste">+</button></nav></div>
    <div data-z></div>
    <div class="section"><div class="section-titre"><h2>Tes listes automatiques</h2></div><div class="lignes">${S.LISTES_AUTO.map(([id, nom]) => { const l = S.listeAuto(id); return l.length ? `<a class="ligne ligne-liste" href="#/listes/auto/${id}">${S.affiche(S.info(l[0]) || {}, { taille: "w92" })}<div class="corps"><b>${nom}</b><span>${S.pluriel(l.length, "titre")}</span></div></a>` : ""; }).join("")}</div></div>
    <div class="section"><div class="section-titre"><h2>Par année</h2></div><div class="lignes">${ans.map(a => { const c = S.listeAuto("an:" + a), cs = S.listeAuto("salle:" + a); return `<a class="ligne ligne-liste" href="#/listes/auto/an:${a}">${S.affiche(S.info(c[0]) || {}, { taille: "w92" })}<div class="corps"><b>Vus en ${a}</b><span>${S.pluriel(c.length, "titre")}</span></div></a>${cs.length ? `<a class="ligne ligne-liste ligne-sous" href="#/listes/auto/salle:${a}">${S.affiche(S.info(cs[0]) || {}, { taille: "w92" })}<div class="corps"><b>Vus en salle en ${a}</b><span>${S.pluriel(cs.length, "titre")}</span></div></a>` : ""}`; }).join("")}</div></div>`;
  cartesListes($("[data-z]", vue), S.moi, "");
  $("[data-nouvelle]", vue).onclick = () => editerListe();
  $("[data-intelligente]", vue).onclick = () => S.editerRegles();
};
function editerListe(id) {
  const l = id ? S.vivants(S.moi.listes)[id] : { nom: "", description: "", classee: false, privee: false, epinglee: false };
  const corps = el(`<div><label class="etiquette" style="margin-top:0">Nom</label><input class="champ" data-nom value="${esc(l.nom)}" placeholder="Mes Lynch préférés"><label class="etiquette">Description</label><textarea class="champ" data-desc>${esc(l.description || "")}</textarea><label class="case"><input type="checkbox" data-classee ${l.classee ? "checked" : ""}> Liste classée (ordre qui compte : top 10…)</label><label class="case"><input type="checkbox" data-privee ${l.privee ? "checked" : ""}> Liste privée (visible par toi seul)</label><label class="case"><input type="checkbox" data-epinglee ${l.epinglee ? "checked" : ""}> Épinglée dans le menu</label><label class="case"><input type="checkbox" data-weather ${id && S.reglage("weather_liste") === id ? "checked" : ""}> Liste de conseils (Weather Advice)</label><div data-weather-opt class="${id && S.reglage("weather_liste") === id ? "" : "cache"}"><label class="etiquette">Dépôt du site</label><input class="champ" data-weather-depot value="${esc(S.reglage("weather_depot", "Laloyl-gif/Weather-Advice"))}"><div class="flex" style="margin-top:8px"><button class="bouton" data-weather-publier>Publier</button><span class="mini discret" data-weather-etat></span></div></div></div>`);
  S.ouvrirModale({ titre: id ? "Modifier la liste" : "Nouvelle liste", corps, pied: `${id ? `<button class="aj-supprimer" data-suppr>Supprimer</button>` : ""}<button class="bouton principal" data-ok>${id ? "Enregistrer" : "Créer"}</button>` });
  const m = corps.closest(".modale");
  $("[data-nom]", corps).focus();
  const wcase = $("[data-weather]", corps), wopt = $("[data-weather-opt]", corps), wetat = $("[data-weather-etat]", corps);
  wcase.onchange = () => wopt.classList.toggle("cache", !wcase.checked);
  const majEtat = async () => {
    const e = await S.api("/api/weather").catch(() => null); if (!e) return;
    wetat.textContent = e.erreur ? e.erreur : e.derniere ? `${S.pluriel(e.films, "film")} · ${new Date(e.derniere * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  };
  if (wcase.checked) majEtat();
  $("[data-weather-publier]", corps).onclick = async (ev) => {
    ev.preventDefault();
    if (!id) { S.toast("Crée d'abord la liste"); return; }
    await S.agir("profil", { champs: { reglages: { weather_liste: id, weather_depot: $("[data-weather-depot]", corps).value.trim() } } }, { sansAnnuler: true, sansRendu: true });
    wetat.textContent = "Publication…";
    const r = await S.post("/api/weather/publier").catch(() => null);
    S.toast(r?.ok ? `Publié · ${S.pluriel(r.films, "film")}, sur le site d'ici 1 à 2 min` : (r?.erreur || "Échec de la publication"), null, r?.ok ? 4000 : 10000);
    majEtat();
  };
  $("[data-ok]", m).onclick = async () => {
    const nom = $("[data-nom]", corps).value.trim(); if (!nom) return;
    const r = await S.agir("liste", { liste: { id, nom, description: $("[data-desc]", corps).value.trim(), classee: $("[data-classee]", corps).checked, privee: $("[data-privee]", corps).checked, epinglee: $("[data-epinglee]", corps).checked } }, { toast: id ? "Liste enregistrée" : `Liste « ${nom} » créée`, sansRendu: true });
    const lid = id || r.modifs[0][1], etait = S.reglage("weather_liste") === lid;
    if (wcase.checked) await S.agir("profil", { champs: { reglages: { weather_liste: lid, weather_depot: $("[data-weather-depot]", corps).value.trim() } } }, { sansAnnuler: true, sansRendu: true });
    else if (etait) await S.agir("profil", { champs: { reglages: { weather_liste: "" } } }, { sansAnnuler: true, sansRendu: true });
    S.fermerModale(); S.majChrome();
    if (!id) S.aller("#/liste/" + r.modifs[0][1]); else S.rafraichir(true);
  };
  const s = $("[data-suppr]", m); if (s) s.onclick = async () => { await S.agir("suppr_liste", { id }, { toast: "Liste supprimée", sansRendu: true }); S.fermerModale(); S.majChrome(); S.aller("#/listes"); };
}
P.liste = (vue, args, params) => {
  const id = args[0], pid = params.p || "";
  const doc = S.docDe(pid); const l = S.vivants(doc?.listes)[id];
  if (!l) { vue.innerHTML = S.vide("Liste introuvable"); return; }
  const moi = estMoi(pid);
  const items = (l.items || []);
  const f = S.filtresMemo["liste_" + id] = S.filtresMemo["liste_" + id] || { vue: l.classee ? "liste" : "grille" };
  vue.innerHTML = `<div class="entete"><div style="min-width:0"><h1>${esc(l.nom)}</h1><div class="mini discret">${pid ? `${esc(S.nomDe(pid))} · ` : ""}${items.length}${l.classee ? " · classée" : ""}</div></div><span class="espace"></span>${items.length ? `<button class="bouton petit pr-lancer" data-presenter>Présentation</button>` : ""}${moi ? `<nav class="liens-tete"><button data-selection>Sélectionner</button>${items.length >= 2 ? `<a href="#/duels/${id}">Classer par duels</a><a href="#/tiers/${id}">Tier list</a>` : ""}${l.regles ? `<button data-regles>Règles</button>` : `<button class="bt-plus" data-ajouter title="Ajouter des titres" aria-label="Ajouter des titres">+</button>`}<button data-editer>Modifier</button></nav>` : ""}</div>
    ${l.description ? `<p class="synopsis">${esc(l.description)}</p>` : ""}
    ${l.regles ? `<p class="mini discret regles-resume">Liste intelligente, à jour toute seule : ${esc(S.resumeRegles(l.regles))}</p>` : ""}
    <div class="filtres"><div class="segments" data-vue><button data-v="grille">Grille</button><button data-v="liste">Liste</button></div><span class="mini discret">${S.pluriel(items.filter(c => S.monTitre(c).vu).length, "titre vu", "titres vus")} par toi</span><span class="espace"></span><button class="lien" data-mosaique>Mosaïque</button></div>
    <div data-filtres></div><div data-items></div>`;
  let vis = items;
  const peindre = () => {
    const items = vis;
    $$("[data-vue] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === f.vue));
    const z = $("[data-items]", vue);
    if (!items.length) { z.innerHTML = S.vide("Liste vide", moi ? "Ajoute des titres avec + ou depuis la page d'un film." : ""); return; }
    if (f.vue === "grille") { z.innerHTML = `<div class="grille">${items.map((c, i) => S.vignette(c, { vu: S.monTitre(c).vu, notes: true, sous: l.classee ? `n° ${i + 1}` : (S.info(c)?.a || "") })).join("")}</div>`; return; }
    z.innerHTML = `<div class="lignes ${l.classee && moi ? "classement" : ""}" data-cl>${items.map((c, i) => `<div class="ligne" data-cle="${c}">${l.classee ? `<span class="rang">${i + 1}</span>` : ""}${S.affiche(S.info(c) || {}, { taille: "w92" })}<a class="corps" href="#/titre/${c}"><b>${esc(S.nomTitre(S.info(c)))}</b><span>${S.info(c)?.a || ""}${S.monTitre(c).vu ? ", vu" : ""}</span></a>${S.monTitre(c).note != null ? `<span class="note-txt">${S.fmtNote(S.monTitre(c).note)}</span>` : ""}${moi ? `<button class="retirer-l" data-retirer="${c}">Retirer</button>${l.classee ? `<span class="poignee" aria-label="Déplacer"></span>` : ""}` : ""}</div>`).join("")}</div>`;
    $$("[data-retirer]", z).forEach(b => b.onclick = () => S.agir("liste_item", { id, cle: b.dataset.retirer, val: false }, { toast: "Retiré de la liste" }));
    const cl = $("[data-cl].classement", z);
    if (cl) {
      let tire = null;
      $$(".poignee", cl).forEach(p => p.addEventListener("pointerdown", e => { tire = p.closest(".ligne"); tire.classList.add("saisie"); p.setPointerCapture(e.pointerId); e.preventDefault(); }));
      cl.addEventListener("pointermove", e => { if (!tire) return; const ap = $$(".ligne", cl).filter(x => x !== tire).find(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }); ap ? cl.insertBefore(tire, ap) : cl.append(tire); });
      const fin = () => { if (!tire) return; tire.classList.remove("saisie"); tire = null; S.agir("liste", { liste: { id, items: $$(".ligne", cl).map(x => x.dataset.cle) } }, { toast: "Ordre enregistré" }); };
      cl.addEventListener("pointerup", fin); cl.addEventListener("pointercancel", fin);
    }
  };
  $$("[data-vue] button", vue).forEach(b => b.onclick = () => { f.vue = b.dataset.v; peindre(); });
  $("[data-mosaique]", vue).onclick = () => S.mosaique(vis, l.nom);
  if (moi && l.regles) $("[data-regles]", vue).onclick = () => S.editerRegles(id);
  if (moi && !l.regles) { $("[data-ajouter]", vue).onclick = () => S.choisirTitre(c => S.agir("liste_item", { id, cle: c, val: true }, { toast: "Ajouté à la liste" }), "Ajouter à « " + l.nom + " »"); }
  if (moi) $("[data-editer]", vue).onclick = () => editerListe(id);
  { const bp = $("[data-presenter]", vue); if (bp) bp.onclick = () => S.presenterListe(id, pid); }
  if (moi) { const sel = S.selectionnable($("[data-items]", vue), { liste: id }); $("[data-selection]", vue).onclick = () => sel.commencer(); }
  if (moi && items.length > 3 && !l.classee) S.filtresListe($("[data-filtres]", vue), items, "fl_liste_" + id, x => { vis = x; peindre(); });
  else peindre();
};
P.watchlist = (vue) => {
  const f = S.filtresMemo.wl = S.filtresMemo.wl || { type: "", minutes: 0, dispo: false, prio: 0, humeur: "" };
  const mesPlat = S.reglage("plateformes", []) || [];
  vue.innerHTML = `<div class="entete"><h1>Watchlist</h1><span class="espace"></span><nav class="liens-tete"><button data-selection>Sélectionner</button><button data-tirage>Au hasard</button></nav></div>
    <div class="filtres"><div class="aj-tags wl-humeurs" data-humeurs-f></div></div>
    <div class="filtres">
      <div class="segments" data-type><button data-v="">Tout</button><button data-v="m">Films</button><button data-v="t">Séries</button></div>
      <label class="j-ai"><span>J'ai</span><input class="champ" type="number" inputmode="numeric" min="0" step="5" placeholder="…" data-minutes value="${f.minutes || ""}"><span>minutes</span></label>
      <button class="puce ${f.dispo ? "actif" : ""}" data-dispo>Sur mes plateformes</button>
      <div class="segments" data-prio-f><button data-v="0">Toutes priorités</button><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button></div>
      <select class="champ" data-wl-tri style="width:auto"><option value="">Priorité puis ajout</option><option value="pred">Ce que tu vas le plus aimer</option></select>
    </div><p class="resume-liste" data-resume></p><div data-g></div>`;
  $("[data-wl-tri]", vue).value = f.tri || "";
  $("[data-wl-tri]", vue).onchange = ev => { f.tri = ev.target.value; if (f.tri === "pred") chargerPred(); else peindre(); };
  // la note prédite de chaque titre de la watchlist (demandée une fois, par paquets)
  const chargerPred = () => {
    const manque = Object.keys(S.vivants(S.moi.watchlist)).filter(c => S.complements[c]?.pred == null);
    if (!manque.length) { peindre(); return; }
    const paquets = []; for (let i = 0; i < manque.length; i += 150) paquets.push(manque.slice(i, i + 150));
    Promise.all(paquets.map(p => S.api("/api/complements?calc=1&c=" + p.join(",")).then(r => Object.assign(S.complements, r.r || {})).catch(() => {}))).then(() => vue.isConnected && peindre());
  };
  $("[data-tirage]", vue).onclick = () => S.tirage();
  if (!S.memo.departs) S.api("/api/departs").then(d => { S.memo.departs = d.r || {}; if (Object.keys(S.memo.departs).length && vue.isConnected) peindre(); }).catch(() => { S.memo.departs = {}; });
  const carte = ([c, e]) => {
    const m = S.info(c) || {}, p = S.rangPrio(e), dep = (S.memo.departs || {})[c];
    const amis = Object.entries(S.amis).filter(([, a]) => S.dansWatchlist(c, a));
    const dj = dep ? new Date(dep.jusqua + "T12:00") : null;
    const info = [S.humeursDe(e).join(", "), S.conseilsDe(e).length ? `conseillé par ${S.conseilsDe(e).join(", ")}` : "", e.note ? `« ${e.note} »` : ""].filter(Boolean).join(" · ");
    return `<div class="carte-wl ${p < 9 ? "prio prio-" + p : ""} ${dep ? "depart" : ""}">${S.vignette(c, { info, badge: p < 9 ? `P${p}` : "", alerte: dep ? `Quitte ${dep.plateforme} ${dj.getDate()}/${String(dj.getMonth() + 1).padStart(2, "0")}` : "" })}
      <button class="prio-bouton wl-modifier" data-modifier="${c}">Modifier</button>${amis.length ? `<div class="amis-wl">${amis.slice(0, 3).map(([id, a]) => S.avatar(id, a.profil?.nom, 20)).join("")}</div>` : ""}</div>`;
  };
  const peindre = () => {
    $$("[data-type] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === f.type));
    $$("[data-prio-f] button", vue).forEach(b => b.classList.toggle("actif", +b.dataset.v === (f.prio || 0)));
    $("[data-dispo]", vue).classList.toggle("actif", f.dispo);
    const wl = Object.entries(S.vivants(S.moi.watchlist));
    // les humeurs : une puce chacune (avec le nombre de titres), « Toutes » rangées par humeur
    const humeurs = [...new Set([...S.mesHumeurs(), ...wl.flatMap(([, e]) => S.humeursDe(e))])].filter(h => wl.some(([, e]) => S.humeursDe(e).includes(h)));
    $("[data-humeurs-f]", vue).innerHTML = `<button class="${!f.humeur ? "actif" : ""}" data-hf="">Toutes</button>${humeurs.map(h => `<button class="${f.humeur === h ? "actif" : ""}" data-hf="${esc(h)}">${esc(h)} <span>${wl.filter(([, e]) => S.humeursDe(e).includes(h)).length}</span></button>`).join("")}`;
    $$("[data-hf]", vue).forEach(b => b.onclick = () => { f.humeur = b.dataset.hf; peindre(); });
    const dispo = S.memo.dispo || {};
    // « J'ai X minutes » : les films qui tiennent dans ce temps (les séries : un épisode), les plus longs d'abord
    const duree = c => { const m = S.info(c) || {}; return m.ty === "t" ? (m.dep || null) : (m.r || null); };
    let l = wl.filter(([c, e]) => (!f.type || c[0] === f.type) && (!f.minutes || (duree(c) && duree(c) <= f.minutes)) && (!f.prio || S.rangPrio(e) === f.prio)
      && (!f.humeur || S.humeursDe(e).includes(f.humeur)) && (!f.dispo || (dispo[c] || []).some(id => !mesPlat.length || mesPlat.includes(id))));
    l.sort((a, b) => S.trierWatchlist(a, b));
    if (f.tri === "pred") l.sort((a, b) => (S.complements[b[0]]?.pred ?? -1) - (S.complements[a[0]]?.pred ?? -1));
    if (f.minutes) l.sort((a, b) => S.rangPrio(a[1]) - S.rangPrio(b[1]) || (duree(b[0]) || 0) - (duree(a[0]) || 0));
    // bientôt retirés de tes plateformes : en tête, le plus proche d'abord
    const dep = S.memo.departs || {};
    l.sort((a, b) => (dep[a[0]] ? 0 : 1) - (dep[b[0]] ? 0 : 1) || (dep[a[0]]?.jusqua || "").localeCompare(dep[b[0]]?.jusqua || ""));
    const z = $("[data-g]", vue);
    $("[data-resume]", vue).innerHTML = `<b>${S.pluriel(l.length, "titre")}</b>${f.minutes ? ` de ${S.duree(f.minutes)} ou moins` : ""}${l.length !== wl.length ? ` sur ${wl.length}` : ""}`;
    if (f.dispo && !S.memo.dispo) { z.innerHTML = S.chargement(); S.api("/api/dispo").then(d => { S.memo.dispo = d; peindre(); }).catch(() => z.innerHTML = S.vide("Hors ligne")); return; }
    const aide = f.dispo && !mesPlat.length ? `<a class="carte serree" href="#/reglages/affichage" style="display:block;margin-bottom:12px">Choisis tes abonnements dans Réglages → Affichage pour filtrer seulement les tiens.</a>` : "";
    if (!l.length) { z.innerHTML = aide + S.vide(f.minutes ? `Rien de ${S.duree(f.minutes)} ou moins` : "Rien ici"); return; }
    // sans filtre d'humeur et s'il y a des humeurs : une rangée par humeur, puis « Sans humeur »
    if (!f.humeur && humeurs.length) {
      const blocs = [...humeurs.map(h => [h, l.filter(([, e]) => S.humeursDe(e).includes(h))]), ["Sans humeur", l.filter(([, e]) => !S.humeursDe(e).length)]].filter(([, x]) => x.length);
      z.innerHTML = aide + blocs.map(([h, x]) => `<section class="wl-bloc"><h2>${esc(h)} <span>${x.length}</span></h2><div class="grille">${x.map(carte).join("")}</div></section>`).join("");
    } else z.innerHTML = aide + `<div class="grille">${l.map(carte).join("")}</div>`;
    $$("[data-modifier]", z).forEach(b => b.onclick = ev => { ev.preventDefault(); S.fenetreWatchlist(b.dataset.modifier); });
  };
  $$("[data-type] button", vue).forEach(b => b.onclick = () => { f.type = b.dataset.v; peindre(); });
  $$("[data-prio-f] button", vue).forEach(b => b.onclick = () => { f.prio = +b.dataset.v; peindre(); });
  $("[data-minutes]", vue).oninput = S.debounce(e => { f.minutes = Math.max(0, +e.target.value || 0); peindre(); }, 250);
  $("[data-dispo]", vue).onclick = () => { f.dispo = !f.dispo; peindre(); };
  peindre();
  if (f.tri === "pred") chargerPred();
  const selW = S.selectionnable($("[data-g]", vue), { actions: ["retirer_wl", "vu", "liste"] });
  $("[data-selection]", vue).onclick = () => selW.commencer();
};

// ------------------------------------------------------------------ amis
P.amis = (vue) => {
  const amis = Object.entries(S.amis);
  const act = [];
  for (const [pid, a] of amis) for (const [id, e] of Object.entries(S.vivants(a.journal))) if (e.cle && e.date) act.push({ pid, ...e });
  act.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.maj || 0) - (a.maj || 0));
  vue.innerHTML = `<div class="entete"><h1>Amis</h1></div>
    ${amis.length ? `<div class="lignes">${amis.map(([pid, a]) => { const c = St.compat("", pid); const T = St.donnees(pid).T; return `<a class="ligne" href="#/profil/${encodeURIComponent(pid)}">${S.avatar(pid, a.profil?.nom, 44)}<div class="corps"><b>${esc(a.profil?.nom || pid)}</b><span>${S.pluriel(T.length, "titre")}, ${c.n ? `${c.accord} % d'accord sur ${c.n} films` : "aucun film en commun noté"}</span></div></a>`; }).join("")}</div>
      <div class="section"><div class="section-titre"><h2>Activité</h2></div><div class="lignes">${act.slice(0, 80).map(a => S.ligneTitre(a.cle, { glisse: false, avant: S.avatar(a.pid, S.nomDe(a.pid)), sous: `${S.nomDe(a.pid)}, ${S.fmtDate(a.date, true)}${a.revision ? ", revu" : ""}${a.critique ? ", critique" : ""}`, droite: a.note != null ? `<span class="note-txt" style="color:${S.couleurProfil(a.pid)}">${S.fmtNote(a.note)}</span>` : "" })).join("")}</div></div>`
    : `<div class="carte vide"><b>Pas encore d'amis ici</b>Règle la synchronisation GitHub dans les <a href="#/reglages" style="color:var(--accent)">réglages</a> : les profils de tes amis apparaîtront tout seuls.</div>`}`;
};

// ------------------------------------------------------------------ découvrir
P.decouvrir = (vue, args, params) => {
  if (!args[0]) return decouvrirAccueil(vue);
  const onglet = args[0];
  const ONG = [["predites", "Prédites"], ["pourtoi", "Pour toi"], ["soir", "Ce soir entre amis"], ["commune", "Watchlist commune"], ["explorer", "Explorer"], ["sorties", "Sorties"], ["palmares", "Palmarès"]];
  vue.innerHTML = `<div class="entete"><a class="fil" href="#/decouvrir">Découvrir</a><h1>${esc((ONG.find(o => o[0] === onglet) || ["", "Découvrir"])[1])}</h1></div><div data-z></div>`;
  const z = $("[data-z]", vue);
  ({ predites: predites, pourtoi: pourToi, soir: ceSoir, commune: commune, explorer: explorer, sorties: sorties, palmares: palmaresListe }[onglet] || pourToi)(z, params);
};
function decouvrirAccueil(vue) {
  const mesPlat = S.reglage("plateformes", []) || [];
  vue.innerHTML = `<div class="entete"><h1>Découvrir</h1><nav class="liens-tete"><a href="#/objectifs">Filmographies à finir</a></nav></div>
    <div class="section" data-predites></div>
    <div class="section" data-pred-pepites></div>
    <div class="section" data-pred-surprises></div>
    <div class="section" data-pred-avenir></div>
    <div class="section" data-pred-cinema></div>
    <div class="section" data-real-decouvrir></div>
    <div class="section" data-pourtoi>${S.chargement()}</div>
    <div class="section" data-criteres></div>
    <div class="section" data-plateformes></div>
    <div class="section" data-sorties></div>
    <div class="section"><div class="section-titre"><h2>Chercher autrement</h2></div><div class="raccourcis-decouvrir">
      <a href="#/decouvrir/soir"><b>Ce soir entre amis</b><span>Un film qui plaira à tout le monde</span></a>
      <a href="#/decouvrir/commune"><b>Watchlist commune</b><span>Ce que vous voulez voir ensemble</span></a>
      <a href="#/decouvrir/explorer"><b>Explorer</b><span>Par genre, pays, décennie</span></a>
      <a href="#/decouvrir/palmares"><b>Palmarès</b><span>Cannes, Oscars, César, Venise, Berlin</span></a>
    </div></div>
    <div class="section" data-palmares></div>`;
  const rangee = (titre, cles, lien) => `<div class="section-titre"><h2>${titre}</h2>${lien ? `<a class="lien" href="${lien}">Tout voir</a>` : ""}</div><div class="rangee">${cles.map(c => S.vignette(c)).join("")}</div>`;
  const recos = r => { r.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a ? +x.a : null, vt: x.vt }); $("[data-pourtoi]", vue).innerHTML = r.length ? rangee("Pour toi", r.slice(0, 16).map(x => x.cle), "#/decouvrir/pourtoi") : ""; };
  // les rangées de notes prédites : meilleures, pépites, surprises, à venir (chacune mène à sa liste sans fin)
  realisateursADecouvrir($("[data-real-decouvrir]", vue));
  [["top", "[data-predites]", "Tes plus grosses notes prédites", "Des films pas encore vus, classés par ta note prédite."],
   ["pepites", "[data-pred-pepites]", "Pépites", "Des films peu connus que tu devrais aimer."],
   ["surprises", "[data-pred-surprises]", "Surprises à venir", "Là où ta note prédite dépasse le plus celle du public."],
   ["avenir", "[data-pred-avenir]", "À venir", "Pas encore sortis : ta note prédite d'après ce qu'on sait du film."],
   ["cinema", "[data-pred-cinema]", "Au cinéma cette semaine", "À l'affiche en France, classés par ta note prédite."]].forEach(([liste, sel, titre, sous]) => {
    chargerPredites("m", "long", liste, 0, 20).then(d => {
      const z = $(sel, vue); if (!z || !d.r?.length) return;
      const info = x => liste === "cinema" ? (x.pour || []).filter(p => p !== "à l'affiche").slice(0, 2).join(", ") : liste === "surprises" ? `+${S.fmtNote(x.ecart)} sur le public` : liste === "avenir" ? (x.ds ? S.fmtDateP(x.ds) : "à venir") : (x.pour || []).slice(0, 2).join(", ");
      z.innerHTML = `<div class="section-titre"><h2>${titre}</h2><a class="lien" href="#/decouvrir/predites?liste=${liste}">Tout voir</a></div><p class="mini discret" style="margin:-4px 0 10px">${sous}</p><div class="rangee">${d.r.filter(x => !x.wl).slice(0, 16).map(x => S.vignette(x.cle, { info: info(x) })).join("")}</div>`;
    });
  });
  if (S.memo.recos) recos(S.memo.recos); else S.api("/api/recos").then(d => { S.memo.recos = d.r; recos(d.r); }).catch(() => $("[data-pourtoi]", vue).innerHTML = "");
  // d'après tes notes détaillées : les personnes derrière ce que tu notes le plus haut
  const parCriteres = r => {
    if (!r.length) return;
    r.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: "m", t: x.t, af: x.af, a: x.a ? +x.a : null, vt: x.vt });
    const raison = x => { const p = S.base?.pers?.[x.raison.personne]?.n; return p ? `${x.raison.critere} : ${p}` : ""; };
    $("[data-criteres]", vue).innerHTML = `<div class="section-titre"><h2>D'après tes notes détaillées</h2></div><div class="rangee">${r.slice(0, 18).map(x => S.vignette(x.cle, { info: raison(x) })).join("")}</div>`;
  };
  if (S.memo.sugg) parCriteres(S.memo.sugg); else S.api("/api/pourtoi/criteres").then(d => { S.memo.sugg = d.r; parCriteres(d.r); }).catch(() => {});
  if (mesPlat.length) S.api(`/api/decouvrir?type=movie&sort_by=vote_average.desc&vote_count.gte=800&with_watch_providers=${mesPlat.join("|")}`).then(d => {
    const cles = (d.results || []).map(x => S.retenir(x, "movie")).filter(c => c && !S.monTitre(c).vu).slice(0, 16);
    if (cles.length) $("[data-plateformes]", vue).innerHTML = rangee("Sur tes plateformes", cles);
  }).catch(() => {});
  const sorties = r => { const l = r.filter(x => !x.vu).slice(0, 16); l.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, fd: x.fd, a: x.date ? +x.date.slice(0, 4) : null }); if (l.length) $("[data-sorties]", vue).innerHTML = rangee("Sorties de tes favoris", l.map(x => x.cle), "#/decouvrir/sorties"); };
  if (Object.keys(S.vivants(S.moi.favoris)).length) { if (S.memo.sorties) sorties(S.memo.sorties); else S.api("/api/sorties").then(d => { S.memo.sorties = d.r; sorties(d.r); }).catch(() => {}); }
  S.api("/api/palmares").then(l => {
    const vus = new Set(St.donnees().T.map(t => t.cle));
    const z = $("[data-palmares]", vue); if (!z) return;
    z.innerHTML = `<div class="section-titre"><h2>Palmarès à compléter</h2></div><div class="barres-h">${Object.entries(l).map(([k, n]) => `<a class="barre-h" href="#/palmares/${k}" data-pk="${k}"><span class="lib">${esc(n)}</span><span class="piste"><i style="width:0"></i></span><span class="val">…</span></a>`).join("")}</div>`;
    for (const k of Object.keys(l)) S.api("/api/palmares/" + k).then(pp => { const b = $(`[data-pk="${k}"]`, z); if (!b) return; const v = pp.films.filter(f => vus.has(f.cle)).length; $("i", b).style.width = Math.max(1.5, 100 * v / (pp.films.length || 1)) + "%"; $(".val", b).textContent = `${v}/${pp.films.length}`; }).catch(() => {});
  }).catch(() => {});
}
// les notes prédites les plus hautes (pas vus : personnes que tu connais bien, recommandations de tes films préférés)
// réalisateurs à découvrir : un seul de leurs films vu (bien noté), le reste très bien prédit
function realisateursADecouvrir(z) {
  if (!z) return;
  S.api("/api/realisateurs-a-decouvrir").then(d => {
    if (!z.isConnected || !d.r?.length) return;
    d.r.forEach(x => x.films.forEach(f => { S.infos[f.cle] = S.infos[f.cle] || { k: f.cle, ty: f.cle[0], t: f.t, af: f.af, a: f.a }; S.complements[f.cle] = Object.assign(S.complements[f.cle] || {}, { pred: f.pred }); }));
    z.innerHTML = `<div class="section-titre"><h2>Réalisateurs à découvrir</h2></div>
      <div class="rd-liste">${d.r.map(x => `<div class="rd-l"><a class="rd-tete" href="#/personne/${x.id}">${x.photo ? `<img class="rd-photo" src="${S.img(x.photo, "w185")}" alt="" loading="lazy">` : `<span class="avatar">${esc(S.initiales(x.nom || "?"))}</span>`}<span><b>${esc(x.nom || "")}</b><small>${S.fmtNote(x.moy)} prédit en moyenne · ${x.n} films · tu as mis ${S.fmtNote(x.ta_note)} au seul vu</small></span></a>
        <div class="rd-films">${x.films.map(f => S.vignette(f.cle, {})).join("")}</div></div>`).join("")}</div>`;
  }).catch(() => {});
}
function chargerPredites(type, formats, liste = "top", debut = 0, nb = 40) {
  formats = formats || S.filtresMemo.predites_fmt || "long";
  const pf = S.filtresMemo.predites_pf ? "&pf=1" : "";
  return S.api(`/api/predictions?type=${type}&formats=${formats}&liste=${liste}&debut=${debut}&nb=${nb}${pf}`).then(d => {
    (d.r || []).forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a, r: x.r });
    S.primerPred(d.r || [], d.mv);
    return d;
  }).catch(() => ({ r: [] }));
}
// Découvrir, notes prédites : trois listes sans fin (on charge 40 titres de plus en approchant du bas)
const LISTES_PRED = [["top", "Meilleures notes prédites"], ["pepites", "Pépites"], ["surprises", "Surprises à venir"], ["avenir", "À venir"], ["cinema", "Au cinéma"], ["filmos", "Filmographies à finir"]];
const INTRO_PRED = {
  top: "Des titres pas encore vus, classés par ta note prédite (la même que sur leur fiche) : filmographies des personnes que tu aimes ou que tu suis, recommandations de tes films préférés, films populaires et les mieux notés.",
  pepites: "Des films peu connus (moins de 60 000 votes IMDb) que tu devrais aimer.",
  surprises: "Là où ta note prédite dépasse le plus celle du public : des films que le public sous-estime, d'après tes goûts.",
  avenir: "Pas encore sortis : ta note prédite part de la note probable du public (saga, réalisateur, acteurs, genres).",
  cinema: "À l'affiche en France en ce moment, classés par ta note prédite.",
};
function predites(z, params = {}) {
  if (params.liste) S.filtresMemo.predites_liste = params.liste;
  let type = S.filtresMemo.predites_type || "m", fmt = S.filtresMemo.predites_fmt || "long", liste = S.filtresMemo.predites_liste || "top";
  const cle = () => `predites_${type}_${fmt}_${liste}_${S.filtresMemo.predites_pf ? "pf" : ""}`;
  const peindre = () => {
    z.innerHTML = `<div class="filtres" style="margin-bottom:10px"><div class="segments" data-liste>${LISTES_PRED.filter(([k]) => type === "m" || k !== "filmos").map(([k, l]) => `<button data-v="${k}" class="${liste === k ? "actif" : ""}">${l}</button>`).join("")}</div></div>
      <div class="filtres" style="margin-bottom:12px"><div class="segments" data-type><button data-v="m" class="${type === "m" ? "actif" : ""}">Films</button><button data-v="t" class="${type === "t" ? "actif" : ""}">Séries</button></div>
      ${liste !== "filmos" ? `<label class="pf-toggle"><input type="checkbox" data-pf ${S.filtresMemo.predites_pf ? "checked" : ""}> Sur mes plateformes</label>` : ""}
      ${type === "m" && liste !== "filmos" ? `<div class="segments" data-fmt><button data-v="long" class="${fmt === "long" ? "actif" : ""}">Longs métrages</button><button data-v="long_docu" class="${fmt === "long_docu" ? "actif" : ""}">+ documentaires</button><button data-v="tout" class="${fmt === "tout" ? "actif" : ""}">Tout</button></div>` : ""}</div>
      ${liste !== "filmos" && Object.keys(S.amis || {}).length ? `<div class="filtres pred-amis" style="margin-bottom:12px"><span class="mini discret">Avec</span>${Object.entries(S.amis).map(([id, a]) => `<button class="puce${(S.filtresMemo.predites_amis || []).includes(id) ? " actif" : ""}" data-pred-ami="${esc(id)}">${S.avatar(id, a.profil?.nom || id, 20)}${esc((a.profil?.nom || id).split(" ")[0])}</button>`).join("")}</div>` : ""}
      ${liste === "filmos" ? `<div class="section" data-filmos-aimer></div>` : `<p class="mini discret" data-intro style="margin:0 0 12px">${INTRO_PRED[liste]}</p><div class="grille" data-grille></div><div class="sentinelle" data-sentinelle></div>`}`;
    $$("[data-pred-ami]", z).forEach(b => b.onclick = () => { const l = S.filtresMemo.predites_amis || [], id = b.dataset.predAmi;
      S.filtresMemo.predites_amis = l.includes(id) ? l.filter(x => x !== id) : [...l, id]; peindre(); });
    $$("[data-liste] button", z).forEach(b => b.onclick = () => { liste = S.filtresMemo.predites_liste = b.dataset.v; peindre(); });
    $$("[data-type] button", z).forEach(b => b.onclick = () => { type = S.filtresMemo.predites_type = b.dataset.v; if (type === "t" && liste === "filmos") liste = "top"; peindre(); });
    $$("[data-fmt] button", z).forEach(b => b.onclick = () => { fmt = S.filtresMemo.predites_fmt = b.dataset.v; peindre(); });
    const cpf = $("[data-pf]", z); if (cpf) cpf.onchange = () => { S.filtresMemo.predites_pf = cpf.checked; peindre(); };
    if (liste === "filmos") { filmosAimer($("[data-filmos-aimer]", z)); return; }
    const grille = $("[data-grille]", z), sent = $("[data-sentinelle]", z), intro = $("[data-intro]", z);
    // v49 : avec des amis choisis, les mêmes titres classés par votre note commune (celle d'un « à voir ensemble »)
    const avec = S.filtresMemo.predites_amis || [];
    if (avec.length) {
      grille.innerHTML = S.chargement(); sent.remove();
      chargerPredites(type, fmt, liste, 0, 150).then(async d => {
        const l = d.r || [];
        if (!l.length) { grille.outerHTML = S.vide("Rien pour l'instant"); return; }
        const r = await S.api(`/api/pred-commune?cles=${l.map(x => x.cle).join(",")}&qui=${["moi", ...avec].join(",")}`).catch(() => null);
        if (!grille.isConnected) return;
        const c = r?.r || {};
        const tri = l.filter(x => c[x.cle]?.commune != null).sort((a, b) => c[b.cle].commune - c[a.cle].commune);
        intro.textContent = `Les ${tri.length} meilleurs titres pour toi et ${avec.map(id => S.amis[id]?.profil?.nom?.split(" ")[0] || id).join(", ")}, classés par votre note commune (elle baisse quand l'un de vous risque de ne pas aimer).`;
        grille.innerHTML = tri.map(x => S.vignette(x.cle, { badge: `ensemble ${S.fmtNote(c[x.cle].commune)}`, info: Object.entries(c[x.cle].notes || {}).map(([q, n]) => `${q === "moi" ? "toi" : (S.amis[q]?.profil?.nom || q).split(" ")[0]} ${S.fmtNote(n)}`).join(", ") })).join("") || S.vide("Pas de note commune pour l'instant");
      });
      return;
    }
    const e = S.memo[cle()] = S.memo[cle()] || { r: [], suite: true, attente: 0 };
    const info = x => liste === "surprises" ? `+${S.fmtNote(x.ecart)} sur le public (${S.fmtNote(x.pub)})` : liste === "avenir" ? (x.ds ? S.fmtDateP(x.ds) : "date inconnue") : (x.pour || []).slice(0, 2).join(", ");
    const ajouter = l => grille.insertAdjacentHTML("beforeend", l.map(x => S.vignette(x.cle, { info: info(x) })).join(""));
    const finIntro = d => {
      const pg = d.progression || e.progression;
      e.progression = pg;
      intro.innerHTML = INTRO_PRED[liste] + (d.fiab != null ? ` Écart moyen sur tes notes : ${String(d.fiab).replace(".", ",")}.` : "") + (e.total != null ? ` ${e.total} titres ici.` : "")
        + (pg ? `<span class="pr-progres">${pg.telephone ? `${pg.calcules} titres calculés sur ton PC.` : `${pg.calcules} titres calculés sur ${pg.candidats} trouvés · recherche en cours : ${esc(pg.phase)}${pg.tour ? ` (tour ${pg.tour + 1})` : ""}.`}</span>` : "")
        + `<button class="lien" data-actualiser hidden></button>`;
      const b = $("[data-actualiser]", intro);
      b.onclick = () => { S.memo[cle()] = null; peindre(); };
    };
    // le calcul continue en fond : on prévient quand de nouveaux titres sont prêts (sans bouger la liste)
    clearInterval(z._veille);
    const veille = z._veille = setInterval(() => {
      if (!z.isConnected) { clearInterval(veille); return; }
      chargerPredites(type, fmt, liste, 0, 1).then(d => {
        const b = $("[data-actualiser]", z);
        if (b && d.total > (e.total || 0)) { b.hidden = false; b.textContent = `${d.total - (e.total || 0)} nouveaux titres calculés : actualiser`; }
      });
    }, 20000);
    let essais = 0;
    const charger = () => {
      if (e.charge || !e.suite || !z.isConnected) return;
      e.charge = true;
      if (!e.r.length) grille.innerHTML = S.chargement();
      chargerPredites(type, fmt, liste, e.r.length, 40).then(d => {
        e.charge = false;
        if (!z.isConnected) return;
        if (d.peu != null) { grille.outerHTML = S.vide("Pas encore assez de notes", `Note encore ${10 - d.peu} titres pour que Silencio prédise tes notes.`); return; }
        if (!e.r.length) grille.innerHTML = "";
        const neufs = (d.r || []).filter(x => !e.r.some(y => y.cle === x.cle));
        e.r.push(...neufs); e.suite = !!d.suite; e.total = d.total; e.attente = d.attente; e.mv = d.mv;
        ajouter(neufs); finIntro(d);
        if (!e.r.length) grille.outerHTML = S.vide("Rien pour l'instant", d.attente ? "Les fiches se chargent en fond, reviens dans un instant." : "Il faut avoir vu plusieurs films des mêmes personnes.");
        // des fiches arrivent encore : on recommence la première page (l'ordre s'affine), sans perdre la place
        if (d.attente && e.r.length < 80 && essais++ < 4) setTimeout(() => { if (!z.isConnected || e.r.length > 40) return; e.r = []; e.suite = true; grille.innerHTML = ""; charger(); }, 8000);
        else if (e.suite && sent.getBoundingClientRect().top < innerHeight + 900) charger();
      }).catch(() => { e.charge = false; });
    };
    if (e.r.length) { ajouter(e.r); S.primerPred(e.r, e.mv); finIntro(e); } else charger();
    new IntersectionObserver((ents, obs) => { if (!z.isConnected) { obs.disconnect(); return; } if (ents.some(x => x.isIntersecting)) charger(); }, { rootMargin: "900px 0px" }).observe(sent);
  };
  peindre();
}
// les filmos que tu vas le plus aimer : les réalisateurs dont il te reste les meilleurs films à voir
// v54 : la watchlist, et « en commun avec » : les films que toi et tes amis choisis avez tous en watchlist (pour une soirée)
function ongletWatchlist(z, doc, pid) {
  const toutes = Object.entries(S.vivants(doc.watchlist)).sort((a, b) => (b[1].ajout || "").localeCompare(a[1].ajout || "")).map(([c]) => c);
  const amis = pid ? [] : Object.entries(S.amis || {}).filter(([, a]) => Object.keys(S.vivants(a?.watchlist)).length).map(([id, a]) => ({ id, nom: a.profil?.nom || id, wl: new Set(Object.keys(S.vivants(a.watchlist))) }));
  if (!amis.length) return grilleCles(z, toutes, "Watchlist vide");
  const choisis = S.filtresMemo.wl_commun = (S.filtresMemo.wl_commun || []).filter(id => amis.some(a => a.id === id));
  const peindre = () => {
    const l = toutes.filter(c => choisis.every(id => amis.find(a => a.id === id).wl.has(c)));
    z.innerHTML = `<div class="filtres wl-commun"><span class="mini discret">En commun avec</span>${amis.map(a => `<button class="puce${choisis.includes(a.id) ? " actif" : ""}" data-wl-ami="${esc(a.id)}">${S.avatar(a.id, a.nom, 20)}${esc(a.nom.split(" ")[0])}</button>`).join("")}</div>
      ${choisis.length ? `<p class="mini discret">${S.pluriel(l.length, "film")} dans vos watchlists à tous${l.length > 1 ? ` · <button class="lien" data-wl-hasard>Au hasard</button>` : ""}</p>` : ""}<div data-wl-grille></div>`;
    grilleCles($("[data-wl-grille]", z), l, choisis.length ? "Aucun film en commun" : "Watchlist vide");
    $$("[data-wl-ami]", z).forEach(b => b.onclick = () => { const id = b.dataset.wlAmi; const i = choisis.indexOf(id); i < 0 ? choisis.push(id) : choisis.splice(i, 1); peindre(); });
    const h = $("[data-wl-hasard]", z); if (h) h.onclick = () => { location.hash = "#/titre/" + l[Math.floor(Math.random() * l.length)]; };
  };
  peindre();
}
function filmosAimer(z, essais = 0) {
  if (!z) return;
  const peindre = d => {
    if (!z.isConnected || !d.r?.length) return;
    z.innerHTML = `<div class="section-titre"><h2>Les filmos que tu vas le plus aimer</h2></div>
      <div class="fa-liste">${d.r.slice(0, 12).map(x => `<div class="fa-l"><a class="fa-tete" href="#/personne/${x.pid}">${x.photo ? `<img src="${S.img(x.photo, "w185")}" alt="" loading="lazy">` : `<span class="avatar">${esc(S.initiales(x.nom))}</span>`}
        <span><b>${esc(x.nom)}</b><small>${S.fmtNote(Math.round(x.moy * 10) / 10)} prédit en moyenne · ${x.vus} vu${x.vus > 1 ? "s" : ""}, ${x.reste} à voir</small></span></a>
        <div class="fa-films">${x.films.map(f => `<a href="#/titre/${f.cle}" title="${esc(f.t)} (${f.a}) : ≈ ${S.fmtNote(f.pred)}">${S.affiche({ af: f.af, t: f.t }, { taille: "w154" })}<span>${S.fmtNote(f.pred)}</span></a>`).join("")}</div></div>`).join("")}</div>`;
  };
  if (S.memo.filmosAimer) return peindre(S.memo.filmosAimer);
  S.api("/api/filmos-a-aimer").then(d => { S.versionModele(d.mv); if (!d.attente) S.memo.filmosAimer = d; peindre(d); if (d.attente && essais < 2) setTimeout(() => filmosAimer(z, essais + 1), 10000); }).catch(() => {});
}
function pourToi(z) {
  const peindre = r => {
    if (!r.length) { z.innerHTML = S.vide("Pas encore de recommandations", "Note quelques films 8 ou plus (ou mets des coups de cœur)."); return; }
    r.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, a: x.a ? +x.a : null, vt: x.vt });
    z.innerHTML = `<p class="muet petit" style="margin-top:0">D'après les titres que tu as le mieux notés.</p><div class="grille">${r.map(x => S.vignette(x.cle, { sous: `car tu as aimé ${S.nomTitre(S.info(x.parce_que[0]))}` })).join("")}</div>`;
  };
  if (S.memo.recos) return peindre(S.memo.recos);
  z.innerHTML = S.chargement();
  S.api("/api/recos").then(d => { S.memo.recos = d.r; peindre(d.r); }).catch(e => z.innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Erreur", esc(e.message)));
}
// v45 : le palmarès Twin Picks (écrit par le jeu dans le cercle, à la fin de chaque partie)
function palmaresTwinPicks(z, pid) {
  if (!z) return;
  S.api("/api/twinpicks" + (pid ? "?pid=" + encodeURIComponent(pid) : "")).then(r => {
    const p = r.p; if (!p || !p.parties || !z.isConnected) return;
    const d = p.derniere_partie;
    z.hidden = false;
    z.innerHTML = `<div class="tp-bloc"><div class="section-titre"><h2>Twin Picks</h2>${d ? `<span class="mini discret">dernière partie : ${d.rang === 1 ? "gagnée" : `${d.rang}e sur ${d.joueurs}`}</span>` : ""}</div>
      <div class="chiffres-ligne"><span><b>${S.fmtNombre(p.parties)}</b> partie${p.parties > 1 ? "s" : ""}</span><span><b>${S.fmtNombre(p.victoires)}</b> victoire${p.victoires > 1 ? "s" : ""}</span><span><b>${S.fmtNombre(p.record)}</b> record</span>${p.jeu ? `<span><b>${esc(p.jeu)}</b> jeu fort</span>` : ""}</div>
      ${(p.succes || []).length ? `<div class="puces tp-succes">${p.succes.map(x => `<span class="puce" title="${esc(x.desc || "")}">${esc(x.nom)}</span>`).join("")}</div>` : ""}</div>`;
  }).catch(() => {});
}
// v45 : toi et un ami, côte à côte (chiffres, goûts, accords et désaccords)
function coteACote(z, pid, nom) {
  const prenom = nom.split(" ")[0];
  const resume = p => {
    const T = St.donnees(p || undefined).T, notes = T.map(t => t.note).filter(n => n != null);
    const compte = f => { const m = new Map(); T.forEach(t => (f(t) || []).forEach(k => m.set(k, (m.get(k) || 0) + 1))); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]; };
    const genre = compte(t => t.m?.g), decennie = compte(t => t.m?.a ? [Math.floor(t.m.a / 10) * 10] : []), real = compte(t => (t.m?.re || []).slice(0, 1));
    return { films: T.filter(t => t.m?.ty !== "t").length, series: T.filter(t => t.m?.ty === "t").length,
      heures: Math.round(T.reduce((s2, t) => s2 + (t.m?.r || 0) * (t.part ?? 1), 0) / 60), moy: notes.length ? moyenne(notes) : null,
      genre: genre ? S.GENRES[genre] || "" : "", decennie: decennie ? `années ${String(decennie).slice(2)}` : "", real: real ? S.base?.pers?.[real]?.n || "" : "" };
  };
  const a = resume(""), b = resume(pid), c = St.compat("", pid);
  const ligne = (lib, x, y) => `<tr><td>${x}</td><th>${lib}</th><td>${y}</td></tr>`;
  const n = v => S.fmtNombre(v || 0);
  z.innerHTML = `<table class="cote-table"><thead><tr><td>${S.avatar(S.etat.appareil.profil, S.moi.profil.nom, 40)}<b>Toi</b></td><th></th><td>${S.avatar(pid, nom, 40)}<b>${esc(prenom)}</b></td></tr></thead><tbody>
    ${ligne("films", n(a.films), n(b.films))}${ligne("séries", n(a.series), n(b.series))}${ligne("heures", n(a.heures), n(b.heures))}
    ${ligne("moyenne", a.moy != null ? S.fmtNote(Math.round(a.moy * 10) / 10) : "–", b.moy != null ? S.fmtNote(Math.round(b.moy * 10) / 10) : "–")}
    ${ligne("genre", esc(a.genre) || "–", esc(b.genre) || "–")}${ligne("époque", a.decennie || "–", b.decennie || "–")}${ligne("cinéaste", esc(a.real) || "–", esc(b.real) || "–")}
  </tbody></table>
  ${c.n ? `<div class="chiffres" style="margin-top:18px"><div class="chiffre"><b>${c.accord} %</b><span>d'accord</span></div><div class="chiffre"><b>${n(c.n)}</b><span>films notés tous les deux</span></div></div>
    <div class="grille-2 compat-listes" style="margin-top:14px;gap:14px"><div><div class="mini muet" style="margin:4px 0 6px">Vos désaccords</div><div class="lignes">${c.desaccords.map(x => S.ligneTitre(x.cle, { glisse: false, droite: `<span class="note-txt">${S.fmtNote(x.a)}</span><span class="discret">/</span><span class="note-txt">${S.fmtNote(x.b)}</span>` })).join("")}</div></div>
    <div><div class="mini muet" style="margin:4px 0 6px">Vos coups de cœur communs</div><div class="lignes">${c.coeurs.map(x => S.ligneTitre(x.cle, { glisse: false, droite: `<span class="note-txt">${S.fmtNote(x.a)}</span><span class="discret">/</span><span class="note-txt">${S.fmtNote(x.b)}</span>` })).join("")}</div></div></div>`
    : S.vide("Aucun film noté en commun", "Vos accords apparaîtront ici.")}
  <p style="margin-top:16px"><a class="bouton petit" href="#/decouvrir/soir">À voir ensemble</a></p>`;
}
function choixProfils(z, cleMemo, defaut, rappel) {
  const sel = S.filtresMemo[cleMemo] = S.filtresMemo[cleMemo] || defaut;
  const tous = [["", S.moi.profil.nom], ...Object.entries(S.amis).map(([id, a]) => [id, a.profil?.nom || id])];
  const w = el(`<div class="puces" style="margin-bottom:14px">${tous.map(([id, n]) => `<button class="puce ${sel.includes(id) ? "actif" : ""}" data-p="${esc(id)}">${S.avatar(id || S.etat.appareil.profil, n, 20).replace('class="avatar"', 'class="avatar" style="margin-left:-6px"')} ${esc(n)}</button>`).join("")}</div>`);
  $$("[data-p]", w).forEach(b => b.onclick = () => { const p = b.dataset.p; const i = sel.indexOf(p); i >= 0 ? sel.splice(i, 1) : sel.push(p); b.classList.toggle("actif", i < 0); rappel(sel); });
  z.append(w);
  return sel;
}
function ceSoir(z) {
  z.innerHTML = `<p class="muet petit" style="margin-top:0">Qui est là ce soir ? Les titres que vous voulez voir, et qu'aucun de vous n'a vus.</p>`;
  const opts = S.filtresMemo.soir_o = S.filtresMemo.soir_o || { duree: 0, type: "m", tri: "commune" };
  const res = el(`<div></div>`);
  const sel = choixProfils(z, "soir", ["", ...Object.keys(S.amis)], () => peindre());
  const o = el(`<div class="filtres"><div class="segments" data-type><button data-v="m">Film</button><button data-v="t">Série</button><button data-v="">Tout</button></div><select class="champ" data-duree><option value="0">Toutes durées</option><option value="100">Moins de 1 h 40</option><option value="120">Moins de 2 h</option><option value="150">Moins de 2 h 30</option></select><div class="segments" data-soir-tri><button data-v="commune">Note commune</button><button data-v="voulus">Les plus voulus</button></div><button class="bouton petit" data-tirer>Tirer au sort</button></div>`);
  z.append(o, res);
  $("[data-duree]", o).value = opts.duree; $("[data-duree]", o).onchange = e => { opts.duree = +e.target.value; peindre(); };
  $$("[data-type] button", o).forEach(b => b.onclick = () => { opts.type = b.dataset.v; peindre(); });
  $$("[data-soir-tri] button", o).forEach(b => b.onclick = () => { opts.tri = b.dataset.v; peindre(); });
  let cands = [], tour = 0;
  // « À voir ensemble » : la note prédite de chacun, et une note commune qui pénalise le film qu'un des présents risque de ne pas aimer
  const communes = async (liste, qui) => {
    const n = ++tour;
    const r = await S.api(`/api/pred-commune?cles=${liste.slice(0, 60).map(([c]) => c).join(",")}&qui=${qui.join(",")}`).catch(() => null);
    if (n !== tour || !r || !res.isConnected) return;
    const note = c => r.r[c]?.commune ?? -1;
    cands = liste.filter(([c]) => r.r[c]).sort((a, b) => note(b[0]) - note(a[0])).concat(liste.filter(([c]) => !r.r[c]));
    res.innerHTML = `<div class="grille">${cands.slice(0, 60).map(([c, k]) => S.vignette(c, { badge: r.r[c]?.commune != null ? `ensemble ${S.fmtNote(r.r[c].commune)}` : "", info: `${k}/${qui.length} le veulent` })).join("")}</div>`;
  };
  const peindre = () => {
    $$("[data-type] button", o).forEach(b => b.classList.toggle("actif", b.dataset.v === opts.type));
    const docs = sel.map(p => S.docDe(p)).filter(Boolean);
    const score = new Map();
    docs.forEach(d => Object.keys(S.vivants(d.watchlist)).forEach(c => score.set(c, (score.get(c) || 0) + 1)));
    cands = [...score.entries()].filter(([c]) => !docs.some(d => { const t = d.titres?.[c]; return t && !t.x && t.vu; }))
      .filter(([c]) => { const m = S.info(c) || {}; return (!opts.type || c[0] === opts.type) && (!opts.duree || (m.r && m.r <= opts.duree)); })
      .sort((a, b) => b[1] - a[1] || (S.info(b[0])?.vt || 0) - (S.info(a[0])?.vt || 0));
    $$("[data-soir-tri] button", o).forEach(b => b.classList.toggle("actif", b.dataset.v === opts.tri));
    res.innerHTML = cands.length ? `<div class="grille">${cands.slice(0, 60).map(([c, n]) => S.vignette(c, { info: `${n}/${docs.length} le veulent` })).join("")}</div>` : S.vide("Rien en commun", "Ajoutez des titres à vos watchlists.");
    if (cands.length && opts.tri === "commune" && sel.length >= 2) communes(cands, sel.map(p => p || "moi"));
  };
  $("[data-tirer]", o).onclick = () => { if (!cands.length) return; const top = opts.tri === "commune" ? cands.slice(0, 3) : cands.filter(([, n]) => n === cands[0][1]); const [c] = top[Math.floor(Math.random() * top.length)]; S.aller("#/titre/" + c); };
  peindre();
}
function commune(z) {
  z.innerHTML = `<p class="muet petit" style="margin-top:0">L'intersection des watchlists des profils choisis.</p>`;
  const res = el(`<div></div>`);
  const sel = choixProfils(z, "commune", ["", ...Object.keys(S.amis).slice(0, 1)], () => peindre());
  z.append(res);
  const peindre = () => {
    const docs = sel.map(p => S.docDe(p)).filter(Boolean);
    if (docs.length < 2) { res.innerHTML = S.vide("Choisis au moins deux profils"); return; }
    const ens = docs.map(d => new Set(Object.keys(S.vivants(d.watchlist))));
    const inter = [...ens[0]].filter(c => ens.every(s => s.has(c)));
    const presque = docs.length > 2 ? [...new Set(ens.flatMap(s => [...s]))].filter(c => !inter.includes(c) && ens.filter(s => s.has(c)).length === docs.length - 1) : [];
    res.innerHTML = `${inter.length ? `<div class="grille">${inter.map(c => S.vignette(c)).join("")}</div>` : S.vide("Aucun titre en commun")}${presque.length ? `<div class="section-titre section"><h2>Presque</h2><span class="mini discret">voulus par ${docs.length - 1} sur ${docs.length}</span></div><div class="grille">${presque.map(c => S.vignette(c)).join("")}</div>` : ""}`;
  };
  peindre();
}
function explorer(z, params) {
  const f = S.filtresMemo.explorer = S.filtresMemo.explorer || { type: "movie", genre: "", de: "", a: "", pays: "", langue: "", note: "", duree: "", plateforme: "", tri: "popularity.desc", page: 1 };
  if (params.genre) { f.genre = params.genre; f.type = params.type || f.type; }
  const pays = ["FR", "US", "GB", "JP", "KR", "IT", "DE", "ES", "HK", "TW", "CN", "IN", "IR", "MX", "BR", "AR", "SE", "DK", "BE", "CA", "AU", "RU", "PL", "TR"];
  z.innerHTML = `<div class="filtres">
    <div class="segments" data-type><button data-v="movie">Films</button><button data-v="tv">Séries</button></div>
    <select class="champ" data-f="genre"><option value="">Tous genres</option>${Object.entries(S.GENRES).filter(([k]) => +k < 10759).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
    <select class="champ" data-f="de"><option value="">Depuis…</option>${d3.range(1920, 2030, 10).map(a => `<option value="${a}">${a}</option>`).join("")}</select>
    <select class="champ" data-f="a"><option value="">…jusqu'à</option>${d3.range(1929, 2040, 10).map(a => `<option value="${a}">${a}</option>`).join("")}</select>
    <select class="champ" data-f="pays"><option value="">Tous pays</option>${pays.map(p => `<option value="${p}">${esc(S.pays(p))}</option>`).join("")}</select>
    <select class="champ" data-f="note"><option value="">Toutes notes</option><option value="8">TMDB 8+</option><option value="7.5">7,5+</option><option value="7">7+</option></select>
    <select class="champ" data-f="duree"><option value="">Toutes durées</option><option value="90">≤ 1 h 30</option><option value="120">≤ 2 h</option></select>
    <select class="champ" data-f="plateforme"><option value="">Toutes plateformes</option></select>
    <select class="champ" data-f="tri"><option value="popularity.desc">Populaires</option><option value="vote_average.desc">Mieux notés</option><option value="primary_release_date.desc">Récents</option><option value="revenue.desc">Box-office</option></select>
    <label class="case mini"><input type="checkbox" data-pasvus ${f.pasvus ? "checked" : ""}> pas vus seulement</label>
  </div><div data-res></div>`;
  S.api("/api/fournisseurs_liste").then(d => { const s = $("[data-f=plateforme]", z); if (!s) return; s.innerHTML += (d.results || []).sort((a, b) => (a.display_priorities?.FR ?? 99) - (b.display_priorities?.FR ?? 99)).slice(0, 25).map(p => `<option value="${p.provider_id}">${esc(p.provider_name)}</option>`).join(""); s.value = f.plateforme; }).catch(() => {});
  $$("[data-type] button", z).forEach(b => { b.classList.toggle("actif", b.dataset.v === f.type); b.onclick = () => { f.type = b.dataset.v; f.page = 1; explorer(z, {}); }; });
  $$("[data-f]", z).forEach(c => { c.value = f[c.dataset.f] || ""; c.onchange = () => { f[c.dataset.f] = c.value; f.page = 1; chercher(); }; });
  $("[data-pasvus]", z).onchange = e => { f.pasvus = e.target.checked; chercher(); };
  let res = [];
  const chercher = async (suite) => {
    const tv = f.type === "tv";
    const p = new URLSearchParams({ type: f.type, sort_by: f.tri === "primary_release_date.desc" && tv ? "first_air_date.desc" : f.tri, page: f.page, "vote_count.gte": f.tri === "vote_average.desc" ? 300 : 20 });
    if (f.genre) p.set("with_genres", f.genre);
    if (f.de) p.set(tv ? "first_air_date.gte" : "primary_release_date.gte", `${f.de}-01-01`);
    if (f.a) p.set(tv ? "first_air_date.lte" : "primary_release_date.lte", `${f.a}-12-31`);
    if (f.pays) p.set("with_origin_country", f.pays);
    if (f.note) p.set("vote_average.gte", f.note);
    if (f.duree) p.set("with_runtime.lte", f.duree);
    if (f.plateforme) p.set("with_watch_providers", f.plateforme);
    const r = $("[data-res]", z);
    if (!suite) r.innerHTML = S.chargement();
    try {
      const d = await S.api("/api/decouvrir?" + p);
      const cles = (d.results || []).map(x => S.retenir(x, f.type)).filter(Boolean);
      res = suite ? res.concat(cles) : cles;
      const vis = f.pasvus ? res.filter(c => !S.monTitre(c).vu) : res;
      r.innerHTML = `<div class="grille">${vis.map(c => S.vignette(c, { vu: S.monTitre(c).vu })).join("")}</div>${d.page < d.total_pages ? `<div class="centre" style="margin:18px"><button class="bouton" data-plus>Plus de résultats</button></div>` : ""}`;
      const b = $("[data-plus]", r); if (b) b.onclick = () => { f.page++; chercher(true); };
    } catch (e) { r.innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Erreur", esc(e.message)); }
  };
  chercher();
}
function sorties(z) {
  const peindre = r => {
    if (!Object.keys(S.vivants(S.moi.favoris)).length) { z.innerHTML = S.vide("Aucune personne favorite", "Mets en favori tes réalisateurs, acteurs, chefs op… : leurs nouveaux films apparaîtront ici (et en notification)."); return; }
    r.forEach(x => S.infos[x.cle] = S.infos[x.cle] || { k: x.cle, ty: x.cle[0], t: x.t, af: x.af, fd: x.fd, a: x.date ? +x.date.slice(0, 4) : null });
    const aVenir = r.filter(x => !x.sortie), sortis = r.filter(x => x.sortie).reverse();
    const v = x => S.vignette(x.cle, { vu: x.vu, sous: `${x.personnes.map(p => p.nom).slice(0, 2).join(", ")}${x.date ? ", " + S.fmtDate(x.date, true) : ""}` });
    z.innerHTML = `${aVenir.length ? `<div class="section-titre"><h2>À venir</h2></div><div class="grille">${aVenir.map(v).join("")}</div>` : ""}${sortis.length ? `<div class="section-titre section"><h2>Sortis récemment</h2></div><div class="grille">${sortis.map(v).join("")}</div>` : ""}` || S.vide("Rien d'annoncé");
  };
  if (S.memo.sorties) return peindre(S.memo.sorties);
  z.innerHTML = S.chargement();
  S.api("/api/sorties").then(d => { S.memo.sorties = d.r; peindre(d.r); }).catch(e => z.innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Erreur", esc(e.message)));
}
function palmaresListe(z) {
  // v50 : d'abord la cérémonie (Oscars, Cannes…), puis la catégorie (meilleur film, meilleur acteur…)
  z.innerHTML = S.chargement();
  S.api("/api/palmares/ceremonies").then(cer => {
    const ouverte = S.filtresMemo.palm_ceremonie;
    z.innerHTML = `<p class="mini discret" style="margin:0 0 12px">Choisis une cérémonie, puis une catégorie : tous les films primés, ceux que tu as vus et le prochain à voir selon ta note prédite.</p>
      <div class="palm-cer">${cer.map(c => `<div class="palm-ce${c.code === ouverte ? " ouverte" : ""}" data-cer="${c.code}">
        <button class="palm-ce-t" data-cer-b="${c.code}" aria-expanded="${c.code === ouverte}"><span class="palm-ic">${S.ICONE_STATUETTE("gagne", c.nom)}</span><b>${esc(c.nom)}</b><small>${S.pluriel(c.prix.length, "catégorie")}</small><i class="palm-fl" aria-hidden="true"></i></button>
        <div class="palm-cats">${c.prix.map(p => `<a class="puce" href="#/palmares/${p.code}" data-pcode="${p.code}">${esc(p.nom)}<span class="palm-n" data-p="${p.code}"></span></a>`).join("")}</div></div>`).join("")}</div>`;
    const vus = new Set(St.donnees().T.map(t => t.cle));
    const compter = code => { const c = cer.find(x => x.code === code); if (!c) return;
      for (const p of c.prix) S.api("/api/palmares/" + p.code).then(r => { const e = $(`[data-p="${p.code}"]`, z); if (e) e.textContent = r.films.length ? ` ${r.films.filter(f => vus.has(f.cle)).length}/${r.films.length}` : " –"; }).catch(() => {}); };
    $$("[data-cer-b]", z).forEach(b => b.onclick = () => {
      const bloc = b.parentNode, on = !bloc.classList.contains("ouverte");
      $$(".palm-ce", z).forEach(x => { x.classList.remove("ouverte"); $("[data-cer-b]", x).setAttribute("aria-expanded", "false"); });
      bloc.classList.toggle("ouverte", on); b.setAttribute("aria-expanded", String(on));
      S.filtresMemo.palm_ceremonie = on ? b.dataset.cerB : null;
      if (on) compter(b.dataset.cerB);
    });
    if (ouverte) compter(ouverte);
  }).catch(() => z.innerHTML = S.vide("Hors ligne"));
}
P.palmares = (vue, args) => {
  vue.innerHTML = S.chargement();
  S.api("/api/palmares/" + args[0]).then(p => {
    const vus = new Set(St.donnees().T.map(t => t.cle));
    p.films.forEach(f => { if (!S.info(f.cle)) S.infos[f.cle] = { k: f.cle, ty: "m", t: f.titre, a: f.annee }; });
    const v = p.films.filter(f => vus.has(f.cle));
    const notes = v.map(f => S.noteEff(S.monTitre(f.cle))).filter(n => n != null);
    const st = S.filtresMemo["palm_" + args[0]] = S.filtresMemo["palm_" + args[0]] || { vu: "tous", tri: "recent" };
    vue.innerHTML = `<div class="entete"><h1>${S.ICONE_STATUETTE("gagne", p.nom)} ${esc(p.nom)}</h1></div>
      <div class="carte" style="margin-bottom:16px"><div class="flex"><b style="font-size:22px">${v.length}/${p.films.length}</b><span class="muet">${notes.length ? `moy. ${S.fmtNote(Math.round(moyenne(notes) * 10) / 10)}` : ""}</span></div>
        <div class="jauge" style="margin-top:10px"><i style="width:${100 * v.length / (p.films.length || 1)}%"></i></div><p class="mini" data-prochain style="margin:10px 0 0"></p></div>
      <div class="filtres"><div class="segments" data-vu><button data-v="tous">Tous</button><button data-v="pasvus">Pas vus</button><button data-v="vus">Vus</button></div>
        <select class="champ" data-tri style="width:auto"><option value="recent">Plus récents</option><option value="ancien">Plus anciens</option><option value="pred">Ta note prédite</option><option value="note">Ta note</option><option value="imdb">Note IMDb</option></select></div>
      <div class="grille" data-g></div>`;
    const predDe = c => S.complements[c]?.pred;
    const peindre = () => {
      let l = p.films.filter(f => st.vu === "tous" || (st.vu === "vus" ? vus.has(f.cle) : !vus.has(f.cle)));
      const an = f => f.annee || 0;
      if (st.tri === "recent") l.sort((a, b) => an(b) - an(a));
      else if (st.tri === "ancien") l.sort((a, b) => an(a) - an(b));
      else if (st.tri === "note") l.sort((a, b) => S.comparerNotes(a.cle, b.cle));
      else if (st.tri === "imdb") l.sort((a, b) => (S.info(b.cle)?.ir || S.complements[b.cle]?.ir || 0) - (S.info(a.cle)?.ir || S.complements[a.cle]?.ir || 0));
      else if (st.tri === "pred") l.sort((a, b) => (vus.has(a.cle) - vus.has(b.cle)) || ((predDe(b.cle) ?? -1) - (predDe(a.cle) ?? -1)));
      $("[data-g]", vue).innerHTML = l.map(f => S.vignette(f.cle, { vu: vus.has(f.cle), info: [f.annee, ((f.laureats || []).length ? f.laureats : (f.real || [])).join(", ")].filter(Boolean).join(" · ") })).join("") || S.vide(p.films.length ? "Rien ici" : "Cette liste n'a pas pu être lue (Wikidata). Réessaie plus tard.");
      $$("[data-vu] button", vue).forEach(b => b.classList.toggle("actif", b.dataset.v === st.vu));
      const prochain = p.films.filter(f => !vus.has(f.cle) && predDe(f.cle) != null).sort((a, b) => predDe(b.cle) - predDe(a.cle))[0];
      $("[data-prochain]", vue).innerHTML = prochain ? `Le prochain à voir selon ta note prédite : <a href="#/titre/${prochain.cle}"><b>${esc(S.nomTitre(S.info(prochain.cle) || { t: prochain.titre }))}</b></a> (≈ ${S.fmtNote(predDe(prochain.cle))})` : "";
    };
    $$("[data-vu] button", vue).forEach(b => b.onclick = () => { st.vu = b.dataset.v; peindre(); });
    const tri = $("[data-tri]", vue); tri.value = st.tri; tri.onchange = () => { st.tri = tri.value; peindre(); };
    peindre();
    // les notes prédites des films pas vus (par paquets), puis on redessine
    const manque = p.films.filter(f => !vus.has(f.cle) && S.complements[f.cle]?.pred == null).map(f => f.cle);
    const paquets = []; for (let i = 0; i < manque.length; i += 150) paquets.push(manque.slice(i, i + 150));
    const charger = (essais = 0) => Promise.all(paquets.map(pq => S.api("/api/complements?calc=" + (st.tri === "pred" ? 1 : 0) + "&c=" + pq.join(",")).then(r => { Object.assign(S.complements, r.r || {}); return r; }))).then(rs => {
      if (!vue.isConnected) return;
      peindre();
      if (rs.some(r => r.pred_attente || (r.attente || []).length) && essais < 4) setTimeout(() => charger(essais + 1), 6000);
    }).catch(() => {});
    if (paquets.length) charger();
  }).catch(e => vue.innerHTML = S.vide(e.horsLigne ? "Hors ligne" : "Erreur", esc(e.message)));
};
P.motcle = (vue, args) => {
  const id = args[0];
  const nom = S.base?.mc?.[id] || "Mot-clé";
  const miens = St.donnees().T.filter(t => (t.m?.mc || []).includes(+id));
  vue.innerHTML = `<div class="entete"><h1>« ${esc(nom)} »</h1></div>${miens.length ? `<div class="section-titre"><h2>Tes titres</h2><span class="mini discret">moyenne ${S.fmtNote(moyenne(miens.map(t => t.note).filter(n => n != null)))}</span></div><div class="grille">${miens.map(t => S.vignette(t.cle)).join("")}</div>` : ""}<div class="section-titre section"><h2>Les plus connus</h2></div><div data-g>${S.chargement()}</div>`;
  S.api("/api/motcle/" + id).then(d => { $("[data-g]", vue).innerHTML = `<div class="grille">${(d.results || []).map(r => S.vignette(S.retenir(r, "movie"), { vu: S.monTitre("m:" + r.id).vu })).join("")}</div>`; }).catch(() => $("[data-g]", vue).innerHTML = S.vide("Hors ligne"));
};

// ------------------------------------------------------------------ notifications
P.notifs = async (vue) => {
  vue.innerHTML = `<div class="entete"><h1>Notifications</h1><span class="espace"></span><nav class="liens-tete"><button data-verif>Vérifier maintenant</button></nav></div><div data-l>${S.chargement()}</div>`;
  $("[data-verif]", vue).onclick = async () => { await S.post("/api/notifs/verifier"); S.toast("Vérification lancée (sorties, watchlist, récap)"); };
  const d = await S.api("/api/notifs");
  const ICONES = { sortie: "ticket", annonce: "journal", dispo: "play", recap: "stats" };
  $("[data-l]", vue).innerHTML = d.r.length ? `<div class="lignes">${d.r.map(n => `<a class="ligne" href="${esc(n.lien || "#/")}">${n.image ? S.affiche({ af: n.image, t: n.titre }, { taille: "w92" }) : `<span class="notif-sans"></span>`}<div class="corps"><b style="${n.lu ? "" : "color:var(--accent)"}">${esc(n.titre)}</b><span>${esc(n.texte)}, ${new Date(n.date * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span></div></a>`).join("")}</div>` : S.vide("Rien de neuf", "Tu seras prévenu quand un film de ta watchlist arrive sur une plateforme, quand une personne favorite sort un film, et chaque mois pour ton récap.");
  if (d.r.some(n => !n.lu)) S.post("/api/notifs/lues").then(() => { S.etat.notifs = 0; S.majChrome(); });
};

// ------------------------------------------------------------------ compléter les films importés
// Les visionnages venus d'un import (Letterboxd, IMDb, TMDB, Twin Picks) et les films « vus » sans date : on les
// reprend un par un pour ajouter la vraie date, le cinéma, la version… « Garder tel quel » les retire de la liste.
// les visionnages auxquels il manque une info que toi seul peux donner : le lieu, une date précise, ta note, la
// version (VO/VF) au cinéma ; et les films vus sans aucune date dans ton journal
S.aCompleter = () => {
  const faits = new Set(S.reglage("completes", []) || []);
  const journal = Object.entries(S.vivants(S.moi.journal));
  const avecEntree = new Set(journal.map(([, e]) => e.cle));
  const manques = e => [!e.ou && "lieu", (e.approx || (e.date || "").length < 10) && "date", e.note == null && S.monTitre(e.cle).note == null && "note",
    e.ou?.type === "cinema" && !e.version && "version"].filter(Boolean);
  const entrees = journal.filter(([id, e]) => !faits.has(id) && manques(e).length)
    .sort((a, b) => (b[1].date || "").localeCompare(a[1].date || "")).map(([id, e]) => ({ id, cle: e.cle, ex: { ...e, id }, manque: manques(e) }));
  const sansDate = Object.entries(S.vivants(S.moi.titres)).filter(([c, t]) => t.vu && c.startsWith("m:") && !avecEntree.has(c) && !faits.has(c))
    .map(([c]) => ({ id: c, cle: c, ex: null, manque: ["visionnage"] }));
  return [...entrees, ...sansDate];
};
S.completer = (liste, i = 0) => {
  if (i >= liste.length) { S.fermerModale(); S.toast("Tout est complété"); S.rafraichir(true); return; }
  const it = liste[i];
  if (!S.info(it.cle) && !it.charge) {             // fiche pas encore en mémoire : on la charge d'abord (titre, affiche)
    it.charge = true;
    S.api("/api/titre/" + it.cle).then(r => { const d = r && r.d; if (d) S.retenir(d, it.cle[0] === "t" ? "tv" : "movie"); }).catch(() => {}).finally(() => S.completer(liste, i));
    return;
  }
  const suite = async garder => {
    if (garder) await S.agir("profil", { champs: { reglages: { completes: [...new Set([...(S.reglage("completes", []) || []), it.id])] } } }, { toast: false, sansRendu: true, sansAnnuler: true });
    S.fermerModale();
    setTimeout(() => S.completer(liste, i + 1), 260);
  };
  S.ouvrirAjout(it.cle, it.ex, { suite, position: `${i + 1} sur ${liste.length}` });
};
// ta note comparée à la moyenne de tes notes détaillées : Silencio propose la note la plus proche (au demi-point)
// quand l'écart atteint 0,5
function rubriqueCoherence(z) {
  // un film traité (note changée ou gardée) ne revient plus
  const traites = new Set(S.reglage("coherence_gardees", []) || []);
  const l = Object.entries(S.vivants(S.moi.titres)).map(([c, t]) => {
    const md = S.moyenneDetail(t.detail);
    if (md == null || t.note == null || traites.has(c)) return null;
    const prop = S.noteCoherente(md);
    return Math.abs(t.note - prop) >= 0.5 ? { c, t, md, prop } : null;
  }).filter(Boolean).sort((a, b) => Math.abs(b.t.note - b.prop) - Math.abs(a.t.note - a.prop));
  const notes = Array.from({ length: 20 }, (_, i) => (i + 1) / 2);
  z.innerHTML = `<p class="pf-intro">Les films où ta note s'éloigne d'au moins 0,5 de la moyenne de tes notes détaillées. Choisis la note que tu veux (Silencio en propose une) ou garde la tienne : le film ne reviendra plus.</p>
    ${l.length ? `<div class="lignes">${l.map(x => { const m = S.info(x.c) || {}; return `<div class="ligne coh" data-c="${x.c}"><a href="#/titre/${x.c}">${S.affiche(m, { taille: "w92" })}</a><div class="corps"><b>${esc(S.nomTitre(m))}</b><span>ta note <b>${S.fmtNote(x.t.note)}</b> · moyenne détaillée <b>${S.fmtNote(Math.round(x.md * 100) / 100)}</b></span>
      <div class="coh-choix"><button class="bouton petit principal" data-mettre="${x.c}" data-v="${x.prop}">Mettre ${S.fmtNote(x.prop)}</button>
      <select class="champ" data-autre="${x.c}"><option value="">Autre note…</option>${notes.map(n => `<option value="${n}">${S.fmtNote(n)}</option>`).join("")}</select>
      <button class="lien" data-garder="${x.c}">Garder ${S.fmtNote(x.t.note)}</button></div></div></div>`; }).join("")}</div>`
      : `<p class="pf-intro">Rien à revoir : tes notes sont cohérentes avec tes notes détaillées.</p>`}`;
  const traiter = async (c, note) => {
    if (note != null) await S.agir("noter", { cle: c, note }, { toast: `Noté ${S.fmtNote(note)}`, sansRendu: true });
    await S.agir("profil", { champs: { reglages: { coherence_gardees: [...traites, c] } } }, { toast: note == null ? "Ta note est gardée" : false, sansAnnuler: true, sansRendu: true });
    rubriqueCoherence(z);
  };
  $$("[data-mettre]", z).forEach(b => b.onclick = () => traiter(b.dataset.mettre, +b.dataset.v));
  $$("[data-autre]", z).forEach(x => x.onchange = () => { if (x.value) traiter(x.dataset.autre, +x.value); });
  $$("[data-garder]", z).forEach(b => b.onclick = () => traiter(b.dataset.garder, null));
}

// nettoyage : les restes de test et les erreurs probables, à cocher puis supprimer (ici et sur tes plateformes)
S.rubriqueNettoyage = z => {
  z.innerHTML = `<h3>Nettoyage</h3>${S.chargement()}`;
  S.api("/api/nettoyage").then(d => {
    const choix = new Set();
    const ligne = (x, sus) => `<label class="ligne net-l"><input type="checkbox" data-net="${x.cle}" ${sus && x.jids?.length && x.nb > x.jids.length ? `data-jids="${esc(x.jids.join(","))}"` : ""}>
      ${S.affiche({ af: x.af, t: x.t }, { taille: "w92" })}<div class="corps"><b>${esc(x.t)}${x.a ? ` <span class="discret">(${x.a})</span>` : ""}</b>
      <span>${sus ? esc(x.raisons.join(" · ")) : ""}${sus ? " — " : ""}${x.note != null ? `noté ${S.fmtNote(x.note)} · ` : ""}${S.pluriel(x.nb, "visionnage")}${x.maj ? ` · touché le ${new Date(x.maj * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}` : ""}</span>
      ${sus && x.jids?.length && x.nb > x.jids.length ? `<span class="mini discret">Seuls les visionnages en cause seront supprimés (le film reste).</span>` : ""}</div><a class="lien" href="#/titre/${x.cle}">Voir</a></label>`;
    z.innerHTML = `<h3>Nettoyage</h3><p class="pf-intro">Ce qui ressemble à des restes de test ou à des erreurs : fiches introuvables, vus dans le futur ou avant leur sortie, visionnages en double, textes de test, films ajoutés en rafale, vus sans date ni note. Coche, puis supprime : c'est retiré ici et sur Letterboxd, IMDb, Refract et TMDB (annulable juste après).</p>
      <h4 class="net-t">À vérifier (${d.suspects.length})</h4>${d.suspects.length ? `<div class="lignes">${d.suspects.map(x => ligne(x, true)).join("")}</div>` : `<p class="mini discret">Rien de suspect.</p>`}
      <h4 class="net-t">Tes derniers ajouts</h4><p class="mini discret">Les 80 films touchés le plus récemment, si un reste de test n'a rien de suspect.</p><div class="lignes">${d.recents.map(x => ligne(x, false)).join("")}</div>
      <div class="net-barre"><span data-net-n>Rien de coché</span><button class="bouton principal" data-net-suppr disabled>Supprimer</button></div>`;
    const maj = () => { $("[data-net-n]", z).textContent = choix.size ? S.pluriel(choix.size, "élément") + " coché" + (choix.size > 1 ? "s" : "") : "Rien de coché"; $("[data-net-suppr]", z).disabled = !choix.size; };
    $$("[data-net]", z).forEach(c => c.onchange = () => { const k = c.dataset.jids ? "j:" + c.dataset.jids : "c:" + c.dataset.net;
      if (c.checked) choix.add(k); else choix.delete(k); maj(); });
    $("[data-net-suppr]", z).onclick = async () => {
      const cles = [...new Set([...choix].filter(k => k.startsWith("c:")).map(k => k.slice(2)))];
      const jids = [...choix].filter(k => k.startsWith("j:")).flatMap(k => k.slice(2).split(",")).filter(j => j && !cles.some(c => S.moi.journal?.[j]?.cle === c));
      if (!(await S.demander(`Supprimer ${S.pluriel(cles.length + jids.length, "élément")} ?`, "Ici et sur tes plateformes. Tu pourras annuler juste après.", "Supprimer", "Annuler"))) return;
      await S.agir("nettoyer", { cles, jids }, { sansRendu: true });
      S.rubriqueNettoyage(z);
    };
  }).catch(() => { z.innerHTML = `<h3>Nettoyage</h3><p class="pf-intro">Hors ligne.</p>`; });
};

// égalités : quand deux films ont la même note (moyenne détaillée, sinon note), dans quel ordre les départager
const IMP_PRED = [["real", "Réalisation", "le réalisateur ou la réalisatrice"], ["image", "Photographie", "le chef op"], ["scen", "Scénario", "le ou la scénariste"],
  ["acteurs", "Acteurs et musique", "les acteurs, le compositeur"], ["type", "Ce type de film", "genres, sous-genres, époque, cinéphile"], ["amis", "Amis", "ce que tes amis ont mis"],
  ["proches", "Films proches et coups de cœur", "les films qui lui ressemblent, tes 9 et 10"], ["sagas", "Sagas, prix et conseils", "la saga, les prix, qui te l'a conseillé"]];
function rubriqueDepartage(z) {
  const tous = S.DEPARTAGE.map(x => x[0]);
  let ordre = (S.reglage("departage", null) || tous).filter(k => tous.includes(k));
  const coupes = tous.filter(k => !ordre.includes(k));
  const lib = Object.fromEntries(S.DEPARTAGE);
  const enregistrer = (o, msg) => S.agir("profil", { champs: { reglages: { departage: o } } }, { toast: msg || "Ordre enregistré", sansAnnuler: true, sansRendu: true }).then(() => rubriqueDepartage(z));
  z.innerHTML = `<h3>Égalités</h3><p class="pf-intro">Tes classements (top %, rang dans l'année, dans la filmographie de quelqu'un, tri par note) se font sur la moyenne de tes notes détaillées, sinon sur ta note. À égalité, Silencio départage dans cet ordre :</p>
    <div class="dep-liste">${ordre.map((k, i) => `<div class="dep-l"><span class="dep-n">${i + 1}</span><b>${lib[k]}</b><button class="lien" data-haut="${k}" ${i ? "" : "disabled"} aria-label="Monter">↑</button><button class="lien" data-bas="${k}" ${i < ordre.length - 1 ? "" : "disabled"} aria-label="Descendre">↓</button><button class="lien" data-coupe="${k}">Ne pas utiliser</button></div>`).join("")}
    ${coupes.map(k => `<div class="dep-l off"><span class="dep-n">–</span><b>${lib[k]}</b><button class="lien" data-remet="${k}">Utiliser</button></div>`).join("")}</div>
    <h3 style="margin-top:22px">Note prédite</h3>
    <div class="ligne-champ" style="margin-top:14px"><span class="libelle-champ" style="width:auto;flex:1">Note prédite sur les affiches des films pas vus</span><label class="interrupteur"><input type="checkbox" data-pred-aff ${S.reglage("pred_affiches", true) !== false ? "checked" : ""}><span></span></label></div>
    <p class="pf-intro" style="margin-top:10px">Ce que tu veux mettre en avant, de 1 à 10. À 5, Silencio garde ce qu'il a appris sur tes notes ; à 10, ça compte deux fois plus ; à 1, presque plus.</p>
    <div class="imp-liste">${IMP_PRED.map(([k, l, sous]) => { const v = (S.reglage("importance_pred", {}) || {})[k] ?? 5; return `<div class="imp-l"><span>${l}<small>${sous}</small></span><input type="range" min="1" max="10" step="1" value="${v}" data-importance="${k}" aria-label="${l}"><b data-importance-v="${k}">${v}</b></div>`; }).join("")}</div>
    <div class="ligne-champ contraste-pred" style="margin-top:14px"><span class="libelle-champ" style="width:auto;flex:1">Contraste des notes prédites<small class="discret" style="display:block">Plus c'est haut, plus ce que tu vas aimer monte et ce que tu n'aimeras pas descend.</small></span>
      <input type="range" min="1" max="1.8" step="0.05" value="${S.reglage("contraste_pred", 1.25) || 1.25}" data-contraste><b data-contraste-v>×${String(S.reglage("contraste_pred", 1.25) || 1.25).replace(".", ",")}</b></div>
    <div data-priorites></div>`;
  rubriquePriorites($("[data-priorites]", z));
  const bouger = (k, d) => { const o = [...ordre], i = o.indexOf(k); o.splice(i, 1); o.splice(i + d, 0, k); enregistrer(o); };
  $$("[data-haut]", z).forEach(b => b.onclick = () => bouger(b.dataset.haut, -1));
  $$("[data-bas]", z).forEach(b => b.onclick = () => bouger(b.dataset.bas, 1));
  $$("[data-coupe]", z).forEach(b => b.onclick = () => enregistrer(ordre.filter(k => k !== b.dataset.coupe)));
  $$("[data-remet]", z).forEach(b => b.onclick = () => enregistrer([...ordre, b.dataset.remet]));
  $$("[data-importance]", z).forEach(r => {
    r.oninput = () => { $(`[data-importance-v="${r.dataset.importance}"]`, z).textContent = r.value; };
    r.onchange = () => {
      const imp = Object.assign({}, S.reglage("importance_pred", {}) || {}, { [r.dataset.importance]: +r.value });
      S.agir("profil", { champs: { reglages: { importance_pred: imp } } }, { toast: "Importance enregistrée : les notes prédites se recalculent", sansAnnuler: true, sansRendu: true });
    };
  });
  const ct = $("[data-contraste]", z);
  ct.oninput = () => { $("[data-contraste-v]", z).textContent = "×" + String(ct.value).replace(".", ","); };
  ct.onchange = () => S.agir("profil", { champs: { reglages: { contraste_pred: +ct.value } } }, { toast: `Contraste ×${String(ct.value).replace(".", ",")} : les notes prédites se recalculent`, sansAnnuler: true, sansRendu: true });
  $("[data-pred-aff]", z).onchange = ev => S.agir("profil", { champs: { reglages: { pred_affiches: ev.target.checked } } }, { toast: ev.target.checked ? "Notes prédites affichées" : "Notes prédites masquées", sansAnnuler: true, sansRendu: true });
}

// v50 : ce que tu veux privilégier dans les notes prédites, et tes envies du moment
const PRIO_CASES = [["originalite", "Originalité", "films singuliers : thèmes que tu vois rarement, peu connus"], ["pepites", "Pépites peu connues", "peu de votes, mais bien notés"],
  ["classiques", "Classiques", "sortis avant 1980"], ["recents", "Récents", "sortis ces deux dernières années"], ["courts", "Films courts", "1 h 40 au plus"]];
function rubriquePriorites(z) {
  if (!z) return;
  const P = Object.assign({ force: 5, themes: [], decennies: [] }, S.reglage("priorites_pred", {}) || {});
  const envies = S.reglage("envies", []) || [];
  const nomTheme = id => id.startsWith("g:") ? (S.GENRES[id.slice(2)] || "genre") : (S.base?.mc?.[id.slice(2)] || "thème");
  const decs = [1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
  const enreg = (champs, msg) => S.agir("profil", { champs: { reglages: champs } }, { toast: msg || "Priorités enregistrées : les notes prédites se recalculent", sansAnnuler: true, sansRendu: true }).then(() => rubriquePriorites(z));
  const ecrire = (maj, msg) => enreg({ priorites_pred: Object.assign({}, P, maj) }, msg);
  z.innerHTML = `<h3 style="margin-top:22px">Priorités</h3>
    <p class="pf-intro">Ce que tu veux voir monter dans tes notes prédites. Ce n'est pas appris de tes notes : un coup de pouce que tu choisis, visible dans le détail de chaque note prédite.</p>
    <div class="prio-cases">${PRIO_CASES.map(([k, l, sous]) => `<label class="prio-case"><input type="checkbox" data-prio="${k}" ${P[k] ? "checked" : ""}><span>${l}<small>${sous}</small></span></label>`).join("")}</div>
    <div class="prio-bloc"><span class="libelle-champ">Thèmes et genres</span>
      <div class="puces">${(P.themes || []).map(id => `<button class="puce actif" data-prio-retire="${esc(id)}" title="Retirer">${esc(nomTheme(id))} ×</button>`).join("")}</div>
      <div class="prio-ajout"><input class="champ" data-prio-q placeholder="Ajouter un thème ou un genre (ex. : rêve, western, voyage dans le temps)" autocomplete="off"><div class="puces" data-prio-sugg></div></div></div>
    <div class="prio-bloc"><span class="libelle-champ">Époques</span>
      <div class="puces">${decs.map(d => `<button class="puce${(P.decennies || []).map(String).includes(String(d)) ? " actif" : ""}" data-prio-dec="${d}">${String(d).slice(2)}s</button>`).join("")}</div></div>
    <div class="imp-l prio-force"><span>Force des priorités<small>à 5 : jusqu'à environ +1 point ; à 10, le double</small></span><input type="range" min="1" max="10" step="1" value="${P.force || 5}" data-prio-force aria-label="Force des priorités"><b data-prio-force-v>${P.force || 5}</b></div>
    <h3 style="margin-top:22px">Envies du moment</h3>
    ${envies.length ? `<p class="pf-intro">Les films qui ressemblent à ceux-ci montent (jusqu'à +0,7). Ajoute-en depuis une fiche : « Je cherche des films dans ce genre ».</p>
      <div class="lignes">${envies.map(e => `<div class="ligne-envie"><a href="#/titre/${esc(e.cle)}">${esc(e.t || e.cle)}</a><span class="discret mini">${e.a || ""} · depuis le ${esc((e.date || "").slice(8, 10))}/${esc((e.date || "").slice(5, 7))}</span><button class="lien" data-envie-retire="${esc(e.cle)}">Retirer</button></div>`).join("")}</div>`
      : `<p class="pf-intro">Aucune pour l'instant. Sur la fiche d'un film, touche « Je cherche des films dans ce genre » : ceux qui lui ressemblent monteront dans tes notes prédites.</p>`}`;
  $$("[data-prio]", z).forEach(c => c.onchange = () => ecrire({ [c.dataset.prio]: c.checked }));
  $$("[data-prio-dec]", z).forEach(b => b.onclick = () => { const l = (P.decennies || []).map(String), d = b.dataset.prioDec; ecrire({ decennies: l.includes(d) ? l.filter(x => x !== d) : [...l, d] }); });
  $$("[data-prio-retire]", z).forEach(b => b.onclick = () => ecrire({ themes: (P.themes || []).filter(x => x !== b.dataset.prioRetire) }));
  $$("[data-envie-retire]", z).forEach(b => b.onclick = () => enreg({ envies: envies.filter(e => e.cle !== b.dataset.envieRetire) }, "Envie retirée"));
  const fo = $("[data-prio-force]", z);
  fo.oninput = () => { $("[data-prio-force-v]", z).textContent = fo.value; };
  fo.onchange = () => ecrire({ force: +fo.value });
  // suggestions : genres et thèmes, les plus fréquents dans tes films d'abord
  const q = $("[data-prio-q]", z), sg = $("[data-prio-sugg]", z);
  let freq = null;
  const frequences = () => {
    if (freq) return freq;
    freq = {};
    for (const t of Object.values(S.base?.titres || {})) for (const k of t.mc || t.m?.mc || []) freq[k] = (freq[k] || 0) + 1;
    return freq;
  };
  const norm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  q.oninput = () => {
    const v = norm(q.value.trim());
    if (v.length < 2) { sg.innerHTML = ""; return; }
    const deja = new Set(P.themes || []);
    const gs = Object.entries(S.GENRES).filter(([, n]) => norm(n).includes(v)).map(([id, n]) => ["g:" + id, n, 1e9]);
    const f = frequences();
    const ks = Object.entries(S.base?.mc || {}).filter(([, n]) => norm(n).includes(v)).map(([id, n]) => ["k:" + id, n, f[id] || 0]).sort((a, b) => b[2] - a[2]);
    const l = [...gs, ...ks].filter(x => !deja.has(x[0])).slice(0, 10);
    sg.innerHTML = l.map(([id, n]) => `<button class="puce" data-prio-ajoute="${esc(id)}">${esc(n)}</button>`).join("") || `<span class="mini discret">Aucun thème trouvé.</span>`;
    $$("[data-prio-ajoute]", sg).forEach(b => b.onclick = () => ecrire({ themes: [...(P.themes || []), b.dataset.prioAjoute] }, "Thème ajouté : les notes prédites se recalculent"));
  };
}

function rubriqueCompleter(z) {
  const tout = S.aCompleter();
  const f = S.filtresMemo.completer = S.filtresMemo.completer || "";
  const LIB = { lieu: "le lieu", date: "la date précise", note: "ta note", version: "la version", visionnage: "le visionnage (aucune date)" };
  const nb = k => tout.filter(x => x.manque.includes(k)).length;
  const l = f ? tout.filter(x => x.manque.includes(f)) : tout;
  z.innerHTML = tout.length ? `<p class="pf-intro">Ce qu'il manque à tes visionnages, et que toi seul peux dire. Reprends-les un par un ; « Garder tel quel » les retire de la liste.</p>
    <div class="segments" data-cf style="margin:10px 0;flex-wrap:wrap"><button data-v="" class="${!f ? "actif" : ""}">Tout (${tout.length})</button>${Object.keys(LIB).filter(k => nb(k)).map(k => `<button data-v="${k}" class="${f === k ? "actif" : ""}">${{ lieu: "Lieu", date: "Date", note: "Note", version: "Version", visionnage: "Sans date" }[k]} (${nb(k)})</button>`).join("")}</div>
    <div class="toi-actions" style="margin:12px 0 16px"><button class="bouton principal" data-commencer>Compléter ${S.pluriel(l.length, "visionnage")}</button></div>
    <div class="lignes">${l.slice(0, 60).map((x, i) => { const m = S.info(x.cle) || {}; return `<div class="ligne" data-i="${i}">${S.affiche(m, { taille: "w92" })}<div class="corps"><b>${esc(S.nomTitre(m))}</b><span>${x.ex ? (x.ex.date ? S.fmtDate(x.ex.date) : "sans date") : "vu, sans date"} · manque ${x.manque.map(k => LIB[k]).join(", ")}</span></div></div>`; }).join("")}</div>
    ${l.length > 60 ? `<p class="mini discret">Et ${l.length - 60} autres.</p>` : ""}` : `<p class="pf-intro">Rien à compléter : tous tes visionnages ont leurs détails.</p>`;
  $$("[data-cf] button", z).forEach(b => b.onclick = () => { S.filtresMemo.completer = b.dataset.v; rubriqueCompleter(z); });
  const c = $("[data-commencer]", z); if (c) c.onclick = () => S.completer(l, 0);
  $$("[data-i]", z).forEach(x => x.onclick = () => S.completer(l, +x.dataset.i));
}

// ------------------------------------------------------------------ réglages
function rubriqueCompte(z, e) {
  const c = e.compte || {};
  const nom = S.moi.profil.nom;
  if (c.connecte) {
    z.innerHTML = `<div class="aj-lignes">
        <div class="aj-ligne"><span>Identifiant</span><b>${esc(c.id)}</b></div>
        <div class="aj-ligne"><span>Nom affiché</span><b>${esc(nom)}</b></div>
        <div class="aj-ligne"><span>Connecté ici depuis</span><b>${c.depuis ? new Date(c.depuis * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "–"}</b></div></div>
      <p class="pf-intro" style="margin-top:12px">Tes pseudos Letterboxd et IMDb, ta clé Refract et ton jeton GitHub voyagent avec ton compte, chiffrés par ton mot de passe : sur un nouvel appareil, te connecter suffit.</p>
      <form class="compte-mdp" data-mdp><h4>Changer le mot de passe</h4>
        <label class="etiquette">Mot de passe actuel</label><input class="champ" name="ancien" type="password" autocomplete="current-password" required>
        <label class="etiquette">Nouveau mot de passe</label><input class="champ" name="nouveau" type="password" autocomplete="new-password" minlength="10" required>
        <label class="etiquette">Encore une fois</label><input class="champ" name="nouveau2" type="password" autocomplete="new-password" required>
        <p class="compte-erreur" data-erreur role="alert"></p>
        <button class="bouton" type="submit">Changer le mot de passe</button></form>
      <div class="toi-actions" style="margin-top:18px"><button data-secours>Nouveau code de secours</button><button data-deco>Se déconnecter de cet appareil</button></div>`;
    $("[data-secours]", z).onclick = () => S.nouveauCodeSecours();
    const f = $("[data-mdp]", z);
    f.onsubmit = async ev => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(f).entries()), err = $("[data-erreur]", f);
      if (v.nouveau !== v.nouveau2) { err.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
      try { await S.post("/api/compte/mot_de_passe", { ancien: v.ancien, nouveau: v.nouveau }); f.reset(); err.textContent = ""; S.toast("Mot de passe changé. Reconnecte-toi sur tes autres appareils."); }
      catch (er) { err.textContent = er.message; }
    };
    $("[data-deco]", z).onclick = async () => {
      if (!(await S.demander("Se déconnecter ?", "Tes films restent en ligne. Sur cet appareil, il faudra ton identifiant et ton mot de passe pour les retrouver.", "Se déconnecter", "Annuler"))) return;
      await S.post("/api/compte/deconnexion");
      await S.chargerEtat(); location.hash = "#/"; S.pages.choixProfil($("#vue"));
    };
    return;
  }
  z.innerHTML = `<p class="pf-intro">Ce profil (${esc(nom)}) n'a pas encore de compte : n'importe qui avec cet appareil peut l'ouvrir. Protège-le par un mot de passe pour le retrouver sur tes autres appareils en te connectant. L'identifiant reste <b>${esc(e.appareil.profil)}</b>, tes films ne bougent pas.</p>
    <form data-conv><label class="etiquette">Mot de passe</label><input class="champ" name="mot_de_passe" type="password" autocomplete="new-password" minlength="10" required>
      <label class="etiquette">Encore une fois</label><input class="champ" name="mot_de_passe2" type="password" autocomplete="new-password" required>
      <input type="hidden" name="identifiant" value="${esc(e.appareil.profil)}" autocomplete="username">
      <details class="compte-plus"><summary>Comptes reliés</summary>${S.champsRelies({ letterboxd_pseudo: e.plateformes?.lb?.pseudo, imdb_pseudo: e.plateformes?.imdb?.pseudo, imdb_watchlist: e.plateformes?.imdb?.watchlist })}
        <label class="compte-fichier">Remplir depuis un fichier de compte<input type="file" accept=".json,application/json" data-fichier hidden></label></details>
      <p class="compte-erreur" data-erreur role="alert"></p>
      <button class="bouton principal" type="submit">Créer mon compte</button></form>
    <form class="compte-mdp" data-cx><h4>Tu as déjà un compte ?</h4>
      <p class="pf-intro">Connecte-toi : tes films, tes pseudos Letterboxd et IMDb, ta clé Refract et ton jeton GitHub reviennent sur cet appareil.</p>
      <label class="etiquette">Identifiant</label><input class="champ" name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label class="etiquette">Mot de passe</label><input class="champ" name="mot_de_passe" type="password" autocomplete="current-password" required>
      <label class="case"><input type="checkbox" name="garder_local" checked> Ajouter au compte les films de ce profil (${esc(nom)})</label>
      <p class="compte-erreur" data-erreur role="alert"></p>
      <button class="bouton" type="submit">Se connecter</button> <button type="button" class="lien" data-oubli>Mot de passe oublié ?</button></form>`;
  $("[data-oubli]", z).onclick = () => S.motDePasseOublie();
  const fcx = $("[data-cx]", z);
  fcx.onsubmit = async ev => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(fcx).entries()), err = $("[data-erreur]", fcx);
    v.garder_local = !!v.garder_local;
    const b = fcx.querySelector("[type=submit]"); b.disabled = true; b.textContent = "Connexion…";
    try { await S.post("/api/compte/connexion", v); await S.chargerEtat(); S.chargerBase(true); S.toast("Connecté"); location.hash = "#/"; S.rafraichir(true); }
    catch (er) { err.textContent = er.message; b.disabled = false; b.textContent = "Se connecter"; }
  };
  const f = $("[data-conv]", z);
  $("[data-fichier]", f).onchange = ev => S.lireFichierCompte(ev.target, f);
  f.onsubmit = async ev => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(f).entries()), err = $("[data-erreur]", f);
    if (v.mot_de_passe !== v.mot_de_passe2) { err.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
    delete v.mot_de_passe2; delete v.identifiant; delete v.nom;
    try { await S.post("/api/compte/creer", { ...v, convertir: true }); S.toast("Compte créé"); S.rafraichir(true); }
    catch (er) { err.textContent = er.message === "inconnu" ? "Silencio a été mis à jour mais tourne encore avec l'ancienne version : ferme-le complètement et relance-le." : er.message; }
  };
}

// Letterboxd, IMDb (par l'extension Firefox) et Refract (par son API) : Silencio est la référence
function plateformes(z, e) {
  const P = e.plateformes || {};
  const quand = t => t ? new Date(t * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "jamais";
  const bloc = (p, intro, champs) => { const x = P[p] || {}; return `<div class="pf" data-pf="${p}">
      <h4>${x.nom}</h4><p class="pf-intro">${intro}</p>
      <div class="aj-lignes">${champs}
        <div class="aj-ligne"><span>À jour</span><b>${S.fmtNombre(x.envoye || 0)}</b></div>
        <div class="aj-ligne"><span>À envoyer</span><b>${x.depuis || p === "rf" ? S.fmtNombre(x.a_envoyer || 0) : "–"}${x.a_retirer ? `, dont ${x.a_retirer} à retirer` : ""}</b></div>
        <div class="aj-ligne"><span>Dernier passage</span><b>${x.passage ? `${quand(x.passage.quand)}${x.passage.echec ? `, ${x.passage.echec} échec${x.passage.echec > 1 ? "s" : ""}` : ""}` : "jamais"}</b></div>
      </div>
      ${p !== "rf" ? `<p class="pf-intro" style="margin-top:10px">${x.depuis ? `Relié depuis le ${quand(x.depuis)} : ` : "Dès le premier passage de l'extension, "}seuls tes ajouts et tes changements faits dans Silencio partent. Rien n'est jamais retiré de ${x.nom}.</p>` : ""}
      ${(x.a_envoyer || 0) > 0 ? `<details class="pf-echecs" data-attente="${p}"><summary>Voir ce qui attend (${S.fmtNombre(x.a_envoyer)})</summary><div data-attente-l>${S.chargement()}</div>
        <p class="pf-intro">Si ce sont des choses déjà présentes sur ${x.nom}, marque-les comme déjà envoyées : seuls tes ajouts suivants partiront.</p>
        <button class="lien-souligne" data-deja="${p}">Tout considérer comme déjà envoyé</button></details>` : ""}
      ${(x.echecs || []).length ? `<details class="pf-echecs"><summary>${x.echecs.length} opération${x.echecs.length > 1 ? "s" : ""} en échec</summary>${x.echecs.slice(0, 20).map(f => `<div><b>${esc(f.titre || f.cle)}</b><span>${esc(f.erreur || f.etat || "")}</span></div>`).join("")}<button class="lien-souligne" data-reessayer="${p}">Réessayer maintenant</button></details>` : ""}
    </div>`; };
  const rf = P.rf || {}, lb = P.lb || {}, im = P.imdb || {};
  z.innerHTML = `<p class="muet petit" style="margin-top:0">Silencio est la référence : ce que tu ajoutes, notes, retires ou ranges ici est recopié sur tes autres comptes. Les films cachés, les visionnages cachés, les listes privées et les critiques privées ne partent jamais.</p>
    ${bloc("rf", "Par l'API officielle de Refract, avec ta clé, toute seule, toutes les minutes : films vus, épisodes, watchlist et notes (arrondies à l'entier, de 1 à 10).", `
      <div class="aj-ligne"><span>Compte</span><b>${rf.connecte ? esc(rf.nom_compte || "relié") : "pas relié"}</b></div>
      <div class="aj-ligne aj-sous-ligne"><span>Clé personnelle</span><div><input class="aj-champ" data-rf-cle placeholder="${rf.connecte ? "•••• (enregistrée)" : "rfk_…"}" autocomplete="off"><div class="toi-actions" style="margin-top:4px"><button data-rf-ok>${rf.connecte ? "Changer la clé" : "Relier Refract"}</button>${rf.connecte ? `<button data-rf-off>Délier</button>` : ""}</div></div></div>
      ${rf.erreur ? `<p class="pf-alerte">${esc(rf.erreur)}</p>` : ""}
      ${rf.connecte ? `<label class="case" style="margin-top:10px"><input type="checkbox" data-rf-principal ${S.reglage("refract_principal") ? "checked" : ""}> Refract est mon appli principale : mes notes et mes films vus sur Refract arrivent dans Silencio (toutes les 6 heures)</label>
        ${S.reglage("refract_principal") ? `<p class="mini discret">${rf.import_err ? esc(rf.import_err) : rf.import_t ? `Dernier import : ${quand(rf.import_t)}${rf.import_n != null ? `, ${S.fmtNombre(rf.import_n)} titres lus sur Refract` : ""}.` : "Pas encore importé."} <button class="lien-souligne" data-rf-importer>Importer maintenant</button></p>` : ""}` : ""}`)}
    ${bloc("lb", "Par l'extension Silencio Sync dans Firefox, sur ton PC et ton téléphone, avec ta session Letterboxd déjà ouverte, discrètement : quelques actions à la fois, espacées.", `
      <div class="aj-ligne"><span>Ton pseudo Letterboxd</span><input class="aj-valeur" style="width:160px" data-lb-pseudo value="${esc(lb.pseudo || "")}" placeholder="pseudo"></div>
      <div class="aj-ligne"><span>Envoi</span><select class="aj-valeur" data-mode="lb">${[["auto", "automatique et discret"], ["clic", "un clic par action"], ["liens", "à la main, avec les liens"], ["coupe", "coupé"]].map(([k, l]) => `<option value="${k}" ${(P.modes || {}).lb === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="aj-ligne"><span>Extension vue</span><b>${quand(e.plateformes?.extension_vue?.lb)}</b></div>`)}
    ${bloc("imdb", "Par la même extension, avec ta session IMDb. Ta watchlist Silencio va dans ta watchlist IMDb. IMDb n'autorise pas les robots sans accord écrit (et sa réponse n'en est pas un) : par défaut, l'extension prépare tout et c'est toi qui envoies chaque action d'un clic, depuis sa fenêtre.", `
      <div class="aj-ligne"><span>Ton pseudo IMDb</span><input class="aj-valeur" style="width:160px" data-im-pseudo value="${esc(im.pseudo || "")}" placeholder="pseudo"></div>
      <div class="aj-ligne aj-sous-ligne"><span>Ta watchlist IMDb</span><div><input class="aj-champ" data-im-wl value="${esc(im.watchlist || "")}" placeholder="https://www.imdb.com/user/…/watchlist">${im.watchlist ? `<div class="toi-actions" style="margin-top:4px"><a href="${esc(im.watchlist)}" target="_blank" rel="noopener">Ouvrir</a></div>` : ""}</div></div>
      <div class="aj-ligne"><span>Envoi</span><select class="aj-valeur" data-mode="imdb">${[["auto", "automatique et discret"], ["clic", "un clic par action"], ["liens", "à la main, avec les liens"], ["coupe", "coupé"]].map(([k, l]) => `<option value="${k}" ${(P.modes || {}).imdb === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="aj-ligne"><span>Extension vue</span><b>${quand(e.plateformes?.extension_vue?.imdb)}</b></div>`)}
    <div class="pf" data-pf="tmdb">
      <h4>TMDB</h4><p class="pf-intro">Par l'API officielle de TMDB, tout seul : notes, coups de cœur, watchlist et listes, ajouts comme retraits.</p>
      <div class="aj-lignes">
        <div class="aj-ligne"><span>Compte</span><b>${e.appareil.tmdb.connecte ? esc(e.appareil.tmdb.nom || "relié") : "pas relié"}</b></div>
        <div class="aj-ligne"><span>À envoyer</span><b>${S.fmtNombre(e.file_tmdb?.attente || 0)}</b></div>
      </div>
      ${e.file_tmdb?.erreur ? `<p class="pf-alerte">${esc(e.file_tmdb.erreur)}</p>` : ""}
      <div class="toi-actions"><a href="#/reglages/tmdb">${e.appareil.tmdb.connecte ? "Gérer le compte TMDB" : "Relier TMDB"}</a></div>
    </div>
    <div class="pf">
      <h4>Extension Silencio Sync</h4>
      <p class="pf-intro">Colle ce code d'appairage dans l'extension, une seule fois par appareil.</p>
      <div class="aj-lignes"><div class="aj-ligne"><span>Code</span><b class="pf-jeton" data-jeton>${esc(P.jeton || "")}</b></div>
        <div class="aj-ligne"><span>Adresse de Silencio</span><b>${esc(location.origin)}</b></div></div>
      <div class="toi-actions"><a href="#/erreurs">Ce qui coince</a><a href="#/envois">Historique des envois</a><button data-copier>Copier le code</button><button data-nouveau-jeton>Nouveau code</button><a href="extension/LISEZMOI.html" target="_blank">Installer l'extension</a></div>
    </div>`;
  const enreg = async (corps, toast) => { try { await S.post("/api/reglages", corps); S.toast(toast); S.rafraichir(true); } catch (er) { S.toast(er.message); } };
  const rfp = $("[data-rf-principal]", z);
  if (rfp) rfp.onchange = async () => { await S.agir("profil", { champs: { reglages: { refract_principal: rfp.checked } } }, { sansAnnuler: true, sansRendu: true, toast: false }); if (rfp.checked) S.post("/api/refract/importer").catch(() => {}); S.rafraichir(true); };
  const rfi = $("[data-rf-importer]", z);
  if (rfi) rfi.onclick = async () => { rfi.disabled = true; const r = await S.post("/api/refract/importer").catch(e => ({ erreur: e.message })); S.toast(r.erreur || `Refract : ${r.films || 0} film(s), ${r.journal || 0} visionnage(s), ${r.notes || 0} note(s) changée(s)`); S.rafraichir(true); };
  $("[data-rf-ok]", z).onclick = () => { const v = $("[data-rf-cle]", z).value.trim(); if (v) enreg({ refract_cle: v }, "Refract relié"); };
  const off = $("[data-rf-off]", z); if (off) off.onclick = () => { if (confirm("Délier Refract de Silencio ?")) enreg({ refract_cle: "" }, "Refract délié"); };
  $("[data-lb-pseudo]", z).onchange = ev => enreg({ letterboxd_pseudo: ev.target.value }, "Pseudo enregistré");
  $("[data-im-pseudo]", z).onchange = ev => enreg({ imdb_pseudo: ev.target.value }, "Pseudo enregistré");
  $("[data-im-wl]", z).onchange = ev => enreg({ imdb_watchlist: ev.target.value }, "Watchlist enregistrée");
  $$("[data-mode]", z).forEach(x => x.onchange = () => enreg({ modes_ext: { [x.dataset.mode]: x.value } }, "Envoi réglé"));
  $("[data-copier]", z).onclick = () => { navigator.clipboard?.writeText(P.jeton || "").then(() => S.toast("Code copié"), () => S.toast("Sélectionne le code pour le copier")); };
  $("[data-nouveau-jeton]", z).onclick = () => { if (confirm("Créer un nouveau code ? Il faudra le recoller dans l'extension sur chaque appareil.")) enreg({ nouveau_jeton: true }, "Nouveau code créé"); };
  $$("[data-attente]", z).forEach(d => d.addEventListener("toggle", async () => {
    if (!d.open || d.dataset.charge) return; d.dataset.charge = 1;
    try { const r = await S.api("/api/plateformes/attente?p=" + d.dataset.attente); $("[data-attente-l]", d).innerHTML = r.r.map(o => `<div><b>${esc(o.titre)}</b><span>${esc(o.quoi)}</span></div>`).join("") + (r.total > r.r.length ? `<div><span>et ${r.total - r.r.length} autres</span></div>` : ""); }
    catch (er) { $("[data-attente-l]", d).textContent = er.message; }
  }));
  $$("[data-deja]", z).forEach(b => b.onclick = async () => {
    if (!(await S.demander("Tout considérer comme déjà envoyé ?", "Ce qui attend ne partira pas. Seuls tes ajouts et changements faits à partir de maintenant partiront.", "Oui", "Annuler"))) return;
    await S.post("/api/plateformes/depart", { plateforme: b.dataset.deja, vide: false }); S.toast("C'est noté : seuls tes prochains ajouts partiront"); S.rafraichir(true);
  });
  $$("[data-reessayer]", z).forEach(b => b.onclick = async () => { await S.post("/api/plateformes/reessayer", { plateforme: b.dataset.reessayer }); S.toast("Nouvel essai au prochain passage"); S.rafraichir(true); });
}

P.reglages = async (vue, args, params) => {
  const e = await S.chargerEtat();
  const a = e.appareil, g = a.github, s = e.sync || {};
  if (params.tmdb === "ok") setTimeout(() => S.toast("Compte TMDB connecté"), 300);
  const corpsMail = encodeURIComponent(`Bonjour,\n\nJe développe Silencio, une application personnelle (non commerciale) de journal de films pour moi et quelques amis. J'aimerais l'accès à l'API Letterboxd pour synchroniser mon journal, mes notes et ma watchlist avec mon compte Letterboxd.\n\nUsage prévu : lecture et écriture de mon propre journal, de mes notes et de ma watchlist. Volume : quelques dizaines de requêtes par jour.\n\nMerci d'avance,\n${S.moi.profil.nom}`);
  vue.innerHTML = `<div class="entete"><h1>Réglages</h1></div>
  <div class="col" style="gap:14px;max-width:760px">
    <section class="carte" data-rub="compte" data-compte></section>
    <section class="carte" data-rub="affichage"><h3>Affichage</h3>
      <label class="etiquette">Titres affichés</label><div class="segments" data-titres><button data-v="fr">En français</button><button data-v="vo">En version originale</button></div>
      <div class="ligne-champ"><span class="libelle-champ" style="width:auto;flex:1">Sons</span><label class="interrupteur"><input type="checkbox" data-sons ${S.reglage("sons", true) !== false ? "checked" : ""}><span></span></label></div>
      <label class="etiquette">Tes abonnements (filtre « sur mes plateformes »)</label><div class="puces" data-plats>${S.chargement()}</div>
      <label class="etiquette">Mots-clés proposés quand tu ajoutes un film</label><div class="aj-tags reg-puces" data-mots-reg></div>
      <div class="flex" style="margin-top:6px"><input class="champ" data-mot-reg placeholder="Nouveau mot-clé" maxlength="40"><button class="bt-plus" data-mot-reg-ok aria-label="Ajouter">+</button></div>
    </section>
    <section class="carte" data-rub="cinemas" data-cinemas></section>
    <section class="carte" data-rub="coherence" data-coherence></section>
    <section class="carte" data-rub="departage" data-departage></section>
    <section class="carte" data-rub="nettoyage" data-nettoyage></section>
    <section class="carte" data-rub="completer" data-completer></section>
    <section class="carte" data-rub="tmdb"><h3>TMDB</h3><p class="muet petit">Tes notes, ta watchlist, tes coups de cœur et tes listes de films sont recopiés sur ton compte TMDB (dès qu'il y a du réseau).</p>
      ${a.tmdb.connecte ? `<div class="flex"><span class="espace">Connecté : <b>${esc(a.tmdb.nom)}</b>${e.file_tmdb.attente ? `, ${e.file_tmdb.attente} modification(s) en attente` : ""}${e.file_tmdb.erreur ? `, <span style="color:var(--rouge)">${esc(e.file_tmdb.erreur)}</span>` : ""}</span><button class="bouton petit" data-tmdb-off>Déconnecter</button></div>` : `<button class="bouton principal" data-tmdb-on>Connecter mon compte TMDB</button>`}
    </section>
    <section class="carte" data-rub="plateformes" data-plateformes></section>
    <section class="carte" data-rub="test" data-test></section>
    <section class="carte" data-rub="importer"><h3>Importer ton historique</h3>
      <label class="etiquette">Letterboxd</label><div class="mini discret" style="margin-bottom:6px">Réglages Letterboxd → Import &amp; Export → Export your data : glisse le fichier .zip ici (journal, notes, critiques, listes, watchlist, likes).</div><input type="file" accept=".zip" data-imp="letterboxd" class="champ" style="padding-top:8px">
      <label class="etiquette">IMDb</label><div class="mini discret" style="margin-bottom:6px">Tes notes (Your ratings → Export) ou ta watchlist, en .csv.</div><input type="file" accept=".csv" data-imp="imdb" class="champ" style="padding-top:8px">
      <div class="flex" style="margin-top:12px;flex-wrap:wrap"><button class="bouton" data-imp-tmdb ${a.tmdb.connecte ? "" : "disabled"}>Importer depuis TMDB</button><button class="bouton" data-imp-tp>Importer un profil Twin Picks</button></div>
      <label class="case"><input type="checkbox" data-vers-tmdb ${a.tmdb.connecte ? "checked" : "disabled"}> Envoyer aussi les notes importées vers TMDB</label>
      <div data-taches></div>
    </section>
    <section class="carte" data-rub="amis"><h3>Synchronisation GitHub (amis et appareils)</h3>
      <p class="muet petit">Ton profil est enregistré dans un dépôt GitHub partagé avec tes amis : chacun écrit son fichier avec son propre compte, et lit ceux des autres. Hors ligne, tout est gardé et envoyé au retour du réseau.</p>
      <div class="flex" style="margin:6px 0"><span class="espace petit">${!s.active ? "Pas encore réglée" : s.erreur ? esc(s.erreur) : `Synchronisée${s.derniere ? " à " + new Date(s.derniere * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : ""}, ${S.pluriel(s.amis || 0, "ami")}`}</span>${s.active ? `<button class="bouton petit" data-sync>Maintenant</button>` : ""}</div>
      ${s.active ? `<p class="mini discret">Dépôt utilisé : <b>${esc(g.depot)}</b>. ${s.recu ? `Dernier changement reçu d'un autre appareil : ${new Date(s.recu * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : "Rien reçu d'un autre appareil depuis le lancement."} Le téléphone et le PC doivent avoir le même dépôt.</p>` : ""}
      <div class="grille-2"><div><label class="etiquette">Dépôt (compte/nom)</label><input class="champ" data-g="depot" value="${esc(g.depot)}" placeholder="etienne/silencio"></div><div><label class="etiquette">Branche</label><input class="champ" data-g="branche" value="${esc(g.branche || "profils")}"></div></div>
      <label class="etiquette">Ton jeton GitHub (fine-grained, accès « Contents : read and write » à ce dépôt)</label><input class="champ" type="password" data-g="jeton" placeholder="${g.jeton ? "•••• (enregistré)" : "github_pat_…"}">
      ${e.compte?.connecte ? `<p class="mini discret">Tes films cachés et tes critiques privées sont chiffrés par le mot de passe de ton compte.</p><input type="hidden" data-g="phrase" value="">` : `<label class="etiquette">Phrase secrète (chiffre tes films cachés et critiques privées ; la même sur tous tes appareils)</label><input class="champ" type="password" data-g="phrase" placeholder="${g.phrase ? "•••• (enregistrée)" : "facultatif"}">`}
      <div class="flex" style="margin-top:12px"><button class="bouton principal" data-g-ok>Enregistrer</button>${s.active ? `<button class="bouton" data-versions>Historique des versions</button>` : ""}</div>
      <div data-versions-l></div>
    </section>
    <section class="carte" data-rub="historique" data-sauvegardes></section>
    <section class="carte" data-rub="historique"><h3>Historique et annulation</h3>
      ${(e.historique || []).length ? `<div class="lignes">${e.historique.slice(0, 12).map((h, i) => `<div class="ligne" style="padding:7px 2px"><div class="corps"><b style="font-weight:500">${esc(h.libelle)}</b><span>${new Date(h.quand * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div>${i === 0 ? `<button class="bouton petit" data-annuler>Annuler</button>` : ""}</div>`).join("")}</div>` : `<p class="mini discret">Rien à annuler depuis le lancement. (Raccourci : <b>z</b>.)</p>`}
      <p class="mini discret">Chaque modification envoyée sur GitHub est aussi gardée dans l'historique du dépôt (bouton « Historique des versions »).</p>
    </section>
    <section class="carte" data-rub="exporter"><h3>Fichiers</h3><div class="flex" style="flex-wrap:wrap"><a class="bouton" href="/api/export/letterboxd.csv" download target="_blank">Journal au format Letterboxd</a><a class="bouton" href="/api/export/watchlist.csv" download target="_blank">Watchlist au format Letterboxd</a><a class="bouton" href="/api/export/silencio.json" download target="_blank">Sauvegarde Silencio (JSON)</a><a class="bouton principal" href="/api/export/complet.zip" download target="_blank">Export complet (tableaux + sauvegarde)</a></div><p class="mini discret">L'export complet est un fichier ZIP : ton journal, tes notes (avec les notes détaillées), ta watchlist et tes listes en tableaux (Excel, LibreOffice), plus la sauvegarde complète.</p></section>
    <section class="carte" data-rub="avance"><h3>Données</h3>
      <p class="petit muet">Notes IMDb : ${e.imdb.present ? `fichier du ${new Date(e.imdb.date * 1000).toLocaleDateString("fr-FR")}` : e.imdb.en_cours ? "téléchargement en cours…" : "pas encore téléchargé"}${e.imdb.erreur ? `, <span style="color:var(--rouge)">${esc(e.imdb.erreur)}</span>` : ""}</p>
      <button class="bouton petit" data-imdb>Mettre à jour les notes IMDb</button>
      ${/Windows/i.test(navigator.userAgent) ? `<label class="etiquette">Raccourci</label><p class="petit muet" style="margin-top:0">Crée le raccourci « Silencio » sur le bureau et dans le menu Démarrer.</p><button class="bouton petit" data-raccourci>Créer le raccourci</button>` : ""}
      <label class="etiquette">Clé API TMDB personnelle (facultatif)</label><div class="flex"><input class="champ" data-cle placeholder="${a.cle_tmdb ? "•••• (enregistrée)" : "par défaut : la clé de Silencio"}"><button class="bouton" data-cle-ok>OK</button></div>
    </section>
    <section class="carte" data-rub="avance"><h3>Raccourcis clavier</h3><dl class="tableau-infos petit"><dt>n</dt><dd>Ajouter un visionnage</dd><dt>/</dt><dd>Recherche</dd><dt>1 … 0, puis « . »</dt><dd>Note (dans l'ajout) : 8 puis . = 7,5</dd><dt>Entrée</dt><dd>Valider l'ajout</dd><dt>h, j, s</dt><dd>Accueil, Journal, Stats</dd><dt>z</dt><dd>Annuler la dernière action</dd><dt>Échap</dt><dd>Fermer</dd></dl></section>
    <p class="mini discret centre" data-rub="avance">Silencio ${esc(e.app)}, données TMDB (ce produit utilise l'API TMDB sans être approuvé ni certifié par TMDB), notes IMDb : datasets.imdbws.com, prix : Wikidata, plateformes : JustWatch</p>
  </div>`;
  // moins de rubriques : chacune réunit plusieurs blocs (les anciennes adresses restent valables)
  const RUBS = [["compte", e.compte?.connecte ? "Compte et amis" : "Compte : se connecter ou en créer un", ["compte", "amis"]], ["affichage", "Affichage", ["affichage"]],
    ["cinemas", "Cinémas et compagnons", ["cinemas"]], ["plateformes", "Letterboxd, IMDb, Refract, TMDB", ["plateformes", "tmdb", "test"]],
    ["completer", "Infos manquantes", ["completer"]], ["coherence", "Tes notes et la prédiction", ["coherence", "departage"]], ["nettoyage", "Nettoyage", ["nettoyage"]], ["fichiers", "Importer et exporter", ["importer", "exporter"]], ["historique", "Sauvegardes et historique", ["historique"]], ["avance", "Avancé", ["avance"]]];
  const ALIAS = { test: "plateformes", tmdb: "plateformes", amis: "compte", importer: "fichiers", exporter: "fichiers" };
  const demande = args[0], rub = ALIAS[demande] || demande;
  const groupe = (RUBS.find(r => r[0] === rub) || [, , []])[2];
  $$("[data-rub]", vue).forEach(x => x.classList.toggle("cache", !groupe.includes(x.dataset.rub)));
  // v44 : trois parties ; « Avancé » replié
  const PARTIES = [["Essentiel", ["compte", "coherence", "cinemas", "fichiers"]], ["Affichage", ["affichage"]], ["Avancé", ["plateformes", "completer", "nettoyage", "historique", "avance"]]];
  const lien = k => { const r = RUBS.find(x => x[0] === k); return `<a class="ligne" href="#/reglages/${k}"><div class="corps"><b>${r[1]}</b></div></a>`; };
  // v46 : les envois ratés (Letterboxd, IMDb, Refract) ne font plus de notification : ils sont ici
  const nEchecs = Object.values(e.plateformes || {}).reduce((n, x) => n + (x.echecs || []).length, 0);
  const ligneEchecs = `<a class="ligne" href="#/reglages/plateformes"><div class="corps"><b>Échecs de synchro</b></div><span class="droite">${nEchecs ? `<span class="pastille-n">${nEchecs}</span>` : `<span class="mini discret">aucun</span>`}</span></a>`;
  if (!rub) $(".col", vue).insertAdjacentHTML("afterbegin", PARTIES.map(([nom, ks], i) => i < 2
    ? `<h2 class="reg-partie">${nom}</h2><div class="lignes menu-reglages">${ks.map(lien).join("")}${i === 0 ? ligneEchecs : ""}</div>`
    : `<details class="reg-avance"><summary class="reg-partie">${nom}</summary><div class="lignes menu-reglages">${ks.map(lien).join("")}<a class="ligne" href="#/erreurs"><div class="corps"><b>Ce qui coince</b></div></a></div></details>`).join(""));
  else $(".entete h1", vue).insertAdjacentHTML("beforebegin", `<a class="fil" href="#/reglages">Réglages</a>`), $(".entete h1", vue).textContent = RUBS.find(r => r[0] === rub)?.[1] || "Réglages";
  if (groupe.includes("plateformes")) plateformes($("[data-plateformes]", vue), e);
  if (groupe.includes("test")) rubriqueTest($("[data-test]", vue));
  if (groupe.includes("cinemas")) rubriqueCinemas($("[data-cinemas]", vue));
  if (groupe.includes("historique")) rubriqueSauvegardes($("[data-sauvegardes]", vue));
  if (groupe.includes("compte")) rubriqueCompte($("[data-compte]", vue), e);
  if (groupe.includes("completer")) rubriqueCompleter($("[data-completer]", vue));
  if (groupe.includes("coherence")) rubriqueCoherence($("[data-coherence]", vue));
  if (groupe.includes("departage")) rubriqueDepartage($("[data-departage]", vue));
  if (groupe.includes("nettoyage")) S.rubriqueNettoyage($("[data-nettoyage]", vue));
  if (demande !== rub) setTimeout(() => { const c = $(`[data-rub="${demande}"]`, vue); if (c) c.scrollIntoView({ block: "start" }); }, 60);
  const peindreMots = () => {
    const z = $("[data-mots-reg]", vue); if (!z) return;
    const l = S.motsClesAjout();
    z.innerHTML = l.map(k => `<span class="reg-puce">${esc(k)}<button data-mot-suppr="${esc(k)}" aria-label="Retirer ${esc(k)}">×</button></span>`).join("") || `<span class="mini discret">Aucun</span>`;
    $$("[data-mot-suppr]", z).forEach(b => b.onclick = async () => { await S.agir("profil", { champs: { reglages: { mots_cles: l.filter(x => x !== b.dataset.motSuppr) } } }, { toast: false, sansRendu: true, sansAnnuler: true }); peindreMots(); });
  };
  if (rub === "affichage") {
    peindreMots();
    const ajMot = async () => { const c = $("[data-mot-reg]", vue), k = c.value.trim(); if (!k) return; const l = S.motsClesAjout(); if (!l.includes(k)) await S.agir("profil", { champs: { reglages: { mots_cles: [...l, k] } } }, { toast: false, sansRendu: true, sansAnnuler: true }); c.value = ""; peindreMots(); };
    $("[data-mot-reg-ok]", vue).onclick = ajMot;
    $("[data-mot-reg]", vue).onkeydown = ev => { if (ev.key === "Enter") ajMot(); };
  }
  $("[data-sons]", vue).onchange = ev => S.agir("profil", { champs: { reglages: { sons: ev.target.checked } } }, { toast: ev.target.checked ? "Sons activés" : "Sons coupés", sansAnnuler: true });
  if (rub === "affichage") S.api("/api/fournisseurs_liste").then(d => {
    const miennes = new Set(S.reglage("plateformes", []) || []);
    const z = $("[data-plats]", vue);
    z.innerHTML = (d.results || []).sort((a, b) => (a.display_priorities?.FR ?? 99) - (b.display_priorities?.FR ?? 99)).slice(0, 24).map(p => `<button class="puce ${miennes.has(p.provider_id) ? "actif" : ""}" data-plat="${p.provider_id}">${esc(p.provider_name)}</button>`).join("");
    $$("[data-plat]", z).forEach(b => b.onclick = () => { const id = +b.dataset.plat; miennes.has(id) ? miennes.delete(id) : miennes.add(id); b.classList.toggle("actif"); S.memo.dispo = null; S.agir("profil", { champs: { reglages: { plateformes: [...miennes] } } }, { toast: false, sansRendu: true }); });
  }).catch(() => $("[data-plats]", vue).innerHTML = `<span class="mini discret">Hors ligne</span>`);
  $$("[data-titres] button", vue).forEach(b => { b.classList.toggle("actif", S.reglage("titres", "fr") === b.dataset.v); b.onclick = () => S.agir("profil", { champs: { reglages: { titres: b.dataset.v } } }, { toast: b.dataset.v === "vo" ? "Titres en version originale" : "Titres en français" }); });
  const on = $("[data-tmdb-on]", vue); if (on) on.onclick = async () => { try { const r = await S.api("/api/tmdb/connexion"); location.href = r.url; } catch (er) { S.toast(er.horsLigne ? "Hors ligne" : er.message); } };
  const off = $("[data-tmdb-off]", vue); if (off) off.onclick = async () => { await S.post("/api/tmdb/deconnexion"); S.rafraichir(true); };
  $("[data-g-ok]", vue).onclick = async () => { const v = k => $(`[data-g="${k}"]`, vue).value; await S.post("/api/reglages", { github: { depot: v("depot"), branche: v("branche"), jeton: v("jeton") || null, phrase: v("phrase") || null } }); S.toast("Synchro enregistrée"); setTimeout(() => S.rafraichir(true), 2500); };
  const sy = $("[data-sync]", vue); if (sy) sy.onclick = async () => { await S.post("/api/sync"); S.toast("Synchronisation…"); setTimeout(() => S.rafraichir(true), 3000); };
  const ver = $("[data-versions]", vue); if (ver) ver.onclick = async () => {
    const z = $("[data-versions-l]", vue); z.innerHTML = S.chargement();
    try { const r = await S.api("/api/github/versions"); z.innerHTML = `<div class="lignes" style="margin-top:10px">${r.r.map(c => `<div class="ligne" style="padding:6px 2px"><div class="corps"><b style="font-weight:500">${new Date(c.date).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</b><span>${esc(c.message)}</span></div><button class="bouton petit" data-sha="${c.sha}">Revenir ici</button></div>`).join("")}</div>`; $$("[data-sha]", z).forEach(b => b.onclick = async () => { if (!confirm("Revenir à cette version de ton profil ? (tes films cachés ne sont pas touchés)")) return; await S.post("/api/github/restaurer", { sha: b.dataset.sha }); await S.chargerEtat(); S.chargerBase(true); S.toast("Profil restauré"); S.rafraichir(true); }); }
    catch (er) { z.innerHTML = `<p class="mini" style="color:var(--rouge)">${esc(er.message)}</p>`; }
  };
  const an = $("[data-annuler]", vue); if (an) an.onclick = () => S.agir("annuler", {}, { toast: "Annulé" });
  const rac = $("[data-raccourci]", vue); if (rac) rac.onclick = async () => { try { const r = await S.post("/api/raccourci"); S.toast("Raccourci créé sur le bureau et dans le menu Démarrer"); } catch (er) { S.toast(er.message); } };
  $("[data-imdb]", vue).onclick = async () => { await S.post("/api/imdb/maj"); S.toast("Téléchargement des notes IMDb lancé"); };
  $("[data-cle-ok]", vue).onclick = async () => { await S.post("/api/reglages", { cle_tmdb: $("[data-cle]", vue).value }); S.toast("Clé enregistrée"); };
  // imports
  const suivre = async (tid, nom) => {
    const z = $("[data-taches]", vue);
    const ligne = el(`<div class="carte serree" style="margin-top:10px"><b>${esc(nom)}</b><div class="jauge" style="margin:8px 0"><i style="width:2%"></i></div><div class="mini muet" data-t>Démarrage…</div></div>`); z.prepend(ligne);
    while (true) {
      await new Promise(r => setTimeout(r, 900));
      let t; try { t = await S.api("/api/tache/" + tid); } catch { continue; }
      $("i", ligne).style.width = (t.total ? 100 * t.fait / t.total : 5) + "%";
      $("[data-t]", ligne).textContent = t.erreur || (t.fini ? `Terminé : ${t.resultat ? `${t.resultat.films} titres, ${t.resultat.journal} visionnages, ${t.resultat.watchlist} en watchlist, ${t.resultat.listes} listes` : ""}${t.non_trouves.length ? `, ${t.non_trouves.length} non reconnus : ${t.non_trouves.slice(0, 12).join(", ")}${t.non_trouves.length > 12 ? "…" : ""}` : ""}` : `${t.fait}/${t.total} titres reconnus…`);
      if (t.fini) { if (!t.erreur) { await S.chargerEtat(); S.chargerBase(true).catch(() => {}); } break; }
    }
  };
  const versTmdb = () => $("[data-vers-tmdb]", vue).checked ? "?vers_tmdb=1" : "";
  $$("[data-imp]", vue).forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try { const r = await S.post(`/api/import/${inp.dataset.imp}${versTmdb()}`, await f.arrayBuffer(), true); suivre(r.tache, `Import ${inp.dataset.imp === "imdb" ? "IMDb" : "Letterboxd"} (${f.name})`); } catch (er) { S.toast(er.message); }
    inp.value = "";
  });
  $("[data-imp-tmdb]", vue).onclick = async () => { const r = await S.post("/api/import/tmdb", {}); suivre(r.tache, "Import TMDB"); };
  $("[data-imp-tp]", vue).onclick = async () => {
    const d = await S.api("/api/profils");
    const corps = el(`<div>${d.twin_picks.length ? `<p class="muet petit" style="margin-top:0">Profils trouvés dans ${esc(d.chemin_twin_picks)} :</p>${d.twin_picks.map(p => `<button class="choix-profil" data-id="${esc(p.id)}">${S.avatar(p.id, p.nom)}<span class="espace"><b>${esc(p.nom)}</b><br><span class="mini discret">${S.pluriel(p.nb, "film noté", "films notés")}</span></span></button>`).join("")}` : `<p class="muet petit" style="margin-top:0">Fichier profils.json de Twin Picks introuvable à côté de Silencio. Indique son chemin :</p>`}<label class="etiquette">Chemin du fichier profils.json</label><div class="flex"><input class="champ" data-chemin value="${esc(d.chemin_twin_picks || "")}" placeholder="C:\\…\\twin_picks\\profils.json"><button class="bouton" data-ch-ok>OK</button></div></div>`);
    S.ouvrirModale({ titre: "Profils Twin Picks", corps });
    $$("[data-id]", corps).forEach(b => b.onclick = async () => { S.fermerModale(); const r = await S.post("/api/import/twinpicks" + versTmdb(), { id: b.dataset.id, chemin: d.chemin_twin_picks }); suivre(r.tache, "Import Twin Picks"); });
    $("[data-ch-ok]", corps).onclick = async () => { await S.post("/api/reglages", { twin_picks: $("[data-chemin]", corps).value.trim() }); S.fermerModale(); setTimeout(() => $("[data-imp-tp]", vue).click(), 350); };
  };
};
})();

// ------------------------------------------------------------------ historique des envois
(() => {
const S = window.Silencio, P = S.pages;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NOMS = { lb: "Letterboxd", imdb: "IMDb", rf: "Refract", tmdb: "TMDB" };
const QUOI = { vu: "visionnage", note: "note", like: "coup de cœur", wl: "watchlist", fav: "watchlist", marque: "vu", critique: "critique", liste: "liste", item: "liste", ep: "épisode" };
P.envois = async (vue, args, params) => {
  const f = params.p || "";
  vue.innerHTML = `<a class="fil" href="#/reglages/plateformes">Réglages</a><div class="entete"><h1>Historique des envois</h1></div>
    <div class="segments" data-filtre style="margin-bottom:14px">${[["", "Tout"], ["lb", "Letterboxd"], ["imdb", "IMDb"], ["rf", "Refract"], ["tmdb", "TMDB"], ["echec", "Erreurs"]].map(([k, l]) => `<button data-v="${k}" class="${k === f ? "actif" : ""}">${l}</button>`).join("")}</div>
    <div data-l>${S.chargement()}</div>`;
  $("[data-filtre]", vue).onclick = e => { const b = e.target.closest("[data-v]"); if (b) location.hash = "#/envois" + (b.dataset.v ? "?p=" + b.dataset.v : ""); };
  let d; try { d = await S.api("/api/envois"); } catch (er) { $("[data-l]", vue).innerHTML = S.vide("Indisponible", esc(er.message)); return; }
  const l = d.r.filter(e => !f || (f === "echec" ? e.etat === "echec" : e.p === f));
  let jour = "", html = "";
  for (const e of l) {
    const j = new Date(e.t * 1000).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    if (j !== jour) { jour = j; html += `<div class="mois-titre">${esc(j)}</div>`; }
    const etat = e.etat === "ok" || e.etat === "deja" ? "ok" : e.etat === "manuel" ? "clic" : "erreur";
    const m = e.film ? S.info(e.film) || {} : {};
    html += `<${e.film ? `a href="#/titre/${e.film}"` : "div"} class="ligne envoi">${S.iconePlateforme ? S.iconePlateforme(e.p, NOMS[e.p] || e.p, etat, e.erreur) : ""}
      <div class="corps"><b>${esc(e.titre || S.nomTitre(m) || e.cle)}</b><span>${e.action === "retirer" ? "retiré" : "envoyé"} : ${esc(QUOI[e.sorte] || e.sorte)}${e.etat === "deja" ? ", déjà là" : ""}${e.erreur ? `, <em class="envoi-err">${esc(e.erreur)}</em>` : ""}</span></div>
      <time>${new Date(e.t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</time></${e.film ? "a" : "div"}>`;
  }
  $("[data-l]", vue).innerHTML = html ? `<div class="lignes">${html}</div>` : S.vide("Rien pour l'instant", "Chaque envoi vers Letterboxd, IMDb, Refract et TMDB apparaîtra ici.");
};

// ------------------------------------------------------------------ journal des erreurs, en clair
P.erreurs = async (vue) => {
  vue.innerHTML = `<a class="fil" href="#/reglages/plateformes">Réglages</a><div class="entete"><h1>Ce qui coince</h1><span class="espace"></span><nav class="liens-tete"><a href="#/reglages/test">Tester la synchro</a><a href="#/envois">Tous les envois</a></nav></div><div data-l>${S.chargement()}</div>`;
  let d; try { d = await S.api("/api/erreurs"); } catch (er) { $("[data-l]", vue).innerHTML = S.vide("Indisponible", esc(er.message)); return; }
  const quand = t => t ? new Date(t * 1000).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
  const ext = d.extension || {};
  const extVieille = !ext.vue || Date.now() / 1000 - ext.vue > 3 * 86400;
  const html = [];
  if (!d.groupes.length && !d.refract) html.push(`<div class="carte erreur-ok"><b>Tout va bien</b><p class="mini discret">Aucun envoi en échec sur tes plateformes.</p></div>`);
  if (d.refract) html.push(`<div class="carte erreur-groupe"><h3>Refract</h3><p>${esc(d.refract)}</p><p class="que-faire">${esc("Vérifie ta clé Refract dans Réglages → Letterboxd, IMDb, Refract, TMDB.")}</p></div>`);
  if (extVieille) html.push(`<div class="carte erreur-groupe"><h3>Extension Silencio Sync</h3><p>${ext.vue ? `Pas de nouvelles depuis le ${esc(quand(ext.vue))}.` : "Jamais vue sur cet appareil."}</p><p class="que-faire">Ouvre Firefox (sur ce PC ou ton téléphone) avec l'extension installée et appairée : sans elle, rien ne part sur Letterboxd ni IMDb.</p></div>`);
  for (const g of d.groupes) {
    // les erreurs regroupées par cause : une explication et une action par cause
    const causes = {};
    g.r.forEach(e => (causes[e.que_faire] = causes[e.que_faire] || []).push(e));
    html.push(`<div class="carte erreur-groupe"><div class="flex"><h3>${esc(g.nom)}</h3><span class="espace"></span><span class="mini discret">${S.pluriel(g.total, "envoi en échec", "envois en échec")}</span><button class="bouton petit" data-reessayer="${esc(g.p)}">Tout réessayer</button></div>
      ${Object.entries(causes).map(([qf, l]) => `<div class="erreur-cause"><p class="que-faire">${esc(qf)}</p><div class="lignes">${l.slice(0, 12).map(e => `<${e.film ? `a href="#/titre/${e.film}"` : "div"} class="ligne"><div class="corps"><b>${esc(e.titre)}</b><span>${esc(e.erreur)}${e.n > 1 ? `, ${e.n} essais` : ""}${e.t ? `, ${esc(quand(e.t))}` : ""}</span></div></${e.film ? "a" : "div"}>`).join("")}${l.length > 12 ? `<p class="mini discret">et ${l.length - 12} autre(s)</p>` : ""}</div></div>`).join("")}</div>`);
  }
  if (d.tests.length) html.push(`<div class="carte"><h3>Tests automatiques (chaque semaine)</h3><div class="lignes">${d.tests.slice(0, 6).map(t => `<div class="ligne"><div class="corps"><b>${esc(quand(t.t))}</b><span>${t.erreurs ? S.pluriel(t.erreurs, "problème") : "aucun problème"}${t.ext ? "" : ", extension muette"}</span></div></div>`).join("")}</div></div>`);
  if (d.recents.length) html.push(`<div class="carte"><h3>Derniers échecs</h3><div class="lignes">${d.recents.slice(0, 15).map(e => `<${e.film ? `a href="#/titre/${e.film}"` : "div"} class="ligne"><div class="corps"><b>${esc(e.titre || e.cle)}</b><span>${esc((NOMS[e.p] || e.p) + " : " + (e.erreur || "échec"))}</span><span class="que-faire">${esc(e.que_faire)}</span></div><time>${esc(quand(e.t))}</time></${e.film ? "a" : "div"}>`).join("")}</div></div>`);
  $("[data-l]", vue).innerHTML = html.join("");
  S.$$("[data-reessayer]", vue).forEach(b => b.onclick = async () => { await S.post("/api/plateformes/reessayer", { plateforme: b.dataset.reessayer }); S.toast("Nouvel essai lancé"); P.erreurs(vue); });
};
})();

// ------------------------------------------------------------------ tester la synchro
function rubriqueTest(z) {
  const S = window.Silencio;
  const $ = (q, r = document) => r.querySelector(q);
  const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const LIB = { ok: "OK", attention: "À voir", erreur: "Erreur", info: "Info", saute: "Sauté" };
  z.innerHTML = `<p class="petit muet" style="margin-top:0">Vérifie une à une les pièces qui envoient tes films ailleurs : GitHub, TMDB et Refract depuis Silencio, puis Letterboxd et IMDb depuis l'extension dans Firefox. Le rapport se copie en un clic pour être recollé tel quel.</p>
    <p class="petit muet">Chaque appareil a son propre Silencio et sa propre extension : lance le test sur ton PC, puis sur ton téléphone (Firefox ouvert dans les deux cas).</p>
    <div class="flex" style="flex-wrap:wrap;margin-top:10px"><button class="bouton principal" data-lancer="0">Test rapide</button><button class="bouton" data-lancer="1">Test complet</button></div>
    <p class="mini discret" style="margin-top:8px">Rapide : lectures seulement, rien n'est modifié. Complet : sur un film témoin absent de ton profil, chaque envoi (watchlist, note, coup de cœur, journal) est fait puis aussitôt défait, partout.</p>
    <div data-res></div>`;
  let minuteur = null;
  const peindre = r => {
    const res = $("[data-res]", z);
    if (!r) { res.innerHTML = ""; return; }
    const sections = [...r.sections, ...((r.ext && r.ext.sections) || [])];
    const tout = sections.flatMap(s => s.lignes);
    const n = k => tout.filter(l => l.etat === k).length;
    const ext = r.ext ? "" : r.attente_ext === "muette"
      ? `<div class="diag-attente erreur"><b>L'extension n'a pas répondu.</b> Firefox est-il ouvert sur cet appareil, avec Silencio Sync 1.11.0 et le code d'appairage ? Tu peux aussi ouvrir la fenêtre de l'extension : le test démarre à son prochain passage (dans la minute).</div>`
      : `<div class="diag-attente">${r.attente_ext === "recu" ? "L'extension fait sa part du test dans Firefox…" : "En attente de l'extension dans Firefox (elle répond dans la minute)…"}</div>`;
    res.innerHTML = `<div class="diag-tete"><b>${esc(r.appareil.nom)}</b> <span class="muet">${esc(r.appareil.detail)}</span>
        <span class="espace"></span><span class="diag-bilan">${n("ok")} OK, ${n("attention")} à voir, ${n("erreur")} erreur${n("erreur") > 1 ? "s" : ""}</span></div>
      ${r.fini_serveur ? "" : `<div class="diag-attente">Silencio teste ses envois…</div>`}
      ${sections.map(s => `<div class="diag-sec"><h4>${esc(s.nom)}</h4>${s.lignes.map(l => `<div class="diag-l"><span class="diag-e" data-e="${l.etat}">${LIB[l.etat] || l.etat}</span><div><div>${esc(l.texte)}</div>${l.detail ? `<div class="mini discret">${esc(l.detail)}</div>` : ""}</div></div>`).join("")}</div>`).join("")}
      ${ext}
      ${r.fini ? `<label class="etiquette">Rapport à copier</label><textarea class="champ diag-texte" readonly rows="8">${esc(r.texte)}</textarea>
        <div class="flex" style="flex-wrap:wrap;margin-top:8px"><button class="bouton principal" data-copier>Copier le rapport</button>${navigator.share ? `<button class="bouton" data-partager>Partager</button>` : ""}</div>` : ""}`;
    const t = $(".diag-texte", res);
    const copier = $("[data-copier]", res);
    if (copier) copier.onclick = async () => {
      try { await navigator.clipboard.writeText(r.texte); S.toast("Rapport copié"); }
      catch { t.focus(); t.select(); try { document.execCommand("copy"); S.toast("Rapport copié"); } catch { S.toast("Sélectionne le texte et copie-le"); } }
    };
    const part = $("[data-partager]", res);
    if (part) part.onclick = () => navigator.share({ title: "Rapport Silencio", text: r.texte }).catch(() => {});
  };
  const suivre = async () => {
    clearTimeout(minuteur);
    if (!document.body.contains(z)) return;
    let d; try { d = await S.api("/api/diagnostic"); } catch { minuteur = setTimeout(suivre, 4000); return; }
    peindre(d.etat);
    z.querySelectorAll("[data-lancer]").forEach(b => b.disabled = !!(d.etat && !d.etat.fini));
    if (d.etat && !d.etat.fini) minuteur = setTimeout(suivre, 2000);
  };
  z.querySelectorAll("[data-lancer]").forEach(b => b.onclick = async () => {
    const complet = b.dataset.lancer === "1";
    if (complet && !(await S.demander("Lancer le test complet ?", "Pendant une à deux minutes, un film témoin absent de ton profil est ajouté puis retiré de ta watchlist, noté puis dé-noté, et une entrée de journal datée d'aujourd'hui est créée puis supprimée, sur chaque plateforme reliée. Tes amis peuvent l'apercevoir dans ton activité Letterboxd pendant ce court moment.", "Lancer", "Annuler"))) return;
    try { await S.post("/api/diagnostic", { complet }); } catch (x) { S.toast(x.message); return; }
    suivre();
  });
  suivre();
}

// ------------------------------------------------------------------ tes cinémas habituels (prix, séances) et tes compagnons habituels
function rubriqueCinemas(z) {
  const S = window.Silencio, $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const copie = x => JSON.parse(JSON.stringify(x));
  const enregistrer = async (champs, toast) => { await S.agir("profil", { champs: { reglages: champs } }, { toast: toast || false, sansAnnuler: true, sansRendu: true }); peindre(); };
  const euros = v => v == null || v === "" ? "" : String(v).replace(".", ",");
  const lireEuros = v => { const x = parseFloat(String(v).replace(",", ".")); return isNaN(x) ? null : x; };
  let groupeOuvert = null;
  const peindre = () => {
    const pers = S.mesPersonnes(), grp = copie(S.reglage("compagnons", null) || S.COMPAGNONS_DEFAUT).filter(g => (g.personnes || []).length > 1);
    const cines = copie(S.mesCinemas()), proches = copie(S.mesCinemasProches()), nb = S.filmsParCinema();
    z.innerHTML = `<h3>Tes compagnons</h3><p class="petit muet">Une puce chacun quand tu ajoutes un film. Touche × pour en retirer un.</p>
      <div class="aj-tags reg-puces">${pers.map(p => `<span class="reg-puce">${esc(p)}<button data-p-suppr="${esc(p)}" aria-label="Retirer">×</button></span>`).join("")}</div>
      <div class="flex reg-ajout"><input class="champ" data-p-nom placeholder="Un prénom (ex. Lily)"><button class="bouton" data-p-ajout>Ajouter</button></div>
      <h3 style="margin-top:22px">Tes groupes</h3><p class="petit muet">Un bouton à l'ajout d'un film coche tout le groupe. Touche un groupe pour choisir qui en fait partie.</p>
      <div class="reg-groupes">${grp.map((g, i) => `<div class="reg-groupe ${groupeOuvert === i ? "ouvert" : ""}"><button class="reg-g-tete" data-g-ouvrir="${i}"><b>${esc(g.nom)}</b><span>${esc(g.personnes.join(", "))}</span></button>
        ${groupeOuvert === i ? `<div class="aj-tags">${pers.map(p => `<button class="${g.personnes.includes(p) ? "actif" : ""}" data-g-membre="${i}" data-qui="${esc(p)}">${esc(p)}</button>`).join("")}</div><button class="lien" data-g-suppr="${i}">Supprimer le groupe</button>` : ""}</div>`).join("")}</div>
      <div class="flex reg-ajout"><input class="champ" data-g-nom placeholder="Nouveau groupe (ex. Soirée Coco)"><button class="bouton" data-g-ajout>Créer</button></div>
      ${S.etat?.plateformes?.rf?.connecte ? `<h3 style="margin-top:22px">Leurs comptes Refract</h3><p class="petit muet">Relie un compagnon à son compte Refract : ses activités apparaissent dans « Dernières notes de tes amis », et « vu avec » part sur Refract si son API le permet (le test de la synchro te le dit).</p>
      <div class="reg-refract">${pers.map(p => `<label><span>${esc(p)}</span><input class="champ" data-rf="${esc(p)}" value="${esc((S.reglage("comptes_refract", {}) || {})[p] || "")}" placeholder="pseudo Refract" autocapitalize="none" spellcheck="false"></label>`).join("")}</div>` : ""}
      <h3 style="margin-top:22px">Tes cinémas habituels</h3><p class="petit muet">Leur prix est rempli tout seul à l'ajout d'un film. Un bouton n'apparaît qu'à partir de 5 films vus dans ce cinéma.</p>
      <div class="hab-l">${cines.map((c, i) => `<div class="hab"><b>${esc(c.nom)}</b><span class="mini discret">${S.pluriel(nb[c.nom] || 0, "film")}</span>
        <label>Prix <input class="champ" data-prix="${i}" inputmode="decimal" value="${euros(c.prix)}" placeholder="–"> €</label>
        <label>IMAX <input class="champ" data-imax="${i}" inputmode="decimal" value="${euros(c.prix_imax)}" placeholder="–"> €</label>
        <button class="lien" data-c-suppr="${i}">Retirer</button></div>`).join("")}</div>
      <div class="flex reg-ajout"><input class="champ" data-q="cinemas" placeholder="Nom du cinéma ou adresse Allociné"><button class="bouton" data-chercher="cinemas">Ajouter</button></div><div data-res="cinemas"></div>
      <h3 style="margin-top:22px">Ton abonnement cinéma</h3><p class="petit muet">Pour savoir s'il est rentabilisé chaque mois (Stats → Chiffres). Les séances comptées sont celles des cinémas dont le nom contient l'enseigne.</p>
      ${(() => { const a = S.reglage("abonnement_cine", null) || {}; return `<div class="hab-l"><div class="hab"><label>Enseigne <input class="champ" data-abo="enseigne" value="${esc(a.enseigne ?? "Pathé")}" style="width:110px"></label>
        <label>Par mois <input class="champ" data-abo="prix" inputmode="decimal" value="${euros(a.prix)}" placeholder="–"> €</label>
        <label>Place sans abonnement <input class="champ" data-abo="place" inputmode="decimal" value="${euros(a.place)}" placeholder="–"> €</label>
        <label>Depuis <input class="champ" type="month" data-abo="depuis" value="${esc(a.depuis || "")}"></label></div></div>`; })()}
      <h3 style="margin-top:22px">Cinémas proches</h3><p class="petit muet">Leurs séances de la semaine forment le bloc « Au cinéma » de l'accueil.</p>
      <div class="aj-tags reg-puces">${proches.map((c, i) => `<span class="reg-puce">${esc(c.nom)}<button data-pr-suppr="${i}" aria-label="Retirer">×</button></span>`).join("")}</div>
      <div class="flex reg-ajout"><input class="champ" data-q="cinemas_proches" placeholder="Nom du cinéma ou adresse Allociné"><button class="bouton" data-chercher="cinemas_proches">Ajouter</button></div><div data-res="cinemas_proches"></div>`;
    $$("[data-abo]", z).forEach(i => i.onchange = () => { const a = { ...(S.reglage("abonnement_cine", null) || { enseigne: "Pathé" }) }; const k = i.dataset.abo;
      a[k] = k === "prix" || k === "place" ? lireEuros(i.value) : i.value.trim(); enregistrer({ abonnement_cine: a }, "Abonnement enregistré"); });
    // compagnons
    $$("[data-p-suppr]", z).forEach(b => b.onclick = () => enregistrer({ personnes: pers.filter(p => p !== b.dataset.pSuppr) }));
    const ajP = () => { const n = $("[data-p-nom]", z).value.trim(); if (n && !pers.some(p => S.normNom(p) === S.normNom(n))) enregistrer({ personnes: [...pers, n] }, `${n} ajouté`); };
    $("[data-p-ajout]", z).onclick = ajP; $("[data-p-nom]", z).onkeydown = e => { if (e.key === "Enter") ajP(); };
    // comptes Refract des compagnons
    $$("[data-rf]", z).forEach(x => x.onchange = () => { const l = { ...(S.reglage("comptes_refract", {}) || {}) }; const v = x.value.trim().replace(/^@/, ""); if (v) l[x.dataset.rf] = v; else delete l[x.dataset.rf]; enregistrer({ comptes_refract: l }, "Compte Refract enregistré"); });
    // groupes
    $$("[data-g-ouvrir]", z).forEach(b => b.onclick = () => { groupeOuvert = groupeOuvert === +b.dataset.gOuvrir ? null : +b.dataset.gOuvrir; peindre(); });
    $$("[data-g-membre]", z).forEach(b => b.onclick = () => { const g = grp[+b.dataset.gMembre], q = b.dataset.qui; g.personnes = g.personnes.includes(q) ? g.personnes.filter(x => x !== q) : [...g.personnes, q]; enregistrer({ compagnons: grp, personnes: pers }); });
    $$("[data-g-suppr]", z).forEach(b => b.onclick = () => { grp.splice(+b.dataset.gSuppr, 1); groupeOuvert = null; enregistrer({ compagnons: grp }); });
    $("[data-g-ajout]", z).onclick = () => { const n = $("[data-g-nom]", z).value.trim(); if (!n) return; groupeOuvert = grp.length; enregistrer({ compagnons: [...grp, { nom: n, personnes: [] }], personnes: pers }); };
    // cinémas
    $$("[data-prix],[data-imax]", z).forEach(x => x.onchange = () => { const k = x.dataset.prix != null ? "prix" : "prix_imax"; cines[+(x.dataset.prix ?? x.dataset.imax)][k] = lireEuros(x.value); enregistrer({ cinemas: cines }, "Prix enregistré"); });
    $$("[data-c-suppr]", z).forEach(b => b.onclick = () => { cines.splice(+b.dataset.cSuppr, 1); enregistrer({ cinemas: cines }); });
    $$("[data-pr-suppr]", z).forEach(b => b.onclick = () => { proches.splice(+b.dataset.prSuppr, 1); enregistrer({ cinemas_proches: proches }); });
    $$("[data-chercher]", z).forEach(b => b.onclick = async () => {
      const cible = b.dataset.chercher, liste = cible === "cinemas" ? cines : proches;
      const q = $(`[data-q="${cible}"]`, z).value.trim(); if (!q) return;
      const code = (q.match(/(?:csalle=|theater-)([A-Z]\d{4})/) || q.match(/^([A-Z]\d{4})$/) || [])[1];
      if (code) return enregistrer({ [cible]: [...liste, { nom: "Cinéma " + code, code, prix: null }] });
      const res = $(`[data-res="${cible}"]`, z); res.innerHTML = S.chargement();
      let r; try { r = await S.api(`/api/cinemas/chercher?q=${encodeURIComponent(q)}`); } catch { r = { r: [] }; }
      res.innerHTML = `<div class="lignes">${r.r.map((c, i) => `<button class="ligne" data-pris="${i}"><div class="corps"><b>${esc(c.nom)}</b><span>${esc(c.ville || c.code)}</span></div></button>`).join("")}${cible === "cinemas" ? `<button class="ligne" data-sans><div class="corps"><b>${esc(q)}</b><span>sans les séances (nom seulement)</span></div></button>` : ""}</div>`;
      $$("[data-pris]", res).forEach(x => x.onclick = () => { const c = r.r[+x.dataset.pris]; enregistrer({ [cible]: [...liste, { nom: c.nom, code: c.code, prix: null }] }); });
      const sans = $("[data-sans]", res); if (sans) sans.onclick = () => enregistrer({ cinemas: [...liste, { nom: q, code: "", seances: false, prix: null }] });
    });
  };
  peindre();
}

// ------------------------------------------------------------------ sauvegardes automatiques
async function rubriqueSauvegardes(z) {
  const S = window.Silencio, $ = (q, r = document) => r.querySelector(q);
  const peindre = async () => {
    let d; try { d = await S.api("/api/sauvegardes"); } catch { z.innerHTML = ""; return; }
    z.innerHTML = `<h3>Sauvegardes automatiques</h3><p class="petit muet">Chaque semaine, une copie complète de ton profil est gardée sur cet appareil (chiffrée avec ton compte). Les 8 dernières restent disponibles.</p>
      <div class="lignes">${d.r.map(x => `<div class="ligne"><div class="corps"><b>${new Date(x.t * 1000).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</b><span>${Math.round(x.taille / 1024)} Ko</span></div><button class="lien" data-rest="${x.nom}">Restaurer</button></div>`).join("") || `<p class="mini discret">Pas encore de sauvegarde : la première se fait toute seule, ou tout de suite avec le bouton.</p>`}</div>
      <button class="bouton petit" data-faire style="margin-top:10px">Sauvegarder maintenant</button>`;
    $("[data-faire]", z).onclick = async () => { await S.post("/api/sauvegardes/faire", {}); S.toast("Sauvegarde faite"); peindre(); };
    z.querySelectorAll("[data-rest]").forEach(b => b.onclick = async () => {
      if (!(await S.demander("Restaurer cette sauvegarde ?", "Ton profil revient à cet état, ici et sur tes autres appareils. L'état actuel est sauvegardé juste avant, au cas où.", "Restaurer", "Annuler"))) return;
      try { await S.post("/api/sauvegardes/restaurer", { nom: b.dataset.rest }); await S.chargerEtat(true); S.toast("Profil restauré"); S.rafraichir(true); } catch (e) { S.toast(e.message); }
    });
  };
  peindre();
}
