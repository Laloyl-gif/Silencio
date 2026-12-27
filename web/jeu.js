/* Silencio — la rubrique Jeux : un film tiré au hasard parmi tes films vus, ceux de tes amis et les 300 films les plus votés. */
(function () {
"use strict";
const S = window.Silencio;
const { $, $$, esc } = S;

const vusDe = doc => Object.entries(S.vivants(doc?.titres)).filter(([c, t]) => c.startsWith("m:") && (t.vu || t.note != null)).map(([c]) => c);

S.pages.jeu = async vue => {
  const f = S.filtresMemo.jeu = S.filtresMemo.jeu || { sources: null, recents: [] };
  const amis = Object.entries(S.amis || {}).map(([pid, d]) => ({ pid, nom: d?.profil?.nom || pid, vus: vusDe(d) })).filter(a => a.vus.length);
  // par défaut : toi, Lilybellule (ou l'amie dont le nom contient « lily ») et les plus votés
  if (!f.sources) f.sources = ["moi", ...amis.filter(a => /lily/i.test(a.nom + a.pid)).map(a => "ami:" + a.pid), "top"];
  const mesVus = vusDe(S.moi);
  vue.innerHTML = `<div class="entete"><h1>Jeux</h1></div>
    <section class="jeu-bloc"><h2>Film au hasard</h2><p class="petit muet">Coche d'où peut venir le film, puis tire.</p>
      <div class="jeu-sources" data-sources>
        <button data-s="moi">Mes films vus <small>${S.fmtNombre ? S.fmtNombre(mesVus.length) : mesVus.length}</small></button>
        ${amis.map(a => `<button data-s="ami:${esc(a.pid)}">Vus par ${esc(a.nom)} <small>${a.vus.length}</small></button>`).join("")}
        <button data-s="top">Les 300 films les plus votés <small data-top-n></small></button>
      </div>
      <p class="mini discret" data-total></p>
      <button class="bouton principal jeu-tirer" data-tirer>Tirer un film</button>
      <div data-resultat class="jeu-resultat"></div>
    </section>
    <section class="jeu-bloc"><h2>Quiz cinéma</h2><p class="petit muet">Des questions à l'infini sur les films cochés plus haut : années, réalisateurs, acteurs, musique, box-office, notes IMDb, tes notes et tes notes détaillées. Chaque réponse s'explique.</p>
      <div class="jeu-modes">
        <button data-quiz="millionnaire"><b>Qui veut gagner des millions</b><span>15 questions de plus en plus dures, paliers et 3 jokers</span></button>
        <button data-quiz="selection"><b>Sélectionne les bons</b><span>Une grille d'affiches : coche tous ceux qui correspondent</span></button>
        <button data-quiz="duel"><b>Le duel</b><span>Le plus ancien, le mieux noté, le plus long… de plus en plus serré</span></button>
      </div>
      <div data-quiz-zone class="qz"></div>
    </section>`;
  let top = S.memo.jeuTop || null;
  const majBoutons = () => $$("[data-s]", vue).forEach(b => { const on = f.sources.includes(b.dataset.s); b.classList.toggle("actif", on); b.setAttribute("aria-pressed", on); });
  const pool = () => {
    const origine = new Map();
    const mettre = (cles, lib) => cles.forEach(c => { const o = origine.get(c) || []; o.push(lib); origine.set(c, o); });
    if (f.sources.includes("moi")) mettre(mesVus, "vu par toi");
    for (const a of amis) if (f.sources.includes("ami:" + a.pid)) mettre(a.vus, `vu par ${a.nom}`);
    if (f.sources.includes("top") && top) mettre(top.map(x => x.cle), "dans les 300 plus votés");
    return origine;
  };
  const majTotal = () => {
    const n = pool().size;
    $("[data-total]", vue).textContent = f.sources.includes("top") && !top ? "Chargement des films les plus votés…" : `${n} film${n > 1 ? "s" : ""} possible${n > 1 ? "s" : ""}`;
    $("[data-tirer]", vue).disabled = !n;
  };
  $$("[data-s]", vue).forEach(b => b.onclick = () => {
    const s = b.dataset.s;
    f.sources = f.sources.includes(s) ? f.sources.filter(x => x !== s) : [...f.sources, s];
    majBoutons(); majTotal();
  });
  majBoutons(); majTotal();
  if (!top) {
    S.api("/api/jeu/plus_votes").then(r => {
      top = S.memo.jeuTop = (r.r || []).map(x => { S.retenir({ id: +x.cle.slice(2), title: x.t, original_title: x.o, release_date: x.ds, poster_path: x.af, backdrop_path: x.fd, vote_average: x.vt, genre_ids: x.g }, "movie"); return x; });
      if (!vue.isConnected) return;
      $("[data-top-n]", vue).textContent = top.length; majTotal();
    }).catch(() => { if (vue.isConnected) $("[data-total]", vue).textContent = "Les films les plus votés ne se chargent pas (hors ligne ?) : le tirage se fait sans eux."; top = []; });
  } else $("[data-top-n]", vue).textContent = top.length;

  const tirer = () => {
    const p = pool(); if (!p.size) return;
    let cles = [...p.keys()].filter(c => !f.recents.includes(c));
    if (!cles.length) { f.recents = []; cles = [...p.keys()]; }
    const c = cles[Math.floor(Math.random() * cles.length)];
    f.recents.push(c); if (f.recents.length > Math.min(60, Math.floor(p.size / 2))) f.recents.shift();
    const m = S.info(c) || { k: c };
    const t = S.monTitre ? S.monTitre(c) : {};
    const z = $("[data-resultat]", vue);
    z.innerHTML = `<a class="jeu-film" href="#/titre/${c}">${m.fd ? `<img class="fond" src="${S.img(m.fd, "w780")}" alt="">` : ""}
        ${S.affiche(m, { taille: "w342" })}
        <div class="jeu-infos"><h3>${esc(S.nomTitre(m))}</h3><p class="petit">${[m.a, m.r ? S.duree(m.r) : ""].filter(Boolean).join(" · ")}</p>
          <p class="mini discret">${esc(p.get(c).join(", "))}${t?.note != null ? ` · ta note : ${S.fmtNote(t.note)}` : ""}</p></div></a>
      <div class="flex jeu-actions"><button class="bouton principal" data-encore>Un autre</button><a class="bouton" href="#/titre/${c}">Voir la fiche</a>
        ${t?.vu || t?.note != null ? "" : `<button class="bouton" data-wl>${S.dansWatchlist(c) ? "Dans ta watchlist" : "Ajouter à la watchlist"}</button>`}</div>`;
    $("[data-encore]", z).onclick = tirer;
    const wl = $("[data-wl]", z);
    if (wl) wl.onclick = async () => { const v = !S.dansWatchlist(c); await S.agir("watchlist", { cle: c, val: v }, { toast: v ? "Ajouté à la watchlist" : "Retiré de la watchlist", sansRendu: true }); wl.textContent = v ? "Dans ta watchlist" : "Ajouter à la watchlist"; };
  };
  $("[data-tirer]", vue).onclick = tirer;
  $$("[data-quiz]", vue).forEach(b => b.onclick = () => S.quiz.lancer(b.dataset.quiz, [...pool().keys()], $("[data-quiz-zone]", vue)));
};
})();
