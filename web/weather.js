/* Silencio — Weather Advice : l'avancement de tes amis sur le site, et « Recommander à… » depuis une fiche. */
(function () {
"use strict";
const S = window.Silencio, P = S.pages;
const { $, $$, esc } = S;
const etoiles = n => !n ? "vu" : "★".repeat(Math.floor(n / 2)) + (n % 2 ? "½" : "");
const ilya = t => {
  if (!t) return "jamais";
  const j = Math.floor((Date.now() / 1000 - t) / 86400);
  return j <= 0 ? "aujourd'hui" : j === 1 ? "hier" : `il y a ${j} j`;
};

// ---- la page : une ligne par personne, puis le détail d'une personne
P.weather = async (vue, args) => {
  const slug = decodeURIComponent((args || [])[0] || "");
  vue.innerHTML = `<div class="entete"><h1>Weather Advice</h1></div><div data-wa>${S.vide("Chargement…")}</div>`;
  const z = $("[data-wa]", vue);
  const d = await S.api("/api/weather/suivi").catch(() => null);
  if (!d) { z.innerHTML = S.vide("Impossible de lire le suivi."); return; }
  if (!d.personnes.length) { z.innerHTML = S.vide("Aucune personne : crée-les dans le mode éditeur du site (Personnes)."); return; }
  const p = slug && d.personnes.find(x => x.slug === slug);
  if (!p) {
    z.innerHTML = `${d.canal ? "" : `<p class="mini discret">Publie ta liste une fois (Modifier la liste › Publier) pour recevoir les coches de tes amis.</p>`}
      <div class="lignes">${d.personnes.map(x => `<a class="ligne" href="#/weather/${encodeURIComponent(x.slug)}"><div class="corps"><b>${esc(x.nom)}</b>
        <span>${x.recos.length ? `recos <b>${x.recos_vues}/${x.recos.length}</b> · ` : ""}liste <b>${x.liste_vus}/${x.liste}</b> · ${S.pluriel(x.envies.length, "envie")} · ${ilya(x.vu_le)}</span></div>
        <div class="wa-barre" style="--p:${x.liste ? Math.round(100 * x.liste_vus / x.liste) : 0}%"></div></a>`).join("")}</div>`;
    return;
  }
  const vig = (c, info) => S.vignette(c, { info });
  const vus = Object.entries(p.vus).sort((a, b) => b[1] - a[1]);
  z.innerHTML = `<p class="mini discret"><a href="#/weather">‹ Tout le monde</a> · ${esc(p.nom)} · ${ilya(p.vu_le)}</p>
    ${p.journal.length ? `<h2 class="sous-titre-bloc">Derniers</h2><div class="lignes">${p.journal.slice(0, 12).map(j => `<a class="ligne" href="#/titre/${j.c}"><div class="corps"><b>${esc(S.info(j.c)?.t || j.c)}</b><span>${etoiles(j.n)}${j.a ? ` · « ${esc(j.a)} »` : ""}</span></div></a>`).join("")}</div>` : ""}
    ${p.recos.length ? `<h2 class="sous-titre-bloc">Tes recos · ${p.recos_vues}/${p.recos.length}</h2><div class="grille">${p.recos.map(c => vig(c, (c in p.vus ? etoiles(p.vus[c]) : "pas vu") + (p.spe.includes(c) ? " · ★" : ""))).join("")}</div>` : ""}
    ${p.envies.length ? `<h2 class="sous-titre-bloc">Ses envies</h2><div class="grille">${p.envies.map(c => vig(c, "à voir")).join("")}</div>` : ""}
    <h2 class="sous-titre-bloc">Ce que ${esc(p.nom)} devrait aimer</h2><div data-wa-pred>${S.vide("Calcul…")}</div>
    <h2 class="sous-titre-bloc">Vus · ${vus.length}</h2><div class="grille">${vus.map(([c, n]) => vig(c, etoiles(n) + (p.avis[c] ? " · avis" : ""))).join("") || S.vide("Rien pour l'instant")}</div>`;
  // v46 : ses notes prédites (d'après ce qu'elle a noté sur le site), pour lui conseiller d'autres films en un geste
  const zp = $("[data-wa-pred]", z);
  const pr = await S.api("/api/weather/predictions?slug=" + encodeURIComponent(p.slug)).catch(() => null);
  if (!zp.isConnected) return;
  if (!pr || !pr.r?.length) { zp.innerHTML = S.vide(pr?.erreur || "Pas encore assez de notes", "Dès qu'elle note quelques films sur le site, ses notes prédites apparaissent ici."); return; }
  zp.innerHTML = `<p class="mini discret">D'après ses ${pr.notes} note${pr.notes > 1 ? "s" : ""} sur le site${pr.modele === "simple" ? " (estimation simple, elle a encore peu noté)" : ""}.</p>
    <div class="lignes">${pr.r.slice(0, 25).map(x => S.ligneTitre(x.cle, { glisse: false, sous: [S.info(x.cle)?.a, x.liste ? "dans ta liste" : "hors liste", x.moi != null ? `ta note ${S.fmtNote(x.moi)}` : ""].filter(Boolean).join(", "),
      droite: `<span class="note-txt">${S.fmtNote(x.p)}</span><button class="bouton petit" data-reco="${x.cle}"${x.reco ? " disabled" : ""}>${x.reco ? "Conseillé" : "Lui conseiller"}</button>` })).join("")}</div>`;
  $$("[data-reco]", zp).forEach(b => b.onclick = async ev => {
    ev.preventDefault(); ev.stopPropagation();
    b.disabled = true; b.textContent = "Envoi…";
    const r = await S.post("/api/weather/recommander", { cle: b.dataset.reco, slug: p.slug, oui: true }).catch(() => null);
    b.textContent = r?.ok ? "Conseillé" : "Échec"; if (!r?.ok) { b.disabled = false; S.toast(r?.erreur || "Échec de l'envoi"); }
  });
};

// ---- « Recommander à… » sur une fiche
S.recommanderWA = async cle => {
  const corps = document.createElement("div");
  corps.innerHTML = S.vide("Chargement…");
  const m = S.ouvrirModale({ titre: "Recommander à…", corps });
  const d = await S.api("/api/weather/pour?cle=" + encodeURIComponent(cle)).catch(() => null);
  if (!d || d.erreur || !d.personnes.length) {
    corps.innerHTML = S.vide(d?.erreur || "Aucune personne : crée-les dans le mode éditeur du site (Personnes).");
    return;
  }
  corps.innerHTML = `<div class="wa-pour">${d.personnes.map(p => `<div class="wa-ligne" data-slug="${esc(p.slug)}">
      <label class="case"><input type="checkbox" data-pour${p.pour ? " checked" : ""}> <b>${esc(p.nom)}</b></label>
      <label class="case"><input type="checkbox" data-spe${p.spe ? " checked" : ""}> ★ spécialement</label>
      <input class="champ" data-mot placeholder="Message pour ${esc(p.nom)}" value="${esc(p.mot)}"></div>`).join("")}</div>
    <div class="flex" style="margin-top:12px"><button class="bouton plein" data-ok>Enregistrer</button><span class="mini discret" data-etat></span></div>`;
  $$("[data-spe]", corps).forEach(c => c.onchange = () => { if (c.checked) c.closest(".wa-ligne").querySelector("[data-pour]").checked = true; });
  $("[data-ok]", corps).onclick = async () => {
    const etat = $("[data-etat]", corps); etat.textContent = "Envoi…";
    for (const l of $$(".wa-ligne", corps)) {
      const avant = d.personnes.find(p => p.slug === l.dataset.slug);
      const oui = $("[data-pour]", l).checked, spe = $("[data-spe]", l).checked, mot = $("[data-mot]", l).value.trim();
      if (oui === avant.pour && spe === avant.spe && mot === avant.mot) continue;
      const r = await S.post("/api/weather/recommander", { cle, slug: l.dataset.slug, oui, special: spe, mot }).catch(() => null);
      if (!r?.ok) { etat.textContent = r?.erreur || "Échec de l'envoi"; return; }
    }
    S.fermerModale(); S.toast("Recommandation enregistrée · sur le site d'ici une minute");
  };
  return m;
};
})();
