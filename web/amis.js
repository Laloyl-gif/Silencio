/* Silencio — amis Silencio : inviter (QR code ou lien), scanner, chercher un pseudo, demandes à accepter,
   rejoindre avec une invitation, code de secours, photo de profil, « vus avec toi », note prédite commune. */
(function () {
"use strict";
const S = window.Silencio, P = S.pages, St = S.stats;
const { $, $$, esc } = S;
const el = h => { const d = document.createElement("div"); d.innerHTML = h.trim(); return d.firstElementChild; };
const cercle = () => S.etat?.cercle || [];

// ---------------------------------------------------------------- la page Amis
P.amis = (vue) => {
  const amis = Object.entries(S.amis);
  const recues = cercle().filter(x => x.statut === "recue"), envoyees = cercle().filter(x => x.statut === "envoyee");
  const autres = cercle().filter(x => x.statut === "cercle");
  const act = [];
  for (const [pid, a] of amis) for (const [, e] of Object.entries(S.vivants(a.journal))) if (e.cle && e.date) act.push({ pid, ...e });
  act.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.maj || 0) - (a.maj || 0));
  const ligne = (x, droite) => `<div class="ligne">${S.avatar(x.pid, x.nom, 40)}<div class="corps"><b>${esc(x.nom)}</b><span>${esc(x.pid)}</span></div>${droite}</div>`;
  vue.innerHTML = `<div class="entete"><h1>Amis</h1><nav class="liens-tete"><button data-inviter>Inviter</button><a href="#/scanner">Scanner</a></nav></div>
    <input class="champ" data-chercher placeholder="Chercher un pseudo" autocomplete="off" autocapitalize="none" style="margin-bottom:12px">
    <div data-res-pseudo></div>
    ${recues.length ? `<div class="section-titre"><h2>Demandes</h2></div><div class="lignes">${recues.map(x => ligne(x, `<button class="bouton petit principal" data-accepter="${esc(x.pid)}">Accepter</button>`)).join("")}</div>` : ""}
    ${amis.length ? `<div class="lignes" style="margin-top:6px">${amis.map(([pid, a]) => { const c = St.compat("", pid); const T = St.donnees(pid).T; return `<a class="ligne" href="#/profil/${encodeURIComponent(pid)}">${S.avatar(pid, a.profil?.nom, 44)}<div class="corps"><b>${esc(a.profil?.nom || pid)}</b><span>${T.length} · ${c.n ? `${c.accord} % d'accord` : "pas de film commun"}</span></div></a>`; }).join("")}</div>`
      : `<div class="carte vide"><b>Pas encore d'amis</b>Touche « Inviter » : ton ami scanne le QR code ou ouvre le lien, choisit un pseudo et un mot de passe.</div>`}
    ${envoyees.length ? `<div class="section-titre section"><h2>En attente</h2></div><div class="lignes">${envoyees.map(x => ligne(x, `<button class="bouton petit" data-annuler-dem="${esc(x.pid)}">Annuler</button>`)).join("")}</div>` : ""}
    ${act.length ? `<div class="section"><div class="section-titre"><h2>Activité</h2></div><div class="lignes">${act.slice(0, 60).map(a => S.ligneTitre(a.cle, { glisse: false, avant: S.avatar(a.pid, S.nomDe(a.pid)), sous: `${S.nomDe(a.pid)} · ${S.fmtDate(a.date, true)}`, droite: a.note != null ? `<span class="note-txt">${S.fmtNote(a.note)}</span>` : "" })).join("")}</div></div>` : ""}`;
  const champ = $("[data-chercher]", vue), res = $("[data-res-pseudo]", vue);
  champ.oninput = () => {
    const q = S.normNom ? S.normNom(champ.value) : champ.value.toLowerCase();
    if (!q) { res.innerHTML = ""; return; }
    const l = cercle().filter(x => (S.normNom ? S.normNom(x.nom + " " + x.pid) : (x.nom + " " + x.pid).toLowerCase()).includes(q));
    res.innerHTML = l.length ? `<div class="lignes">${l.map(x => ligne(x, x.statut === "ami" ? `<span class="mini discret">ami</span>` : x.statut === "envoyee" ? `<span class="mini discret">demandé</span>`
      : `<button class="bouton petit" data-demander="${esc(x.pid)}">${x.statut === "recue" ? "Accepter" : "Demander"}</button>`)).join("")}</div>` : S.vide("Personne avec ce pseudo dans ton cercle", "Invite-le : il apparaîtra ici.");
  };
  vue.onclick = async ev => {
    const b = ev.target.closest("[data-accepter], [data-demander], [data-annuler-dem], [data-inviter]"); if (!b) return;
    if (b.dataset.inviter != null) return S.inviter();
    const pid = b.dataset.accepter || b.dataset.demander || b.dataset.annulerDem;
    await S.post(b.dataset.annulerDem ? "/api/amis/retirer" : "/api/amis/demande", { pid });
    S.toast(b.dataset.accepter ? "Vous êtes amis" : b.dataset.annulerDem ? "Demande annulée" : "Demande envoyée");
    await S.chargerEtat(); S.rafraichir(true);
  };
  if (autres.length && !amis.length) res.innerHTML = `<p class="mini discret">${autres.length} personne${autres.length > 1 ? "s" : ""} dans ton cercle : cherche un pseudo.</p>`;
};

// ---------------------------------------------------------------- inviter : QR code + lien
S.inviter = async () => {
  const corps = el(`<div>${S.chargement()}</div>`);
  S.ouvrirModale({ titre: "Inviter", corps });
  const r = await S.api("/api/invitation").catch(e => ({ erreur: e.message }));
  if (r.erreur) { corps.innerHTML = S.vide(esc(r.erreur)); return; }
  corps.innerHTML = `<div class="invitation">
    <div class="qr-boite">${S.qr(r.qr, 260)}</div>
    <p class="mini discret">Ton ami scanne ce code avec l'appareil photo de son téléphone (ou dans Silencio › Amis › Scanner).</p>
    <div class="flex" style="justify-content:center;flex-wrap:wrap"><button class="bouton principal" data-copier>Copier le lien</button>${navigator.share ? `<button class="bouton" data-partager>Partager</button>` : ""}</div>
    <p class="mini discret">Le lien contient la clé d'accès à ton cercle : envoie-le seulement à tes amis.</p></div>`;
  $("[data-copier]", corps).onclick = async () => { try { await navigator.clipboard.writeText(r.lien); S.toast("Lien copié"); } catch { prompt("Lien d'invitation", r.lien); } };
  const pa = $("[data-partager]", corps); if (pa) pa.onclick = () => navigator.share({ title: "Silencio", text: `${r.nom} t'invite sur Silencio`, url: r.lien }).catch(() => {});
};

// ---------------------------------------------------------------- scanner un QR code (si le téléphone sait les lire)
P.scanner = async (vue) => {
  vue.innerHTML = `<a class="fil" href="#/amis">Amis</a><div class="entete"><h1>Scanner</h1></div><div class="scanner"><video playsinline muted></video><div class="scanner-cadre"></div></div><p class="mini discret centre" data-info>Vise le QR code de ton ami.</p>`;
  const info = $("[data-info]", vue), video = $("video", vue);
  if (!("BarcodeDetector" in window)) {
    info.innerHTML = "Ce téléphone ne lit pas les QR codes dans Silencio : ouvre l'appareil photo du téléphone et vise le code, le lien ouvrira Silencio.";
    return;
  }
  let flux;
  try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); }
  catch { info.textContent = "Accès à l'appareil photo refusé. Autorise-le, ou utilise l'appareil photo du téléphone."; return; }
  video.srcObject = flux; await video.play().catch(() => {});
  const lecteur = new window.BarcodeDetector({ formats: ["qr_code"] });
  const stop = () => flux.getTracks().forEach(t => t.stop());
  window.addEventListener("hashchange", stop, { once: true });
  const lire = async () => {
    if (!video.isConnected) return stop();
    try {
      const codes = await lecteur.detect(video);
      const c = codes.find(x => /invitation/.test(x.rawValue || ""));
      if (c) { stop(); location.hash = "#/invitation?d=" + encodeURIComponent(c.rawValue.split(/invitation[?#]|invitation\.html#/).pop()); return; }
    } catch { /* image pas encore prête */ }
    setTimeout(lire, 250);
  };
  lire();
};

// ---------------------------------------------------------------- rejoindre avec une invitation
P.invitation = async (vue, args, params) => {
  const code = params.d || "";
  vue.innerHTML = S.chargement();
  let inv;
  try { inv = await S.post("/api/invitation/lire", { code }); } catch (e) { vue.innerHTML = S.vide("Invitation illisible", esc(e.message)); return; }
  if (inv.erreur) { vue.innerHTML = S.vide("Invitation illisible", esc(inv.erreur)); return; }
  if (inv.connecte) {
    vue.innerHTML = `<div class="entete"><h1>${esc(inv.inviteur)}</h1></div>
      <p>${esc(inv.inviteur)} t'invite à être son ami sur Silencio.</p>
      ${inv.meme_depot ? "" : `<p class="mini discret">Ton compte est dans un autre cercle : rejoindre celui-ci te connectera à son dépôt.</p>`}
      <button class="bouton principal" data-ok>${inv.meme_depot ? "Demander en ami" : "Rejoindre ce cercle"}</button>`;
    $("[data-ok]", vue).onclick = async () => {
      if (inv.meme_depot) { await S.post("/api/amis/demande", { pid: inv.pid }); S.toast("Demande envoyée"); await S.chargerEtat(); location.hash = "#/amis"; return; }
      if (!(await S.demander("Changer de cercle ?", "Ton profil sera enregistré dans le dépôt de ce cercle.", "Rejoindre", "Annuler"))) return;
      await S.post("/api/reglages", { github: { depot: inv.depot, branche: null, jeton: null } });
      await S.post("/api/amis/demande", { pid: inv.pid }); await S.chargerEtat(); location.hash = "#/amis";
    };
    return;
  }
  vue.innerHTML = `<div class="entete"><h1>Bienvenue</h1></div>
    <p>${esc(inv.inviteur)} t'invite sur Silencio. Choisis un pseudo et un mot de passe : c'est tout.</p>
    <div class="segments" data-mode style="margin:10px 0 14px"><button data-v="creer" class="actif">Nouveau compte</button><button data-v="connexion">J'ai déjà un compte</button></div>
    <form data-f class="col" style="gap:4px;max-width:420px">
      <label class="etiquette">Pseudo</label><input class="champ" name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false" required minlength="3">
      <div data-creer-seul><label class="etiquette">Ton prénom (affiché)</label><input class="champ" name="nom" maxlength="60"></div>
      <label class="etiquette">Mot de passe (10 caractères au moins)</label><input class="champ" name="mot_de_passe" type="password" autocomplete="new-password" minlength="10" required>
      <div data-creer-seul><label class="etiquette">Encore une fois</label><input class="champ" name="mot_de_passe2" type="password" autocomplete="new-password"></div>
      <p class="compte-erreur" data-erreur role="alert"></p>
      <button class="bouton principal" type="submit">Créer mon compte</button></form>`;
  let mode = "creer";
  const f = $("[data-f]", vue);
  $$("[data-mode] button", vue).forEach(b => b.onclick = () => {
    mode = b.dataset.v; $$("[data-mode] button", vue).forEach(x => x.classList.toggle("actif", x === b));
    $$("[data-creer-seul]", vue).forEach(x => x.hidden = mode !== "creer");
    $("[type=submit]", f).textContent = mode === "creer" ? "Créer mon compte" : "Me connecter";
  });
  f.onsubmit = async ev => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(f).entries()), err = $("[data-erreur]", f);
    if (mode === "creer" && v.mot_de_passe !== v.mot_de_passe2) { err.textContent = "Les deux mots de passe ne sont pas identiques."; return; }
    const b = $("[type=submit]", f); b.disabled = true;
    try {
      const r = await S.post("/api/invitation/rejoindre", { code, mode, identifiant: v.identifiant, nom: v.nom || v.identifiant, mot_de_passe: v.mot_de_passe });
      if (!r.ok) throw new Error(r.erreur || "Échec");
      await S.chargerEtat(); S.chargerBase(true).catch(() => {});
      if (r.secours) montrerSecours(r.secours, () => { location.hash = "#/"; S.rafraichir(true); });
      else { location.hash = "#/"; S.rafraichir(true); }
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
};

// ---------------------------------------------------------------- code de secours
function montrerSecours(code, apres) {
  const corps = el(`<div><p>Garde ce code en lieu sûr (photo, note). Il remplace ton mot de passe si tu l'oublies.</p>
    <p class="code-secours">${esc(code)}</p><div class="flex" style="justify-content:center"><button class="bouton principal" data-ok>C'est noté</button><button class="bouton" data-copier>Copier</button></div></div>`);
  S.ouvrirModale({ titre: "Ton code de secours", corps, fermer: apres });
  $("[data-copier]", corps).onclick = () => navigator.clipboard?.writeText(code).then(() => S.toast("Code copié")).catch(() => {});
  $("[data-ok]", corps).onclick = () => { S.fermerModale(); apres && apres(); };
}
S.montrerSecours = montrerSecours;
S.nouveauCodeSecours = async () => {
  const mdp = prompt("Ton mot de passe, pour créer un nouveau code de secours"); if (!mdp) return;
  const r = await S.post("/api/compte/code_secours", { mot_de_passe: mdp }).catch(e => ({ erreur: e.message }));
  if (!r.ok) { S.toast(r.erreur || "Échec"); return; }
  montrerSecours(r.secours);
};
S.motDePasseOublie = () => {
  const corps = el(`<form class="col" style="gap:4px"><label class="etiquette">Pseudo</label><input class="champ" name="identifiant" autocapitalize="none" required>
    <label class="etiquette">Code de secours</label><input class="champ" name="code" placeholder="XXXX-XXXX-XXXX-XXXX" autocapitalize="characters" required>
    <label class="etiquette">Nouveau mot de passe</label><input class="champ" name="nouveau" type="password" minlength="10" required>
    <p class="compte-erreur" data-erreur></p><button class="bouton principal" type="submit">Changer le mot de passe</button></form>`);
  S.ouvrirModale({ titre: "Mot de passe oublié", corps });
  corps.onsubmit = async ev => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(corps).entries());
    const r = await S.post("/api/compte/secours", v).catch(e => ({ erreur: e.message }));
    if (!r.ok) { $("[data-erreur]", corps).textContent = r.erreur || "Échec"; return; }
    S.fermerModale(); await S.chargerEtat(); S.chargerBase(true).catch(() => {});
    montrerSecours(r.secours, () => { location.hash = "#/"; S.rafraichir(true); });
  };
};

// ---------------------------------------------------------------- photo de profil (recadrée en carré, 256 px)
S.choisirPhoto = () => new Promise(ok => {
  const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
  i.onchange = () => {
    const f = i.files[0]; if (!f) return ok(null);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const cote = Math.min(img.width, img.height);
      c.getContext("2d").drawImage(img, (img.width - cote) / 2, (img.height - cote) / 2, cote, cote, 0, 0, 256, 256);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => ok(null);
    img.src = URL.createObjectURL(f);
  };
  i.click();
});

// ---------------------------------------------------------------- vus avec toi (sur l'accueil)
S.vusAvecToi = z => {
  const l = S.etat?.avec_toi || [];
  if (!z || !l.length) return;
  z.hidden = false;
  z.innerHTML = `<div class="section-titre"><h2>Vus avec toi</h2></div><div class="lignes">${l.map(a => S.ligneTitre(a.cle, { glisse: false, avant: S.avatar(a.pid, a.nom),
    sous: `${esc(a.nom)} · ${S.fmtDate(a.date, true)}`, droite: `<button class="bouton petit principal" data-avec-ok="${esc(a.id)}">Ajouter</button><button class="bouton petit" data-avec-non="${esc(a.id)}" aria-label="Ignorer">×</button>` })).join("")}</div>`;
  z.onclick = async ev => {
    const b = ev.target.closest("[data-avec-ok], [data-avec-non]"); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const a = l.find(x => x.id === (b.dataset.avecOk || b.dataset.avecNon));
    if (b.dataset.avecOk) S.ouvrirAjout(a.cle, { date: a.date, avec: [a.pid], ou: a.ou, version: a.version, revision: !!S.monTitre(a.cle).vu });
    else { await S.post("/api/avec/ignorer", { id: a.id }); await S.chargerEtat(); b.closest(".ligne").remove(); }
  };
};

// ---------------------------------------------------------------- note prédite commune (fiche)
S.predCommune = async (z, cle) => {
  const amis = Object.entries(S.amis);
  if (!z || !amis.length) return;
  const choisis = new Set(S.filtresMemo.predCommune || []);
  const peindre = async () => {
    S.filtresMemo.predCommune = [...choisis];
    z.hidden = false;
    z.innerHTML = `<div class="section-titre"><h2>Avec qui ?</h2></div><div class="puces">${amis.map(([pid, a]) => `<button class="puce ${choisis.has(pid) ? "actif" : ""}" data-qui="${esc(pid)}">${S.avatar(pid, a.profil?.nom || pid, 20)}${esc((a.profil?.nom || pid).split(" ")[0])}</button>`).join("")}</div><div data-pc></div>`;
    $$("[data-qui]", z).forEach(b => b.onclick = () => { choisis.has(b.dataset.qui) ? choisis.delete(b.dataset.qui) : choisis.add(b.dataset.qui); peindre(); });
    if (!choisis.size) return;
    const qui = ["moi", ...choisis];
    const r = await S.api(`/api/pred-commune?cles=${cle}&qui=${qui.join(",")}`).catch(() => null);
    const x = r?.r?.[cle]; if (!x || !z.isConnected) return;
    $("[data-pc]", z).innerHTML = `<div class="pc-notes">${qui.map(p => { const n = x.notes[p]; return n ? `<div>${S.avatar(p === "moi" ? S.etat.appareil.profil : p, p === "moi" ? S.moi.profil.nom : S.nomDe(p), 34)}<b>${S.fmtNote(n.note)}</b><small>${n.vue ? "sa note" : "prédit"}</small></div>` : ""; }).join("")}
      ${x.commune != null ? `<div class="pc-commune"><b>${S.fmtNote(x.commune)}</b><small>ensemble</small></div>` : ""}</div>`;
  };
  peindre();
};
})();
