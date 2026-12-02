/* Silencio : outils des listes. Filtres par visionnage (avec qui, au cinéma, IMAX, VO/VF…) avec le nombre de titres
   et ta moyenne, et la mosaïque d'une liste en image. */
(() => {
const S = window.Silencio;
const { $, $$, esc } = S;

// les visionnages de ton journal, regroupés par titre
const visionnages = () => {
  const par = {};
  for (const e of Object.values(S.vivants(S.moi.journal))) if (e.cle) (par[e.cle] = par[e.cle] || []).push(e);
  return par;
};
const FILTRES_VIDES = { avec: "", lieu: "", imax: false, version: "", coeur: false, note: 0 };

// Barre de filtres au-dessus d'une liste ; rendre(clesFiltrees) est appelé à chaque changement.
// o.journal = fonction (entrée du journal → vrai) : la liste vient de ces visionnages (listes automatiques)
S.filtresListe = (zone, cles, memoCle, rendre, o = {}) => {
  const f = S.filtresMemo[memoCle] = { ...FILTRES_VIDES, ...(S.filtresMemo[memoCle] || {}) };
  const par = visionnages();
  const compagnons = [...new Set(cles.flatMap(c => (par[c] || []).flatMap(e => e.avec || [])))].sort((a, b) => (S.amis[a]?.profil?.nom || a).localeCompare(S.amis[b]?.profil?.nom || b));
  const aCine = cles.some(c => (par[c] || []).some(e => e.ou?.type === "cinema"));
  const aImax = cles.some(c => (par[c] || []).some(e => e.imax));
  const dessiner = () => {
    zone.innerHTML = `<div class="filtres filtres-liste">
      ${compagnons.length ? `<select class="champ" data-fl="avec"><option value="">Avec tout le monde</option><option value="-">Seul</option>${compagnons.map(a => `<option value="${esc(a)}" ${f.avec === a ? "selected" : ""}>Avec ${esc(S.amis[a]?.profil?.nom || a)}</option>`).join("")}</select>` : ""}
      ${aCine ? `<button class="puce ${f.lieu === "cinema" ? "actif" : ""}" data-fb="lieu" data-v="cinema">Au cinéma</button>` : ""}
      ${aImax ? `<button class="puce ${f.imax ? "actif" : ""}" data-fb="imax">IMAX</button>` : ""}
      <button class="puce ${f.version === "VO" ? "actif" : ""}" data-fb="version" data-v="VO">VO</button><button class="puce ${f.version === "VF" ? "actif" : ""}" data-fb="version" data-v="VF">VF</button>
      <button class="puce ${f.coeur ? "actif" : ""}" data-fb="coeur">Coups de cœur</button>
      <select class="champ" data-fl="note"><option value="0">Toutes les notes</option>${[9, 8, 7, 6, 5].map(n => `<option value="${n}" ${+f.note === n ? "selected" : ""}>Notés ${n} et plus</option>`).join("")}</select>
    </div><p class="resume-liste" data-resume></p>`;
    if (f.avec) { const s = $("[data-fl=avec]", zone); if (s) s.value = f.avec; }
    $$("[data-fl]", zone).forEach(s => s.onchange = () => { f[s.dataset.fl] = s.dataset.fl === "note" ? +s.value : s.value; appliquer(); });
    $$("[data-fb]", zone).forEach(b => b.onclick = () => { const k = b.dataset.fb; f[k] = b.dataset.v ? (f[k] === b.dataset.v ? "" : b.dataset.v) : !f[k]; dessiner(); appliquer(); });
  };
  const appliquer = () => {
    const filtreVis = !!(f.avec || f.lieu || f.imax || f.version);
    const ok = e => (!o.journal || o.journal(e)) && (!f.avec || (f.avec === "-" ? !(e.avec || []).length : (e.avec || []).includes(f.avec))) && (!f.lieu || e.ou?.type === f.lieu) && (!f.imax || e.imax) && (!f.version || e.version === f.version);
    const l = cles.filter(c => { const t = S.monTitre(c);
      if (f.coeur && !t.coeur) return false;
      if (f.note && !((t.note ?? -1) >= f.note)) return false;
      return !filtreVis || (par[c] || []).some(ok); });
    const notes = l.map(c => S.monTitre(c).note).filter(n => n != null);
    const moy = notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : null;
    const nbVis = l.reduce((s, c) => s + (par[c] || []).filter(ok).length, 0);
    const minutes = l.reduce((s, c) => s + ((S.info(c) || {}).r || 0), 0);
    $("[data-resume]", zone).innerHTML = `<b>${S.pluriel(l.length, "titre")}</b>${moy != null ? ` · moyenne <b>${S.fmtNote(Math.round(moy * 100) / 100)}</b>` : ""}${nbVis > l.length ? ` · ${S.pluriel(nbVis, "visionnage")}` : ""}${minutes > 60 ? ` · ${S.fmtNombre(Math.round(minutes / 60))} h` : ""}${l.length !== cles.length ? ` <button class="lien" data-raz>Tout afficher</button>` : ""}`;
    const raz = $("[data-raz]", zone); if (raz) raz.onclick = () => { Object.assign(f, FILTRES_VIDES); dessiner(); appliquer(); };
    rendre(l);
  };
  dessiner(); appliquer();
};

// ---- mosaïque : les affiches d'une liste en une image (à partager ou garder)
S.mosaique = async (cles, titre) => {
  const l = cles.filter(c => S.info(c)?.af || S.monTitre(c).affiche).slice(0, 100);
  if (!l.length) { S.toast("Aucune affiche dans cette liste"); return; }
  const col = l.length <= 4 ? l.length : l.length <= 9 ? 3 : l.length <= 16 ? 4 : l.length <= 30 ? 5 : l.length <= 48 ? 6 : l.length <= 70 ? 7 : 10;
  const rangs = Math.ceil(l.length / col), W = 1080, marge = 36, ecart = 8, haut = 120;
  const cw = (W - 2 * marge - (col - 1) * ecart) / col, ch = cw * 1.5;
  const H = Math.round(haut + rangs * ch + (rangs - 1) * ecart + marge + 40);
  const modale = S.ouvrirModale({ titre: "Mosaïque", corps: `<div class="partage-apercu"><canvas data-canvas width="${W}" height="${H}"></canvas></div>
    <div class="flex" style="margin-top:12px;flex-wrap:wrap"><button class="bouton principal" data-envoyer>Partager</button><button class="bouton" data-enregistrer>Enregistrer l'image</button></div>` });
  const cv = $("[data-canvas]", modale), ctx = cv.getContext("2d");
  ctx.fillStyle = "#121212"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff"; ctx.font = "600 44px system-ui, sans-serif"; ctx.fillText(String(titre || "Ma liste").slice(0, 40), marge, 72);
  ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.font = "26px system-ui, sans-serif"; ctx.fillText(`${S.pluriel(cles.length, "titre")}${cles.length > l.length ? `, ${l.length} affiches` : ""}`, marge, 106);
  ctx.textAlign = "right"; ctx.fillText("Silencio", W - marge, H - 22); ctx.textAlign = "left";
  const imgs = await Promise.all(l.map(c => S.chargerImage(S.img(S.monTitre(c).affiche || S.info(c).af, cw > 160 ? "w342" : "w185"))));
  imgs.forEach((im, i) => {
    const x = marge + (i % col) * (cw + ecart), y = haut + Math.floor(i / col) * (ch + ecart);
    if (im) ctx.drawImage(im, x, y, cw, ch); else { ctx.fillStyle = "#2a2a2a"; ctx.fillRect(x, y, cw, ch); }
    // sur chaque affiche : ta note, la moyenne de tes notes détaillées, IMDb et Letterboxd
    const c = l[i], t = S.monTitre(c), m = S.info(c) || {}, md = S.moyenneDetail(t.detail);
    const morceaux = [t.note != null ? S.fmtNote(t.note) : "", md != null ? `dét. ${S.fmtNote(Math.round(md * 10) / 10)}` : "",
      m.ir ? `IMDb ${S.fmtNote(m.ir)}` : "", m.lb ? `LB ${String(Math.round(m.lb * 10) / 10).replace(".", ",")}` : ""].filter(Boolean);
    if (morceaux.length) {
      const taille = Math.max(13, Math.min(22, cw / 9));
      ctx.font = `600 ${taille}px system-ui, sans-serif`;
      let lignes = [morceaux.join(" · ")];
      if (ctx.measureText(lignes[0]).width > cw - 10) lignes = [morceaux.slice(0, 2).join(" · "), morceaux.slice(2).join(" · ")].filter(Boolean);
      const hb = lignes.length * (taille + 4) + 8;
      ctx.fillStyle = "rgba(0,0,0,.72)"; ctx.fillRect(x, y + ch - hb, cw, hb);
      ctx.fillStyle = "#fff";
      lignes.forEach((txt, k) => ctx.fillText(txt, x + 6, y + ch - hb + 4 + (k + 1) * (taille + 4) - 4));
    }
  });
  const nom = `silencio-${String(titre || "liste").replace(/[^\w]+/g, "-").toLowerCase()}.png`;
  const fichier = () => new Promise(ok => cv.toBlob(b => ok(new File([b], nom, { type: "image/png" })), "image/png"));
  $("[data-envoyer]", modale).onclick = async () => { const f = await fichier(); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: titre }); } catch { /* annulé */ } } else S.enregistrerFichier(f); };
  $("[data-enregistrer]", modale).onclick = async () => S.enregistrerFichier(await fichier());
};
})();
