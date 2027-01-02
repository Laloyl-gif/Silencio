"""Le serveur de Silencio : l'interface web (web/), l'API JSON, et l'entretien en arrière-plan
(file TMDB, fiches des films, affiches hors ligne, notes IMDb, notifications, synchro GitHub)."""
import base64
import datetime
import hashlib
import json
import mimetypes
import os
import re
import sys
import threading
import time
import traceback
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler

import config
import decouverte
import imdb
import imports
import wiki
from reseau import ErreurHTTP, HorsLigne, requete
from stockage import SECTIONS, Stock, ecrire_json, lire_json, slug
import compte
import cercle
import diagnostic
import miroir
import corrections
import sauvegarde
import traduction
import amis_lb
import weather
import justwatch
import imdbplus
import prediction
import geo
import seances
from refract import Refract
from synchro import Synchro
from tmdb import TMDB, cle_titre, decouper
from seances import normal as normal_titre

TAILLES = {"w92", "w154", "w185", "w300", "w342", "w500", "w780", "w1280", "h632", "original"}
URL_MONDE = os.environ.get("SILENCIO_MONDE") or "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json"
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def _vivants(section):
    return {k: v for k, v in (section or {}).items() if not v.get("x")}


class _ModeleSimple:
    """Prédiction de secours pour un ami qui a peu de notes : la note du public plus son écart moyen."""
    def __init__(self, ecart):
        self.ecart, self.version = ecart, "simple"

    def predire(self, m, cle=None):
        b = prediction.base_publique(m)
        return None if b is None else round(max(1.0, min(10.0, b + self.ecart)), 1)


class App:
    def __init__(self):
        os.makedirs(config.DONNEES, exist_ok=True)
        self.stock = Stock()
        self.tmdb = TMDB(self.stock)
        self.synchro = Synchro(self.stock)
        self.synchro.recevoir_bundle = lambda d: self.recevoir_bundle(d)
        self.synchro.envoie_amislb = not self.est_android()
        self.synchro.export_amislb = lambda: self.amis.export_telephone()
        self.synchro.recevoir_amislb = lambda: self.amis.recharger()
        self.notifs = decouverte.Notifications(self.stock, self.tmdb)
        self.port = config.PORT
        self.memo_meta = {}                      # clé -> (date du fichier, fiche)
        self._verrou_modele = threading.Lock()
        self.pers, self.mc, self.so = {}, {}, {}
        self.img_pool = ThreadPoolExecutor(max_workers=4)
        self.precharge = {"fait": 0, "total": 0}
        self._ancien_profil = self.stock.pid
        self._verrou_osm = threading.Lock()
        self._osm_dernier = 0
        self.refract = Refract(self.stock, self._meta)
        self.reveil_rf = threading.Event()             # réveille la boucle Refract juste après un ajout
        self.diag = diagnostic.Diagnostic(self)
        self.demarrage = time.time()
        self.seances = seances.Seances(self.stock, self.tmdb)
        self._verif_cine = 0
        self.weather = weather.Weather(self)

    # ---- arrière-plan
    def demarrer(self):
        self.synchro.demarrer()
        threading.Thread(target=self._entretien, daemon=True).start()

    # ---- v21 : tes plateformes, les séances de tes cinémas, les sorties de la semaine
    PLATEFORMES_V21 = [8, 11, 119, 381, 337, 234]   # Netflix, MUBI, Prime Video, Canal+, Disney+, Arte (ids TMDB/JustWatch)

    def preferences_v21(self):
        app = self.stock.appareil
        doc = self.stock.doc
        if not doc or app.get("prefs_21"):
            return
        regl = (doc.get("profil") or {}).get("reglages") or {}
        miennes = list(dict.fromkeys(list(regl.get("plateformes") or []) + self.PLATEFORMES_V21))
        if miennes != list(regl.get("plateformes") or []):
            self.stock.action("profil", {"champs": {"reglages": {"plateformes": miennes}}})
        app["prefs_21"] = time.time()
        self.stock.sauver_appareil()

    def corriger_v23(self):
        """Une fois : les cinémas et compagnons déjà saisis sont ramenés à tes habitudes (fautes de frappe comprises)."""
        app = self.stock.appareil
        doc = self.stock.doc
        if not doc or app.get("corrige_23"):
            return 0
        regl = (doc.get("profil") or {}).get("reglages") or {}
        habituels = [c["nom"] for c in (regl.get("cinemas") or seances.CINEMAS_DEFAUT)]
        groupes = regl.get("compagnons") or [{"personnes": ["Coco", "Guillaume", "Matthieu", "Antoine"]}]
        connus = list(dict.fromkeys([*(regl.get("personnes") or ["Lily", "Etienne", "Frère"]), *(p for g in groupes for p in g.get("personnes") or [])]))
        r = corrections.corrections(doc, habituels, connus, set(self.stock.amis))
        if r:
            self.stock.action("corriger_journal", {"entrees": r})
        app["corrige_23"] = time.time()
        self.stock.sauver_appareil()
        return len(r)

    def corriger_v24(self):
        """Une fois : « Etienne Frère » était une seule personne par erreur ; ce sont deux compagnons, Etienne et
        Frère. Les visionnages et les groupes déjà saisis sont séparés."""
        app = self.stock.appareil
        doc = self.stock.doc
        if not doc or app.get("corrige_24"):
            return 0
        double = lambda x: corrections.normal(x) in ("etienne frere", "etienne et frere", "etienne + frere")
        r = {}
        for jid, e in _vivants(doc.get("journal")).items():
            avec = e.get("avec") or []
            if any(double(a) for a in avec):
                nv = []
                for a in avec:
                    for x in (["Etienne", "Frère"] if double(a) else [a]):
                        if x not in nv:
                            nv.append(x)
                r[jid] = {"avec": nv}
        if r:
            self.stock.action("corriger_journal", {"entrees": r})
        regl = (doc.get("profil") or {}).get("reglages") or {}
        if regl.get("compagnons"):
            groupes = []
            for g in regl["compagnons"]:
                pers = []
                for x in g.get("personnes") or []:
                    pers += ["Etienne", "Frère"] if double(x) else [x]
                if double(g.get("nom") or "") and len(pers) == 2:
                    continue                                   # l'ancien bouton « Etienne Frère » : deux compagnons
                groupes.append(dict(g, personnes=list(dict.fromkeys(pers))))
            self.stock.action("profil", {"champs": {"reglages": {"compagnons": groupes}}})
        app["corrige_24"] = time.time()
        self.stock.sauver_appareil()
        return len(r)

    def corriger_v26(self):
        """Une fois : les compagnons écrits avec ou sans accent ou majuscule (Etienne/Étienne, frère/Frère) ne font
        plus qu'un. Le nom de tes compagnons récurrents l'emporte, sinon la graphie la plus fréquente."""
        app, doc = self.stock.appareil, self.stock.doc
        if not doc or app.get("corrige_26"):
            return 0
        regl = (doc.get("profil") or {}).get("reglages") or {}
        recurrents = regl.get("personnes") or ["Lily", "Etienne", "Frère", "Coco", "Guillaume", "Matthieu", "Antoine"]
        journal = _vivants(doc.get("journal"))
        compte = {}
        for e in journal.values():
            for a in e.get("avec") or []:
                compte[a] = compte.get(a, 0) + 1
        canon = {}
        for n in sorted(compte, key=lambda x: -compte[x]):
            canon.setdefault(corrections.normal(n), n)
        for n in recurrents:
            canon[corrections.normal(n)] = n
        r = {}
        for jid, e in journal.items():
            avec = e.get("avec") or []
            nv = list(dict.fromkeys(canon.get(corrections.normal(a), a) for a in avec))
            if nv != avec:
                r[jid] = {"avec": nv}
        if r:
            self.stock.action("corriger_journal", {"entrees": r})
        app["corrige_26"] = time.time()
        self.stock.sauver_appareil()
        return len(r)

    def alerter_cinemas(self):
        """Films de ta watchlist dans leur dernière semaine au cinéma : une notification par film et par cinéma."""
        doc = self.stock.doc
        if not doc:
            return
        metas = {}
        for c in _vivants(doc.get("watchlist")):
            if c.startswith("m:"):
                m = self._meta(c) or {}
                if m.get("a") and m["a"] >= int(time.strftime("%Y")) - 2:     # films récents seulement (à l'affiche)
                    metas[c] = m
        if not metas:
            return
        try:
            r = self.seances.derniere_semaine(metas)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return
        jours = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        for cle, lieux in r.items():
            # une seule notification par film, tous cinémas réunis
            m = metas[cle]
            fin = max(l["jusqua"] for l in lieux)
            d = datetime.date.fromisoformat(fin)
            quand = "aujourd'hui" if d == datetime.date.today() else f"{jours[d.weekday()]} {d.day}"
            ou = ", ".join(dict.fromkeys(l["cinema"] for l in lieux))
            self.notifs.ajouter(f"derniere:{cle}", "cinema", m.get("t") or "Un film de ta watchlist",
                                f"Dernière semaine au cinéma ({ou}) : jusqu'à {quand}", "#/titre/" + cle, m.get("af"))

    def sorties_semaine(self):
        """Les sorties en salle de la semaine (mercredi → mardi), celles de ta watchlist d'abord, et où les voir."""
        mer, mar = seances.semaine()
        d = self.tmdb.get("/discover/movie", ttl=6 * 3600, region="FR", with_release_type="2|3", sort_by="popularity.desc",
                          **{"release_date.gte": mer.isoformat(), "release_date.lte": mar.isoformat()})
        wl = set(_vivants((self.stock.doc or {}).get("watchlist")))
        films = []
        for f in (d.get("results") or [])[:30]:
            c = f"m:{f['id']}"
            films.append({"cle": c, "t": f.get("title") or "", "o": f.get("original_title") or "", "af": f.get("poster_path"),
                          "ds": f.get("release_date") or "", "a": int((f.get("release_date") or "0")[:4] or 0) or None,
                          "wl": c in wl, "vu": bool(((self.stock.doc or {}).get("titres") or {}).get(c, {}).get("vu"))})
        # à l'affiche dans tes cinémas cette semaine (si le programme est lisible)
        try:
            for c in self.seances.cinemas():
                code = self.seances._code(c)
                if not code:
                    continue
                prog = self.seances.jour(code, max(datetime.date.today(), mer).isoformat())
                for f in films:
                    if any(self.seances.correspond(p, f) and p["seances"] for p in prog):
                        f.setdefault("ici", []).append(c["nom"])
        except Exception:  # noqa: BLE001
            pass
        films.sort(key=lambda f: (not f["wl"], not f.get("ici")))
        return {"du": mer.isoformat(), "au": mar.isoformat(), "films": films}

    def recap_du_mois(self):
        """Les premiers jours du mois : une notification « ton mois en image » pour le mois qui vient de finir."""
        auj = datetime.date.today()
        if auj.day > 5 or not self.stock.doc:
            return
        prec = (auj.replace(day=1) - datetime.timedelta(days=1))
        code = prec.strftime("%Y-%m")
        n = sum(1 for e in _vivants(self.stock.doc.get("journal")).values() if (e.get("date") or "").startswith(code))
        if not n:
            return
        mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
        self.notifs.ajouter(f"recap:{code}", "recap", f"Ton mois de {mois[prec.month - 1]} en image",
                            f"{n} visionnage{'s' if n > 1 else ''} : ton récap est prêt à partager", f"#/wrapped/{code}?image=1")

    def test_hebdo(self):
        """Une fois par semaine, le test de la synchro tourne tout seul ; une notification seulement s'il trouve un problème."""
        app = self.stock.appareil
        if time.time() - app.get("test_hebdo", 0) < 7 * 86400 or time.time() - self.demarrage < 600:
            return
        app["test_hebdo"] = time.time()
        self.stock.sauver_appareil()

        def suivre():
            self.diag.lancer(False)
            for _ in range(80):                                   # 20 minutes au plus
                time.sleep(15)
                e = (self.diag.lire() or {}).get("etat") or {}
                if e.get("fini"):
                    break
            e = (self.diag.lire() or {}).get("etat") or {}
            sections = list(e.get("sections") or []) + list(((e.get("ext") or {}).get("sections")) or [])
            erreurs = [l for s in sections for l in (s.get("lignes") or []) if l.get("etat") == "erreur"]
            app.setdefault("tests_auto", []).append({"t": time.time(), "erreurs": len(erreurs), "ext": e.get("ext") is not None})
            app["tests_auto"] = app["tests_auto"][-12:]
            self.stock.sauver_appareil()
            if erreurs:
                self.notifs.ajouter(f"testhebdo:{int(time.time())}", "alerte", "Test automatique de la semaine",
                                    f"{len(erreurs)} problème{'s' if len(erreurs) > 1 else ''} : {erreurs[0].get('texte', '')}", "#/reglages/test")
        threading.Thread(target=suivre, daemon=True).start()

    def _tmdb_de_seance(self, f):
        """Le film TMDB d'une entrée du programme Allociné (titre, titre original, année), ou None."""
        for q in [x for x in (f.get("original"), f.get("titre")) if x]:
            try:
                d = self.tmdb.get("/search/movie", ttl=7 * 86400, query=q, language="fr-FR", region="FR",
                                  **({"year": f["annee"]} if f.get("annee") else {})) or {}
            except Exception:  # noqa: BLE001
                continue
            for r in (d.get("results") or [])[:5]:
                meta = {"t": r.get("title"), "o": r.get("original_title"), "a": int((r.get("release_date") or "0")[:4] or 0) or None}
                if self.seances.correspond(f, meta):
                    return r
        return None

    def ce_soir(self):
        """Ce qui passe encore aujourd'hui dans tes cinémas : ta watchlist d'abord, puis ce que tu n'as pas vu."""
        doc = self.stock.doc or {}
        wl, titres = set(_vivants(doc.get("watchlist"))), doc.get("titres") or {}
        r = []
        for f in self.seances.ce_soir():
            t = self._tmdb_de_seance(f)
            c = f"m:{t['id']}" if t else ""
            r.append({"cle": c, "t": (t or {}).get("title") or f["titre"], "o": (t or {}).get("original_title") or f["original"],
                      "af": (t or {}).get("poster_path"), "ds": (t or {}).get("release_date") or "", "a": f.get("annee"),
                      "wl": c in wl, "vu": bool(titres.get(c, {}).get("vu")) if c else False, "seances": f["seances"]})
        r.sort(key=lambda x: (not x["wl"], x["vu"], x["seances"][0]["h"]))
        return {"r": r, "heure": time.strftime("%H:%M")}

    def au_cinema(self):
        """Ce qui passe cette semaine dans tes cinémas proches : ta watchlist d'abord, puis ce que tu n'as pas vu."""
        doc = self.stock.doc or {}
        wl, titres = set(_vivants(doc.get("watchlist"))), doc.get("titres") or {}
        r = []
        for f in self.seances.a_laffiche():
            t = self._tmdb_de_seance(f)
            c = f"m:{t['id']}" if t else ""
            r.append({"cle": c, "t": (t or {}).get("title") or f["titre"], "o": (t or {}).get("original_title") or f["original"],
                      "af": (t or {}).get("poster_path"), "ds": (t or {}).get("release_date") or "", "pop": (t or {}).get("popularity") or 0,
                      "wl": c in wl, "vu": bool(titres.get(c, {}).get("vu")) if c else False, "cinemas": f["cinemas"],
                      "prochaine": f["prochaine"], "nb": f["nb"]})
        r.sort(key=lambda x: (not x["wl"], x["vu"], -x["pop"]))
        return {"r": r}

    def recap_mercredi(self, forcer=False):
        """Le mercredi (jour des sorties) : une seule notification avec les nouveautés de la semaine dans tes cinémas
        proches, ta watchlist en tête, et les avant-premières à venir. Remplace les alertes séance par séance."""
        auj = datetime.date.today()
        if not forcer and auj.weekday() != 2:
            return None
        semaine = auj.strftime("%G-%V")
        app = self.stock.appareil
        if not forcer and app.get("recap_mercredi") == semaine:
            return None
        doc = self.stock.doc or {}
        wl, titres = set(_vivants(doc.get("watchlist"))), doc.get("titres") or {}
        debut, fin = (auj - datetime.timedelta(days=1)).isoformat(), (auj + datetime.timedelta(days=6)).isoformat()
        nouveaux, aps = [], []
        for f in self.seances.a_laffiche():
            t = self._tmdb_de_seance(f)
            c = f"m:{t['id']}" if t else ""
            nom = (t or {}).get("title") or f["titre"]
            if c and titres.get(c, {}).get("vu"):
                continue
            if f.get("sortie") and debut <= f["sortie"] <= fin:
                nouveaux.append((c in wl, nom, c, (t or {}).get("poster_path")))
            elif f.get("ap"):
                aps.append(nom)
        app["recap_mercredi"] = semaine
        self.stock.sauver_appareil()
        if not nouveaux and not aps:
            return None
        nouveaux.sort(key=lambda x: not x[0])
        noms = [("★ " if w else "") + n for w, n, _, _ in nouveaux]
        texte = (f"{len(nouveaux)} nouveauté{'s' if len(nouveaux) > 1 else ''} : " + ", ".join(noms[:5]) + (f" et {len(noms) - 5} autres" if len(noms) > 5 else "")) if nouveaux else ""
        if aps:
            texte += ("\n" if texte else "") + "Avant-premières : " + ", ".join(dict.fromkeys(aps[:4]))
        prem = nouveaux[0] if nouveaux else None
        for w, nom, c, af in nouveaux:              # v46 : seule notification cinéma gardée, un film de ta watchlist qui sort
            if w and c:
                self.notifs.ajouter(f"salle:{c}", "sortie", nom, "Sort cette semaine dans tes cinémas", "#/titre/" + c, af)
        self.notifs.ajouter(f"mercredi:{semaine}", "cinema", "Cette semaine au cinéma", texte, "#/", prem[3] if prem else None)
        self.alerte_fait_pour_toi(semaine)
        return texte

    def alerte_fait_pour_toi(self, semaine=None):
        """Un film à l'affiche cette semaine avec une note prédite d'au moins 8 : une notification par film."""
        try:
            mo = self.modele()
            if mo.n < prediction.MINI:
                return []
            semaine = semaine or datetime.date.today().strftime("%G-%V")
            titres = (self.stock.doc or {}).get("titres") or {}
            res = []
            for f in self.seances.a_laffiche():
                t = self._tmdb_de_seance(f)
                if not t:
                    continue
                c = f"m:{t['id']}"
                if titres.get(c, {}).get("vu") or titres.get(c, {}).get("note") is not None:
                    continue
                m = self._meta_ir(c)
                if not m:
                    try:
                        self.tmdb.details(c, ttl=45 * 86400)
                    except Exception:  # noqa: BLE001
                        continue
                    m = self._meta_ir(c)
                if not m:
                    continue
                d = mo.predire(m, detail=True, cle=c)
                if d["pred"] >= 8:
                    res.append((d["pred"], c, m))
            for p, c, m in sorted(res, key=lambda x: -x[0])[:3]:
                self.notifs.ajouter(f"pourtoi:{semaine}:{c}", "cinema", f"Fait pour toi : {m.get('t')}",
                                    f"Au cinéma cette semaine, ta note prédite : {str(p).replace('.', ',')}", f"#/titre/{c}", m.get("af"))
            return [c for _, c, _ in res]
        except Exception:  # noqa: BLE001
            return []

    def alerter_avant_premieres(self):
        """Une notification pour chaque avant-première à venir dans tes cinémas (une fois par séance)."""
        try:
            aps = self.seances.avant_premieres()
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return
        jours = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        titres = (self.stock.doc or {}).get("titres") or {}
        par_film = {}
        for a in aps:
            t = self._tmdb_de_seance(a)
            cle = f"m:{t['id']}" if t else ""
            if cle and titres.get(cle, {}).get("vu"):
                continue
            par_film.setdefault(cle or normal_titre(a["titre"]), (t, cle, []))[2].append(a)
        for k, (t, cle, seances_) in par_film.items():
            # une seule notification par film : la première avant-première, et combien d'autres
            seances_.sort(key=lambda a: (a["date"], a["h"]))
            a = seances_[0]
            d = datetime.date.fromisoformat(a["date"])
            quand = "aujourd'hui" if d == datetime.date.today() else f"{jours[d.weekday()]} {d.day}"
            autres = len(seances_) - 1
            self.notifs.ajouter(f"ap:{k}", "cinema", (t or {}).get("title") or a["titre"],
                                f"Avant-première au {a['cinema']} {quand} à {a['h'].replace(':', ' h ')}{' en IMAX' if a.get('imax') else ''}"
                                + (f" (et {autres} autre{'s' if autres > 1 else ''} séance{'s' if autres > 1 else ''})" if autres else ""),
                                "#/titre/" + cle if cle else "#/", (t or {}).get("poster_path"))

    def reparer_coeurs(self, forcer=False):
        """v19 : rétablit les coups de cœur perdus quand deux copies du profil se sont rencontrées (la plus récente
        écrasait le film entier). Repère : Letterboxd a ce like (envoyé ou présent avant la liaison), ou la synchro l'y
        a retiré, alors que Silencio ne l'a plus. Une fois par appareil."""
        app = self.stock.appareil
        doc = self.stock.doc
        if not doc or (app.get("repare_coeurs_19") and not forcer):
            return 0
        titres = doc.get("titres") or {}
        cles = {k.split("|", 1)[1] for k in miroir.miroir(doc, "lb") if k.startswith("like|")}
        cles |= {h["cle"].split("|", 1)[1] for h in app.get("historique_envois") or []
                 if h.get("p") == "lb" and h.get("cle", "").startswith("like|") and h.get("action") == "retirer"
                 and h.get("etat") in ("ok", "deja")}
        a_remettre = [c for c in cles if (titres.get(c) or {}) and not titres[c].get("x") and not titres[c].get("coeur")]
        if a_remettre:
            self.stock.action("import", {"sections": {"titres": {c: {"coeur": True} for c in a_remettre}},
                                         "libelle": f"{len(a_remettre)} coups de cœur rétablis"})
            self.tmdb.mettre_en_file([("favori", c, True) for c in a_remettre])
            self.synchro.demander(5)
        app["repare_coeurs_19"] = time.time()
        self.stock.sauver_appareil()
        print(f"Coups de cœur rétablis : {len(a_remettre)}")
        return len(a_remettre)

    def _migrer(self):
        """v7 : Refract ne reçoit plus que les ajouts faits après sa liaison (et les échecs 429 sont oubliés)."""
        app = self.stock.appareil
        if app.get("migre_rf_7") or not self.stock.doc:
            return
        depart = (app.get("miroir_depart") or {}).get("rf")
        if depart:
            miroir.poser_depart_avant(self.stock, "rf", depart)
        (app.get("miroir_echecs") or {}).pop("rf", None)
        # Letterboxd : les entrées du journal déjà envoyées gardent leur valeur complète (note, like, critique),
        # pour que seules les modifications faites à partir de maintenant partent
        voulu, fait = miroir.souhaite(self.stock.doc, "lb"), miroir.miroir(self.stock.doc, "lb")
        maj = {}
        for k, v in fait.items():
            if k.startswith("vu|") and isinstance(v, dict) and "note" not in v and k in voulu and \
                    (v.get("date"), v.get("rewatch")) == (voulu[k]["date"], voulu[k]["rewatch"]):
                maj[f"lb|{k}"] = dict(voulu[k], **({"ref": v["ref"]} if v.get("ref") else {}))
        if maj:
            self.stock.poser_miroirs(maj)
        app["migre_rf_7"] = True
        self.stock.sauver_appareil()

    def _migrer_46(self):
        """v46 : les entrées du journal déjà envoyées sur Letterboxd ne sont pas renvoyées parce que leur note ou leur
        cœur venait du film (ce n'est plus le cas) : seule la note du film, ou son cœur, part désormais."""
        app = self.stock.appareil
        if app.get("migre_lb_46") or not self.stock.doc:
            return
        voulu, fait = miroir.souhaite(self.stock.doc, "lb"), miroir.miroir(self.stock.doc, "lb")
        maj = {}
        for k, v in fait.items():
            w = voulu.get(k)
            if k.startswith("vu|") and isinstance(v, dict) and isinstance(w, dict) and v != dict(w, **({"ref": v["ref"]} if v.get("ref") else {})):
                if all(v.get(c) == w.get(c) for c in ("cle", "date", "rewatch", "critique")):
                    maj[f"lb|{k}"] = dict(v, note=w.get("note"), like=w.get("like"))
        if maj:
            self.stock.poser_miroirs(maj)
        app["migre_lb_46"] = True
        self.stock.sauver_appareil()

    def _entretien(self):
        time.sleep(2)
        tour = 0
        while True:
            vite = self.reveil_rf.is_set()
            self.reveil_rf.clear()
            try:
                self._migrer()
                self._migrer_46()
                self.reparer_coeurs()
                if tour % 2 == 0:
                    self.listes_auto()
                self.tmdb.vider_file()
                self.tmdb.assurer_metas(self.cles_utiles())
                if tour % 5 == 0:
                    self._precharger_affiches()
                if tour % 60 == 0 and not imdb.a_jour():
                    imdb.mettre_a_jour()
                self.notifs.verifier()
                self.preferences_v21()
                self.corriger_v23()
                self.corriger_v24()
                self.corriger_v26()
                self.notifs.dedoublonner_cinema()
                if tour % 20 == 0:
                    sauvegarde.faire(self.stock)
                if time.time() - self._verif_cine > 6 * 3600:
                    self._verif_cine = time.time()
                    # v26 : une seule notification cinéma par semaine, le mercredi (plus d'alertes séance par séance)
                    threading.Thread(target=self.recap_mercredi, daemon=True).start()
                    threading.Thread(target=self.departs_streaming, kwargs={"notifier": True}, daemon=True).start()
                self.recap_du_mois()
                self.test_hebdo()
                if tour % 720 == 45 and self.est_android():
                    threading.Thread(target=self.precharger_hors_ligne, daemon=True).start()   # fiches gardées pour le hors-ligne
                if tour % 4 == 2:
                    self.veille_amis()
                if tour % 120 == 60:
                    threading.Thread(target=self.nouveautes_filmos, daemon=True).start()   # v54 : nouveaux films des filmos suivies
                if tour % 20 == 3 and not self.est_android() and self.synchro.active and not os.environ.get("SILENCIO_DONNEES"):
                    cercle.ecrire_local(self)                                            # pour Twin Picks sur ce PC
                if tour % 120 == 30:
                    threading.Thread(target=self.sauvegarde_hebdo, daemon=True).start()   # zip de tes données, chaque semaine (PC)
                if tour % 60 == 7 and self.refract.cle:
                    threading.Thread(target=self.fil_refract, daemon=True).start()       # archive des notes Refract des amis
                if tour % 20 == 11 and self.refract.cle:
                    threading.Thread(target=self.importer_refract, daemon=True).start()  # Refract appli principale (6 h)
                if tour % 2 == 0 and self.weather.reglages["canal"]:
                    threading.Thread(target=self.weather.releve, daemon=True).start()   # coches des amis (Weather Advice)
                if tour % 2 == 1 and not self.est_android() and self.weather.reglages["liste"]:
                    threading.Thread(target=self.weather.publier, daemon=True).start()   # Weather Advice, si la liste a changé
                if (vite or tour % 2 == 0) and self.refract.cle:
                    if self.refract.passage():
                        self.synchro.demander(5)
                    self.notifier_echecs()
            except Exception:  # noqa: BLE001
                traceback.print_exc()
            tour += 1
            self.reveil_rf.wait(30)

    def cles_utiles(self, amis=True):
        """Tous les titres dont on a besoin pour les stats : les tiens, et ceux de tes amis."""
        docs = ([self.stock.doc] if self.stock.doc else []) + (list(self.stock.amis.values()) if amis else [])
        cles = []
        for d in docs:
            cles += list(_vivants(d.get("titres")))
            cles += [e.get("cle") for e in _vivants(d.get("journal")).values() if e.get("cle")]
            cles += list(_vivants(d.get("watchlist")))
            for l in _vivants(d.get("listes")).values():
                cles += l.get("items") or []
            for c in _vivants(d.get("classements")).values():
                cles += c.get("items") or []
            cles += [k.split("|", 1)[1] for k in _vivants(d.get("annees")) if "|" in k]
        return [c for c in dict.fromkeys(cles) if c and c[:2] in ("m:", "t:")]

    def _precharger_affiches(self):
        """Garde sur l'appareil les affiches de tes films et de ta watchlist (tout s'affiche sans réseau)."""
        if not self.tmdb.en_ligne:
            return
        a_faire = []
        for c in self.cles_utiles(amis=False):
            m = self._meta(c)
            if m and m.get("af") and not os.path.exists(self._f_img("w342", m["af"])):
                a_faire.append(m["af"])
        self.precharge["total"] = len(a_faire)
        for af in a_faire[:120]:
            try:
                self.image("w342", af)
            except Exception:  # noqa: BLE001
                break
        # les fiches complètes des films récents et de la watchlist, pour les ouvrir sans réseau
        doc = self.stock.doc or {}
        recents = [e.get("cle") for e in sorted((e for e in (doc.get("journal") or {}).values() if not e.get("x")),
                                                key=lambda e: e.get("date") or "", reverse=True)[:30]]
        wl = [c for c, w in (doc.get("watchlist") or {}).items() if not w.get("x")][:30]
        for c in dict.fromkeys(c for c in recents + wl if c):
            if not self.tmdb.en_ligne:
                break
            try:
                self.tmdb.details(c, ttl=30 * 86400)
            except Exception:  # noqa: BLE001
                break

    # ---- images
    def _f_img(self, taille, chemin):
        return os.path.join(config.CACHE, "img", taille, chemin.strip("/").replace("/", "_"))

    def image(self, taille, chemin):
        f = self._f_img(taille, chemin)
        if os.path.exists(f):
            return f
        try:
            octets = requete(config.IMG_TMDB + taille + "/" + chemin.strip("/"), brut=True, delai=20)
        except HorsLigne:
            # hors ligne : la même affiche dans une autre taille déjà gardée sur l'appareil
            nom = chemin.strip("/").replace("/", "_")
            for t in ("w342", "w500", "w185", "w154", "w780", "w92", "original"):
                autre = os.path.join(config.CACHE, "img", t, nom)
                if os.path.exists(autre):
                    return autre
            raise
        os.makedirs(os.path.dirname(f), exist_ok=True)
        tmp = f"{f}.{threading.get_ident()}.tmp"          # v49 : deux demandes de la même affiche en même temps
        with open(tmp, "wb") as g:
            g.write(octets)
        try:
            os.replace(tmp, f)
        except OSError:
            if not os.path.exists(f):
                raise
        return f

    # ---- la base pour les stats
    def _meta(self, cle):
        f = self.tmdb._f_meta(cle)
        try:
            mt = os.path.getmtime(f)
        except OSError:
            return None
        memo = self.memo_meta.get(cle)
        if memo and memo[0] == mt:
            return memo[1]
        d = lire_json(f)
        if not d:
            return None
        m = d["m"]
        self.pers.update({str(k): v for k, v in d.get("pers", {}).items()})
        self.mc.update({str(k): v for k, v in d.get("mc", {}).items()})
        self.so.update({str(k): v for k, v in d.get("so", {}).items()})
        if m.get("col") and m.get("coln"):
            if not hasattr(self, "_noms_sagas"):
                self._noms_sagas = {}
            self._noms_sagas[str(m["col"])] = m["coln"]
        self.memo_meta[cle] = (mt, m)
        return m

    def base_json(self, si=None):
        """La base, déjà sérialisée, refaite seulement si quelque chose a changé (titres utiles, fiches, notes IMDb
        ou Letterboxd) : c'est la plus grosse réponse de Silencio, elle part maintenant en quelques millisecondes."""
        cles = self.cles_utiles()
        sig = hashlib.sha1("|".join([",".join(cles), str(self.tmdb.gen_meta), str(imdb.etat().get("date")), str(len(self._notes_lb())),
                                     str(getattr(self, "_gen_lb", 0)), str(len(self.pers))]).encode()).hexdigest()[:16]
        if si and si == sig:
            return json.dumps({"inchange": True, "sig": sig}).encode()
        memo = getattr(self, "_base_memo", None)
        if memo and memo[0] == sig:
            return memo[1]
        b = self.base(cles)
        b["sig"] = sig
        corps = json.dumps(b, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if not b.get("manquants"):
            self._base_memo = (sig, corps)
        return corps

    def base(self, cles=None):
        cles = cles if cles is not None else self.cles_utiles()
        self.tmdb.assurer_metas(cles)
        titres, manquants = {}, 0
        for c in cles:
            m = self._meta(c)
            if not m:
                manquants += 1
                continue
            n = imdb.note(m.get("im"))
            if n:
                m = dict(m, ir=n[0], iv=n[1])
            lb = self._notes_lb().get(c)                    # note moyenne Letterboxd (sur 5), si connue
            if lb:
                m = dict(m, lb=lb[0])
            titres[c] = {k: v for k, v in m.items() if k not in ("rec", "sim", "sy")}   # (ceux-là ne servent qu'au serveur)
        utiles = set()
        for m in titres.values():
            utiles.update(str(p) for p in m.get("ca", []))
            for ids in (m.get("eq") or {}).values():
                utiles.update(str(p) for p in ids)
        return {"titres": titres, "pers": {k: v for k, v in self.pers.items() if k in utiles},
                "mc": self.mc, "so": self.so, "manquants": manquants, "imdb": imdb.etat()}

    # ---- état général pour le navigateur
    @property
    def amis(self):
        """Les comptes suivis sur Letterboxd (un cache par profil)."""
        pid = self.stock.pid or "local"
        if getattr(self, "_amis", None) is None or self._amis_pid != pid:
            self._amis, self._amis_pid = amis_lb.AmisLb(pid), pid
        return self._amis

    def maj_photos(self):
        """Ta photo Letterboxd et celles des comptes que tu suis, rangées dans ton profil : elles suivent la synchro
        et s'affichent sur tous tes appareils (et chez tes amis Silencio)."""
        try:
            a = self.amis
            p = (self.stock.doc or {}).get("profil") or {}
            photos = dict(sorted(a.avatars().items())[:150])
            champs = {}
            if photos and photos != (p.get("photos_lb") or {}):
                champs["photos_lb"] = photos
            moi = a.photos.get("_moi")
            if moi and moi != p.get("photo"):
                champs["photo"] = moi
            pseudo = self.stock.appareil.get("letterboxd_pseudo", "")
            if pseudo and pseudo != p.get("lb"):
                champs["lb"] = pseudo
            if champs:
                self.stock.action("profil", {"champs": champs, "silencieux": True})
        except Exception:  # noqa: BLE001
            pass

    # v49 : les photos de profil ne voyagent plus dans l'état (elles pesaient des dizaines de Ko chacune, renvoyées à
    # chaque changement) : une adresse /api/photo/<id>?v=…, gardée en cache par le navigateur
    @staticmethod
    def _sans_photo(pid, doc):
        p = (doc or {}).get("profil") or {}
        ph = p.get("photo_perso")
        if not (isinstance(ph, str) and ph.startswith("data:")):
            return doc
        v = hashlib.sha1(ph.encode()).hexdigest()[:10]
        return dict(doc, profil=dict(p, photo_perso=f"/api/photo/{pid}?v={v}"))

    def photo(self, pid):
        doc = self.stock.doc if pid == self.stock.pid else self.stock.amis.get(pid)
        ph = (((doc or {}).get("profil") or {}).get("photo_perso") or "")
        m = re.match(r"data:(image/[\w.+-]+);base64,(.+)$", ph, re.S)
        return (m.group(1), base64.b64decode(m.group(2))) if m else None

    def _sig_amis(self, amis):
        return hashlib.sha1("|".join(f"{p}:{id(d)}:{len(d.get('titres') or {})}:{len(d.get('journal') or {})}:{(d.get('profil') or {}).get('maj', '')}"
                                     for p, d in sorted(amis.items())).encode()).hexdigest()[:12]

    def etat(self, amis_sig=None):
        app = self.stock.appareil
        g = self.synchro.reglages
        amis = cercle.mes_amis(self)
        sig = self._sig_amis(amis)
        return {
            "version": self.stock.version, "app": config.VERSION, "relancer": config.version_disque() != config.VERSION,
            "profil": self._sans_photo(self.stock.pid, {k: v for k, v in self.stock.doc.items() if k != "miroirs"}) if self.stock.doc else None,
            # les amis seulement s'ils ont changé depuis la dernière fois (sinon le client garde les siens)
            **({"amis_inchanges": True} if amis_sig and amis_sig == sig else {"amis": {p: self._sans_photo(p, d) for p, d in amis.items()}}),
            "amis_sig": sig,
            "cercle": [dict(x, photo=f"/api/photo/{x['pid']}?v={hashlib.sha1(x['photo'].encode()).hexdigest()[:10]}")
                       if str(x.get("photo", "")).startswith("data:") else x for x in cercle.cercle(self)],
            "avec_toi": self.avec_toi(),
            "appareil": {"profil": self.stock.pid, "tmdb": {"connecte": bool(self.tmdb.session),
                                                           "nom": (app.get("tmdb") or {}).get("nom", "")},
                         "github": {"depot": g.get("depot", ""), "branche": g.get("branche"),
                                    "jeton": bool(g.get("jeton")), "phrase": bool(g.get("phrase"))},
                         "cle_tmdb": bool(app.get("cle_tmdb")), "twin_picks": app.get("twin_picks") or
                         imports.chercher_twin_picks()},
            "sync": dict(self.synchro.etat, active=self.synchro.active),
            "file_tmdb": self.tmdb.etat_file, "imdb": imdb.etat(), "en_ligne": self.tmdb.en_ligne,
            "notifs": sum(1 for n in self.notifs.d["liste"] if not n["lu"]),
            "historique": self.stock.journal_recent(),
            "plateformes": self.etat_plateformes(),
            "compte": {"id": self.stock.pid, "connecte": compte.connecte(self.stock),
                       "depuis": (app.get("compte") or {}).get("depuis"),
                       "depot": bool(self.synchro.reglages.get("depot"))},
        }

    # ---- Letterboxd, IMDb (par l'extension Firefox) et Refract (par son API) : Silencio est le maître
    def jeton_extension(self):
        app = self.stock.appareil
        if not app.get("jeton_ext"):
            import secrets
            app["jeton_ext"] = secrets.token_hex(12)
            self.stock.sauver_appareil()
        return app["jeton_ext"]

    def etat_plateformes(self):
        app = self.stock.appareil
        doc = self.stock.doc
        if not doc:
            return {}
        passages = app.get("miroir_passages") or {}
        echecs = app.get("miroir_echecs") or {}
        r = {}
        for p, nom in miroir.PLATEFORMES.items():
            r[p] = dict(miroir.compter(doc, p), nom=nom, passage=passages.get(p),
                        echecs=[dict(v, cle=k) for k, v in (echecs.get(p) or {}).items()][:50],
                        depuis=(app.get("miroir_depart") or {}).get(p))
        r["rf"].update(connecte=bool(self.refract.cle), nom_compte=(app.get("refract") or {}).get("nom", ""),
                       erreur=self.refract.etat["erreur"], import_t=app.get("refract_import_t", 0),
                       import_n=app.get("refract_import_n"), import_err=app.get("refract_import_err", ""))
        r["lb"]["pseudo"] = app.get("letterboxd_pseudo", "")
        r["modes"] = app.get("modes_ext") or {"lb": "auto", "imdb": "clic"}
        r["imdb"]["pseudo"] = app.get("imdb_pseudo", "")
        r["imdb"]["watchlist"] = app.get("imdb_watchlist", "")
        r["jeton"] = self.jeton_extension()
        r["extension_vue"] = app.get("extension_vue") or {}
        return r

    def ext_ops(self, plateforme, n=40, forcer=False):
        if plateforme not in ("lb", "imdb"):
            raise ValueError("Plateforme inconnue.")
        app = self.stock.appareil
        app.setdefault("extension_vue", {})[plateforme] = time.time()
        if not (app.get("miroir_depart") or {}).get(plateforme):
            # première fois que l'extension passe : tout ce qui est déjà dans Silencio est considéré comme réglé ;
            # seuls les ajouts et les changements faits à partir de maintenant partiront
            self.depart(plateforme)
        echecs = (app.get("miroir_echecs") or {}).get(plateforme) or {}
        r = miroir.operations(self.stock.doc, plateforme, self._meta, echecs, limite=n, forcer=forcer)
        r.update(pseudo=app.get("letterboxd_pseudo", ""), depart=True,
                 modes=app.get("modes_ext") or {"lb": "auto", "imdb": "clic"})
        return r

    def ext_resultats(self, corps):
        p = corps.get("plateforme")
        if p not in ("lb", "imdb"):
            raise ValueError("Plateforme inconnue.")
        bilan = miroir.appliquer_resultats(self.stock, p, corps.get("resultats") or [])
        if corps.get("notes_lb"):
            self.poser_notes_lb(corps["notes_lb"])
        self.synchro.demander(5)
        try:
            self.notifier_echecs()
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        return bilan

    def depart(self, plateforme, vide=False):
        """Point de départ sans export : soit « tout ce qui est dans Silencio est déjà là-bas », soit « mon compte
        là-bas est vide, envoie tout »."""
        if plateforme not in miroir.PLATEFORMES:
            raise ValueError("Plateforme inconnue.")
        app = self.stock.appareil
        n = 0 if vide else miroir.poser_depart(self.stock, plateforme, miroir.souhaite(self.stock.doc, plateforme))
        app.setdefault("miroir_depart", {})[plateforme] = time.time()
        self.stock.sauver_appareil()
        return n

    # ---- actions
    def action(self, corps):
        type_ = corps.pop("type", "")
        if not re.fullmatch(r"[a-z_]+", type_ or ""):
            raise ValueError("Action inconnue.")
        if type_ != "annuler" and not hasattr(self.stock, "_a_" + type_):
            raise ValueError("Action inconnue : " + type_)
        res = self.stock.action(type_, corps)
        self.tmdb.mettre_en_file(res.get("tmdb") or [])
        nouvelles = [m[1] for m in res.get("modifs", []) if m[0] in ("titres", "watchlist")]
        nouvelles += [m[2].get("cle") for m in res.get("modifs", []) if m[0] == "journal" and m[2]]
        if nouvelles:
            self.tmdb.assurer_metas([c for c in nouvelles if c])
        self.synchro.demander(4)                       # un ajout part vite vers GitHub…
        # v49 : un film ajouté (ou retiré, ou renoté) dans ta liste Weather Advice part sur le site dans les secondes qui suivent
        lid = self.weather.reglages.get("liste")
        if lid and not self.est_android() and any(m[0] == "listes" and m[1] == lid for m in res.get("modifs", [])):
            t = threading.Timer(6, lambda: self.weather.publier(vite=True))
            t.daemon = True
            t.start()
        threading.Timer(3, self.reveil_rf.set).start()  # …et vers Refract
        self.stock.appareil["derniere_modif"] = time.time()
        threading.Thread(target=self.tmdb.vider_file, daemon=True).start()
        return {"modifs": res.get("modifs", []), "version": self.stock.version, "libelle": res.get("libelle")}

    def importer(self, sorte, octets=None, params=None):
        params = params or {}

        def faire(tache):
            if sorte == "letterboxd":
                sections = imports.import_letterboxd(tache, self.tmdb, octets)
                libelle = "Import Letterboxd"
            elif sorte == "imdb":
                sections = imports.import_imdb(tache, self.tmdb, octets)
                libelle = "Import IMDb"
            elif sorte == "tmdb":
                sections = imports.import_tmdb(tache, self.tmdb)
                libelle = "Import TMDB"
            elif sorte == "twinpicks":
                sections = imports.import_twin_picks(tache, params.get("chemin") or imports.chercher_twin_picks(),
                                                     params.get("id"))
                libelle = "Import Twin Picks"
            else:
                raise ValueError("Import inconnu.")
            res = self.stock.action("import", {"sections": sections, "libelle": libelle})
            if params.get("vers_tmdb") and sorte != "tmdb":
                ops = []
                for s, k, e in res["modifs"]:
                    if s == "titres" and e and e.get("note"):
                        ops.append(("note", k, e["note"]))
                    if s == "watchlist" and e and not e.get("x"):
                        ops.append(("watchlist", k, True))
                self.tmdb.mettre_en_file(ops)
            self.tmdb.assurer_metas(self.cles_utiles(amis=False))
            self.synchro.demander(3)
            return {"films": len(sections.get("titres", {})), "journal": len(sections.get("journal", {})),
                    "watchlist": len(sections.get("watchlist", {})), "listes": len(sections.get("listes", {})),
                    "modifs": len(res["modifs"])}
        return imports.lancer(sorte, faire)

    def profils_disponibles(self):
        locaux = []
        d = os.path.join(config.DONNEES, "profils")
        if os.path.isdir(d):
            for f in os.listdir(d):
                if f.endswith(".json"):
                    doc = lire_json(os.path.join(d, f)) or {}
                    if (doc.get("profil") or {}).get("compte"):
                        continue                          # protégé par un mot de passe : passer par la connexion
                    locaux.append({"id": f[:-5], "nom": (doc.get("profil") or {}).get("nom", f[:-5]),
                                   "nb": len(_vivants(doc.get("titres")))})
        github = [{"id": i, "nom": (d.get("profil") or {}).get("nom", i), "nb": len(_vivants(d.get("titres")))}
                  for i, d in self.stock.amis.items() if not (d.get("profil") or {}).get("compte")]
        tp = self.stock.appareil.get("twin_picks") or imports.chercher_twin_picks()
        return {"locaux": locaux, "github": github, "twin_picks": imports.profils_twin_picks(tp) if tp else [],
                "chemin_twin_picks": tp}

    def choisir_profil(self, corps):
        pid = slug(corps.get("id") or corps.get("nom") or "")
        doc = self.stock.amis.get(pid)
        local = lire_json(os.path.join(config.DONNEES, "profils", f"{pid}.json")) or {}
        if ((doc or {}).get("profil") or {}).get("compte") or (local.get("profil") or {}).get("compte"):
            raise ValueError("Ce profil est protégé par un compte : connecte-toi avec son mot de passe.")
        self.stock.choisir_profil(pid, corps.get("nom"), doc=doc)
        mem = self.stock.appareil.setdefault("sync", {})
        mem.pop("sha_pub", None)
        mem.pop("sha_priv", None)
        mem.pop("emp_pub", None)
        mem.pop("emp_priv", None)
        self.stock.sauver_appareil()
        if corps.get("twin_picks"):
            self.importer("twinpicks", params={"id": corps["twin_picks"]})
        self.synchro.demander(1)
        return self.etat()

    def reglages(self, corps):
        app = self.stock.appareil
        if "cle_tmdb" in corps:
            app["cle_tmdb"] = (corps["cle_tmdb"] or "").strip()
        if "github" in corps:
            g = dict(app.get("github") or {})
            for k in ("depot", "branche", "jeton", "phrase"):
                if k in corps["github"] and (corps["github"][k] is not None):
                    v = corps["github"][k].strip()
                    if k == "depot":
                        v = re.sub(r"^https?://github\.com/", "", v).strip("/").removesuffix(".git")
                    if k in ("jeton", "phrase") and v == "••••":
                        continue
                    g[k] = v
            if g.get("depot") != (app.get("github") or {}).get("depot") or \
                    g.get("branche") != (app.get("github") or {}).get("branche"):
                app["sync"] = {}
                self.synchro._branche_ok = False
            app["github"] = g
        if "twin_picks" in corps:
            app["twin_picks"] = corps["twin_picks"] or ""
        if "letterboxd_pseudo" in corps:
            app["letterboxd_pseudo"] = re.sub(r"[^A-Za-z0-9_]", "", corps["letterboxd_pseudo"] or "")[:40]
        if "imdb_pseudo" in corps:
            app["imdb_pseudo"] = (corps["imdb_pseudo"] or "").strip()[:60]
        if "imdb_watchlist" in corps:
            app["imdb_watchlist"] = (corps["imdb_watchlist"] or "").strip()[:200]
        if "modes_ext" in corps:
            m = dict(app.get("modes_ext") or {"lb": "auto", "imdb": "clic"})
            for k, v in (corps["modes_ext"] or {}).items():
                if k in ("lb", "imdb") and v in ("auto", "clic", "liens", "coupe"):
                    m[k] = v
            app["modes_ext"] = m
        if "nouveau_jeton" in corps:
            app.pop("jeton_ext", None)
            self.jeton_extension()
        if "refract_cle" in corps:
            cle = (corps["refract_cle"] or "").strip()
            if not cle:
                app.pop("refract", None)
            elif cle != "••••":
                if not cle.startswith("rfk_"):
                    raise ValueError("Une clé Refract commence par rfk_ (elle se crée dans l'appli Refract).")
                app["refract"] = {"cle": cle}
                try:
                    moi = self.refract.moi() or {}
                    app["refract"]["nom"] = (moi.get("data") or moi).get("username") or (moi.get("data") or moi).get("name") or ""
                except ErreurHTTP as e:
                    app.pop("refract", None)
                    self.stock.sauver_appareil()
                    raise ValueError(f"Refract refuse cette clé ({e.code}).") from None
                threading.Thread(target=self._depart_refract, daemon=True).start()
        if compte.connecte(self.stock):
            g = app.get("github") or {}
            compte.poser_secrets(self.stock, {
                "jeton_github": g.get("jeton", ""), "refract_cle": (app.get("refract") or {}).get("cle", ""),
                "letterboxd_pseudo": app.get("letterboxd_pseudo", ""), "imdb_pseudo": app.get("imdb_pseudo", ""),
                "imdb_watchlist": app.get("imdb_watchlist", "")})
        self.stock.sauver_appareil()
        self.synchro.demander(1)
        return self.etat()

    def tableau(self, n=12):
        """Les derniers visionnages et leur état sur chaque plateforme : envoyé, en attente, en erreur."""
        doc = self.stock.doc
        if not doc:
            return {"r": []}
        app = self.stock.appareil
        journal = [(k, e) for k, e in (doc.get("journal") or {}).items() if not e.get("x") and e.get("cle")]
        journal.sort(key=lambda x: (x[1].get("maj") or 0, x[1].get("date") or ""), reverse=True)
        voulus = {p: miroir.souhaite(doc, p) for p in miroir.PLATEFORMES}
        faits = {p: miroir.miroir(doc, p) for p in miroir.PLATEFORMES}
        echecs = app.get("miroir_echecs") or {}
        depart = app.get("miroir_depart") or {}
        modes = app.get("modes_ext") or {"lb": "auto", "imdb": "clic"}
        file_tmdb = {(o[0], o[1]) for o in app.get("file_tmdb") or []}
        reliee = {"lb": bool(depart.get("lb")), "imdb": bool(depart.get("imdb")), "rf": bool(self.refract.cle)}

        def etat(p, cles):
            cles = [k for k in cles if k in voulus[p]]
            if not cles:
                return {"e": "na"}
            if not reliee[p]:
                return {"e": "off"}
            err = next(((echecs.get(p) or {}).get(k) for k in cles if k in (echecs.get(p) or {})), None)
            if err:
                return {"e": "erreur", "m": (err.get("erreur") or "")[:160]}
            if all(miroir._pareil(p, k, faits[p].get(k), voulus[p][k]) for k in cles):
                return {"e": "ok"}
            return {"e": "clic" if p == "imdb" and modes.get("imdb") in ("clic", "liens") else "attente"}
        r, vus = [], set()
        for jid, e in journal:
            c = e["cle"]
            if len(r) >= n:
                break
            t = (doc.get("titres") or {}).get(c) or {}
            if c in vus:
                continue
            vus.add(c)
            note = e.get("note") if e.get("note") is not None else t.get("note")
            tm = {"e": "off"} if not self.tmdb.session else {"e": "na"} if note is None else \
                {"e": "attente" if ("note", c) in file_tmdb else "ok"}
            r.append({"jid": jid, "cle": c, "date": e.get("date"), "note": note, "coeur": bool(e.get("coeur") or t.get("coeur")),
                      "revu": bool(e.get("revision")), "critique": bool((e.get("critique") or "").strip()),
                      "critique_privee": e.get("critique_privee", True), "cinema": (e.get("ou") or {}).get("type") == "cinema",
                      "cache": bool(t.get("prive") or e.get("prive")),
                      "plateformes": {"lb": etat("lb", [f"vu|{jid}", f"note|{c}", f"like|{c}"]),
                                      "imdb": etat("imdb", [f"note|{c}", f"critique|{jid}"]),
                                      "rf": etat("rf", [f"vu|{jid}", f"note|{c}", f"like|{c}", f"critique|{jid}"]),
                                      "tmdb": tm}})
        return {"r": r}

    def creer_raccourci(self):
        """Windows : le raccourci « Silencio » sur le bureau et dans le menu Démarrer."""
        if os.name != "nt":
            raise ValueError("Le raccourci ne se crée que sur Windows (sur Mac ou Linux : installer.sh).")
        import subprocess
        script = os.path.join(config.RACINE, "outils", "raccourci.ps1")
        r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
                           capture_output=True, text=True, timeout=60)
        texte = (r.stdout + r.stderr).strip()
        if r.returncode != 0:
            raise ValueError("Raccourci impossible : " + texte[-300:])
        return {"ok": True, "message": texte}

    def listes_auto(self):
        """Les listes automatiques devenues de vraies listes (pour Letterboxd et IMDb) suivent ton journal."""
        doc = self.stock.doc
        if not doc:
            return
        listes = {k: l for k, l in (doc.get("listes") or {}).items() if not l.get("x") and l.get("auto")}
        if not listes:
            return
        journal = sorted((e for e in (doc.get("journal") or {}).values() if not e.get("x") and e.get("cle")),
                         key=lambda e: e.get("date") or "", reverse=True)
        titres = {k: t for k, t in (doc.get("titres") or {}).items() if not t.get("x")}
        wl = {k: w for k, w in (doc.get("watchlist") or {}).items() if not w.get("x")}
        regles = {"cinema": lambda j: (j.get("ou") or {}).get("type") == "cinema",
                  "vo": lambda j: j.get("version") == "VO", "vf": lambda j: j.get("version") == "VF",
                  "revus": lambda j: j.get("revision"), "critiques": lambda j: (j.get("critique") or "").strip(),
                  "plateforme": lambda j: (j.get("ou") or {}).get("type") == "plateforme"}
        for lid, l in listes.items():
            a = l["auto"]
            if a == "watchlist":
                items = [c for c, _ in sorted(wl.items(), key=lambda x: x[1].get("ajout") or "", reverse=True)]
            elif a == "coeur":
                items = [c for c in dict.fromkeys([j["cle"] for j in journal] + list(titres)) if (titres.get(c) or {}).get("coeur")]
            elif a == "neuf":
                items = sorted((c for c, t in titres.items() if (t.get("note") or 0) >= 9), key=lambda c: -titres[c]["note"])
            elif a == "collection":
                items = [c for c, t in titres.items() if t.get("collection")]
            elif a in regles:
                items = list(dict.fromkeys(j["cle"] for j in journal if regles[a](j)))
            else:
                continue
            if items != l.get("items"):
                self.stock.action("liste", {"liste": dict({k: v for k, v in l.items() if k != "maj"}, id=lid, items=items),
                                            "libelle": "Liste automatique"})

    def notifier_echecs(self):
        """Une notification par envoi raté (Letterboxd, IMDb, Refract), sauf les refus passagers déjà retentés seuls."""
        doc = self.stock.doc
        if not doc:
            return
        journal = doc.get("journal") or {}
        for p, ech in (self.stock.appareil.get("miroir_echecs") or {}).items():
            nom = miroir.PLATEFORMES.get(p, p)
            for k, v in list(ech.items()):
                if v.get("etat") == "manuel" or (miroir.PASSAGER.search(v.get("erreur") or "") and (v.get("n") or 0) < 3):
                    continue
                parts = k.split("|")
                c = (journal.get(parts[1]) or {}).get("cle") if parts[0] in ("vu", "critique") else parts[-1]
                m = (self._meta(c) or {}) if c else {}
                lien = f"#/titre/{c}" if c and ":" in c else "#/reglages/plateformes"
                self.notifs.ajouter(f"echec:{p}:{k}:{v.get('id')}", "echec", f"{nom} : envoi raté",
                                    f"{v.get('titre') or m.get('t') or k}, {(v.get('erreur') or '')[:120]}", lien, m.get("af"))

    def envoi_titre(self, cle):
        """Pour la page d'un film : chaque élément envoyé (ou à envoyer) sur chaque plateforme, avec son état."""
        doc = self.stock.doc or {}
        app = self.stock.appareil
        journal = {k: e for k, e in (doc.get("journal") or {}).items() if not e.get("x") and e.get("cle") == cle}
        listes = {k: l for k, l in (doc.get("listes") or {}).items() if not l.get("x")}
        echecs = app.get("miroir_echecs") or {}
        depart = app.get("miroir_depart") or {}
        modes = app.get("modes_ext") or {"lb": "auto", "imdb": "clic"}
        passages = app.get("miroir_passages") or {}
        reliee = {"lb": bool(depart.get("lb")), "imdb": bool(depart.get("imdb")), "rf": bool(self.refract.cle)}

        def libelle(k, v):
            sorte, _, reste = k.partition("|")
            ident = reste.split("|")[0]
            if sorte == "vu":
                e = journal.get(ident) or {}
                return f"Visionnage du {e.get('date', '')}" + (", revu" if e.get("revision") else "")
            return {"like": "Coup de cœur", "wl": "Dans la watchlist", "fav": "Dans la watchlist", "marque": "Marqué vu",
                    "critique": "Critique publique"}.get(sorte) or (f"Dans la liste « {listes.get(ident, {}).get('nom', '')} »"
                                                                     if sorte == "item" else sorte)
        r = {}
        for p, nom in miroir.PLATEFORMES.items():
            voulu, fait = miroir.souhaite(doc, p), miroir.miroir(doc, p)
            lignes = []
            for k, v in voulu.items():
                parts = k.split("|")
                if not (parts[-1] == cle or (parts[0] in ("vu", "critique") and parts[1] in journal) or
                        (parts[0] in ("note", "like", "wl", "fav", "marque") and parts[1] == cle)):
                    continue
                if not reliee[p]:
                    e = "off"
                elif (echecs.get(p) or {}).get(k):
                    e = "erreur"
                elif miroir._pareil(p, k, fait.get(k), v):
                    e = "ok"
                else:
                    e = "clic" if p == "imdb" and modes.get("imdb") in ("clic", "liens") else "attente"
                lab = libelle(k, v)
                if parts[0] == "note":
                    lab = f"Note : {str(v).replace('.', ',')}" + (" étoiles" if p == "lb" else " sur 10")
                lignes.append({"cle": k, "libelle": lab, "e": e, "m": ((echecs.get(p) or {}).get(k) or {}).get("erreur", "")[:200]})
            r[p] = {"nom": nom, "reliee": reliee[p], "mode": modes.get(p, "auto") if p != "rf" else "auto",
                    "passage": passages.get(p), "lignes": sorted(lignes, key=lambda x: x["libelle"])}
        t = (doc.get("titres") or {}).get(cle) or {}
        tm = []
        if self.tmdb.session:
            file_ = {(o[0], o[1]) for o in app.get("file_tmdb") or []}
            if t.get("note") is not None:
                tm.append({"cle": "note", "libelle": f"Note : {str(t['note']).replace('.', ',')} sur 10",
                           "e": "attente" if ("note", cle) in file_ else "ok", "m": ""})
            if t.get("coeur"):
                tm.append({"cle": "favori", "libelle": "Favori", "e": "attente" if ("favori", cle) in file_ else "ok", "m": ""})
        r["tmdb"] = {"nom": "TMDB", "reliee": bool(self.tmdb.session), "mode": "auto", "passage": None, "lignes": tm}
        return r

    def synchroniser_tout(self):
        """Le bouton Synchroniser de Silencio : GitHub et Refract tout de suite, et l'extension (Letterboxd, IMDb)
        dans la minute (elle voit que Silencio a bougé)."""
        self.stock.appareil["derniere_modif"] = time.time() - 25
        for ech in (self.stock.appareil.get("miroir_echecs") or {}).values():
            for v in ech.values():
                v["quand"] = 0                        # les échecs sont retentés tout de suite
        self.refract.etat["pause_jusqua"] = 0
        self.synchro.demander(1)
        self.reveil_rf.set()
        threading.Thread(target=self.tmdb.vider_file, daemon=True).start()
        return {"ok": True}

    def en_attente(self, p, n=100):
        """Ce qui attend d'être envoyé sur une plateforme (pour le montrer dans Réglages)."""
        if p not in miroir.PLATEFORMES or not self.stock.doc:
            raise ValueError("Plateforme inconnue.")
        echecs = (self.stock.appareil.get("miroir_echecs") or {}).get(p) or {}
        r = miroir.operations(self.stock.doc, p, self._meta, echecs, limite=n)
        noms = {"vu": "Visionnage", "note": "Note", "like": "Coup de cœur", "wl": "Watchlist", "fav": "Watchlist",
                "marque": "Vu", "critique": "Critique", "liste": "Liste", "item": "Dans une liste", "ep": "Épisode"}
        return {"total": r["total"], "r": [{"titre": o.get("titre") or o["cle"], "quoi": ("Retirer : " if o["action"] == "retirer" else "")
                                            + noms.get(o["sorte"], o["sorte"])} for o in r["ops"]]}

    @staticmethod
    def expliquer(erreur):
        """Une erreur technique en clair, avec ce qu'il faut faire."""
        e = (erreur or "").lower()
        for motifs, texte in [
            (("401", "session", "connecte", "reconnecte"), "Tu n'es plus connecté sur ce site. Ouvre-le dans Firefox, connecte-toi (« rester connecté »), puis Réessayer."),
            (("cloudflare", "vérifie le navigateur", "anti-robot"), "Le site vérifie que tu n'es pas un robot. Ouvre-le une fois dans Firefox : la synchro reprend toute seule."),
            (("429", "ralentir"), "Le site demande de ralentir : rien à faire, la synchro réessaie un peu plus tard."),
            (("introuvable", "absent de", "404"), "Le film n'existe pas (ou pas sous ce nom) sur ce site. Ajoute-le à la main depuis le lien, ou ignore."),
            (("csrf", "expired", "jeton"), "Le formulaire du site a expiré. Réessayer suffit en général."),
            (("hors ligne", "network", "injoignable", "timeout", "délai", "pas de réponse"), "Pas de connexion à ce moment-là. Rien à faire : nouvel essai automatique."),
            (("400",), "Le site a refusé la donnée envoyée. Réessayer ; si ça revient, lance le test de la synchro et envoie le rapport."),
            (("403", "refuse"), "Le site refuse pour l'instant. Nouvel essai automatique ; si ça dure, ouvre le site dans Firefox."),
            (("à la main", "manuel", "toi-même"), "Cette action ne peut pas se faire automatiquement : fais-la sur le site (lien ci-dessous)."),
        ]:
            if any(m in e for m in motifs):
                return texte
        return "Erreur inattendue. Réessayer ; si elle revient, lance le test de la synchro (Réglages) et envoie le rapport."

    def erreurs(self):
        """Le journal des erreurs, en clair : ce qui coince par plateforme, les derniers échecs, les tests automatiques."""
        app, doc = self.stock.appareil, self.stock.doc or {}
        journal = doc.get("journal") or {}
        groupes = []
        for p, ech in (app.get("miroir_echecs") or {}).items():
            l = []
            for k, v in ech.items():
                parts = k.split("|")
                c = (journal.get(parts[1]) or {}).get("cle") if parts[0] in ("vu", "critique") and len(parts) > 1 else parts[-1]
                m = (self._meta(c) or {}) if c and ":" in c else {}
                l.append({"cle": k, "film": c if c and ":" in c else None, "titre": v.get("titre") or m.get("t") or k,
                          "erreur": v.get("erreur") or v.get("etat") or "", "n": v.get("n") or 1, "t": v.get("t"),
                          "lien": v.get("lien") or "", "que_faire": self.expliquer(v.get("erreur") or v.get("etat"))})
            if l:
                l.sort(key=lambda x: -(x.get("t") or 0))
                groupes.append({"p": p, "nom": miroir.PLATEFORMES.get(p, p), "r": l[:80], "total": len(l)})
        recents = [dict(e, que_faire=self.expliquer(e.get("erreur"))) for e in self.envois(400)["r"] if e.get("etat") == "echec"][:40]
        ext = app.get("extension_info") or {}
        return {"groupes": groupes, "recents": recents, "tests": list(reversed(app.get("tests_auto") or [])),
                "extension": {"vue": ext.get("t"), "version": ext.get("version"), "nav": ext.get("navigateur")},
                "refract": self.refract.etat.get("erreur") or ""}

    def envois(self, n=300):
        """L'historique des envois, du plus récent au plus ancien, avec le titre de chaque film."""
        doc = self.stock.doc or {}
        journal = doc.get("journal") or {}
        r = []
        for e in reversed((self.stock.appareil.get("historique_envois") or [])[-n:]):
            parts = e["cle"].split("|")
            c = (journal.get(parts[1]) or {}).get("cle") if parts[0] in ("vu", "critique") and len(parts) > 1 else parts[-1]
            m = (self._meta(c) or {}) if c and ":" in c else {}
            r.append(dict(e, sorte=parts[0], film=c if c and ":" in c else None, titre=e.get("titre") or m.get("t") or ""))
        return {"r": r}

    def a_faire_ext(self):
        doc = self.stock.doc
        if not doc:
            return {}
        r = {}
        for p in ("lb", "imdb"):
            if (self.stock.appareil.get("miroir_depart") or {}).get(p):
                echecs = (self.stock.appareil.get("miroir_echecs") or {}).get(p) or {}
                r[p] = miroir.operations(doc, p, self._meta, echecs, limite=0)["total"]   # sans les échecs en pause
        return r

    def _apres_compte(self):
        """Juste après une création ou une connexion : vérifie la clé Refract et prépare les plateformes."""
        app = self.stock.appareil
        if (app.get("refract") or {}).get("cle"):
            try:
                moi = self.refract.moi() or {}
                d = moi.get("data") or moi
                app["refract"]["nom"] = d.get("username") or d.get("name") or ""
                self.stock.sauver_appareil()
                if not (app.get("miroir_depart") or {}).get("rf"):
                    threading.Thread(target=self._depart_refract, daemon=True).start()
            except (ErreurHTTP, HorsLigne) as e:
                self.refract.etat["erreur"] = f"clé Refract : {e}"[:200]
        self.tmdb.assurer_metas(self.cles_utiles(amis=False))

    def _depart_refract(self):
        """Première connexion à Refract : sa watchlist entre dans Silencio, puis Silencio devient le maître."""
        try:
            presence, a_importer = self.refract.point_de_depart()
            if a_importer:
                self.stock.action("import", {"sections": {"watchlist": a_importer}, "libelle": "Import Refract"})
            # tout ce que Silencio contient déjà est considéré en place : seuls tes ajouts suivants partiront
            maintenant_ = time.time() + 1
            miroir.poser_depart_avant(self.stock, "rf", maintenant_, presence)
            self.stock.appareil.setdefault("miroir_depart", {})["rf"] = maintenant_
            self.stock.sauver_appareil()
            self.refract.passage()
            self.synchro.demander(3)
        except Exception as e:  # noqa: BLE001
            self.refract.etat["erreur"] = str(e)[:200]

    # ---- pages
    # ---- note moyenne Letterboxd : donnée par l'extension quand elle passe sur la fiche, sinon lue sur la page publique
    def _notes_lb(self):
        if not hasattr(self, "_cache_lb"):
            self._cache_lb = lire_json(os.path.join(config.DONNEES, "notes_letterboxd.json"), {}) or {}
        return self._cache_lb

    def poser_notes_lb(self, notes):
        self._gen_lb = getattr(self, "_gen_lb", 0) + 1
        c = self._notes_lb()
        for k, v in (notes or {}).items():
            if isinstance(v, (int, float)) and 0 < v <= 5:
                c[k if ":" in str(k) else f"m:{k}"] = [round(float(v), 2), time.time()]
        ecrire_json(os.path.join(config.DONNEES, "notes_letterboxd.json"), c)

    def note_letterboxd(self, cle):
        if not cle.startswith("m:"):
            return None
        c = self._notes_lb().get(cle)
        if c and time.time() - c[1] < 21 * 86400:
            return c[0]
        if not getattr(self, "_lb_essais", None):
            self._lb_essais = {}
        if time.time() - self._lb_essais.get(cle, 0) > 6 * 3600:
            self._lb_essais[cle] = time.time()
            threading.Thread(target=self._lire_note_lb, args=(cle,), daemon=True).start()
        return c[0] if c else None

    def _lire_note_lb(self, cle):
        try:
            html = requete(f"https://letterboxd.com/tmdb/{cle[2:]}/", brut=True, delai=15, entetes={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
                "Accept": "text/html", "Accept-Language": "fr,en;q=0.8"}).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001  (Cloudflare, hors ligne…)
            return
        m = re.search(r'"ratingValue"\s*:\s*([0-9.]+)', html) or re.search(r'twitter:data2" content="([0-9.]+) out of 5', html)
        if m:
            self.poser_notes_lb({cle: float(m.group(1))})

    def _fiche_hors_ligne(self, cle):
        """Sans réseau et sans fiche en cache : une fiche reconstruite depuis ce que Silencio garde sur l'appareil."""
        brut = lire_json(self.tmdb._f_meta(cle)) or {}
        m, pers = brut.get("m") or {}, brut.get("pers") or {}
        if not m:
            return None
        nom = lambda i: (pers.get(str(i)) or pers.get(i) or {}).get("n", "")
        tv = cle.startswith("t:")
        d = {"id": int(cle[2:]), "poster_path": m.get("af"), "backdrop_path": m.get("fd"), "genres": [{"id": g} for g in m.get("g") or []],
             "overview": "", "hors_ligne": True, "vote_average": m.get("vt") or 0, "vote_count": m.get("nv") or 0,
             "budget": m.get("b") or 0, "revenue": m.get("rc") or 0,
             "production_countries": [{"iso_3166_1": p} for p in m.get("p") or []]}
        cast = [{"id": i, "name": nom(i), "profile_path": (pers.get(str(i)) or {}).get("ph")} for i in m.get("ca") or []]
        crew = [{"id": i, "name": nom(i), "job": "Director"} for i in m.get("re") or []]
        if tv:
            d.update(name=m.get("t"), original_name=m.get("o"), first_air_date=m.get("ds"), created_by=crew,
                     aggregate_credits={"cast": cast, "crew": []}, number_of_episodes=m.get("ne"))
        else:
            d.update(title=m.get("t"), original_title=m.get("o"), release_date=m.get("ds"), runtime=m.get("r"),
                     credits={"cast": cast, "crew": crew})
        return d

    def titre(self, cle):
        try:
            d = self.tmdb.details(cle)
        except HorsLigne:
            d = self._fiche_hors_ligne(cle)
            if d is None:
                raise
        if d is None:
            return None
        meta = self._meta(cle) or {}
        n = imdb.note(meta.get("im"))
        if not d.get("overview"):
            try:
                d["overview_en"] = self.tmdb.synopsis_anglais(cle)
            except Exception:  # noqa: BLE001
                pass
        col = None
        if (d.get("belongs_to_collection") or {}).get("id"):
            try:
                col = self.tmdb.collection(d["belongs_to_collection"]["id"])
            except Exception:  # noqa: BLE001
                col = None
        amis = {}
        for i, a in self.stock.amis.items():
            t = (a.get("titres") or {}).get(cle)
            j = [e for e in _vivants(a.get("journal")).values() if e.get("cle") == cle]
            w = (a.get("watchlist") or {}).get(cle)
            if (t and not t.get("x")) or j or (w and not w.get("x")):
                amis[i] = {"nom": (a.get("profil") or {}).get("nom", i), "note": (t or {}).get("note"),
                           "coeur": (t or {}).get("coeur"), "vu": bool((t or {}).get("vu") or j),
                           "watchlist": bool(w and not w.get("x")),
                           "critiques": [{"date": e.get("date"), "note": e.get("note"), "texte": e.get("critique")}
                                         for e in sorted(j, key=lambda e: e.get("date", ""), reverse=True)
                                         if e.get("critique")]}
        return {"d": d, "meta": meta, "imdb": n, "collection": col, "amis": amis, "letterboxd": self.note_letterboxd(cle),
                "fournisseurs": ((d.get("watch/providers") or {}).get("results") or {}).get(config.REGION) or {}}

    # ---- un lien IMDb, Letterboxd ou TMDB ouvert dans Silencio
    def ouvrir(self, url, tmdb_id=""):
        url = (url or "").strip()
        if tmdb_id and str(tmdb_id).isdigit():
            return {"cle": f"m:{int(tmdb_id)}"}
        m = re.search(r"themoviedb\.org/(movie|tv)/(\d+)", url)
        if m:
            return {"cle": f"{'m' if m.group(1) == 'movie' else 't'}:{m.group(2)}"}
        m = re.search(r"\b(tt\d{6,10})\b", url)
        if m:
            try:
                c = self.tmdb.trouver_imdb(m.group(1))
                if c:
                    return {"cle": c}
            except Exception:  # noqa: BLE001
                pass
            return {"recherche": m.group(1)}
        m = re.search(r"(letterboxd\.com/(?:[\w.-]+/)?film/[\w-]+|boxd\.it/\w+)", url)
        if m:
            page = "https://" + m.group(1).rstrip("/") + "/"
            try:
                html = requete(page, entetes={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
                                              "Accept": "text/html"}, brut=True, delai=12).decode("utf-8", "replace")
                t = re.search(r"themoviedb\.org/(movie|tv)/(\d+)", html)
                if t:
                    return {"cle": f"{'m' if t.group(1) == 'movie' else 't'}:{t.group(2)}"}
            except Exception:  # noqa: BLE001
                pass
            slug = re.search(r"film/([\w-]+)", m.group(1))
            if slug:
                mots = slug.group(1)
                an = re.search(r"-(\d{4})$", mots)
                titre = re.sub(r"-(\d{4})$", "", mots).replace("-", " ")
                try:
                    res = self.tmdb.recherche_film(titre, int(an.group(1)) if an else None)
                    if res:
                        return {"cle": f"m:{res[0]['id']}"}
                except Exception:  # noqa: BLE001
                    pass
                return {"recherche": titre}
        return {"recherche": url[:120]}

    # ---- fiche enrichie : anecdotes (IMDb) et films similaires par critère précis
    GQL_IMDB = os.environ.get("SILENCIO_IMDB_GQL") or "https://api.graphql.imdb.com/"

    def recherche_tolerante(self, q, page=1):
        """Recherche TMDB qui pardonne les fautes : si peu de résultats, on cherche par débuts de mots
        et on garde ce qui ressemble assez à ce qui a été tapé (« mulolland drve » → Mulholland Drive)."""
        import difflib
        import unicodedata
        r = self.tmdb.recherche(q, page)
        if page != 1:
            return r
        # v54 : d'abord tes titres et les personnes connues (vus, watchlist, amis…), en pardonnant fautes de frappe et
        # accents, dans le titre français comme dans le titre original (« mulholand », « kubrik », « amelie »)
        try:
            locaux = self.recherche_locale(q)
        except Exception:  # noqa: BLE001
            locaux = []
        if locaux:
            deja = {(x.get("media_type"), x.get("id")) for _, x in locaux}
            forts = [x for sc, x in locaux if sc >= 0.86]
            faibles = [x for sc, x in locaux if sc < 0.86]
            r = forts + [x for x in r if (x.get("media_type"), x.get("id")) not in deja] + faibles
        if len(r) >= 3 or len(q.strip()) < 4:
            return r
        n = lambda s: re.sub(r"[^a-z0-9 ]", "", unicodedata.normalize("NFD", (s or "").lower()).encode("ascii", "ignore").decode())  # noqa: E731
        qq = n(q)
        mots = sorted({m for m in qq.split() if len(m) >= 4}, key=len, reverse=True)[:2]
        vus, plus = {(x.get("media_type"), x.get("id")) for x in r}, []
        for m in mots:
            for k in (4, 3):
                try:
                    lot = self.tmdb.recherche(m[:k])
                except Exception:  # noqa: BLE001
                    continue
                for x in lot:
                    cle = (x.get("media_type"), x.get("id"))
                    if cle in vus:
                        continue
                    noms = [n(x.get(c)) for c in ("title", "original_title", "name", "original_name") if x.get(c)]
                    sim = max((difflib.SequenceMatcher(None, qq, nm).ratio() for nm in noms), default=0)
                    if sim >= 0.6:
                        vus.add(cle)
                        plus.append((sim, x.get("popularity") or 0, x))
        plus.sort(key=lambda t: (-round(t[0], 1), -t[1]))
        return r + [x for _, _, x in plus[:12]]

    def recherche_locale(self, q, maxi=8):
        """Titres et personnes déjà connus de Silencio qui ressemblent à q : [(score, résultat au format TMDB)]."""
        import difflib
        import unicodedata
        n = lambda s: re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", unicodedata.normalize("NFD", (s or "").lower()).encode("ascii", "ignore").decode())).strip()  # noqa: E731
        qq = n(q)
        if len(qq) < 3:
            return []
        mq = qq.split()

        tri = lambda s: {s[i:i + 3] for i in range(max(1, len(s) - 2))}  # noqa: E731
        tq = set().union(*(tri(f" {w} ") for w in mq))

        def score(nm):
            if not nm or not (tq & tri(f" {nm} ")):
                return 0
            if nm == qq:
                return 1.0
            if nm.startswith(qq) or f" {qq}" in f" {nm}":
                return 0.95
            mots = nm.split()
            # chaque mot tapé retrouve son meilleur mot dans le nom (tolère une ou deux fautes)
            par_mot = [max((difflib.SequenceMatcher(None, w, x).ratio() if abs(len(w) - len(x)) <= 3 else 0) for x in mots) for w in mq]
            moy = sum(par_mot) / len(par_mot)
            glob = difflib.SequenceMatcher(None, qq, nm).ratio()
            return max(glob, moy * 0.97 if min(par_mot) >= 0.7 else 0)
        idx = getattr(self, "_idx_recherche", None)
        if not idx or time.time() - idx[0] > 600 or idx[2] != len(self.pers):
            titres = []
            for c in self.cles_utiles():
                m = self._meta(c)
                if m and (m.get("t") or m.get("o")):
                    titres.append((c, m, n(m.get("t")), n(m.get("o"))))
            pers = [(pid, p, n(p.get("n"))) for pid, p in list(self.pers.items()) if isinstance(p, dict) and p.get("n")]
            idx = self._idx_recherche = (time.time(), titres, len(self.pers), pers)
        vus = {k for k, t in _vivants((self.stock.doc or {}).get("titres")).items() if t.get("vu") or t.get("note") is not None}
        res = []
        for c, m, nt, no in idx[1]:
            sc = max(score(nt), score(no) if no != nt else 0)
            if sc >= 0.78:
                tv = c[0] == "t"
                res.append((sc + (0.02 if c in vus else 0), {"media_type": "tv" if tv else "movie", "id": int(c[2:]), ("name" if tv else "title"): m.get("t"),
                            ("original_name" if tv else "original_title"): m.get("o"), "poster_path": m.get("af"),
                            ("first_air_date" if tv else "release_date"): m.get("ds") or "", "vote_average": m.get("vt") or 0, "popularity": m.get("pop") or 0}))
        for pid, p, nn in idx[3]:
            sc = score(nn)
            if sc >= 0.8:
                res.append((sc, {"media_type": "person", "id": int(pid), "name": p.get("n"), "profile_path": p.get("ph"), "known_for": []}))
        res.sort(key=lambda t: -t[0])
        return res[:maxi]

    def precharger_hors_ligne(self, maxi=40):
        """Sur le téléphone : les fiches de ta watchlist et de tes listes sont gardées sur l'appareil à l'avance,
        pour les consulter sans réseau (quelques-unes à chaque passage, sans gêner)."""
        doc = self.stock.doc or {}
        cles = list((doc.get("watchlist") or {}).keys())
        for l in (doc.get("listes") or {}).values():
            if isinstance(l, dict) and not l.get("x"):
                cles += list(l.get("items") or [])
        fait = 0
        for c in dict.fromkeys(cles):
            if fait >= maxi or not re.fullmatch(r"[mt]:\d+", c or ""):
                continue
            try:
                self.tmdb.details(c)                 # en cache disque ; hors ligne, la dernière version connue
                fait += 1
            except Exception:  # noqa: BLE001
                return fait
            time.sleep(0.4)
        return fait

    def veille_amis(self):
        """Demandes d'ami reçues ou acceptées, et films qu'un ami a vus « avec toi » : une notification chacun."""
        if not self.stock.doc:
            return
        app = self.stock.appareil
        vus = app.setdefault("amis_vus", {"recues": [], "acceptees": [], "avec": []})
        st = cercle.statut(self)
        nom = lambda p: ((self.stock.amis.get(p) or {}).get("profil") or {}).get("nom") or p  # noqa: E731
        change = False
        for p, e in st.items():
            if e == "recue" and p not in vus["recues"]:
                self.notifs.ajouter(f"ami:demande:{p}", "ami", f"{nom(p)} veut être ton ami", "Accepte dans Amis", "#/amis")
                vus["recues"].append(p)
                change = True
            if e == "ami" and p in (cercle.liste_de(self.stock.doc) or []) and p not in vus["acceptees"]:
                if cercle.liste_de(self.stock.amis.get(p)) is not None:
                    self.notifs.ajouter(f"ami:ok:{p}", "ami", f"{nom(p)} et toi êtes amis", "", f"#/profil/{p}")
                vus["acceptees"].append(p)
                change = True
        for a in self.avec_toi():
            if a["id"] not in vus["avec"]:
                meta = self._meta(a["cle"]) or {}
                self.notifs.ajouter(f"ami:avec:{a['id']}", "ami", f"{a['nom']} a vu {meta.get('t') or 'un film'} avec toi",
                                    "Ajoute-le à ton journal en un geste", "#/", meta.get("af"))
                vus["avec"].append(a["id"])
                change = True
        if change:
            vus["avec"] = vus["avec"][-300:]
            self.stock.sauver_appareil()

    def avec_toi(self):
        """Les visionnages de tes amis où tu es noté « avec », absents de ton journal (90 derniers jours)."""
        if not self.stock.doc:
            return []
        moi = self.stock.pid
        mien = {(e.get("cle"), e.get("date")) for e in (self.stock.doc.get("journal") or {}).values() if isinstance(e, dict) and not e.get("x")}
        ignores = set(self.stock.appareil.get("avec_ignores") or [])
        limite = time.strftime("%Y-%m-%d", time.localtime(time.time() - 90 * 86400))
        res = []
        for pid, doc in cercle.mes_amis(self).items():
            for jid, e in (doc.get("journal") or {}).items():
                if not isinstance(e, dict) or e.get("x") or moi not in (e.get("avec") or []) or (e.get("date") or "") < limite:
                    continue
                i = f"{pid}:{jid}"
                if (e.get("cle"), e.get("date")) in mien or i in ignores:
                    continue
                res.append({"id": i, "pid": pid, "nom": ((doc.get("profil") or {}).get("nom") or pid), "cle": e.get("cle"),
                            "date": e.get("date"), "ou": e.get("ou"), "version": e.get("version")})
        return sorted(res, key=lambda x: x["date"] or "", reverse=True)[:20]

    def sauvegarde_hebdo(self):
        """Sur le PC, une fois par semaine : l'export complet (tableaux + sauvegarde JSON) dans donnees/sauvegardes,
        les 8 dernières gardées."""
        if self.est_android() or not self.stock.doc:
            return None
        dossier = os.path.join(config.DONNEES, "sauvegardes")          # gardé à chaque nouvelle version, jamais publié
        os.makedirs(dossier, exist_ok=True)
        deja = sorted(f for f in os.listdir(dossier) if f.startswith("silencio-") and f.endswith(".zip"))
        if deja and time.time() - os.path.getmtime(os.path.join(dossier, deja[-1])) < 7 * 86400:
            return None
        doc = self.stock.doc
        metas = {c: (self._meta(c) or {}) for c in self.cles_utiles(amis=False)}
        noms = {i: (d.get("profil") or {}).get("nom") or i for i, d in self.stock.amis.items()}
        f = os.path.join(dossier, f"silencio-{time.strftime('%Y-%m-%d')}.zip")
        with open(f + ".tmp", "wb") as sortie:
            sortie.write(imports.export_complet(doc, metas, noms))
        os.replace(f + ".tmp", f)
        for vieux in deja[:-7]:
            try:
                os.remove(os.path.join(dossier, vieux))
            except OSError:
                pass
        return f

    def importer_refract(self, forcer=False):
        """v46 : pour qui utilise surtout Refract (réglage « Refract est mon appli principale ») : ses films vus et ses
        notes Refract arrivent dans Silencio, toutes les 6 heures. Ce qui vient de Refract n'y est pas renvoyé."""
        app = self.stock.appareil
        reg = ((self.stock.doc or {}).get("profil") or {}).get("reglages") or {}
        if not self.refract.cle or not reg.get("refract_principal") or not self.stock.doc:
            return {"ok": False, "raison": "inactif"}
        if not forcer and time.time() - app.get("refract_import_t", 0) < 6 * 3600:
            return {"ok": True, "attente": True}
        app["refract_import_t"] = time.time()
        try:
            items = self.refract.bibliotheque()
        except (ValueError, HorsLigne, ErreurHTTP) as e:
            app["refract_import_err"] = str(e)[:200]
            self.stock.sauver_appareil()
            return {"ok": False, "erreur": app["refract_import_err"]}
        memo = app.setdefault("refract_import", {})
        doc = self.stock.doc
        deja = {(e.get("cle"), e.get("date")) for e in _vivants(doc.get("journal")).values()}
        titres, journal, changes = {}, {}, []
        for cle, note, date in items:
            if memo.get(cle) == [note, date]:
                continue
            t = self.stock.titre(cle)
            if cle in memo and note is not None and t.get("note") is not None and note != t.get("note"):
                changes.append((cle, note))                  # la note a changé sur Refract depuis le dernier import
            elif not t.get("vu") or (note is not None and t.get("note") is None):
                titres[cle] = {"vu": True, **({"note": note} if note is not None else {})}
            if date and (cle, date) not in deja:
                jid = "rf" + hashlib.sha1(f"{cle}|{date}".encode()).hexdigest()[:10]
                journal[jid] = {"cle": cle, "date": date, "revision": bool(t.get("vu")), **({"note": note} if note is not None else {})}
                titres.setdefault(cle, {"vu": True})
            memo[cle] = [note, date]
        if titres or journal:
            self.stock.action("import", {"sections": {"titres": titres, "journal": journal},
                                         "libelle": f"Refract : {len(titres)} film{'s' if len(titres) > 1 else ''}"})
        for cle, note in changes:
            self.stock.action("titre", {"cle": cle, "champs": {"note": note}, "libelle": "Note venue de Refract"})
        # ce qui vient de Refract y est déjà : rien ne repart (pas de visionnage en double)
        voulu = miroir.souhaite(self.stock.doc, "rf")
        cles = set(titres) | {c for c, _ in changes}
        pose = {f"rf|{k}": v for k, v in voulu.items()
                if (k.startswith("vu|") and k[3:] in journal) or (k.startswith("note|") and k[5:] in cles)}
        if pose:
            self.stock.poser_miroirs(pose)
        app.pop("refract_import_err", None)
        app["refract_import_n"] = len(items)
        self.stock.sauver_appareil()
        self.synchro.demander(5)
        return {"ok": True, "films": len(titres), "journal": len(journal), "notes": len(changes)}

    def fil_refract(self, forcer=False):
        """Le fil de tes amis Refract (relu au plus toutes les heures). Chaque lecture enrichit une archive
        film → amis → note, gardée sans limite : les fiches montrent ainsi les notes Refract même anciennes."""
        f = os.path.join(config.CACHE, f"refract_fil_{self.stock.pid}.json")
        c = lire_json(f, {}) or {}
        if forcer or time.time() - c.get("t", 0) > 3600:
            try:
                c = {"t": time.time(), **self.refract.fil_amis()}
            except (HorsLigne, ErreurHTTP, ValueError) as e:
                c = {"t": time.time() - 3000, "indispo": True, "erreur": str(e)[:200]}
            os.makedirs(os.path.dirname(f), exist_ok=True)
            ecrire_json(f, c)
            if c.get("items"):
                fa = os.path.join(config.CACHE, f"refract_archive_{self.stock.pid}.json")
                a = lire_json(fa, {}) or {}
                for x in c["items"]:
                    if x.get("tmdb") and (x.get("u") or x.get("nom")):
                        a.setdefault(x["tmdb"], {})[x.get("u") or x.get("nom")] = {k: x.get(k) for k in ("nom", "avatar", "note", "coeur", "critique", "quand")}
                ecrire_json(fa, a)
        return c

    def avec_refract(self, r, cle):
        """Ajoute aux amis Letterboxd d'un film ceux de Refract (archive de leur fil), pour une fiche complète."""
        a = lire_json(os.path.join(config.CACHE, f"refract_archive_{self.stock.pid}.json"), {}) or {}
        c = lire_json(os.path.join(config.CACHE, f"refract_fil_{self.stock.pid}.json"), {}) or {}
        for x in c.get("items") or []:                       # le fil récent, au cas où l'archive n'a pas encore été écrite
            if x.get("tmdb") == cle[2:]:
                a.setdefault(cle[2:], {}).setdefault(x.get("u") or x.get("nom"), x)
        deja = {(x.get("nom") or "").lower() for x in r.get("amis") or []}
        plus = []
        for u, x in (a.get(cle[2:]) or {}).items():
            if (x.get("nom") or "").lower() not in deja:
                deja.add((x.get("nom") or "").lower())
                plus.append({"u": u, "nom": x.get("nom"), "avatar": x.get("avatar"), "note": x.get("note"),
                             "coeur": x.get("coeur"), "critique": bool(x.get("critique")), "source": "refract"})
        if plus:
            r = dict(r, amis=list(r.get("amis") or []) + plus, indispo=False)
        return r

    def anecdotes(self, cle):
        """Les anecdotes IMDb d'un titre (sans divulgâchage), gardées 30 jours."""
        im = (self._meta(cle) or {}).get("im")
        if not im:
            try:
                im = (self.tmdb.details(cle) or {}).get("external_ids", {}).get("imdb_id")
            except Exception:  # noqa: BLE001
                im = None
        if not im:
            return {"r": [], "imdb": None}
        f = os.path.join(config.CACHE, "anecdotes", im + ".json")
        cache = lire_json(f)
        if cache and time.time() - cache.get("t", 0) < 30 * 86400:
            # v39 : une traduction ratée une fois est retentée (au plus toutes les 6 h), pour des fiches toujours en français
            sans = [a for a in cache["r"] if not a.get("vo")]
            if sans and time.time() - cache.get("tr", 0) > 6 * 3600:
                cache["tr"] = time.time()
                try:
                    for a, t in zip(sans, traduction.traduire([a["texte"] for a in sans])):
                        if t != a["texte"]:
                            a["vo"], a["texte"] = a["texte"], t
                except Exception:  # noqa: BLE001
                    pass
                ecrire_json(f, cache)
            return {"r": cache["r"], "imdb": im}
        requetes = [
            ("query T($id: ID!) { title(id: $id) { trivia(first: 25, filter: {spoilers: EXCLUDE_SPOILERS}) "
             "{ edges { node { text { plainText } interestScore { usersInterested usersVoted } } } } } }"),
            "query T($id: ID!) { title(id: $id) { trivia(first: 25) { edges { node { text { plainText } } } } } }",
        ]
        r = None
        for q in requetes:
            try:
                d = requete(self.GQL_IMDB, "POST", corps={"query": q, "variables": {"id": im}},
                            entetes={"Accept": "application/json", "x-imdb-client-name": "imdb-web-next-localized",
                                     "x-imdb-user-language": "fr-FR", "x-imdb-user-country": "FR"}, delai=15)
            except (HorsLigne, ErreurHTTP, ValueError):
                if cache:
                    return {"r": cache["r"], "imdb": im}
                return {"r": [], "imdb": im, "erreur": "IMDb injoignable"}
            aretes = ((((d or {}).get("data") or {}).get("title") or {}).get("trivia") or {}).get("edges")
            if aretes is not None:
                r = []
                for a in aretes:
                    n = a.get("node") or {}
                    texte = ((n.get("text") or {}).get("plainText") or "").strip()
                    score = n.get("interestScore") or {}
                    if texte:
                        r.append({"texte": texte[:900], "interet": score.get("usersInterested") or 0, "votes": score.get("usersVoted") or 0})
                r.sort(key=lambda x: -x["interet"])
                break
        if r is None:
            return {"r": [], "imdb": im, "erreur": "anecdotes illisibles"}
        r = r[:15]
        try:                                       # traduites en français (le texte d'origine reste disponible)
            fr = traduction.traduire([a["texte"] for a in r])
            for a, t in zip(r, fr):
                if t != a["texte"]:
                    a["vo"], a["texte"] = a["texte"], t
        except Exception:  # noqa: BLE001
            pass
        os.makedirs(os.path.dirname(f), exist_ok=True)
        ecrire_json(f, {"t": time.time(), "r": r})
        return {"r": r, "imdb": im}

    SIMILAIRES = {"real": ("Director",), "image": ("Director of Photography",), "musique": ("Original Music Composer", "Music"),
                  "scen": ("Screenplay", "Writer", "Novel"), "montage": ("Editor",), "decors": ("Production Design",),
                  "acteurs": ()}

    def similaires(self, cle, par):
        """Autres films de la même personne pour un critère précis (même chef op, même compositeur…), ou mêmes thèmes."""
        d = self.tmdb.details(cle) or {}
        tv = cle.startswith("t:")
        exclus = {cle} | {c for c, t in _vivants((self.stock.doc or {}).get("titres")).items() if t.get("vu")}
        sortie = []
        if par == "themes":
            mc = [k["id"] for k in ((d.get("keywords") or {}).get("keywords") or (d.get("keywords") or {}).get("results") or [])][:6]
            if not mc:
                return {"r": [], "qui": []}
            res = self.tmdb.get(f"/discover/{'tv' if tv else 'movie'}", ttl=7 * 86400, with_keywords="|".join(map(str, mc)),
                                sort_by="vote_count.desc").get("results") or []
            for f in res:
                c = cle_titre("t" if tv else "m", f["id"])
                if c in exclus:
                    continue
                sortie.append(dict(self._resume(f, tv), raison="mêmes thèmes"))
            return {"r": sortie[:20], "qui": []}
        jobs = self.SIMILAIRES.get(par)
        if jobs is None:
            raise ValueError("Critère inconnu.")
        cr = d.get("aggregate_credits" if tv else "credits") or {}
        if par == "acteurs":
            gens = [(p["id"], p["name"], "acteur") for p in (cr.get("cast") or [])[:4]]
        else:
            equipe = cr.get("crew") or []
            if tv:
                equipe = [dict(c, job=j.get("job")) for c in equipe for j in (c.get("jobs") or [])]
            if par == "real" and tv:
                gens = [(p["id"], p["name"], "création") for p in d.get("created_by") or []]
            else:
                gens = list({p["id"]: (p["id"], p["name"], p.get("job")) for p in equipe if p.get("job") in jobs}.values())[:3]
        vus = set()
        for pid, nom, job in gens:
            try:
                credits = (self.tmdb.personne(pid) or {}).get("combined_credits") or {}
            except Exception:  # noqa: BLE001
                continue
            roles = credits.get("cast") if par == "acteurs" else [x for x in credits.get("crew") or [] if x.get("job") in jobs]
            for f in roles or []:
                if f.get("media_type") not in ("movie", "tv"):
                    continue
                c = cle_titre("t" if f["media_type"] == "tv" else "m", f["id"])
                if c in exclus or c in vus:
                    continue
                vus.add(c)
                sortie.append(dict(self._resume(f, f["media_type"] == "tv"), raison=nom, score=(f.get("vote_count") or 0)))
        sortie.sort(key=lambda x: -x.pop("score", 0))
        return {"r": sortie[:24], "qui": [n for _, n, _ in gens]}

    @staticmethod
    def _resume(f, tv):
        date = f.get("first_air_date" if tv else "release_date") or ""
        return {"cle": cle_titre("t" if tv else "m", f["id"]), "t": f.get("name" if tv else "title") or "",
                "o": f.get("original_name" if tv else "original_title") or "", "ds": date, "af": f.get("poster_path"),
                "vt": f.get("vote_average") or 0}

    def personne(self, pid):
        d = self.tmdb.personne(pid)
        if d is None:
            return None
        credits = d.get("combined_credits") or {}
        pop = {}
        for r in (credits.get("cast") or []) + (credits.get("crew") or []):
            if r.get("media_type") == "movie" or (r.get("media_type") == "tv" and r.get("episode_count", 0) >= 3):
                c = cle_titre("t" if r.get("media_type") == "tv" else "m", r["id"])
                pop[c] = max(pop.get(c, 0), r.get("popularity") or 0)
        cles = list(pop)
        self.tmdb.assurer_metas(sorted(cles, key=lambda c: -pop[c])[:250])
        fmts = {}
        for c in cles:
            m = self._meta(c)
            if m:
                fmts[c] = {"fmt": m.get("fmt"), "r": m.get("r")}
        return {"d": d, "formats": fmts}

    def filmos(self, ids):
        """Pour chaque personne : ses titres (avec leur format si connu), pour la complétion des filmographies."""
        res = {}
        for pid in ids[:80]:
            try:
                cr = self.tmdb.credits_personne(pid)
            except Exception:  # noqa: BLE001
                continue
            titres = {}
            for r in (cr.get("cast") or []):
                if r.get("media_type") == "movie":
                    titres.setdefault(cle_titre("m", r["id"]), set()).add("acteur")
            for r in (cr.get("crew") or []):
                if r.get("media_type") == "movie":
                    k = config.METIERS.get(r.get("job"))
                    if k:
                        titres.setdefault(cle_titre("m", r["id"]), set()).add(k)
            self.tmdb.assurer_metas(list(titres)[:250])
            res[pid] = [[c, sorted(r), (self._meta(c) or {}).get("fmt"), (self._meta(c) or {}).get("ds", "")]
                        for c, r in titres.items()]
        return res

    def cinemas(self, q):
        """Cinémas (OpenStreetMap / Nominatim) dont le nom contient q, en France."""
        q = (q or "").strip()
        if len(q) < 2:
            return []
        cle = q.lower()
        cache = self.stock.appareil.setdefault("cache_cinemas", {})
        if cle in cache:
            return cache[cle]
        with self._verrou_osm:                       # règle d'OpenStreetMap : une requête par seconde au plus
            attente = 1.1 - (time.time() - self._osm_dernier)
            if attente > 0:
                time.sleep(attente)
            self._osm_dernier = time.time()
            d = requete(config.NOMINATIM, params={"q": f"cinéma {q}", "format": "jsonv2", "countrycodes": "fr",
                                                  "limit": 10, "addressdetails": 1}, delai=15)
        res = []
        for x in d:
            if x.get("type") != "cinema" and x.get("category") != "amenity":
                continue
            a = x.get("address") or {}
            nom = x.get("name") or (x.get("display_name") or "").split(",")[0]
            ville = a.get("city") or a.get("town") or a.get("village") or a.get("municipality") or ""
            if nom and {"nom": nom, "ville": ville} not in res:
                res.append({"nom": nom, "ville": ville})
        cache[cle] = res
        if len(cache) > 300:
            cache.pop(next(iter(cache)))
        self.stock.sauver_appareil()
        return res

    def anniversaires(self, jours=7):
        """Les personnes vues dans au moins deux de tes titres (réalisation ou premiers rôles) qui fêtent leur
        anniversaire dans les jours qui viennent."""
        compte = {}
        for c in self.cles_utiles(amis=False):
            t = (self.stock.doc.get("titres") or {}).get(c) or {}
            if t.get("x") or not t.get("vu"):
                continue
            m = self._meta(c) or {}
            for p in set((m.get("re") or []) + (m.get("ca") or [])[:4]):
                compte.setdefault(p, []).append(c)
        candidats = sorted((p for p, l in compte.items() if len(l) >= 2), key=lambda p: -len(compte[p]))[:300]
        auj = time.localtime()
        prochains = {time.strftime("%m-%d", time.localtime(time.time() + i * 86400)): i for i in range(jours)}
        res, manquants = [], []
        for p in candidats:
            d = self.tmdb.get(f"/person/{p}", ttl=120 * 86400) if self._personne_en_cache(p) else None
            if d is None:
                manquants.append(p)
                continue
            b = d.get("birthday") or ""
            if len(b) == 10 and b[5:] in prochains:
                res.append({"id": p, "nom": d.get("name"), "photo": d.get("profile_path"), "dans": prochains[b[5:]],
                            "age": auj.tm_year - int(b[:4]), "deces": d.get("deathday"), "nb": len(compte[p]),
                            "titres": compte[p][:3]})
        if manquants:                                 # fiches téléchargées en arrière-plan, pour la prochaine fois
            self.img_pool.submit(lambda l=manquants[:60]: [self.tmdb.get(f"/person/{x}", ttl=120 * 86400) for x in l])
        return sorted(res, key=lambda x: (x["dans"], -x["nb"]))

    def _personne_en_cache(self, pid):
        import hashlib
        params = {"language": config.LANGUE}
        cle = hashlib.sha1((f"/person/{pid}" + json.dumps(params, sort_keys=True)).encode()).hexdigest()
        return os.path.exists(os.path.join(self.tmdb.dossier, cle[:2], cle + ".json"))

    def dispo(self):
        """Pour chaque titre de ta watchlist : les plateformes d'abonnement (identifiants TMDB) en France."""
        wl = list(_vivants((self.stock.doc or {}).get("watchlist")))[:300]

        def un(c):
            try:
                f = self.tmdb.fournisseurs(c)
                return c, [p["provider_id"] for p in f.get("flatrate") or []]
            except Exception:  # noqa: BLE001
                return c, None
        with ThreadPoolExecutor(max_workers=6) as ex:
            return {c: l for c, l in ex.map(un, wl) if l is not None}

    def _index_vus(self):
        """Tes titres vus, retrouvables par identifiant IMDb ou par titre + année (pour les Top 250)."""
        doc = self.stock.doc or {}
        par_im, par_titre = {}, {}
        for c, t in _vivants(doc.get("titres")).items():
            if not (t.get("vu") or t.get("note") is not None) or not c.startswith("m:"):
                continue
            m = self._meta(c) or {}
            if m.get("im"):
                par_im[m["im"]] = c
            for x in (m.get("t"), m.get("o")):
                if x:
                    par_titre[(normal_titre(x), m.get("a"))] = c
        return par_im, par_titre

    # ---- note prédite, durées et compléments des affiches, nettoyage
    def _meta_ir(self, cle):
        m = self._meta(cle)
        if not m:
            return None
        n = imdb.note(m.get("im"))
        if n:
            m = dict(m, ir=n[0], iv=n[1])
        lb = self._notes_lb().get(cle)
        return dict(m, lb=lb[0]) if lb else m

    def _prix_films(self):
        """({clé: [prix gagnés]}, {clé: [nominations]}) d'après Wikidata (gardés 30 jours, lus en arrière-plan)."""
        memo = getattr(self, "_prix_memo", None)
        if memo is not None and time.time() - memo[0] < 86400:
            return memo[1], memo[2]
        if not getattr(self, "_prix_en_cours", False):
            self._prix_en_cours = True

            def lire():
                gagnes, noms = {}, {}
                try:
                    for code in config.PRIX:
                        try:
                            for f in wiki.palmares(code)["films"]:
                                gagnes.setdefault(f["cle"], []).append(code)
                        except Exception:  # noqa: BLE001  (hors ligne : on fera sans ce prix)
                            pass
                        try:
                            for f in wiki.nominations(code)["films"]:
                                if code not in noms.setdefault(f["cle"], []):
                                    noms[f["cle"]].append(code)
                        except Exception:  # noqa: BLE001
                            pass
                    self._prix_memo = (time.time(), gagnes, noms)
                finally:
                    self._prix_en_cours = False
            threading.Thread(target=lire, daemon=True).start()
        return (memo[1], memo[2]) if memo else ({}, {})

    def _amis_notes(self):
        """Les notes de tes amis (sur 10) : Silencio, et Letterboxd (ce que l'extension a lu : pages des films, fil)."""
        res = {}
        for pid, d in (self.stock.amis or {}).items():
            nts = {c: t["note"] for c, t in _vivants(d.get("titres")).items() if t.get("note") is not None}
            if nts:
                res["s:" + pid] = {"nom": ((d.get("profil") or {}).get("nom") or pid), "notes": nts}
        try:
            a = self.amis
            for c, f in a.films.items():
                for x in f.get("amis") or []:
                    if x.get("u") and x.get("note"):
                        e = res.setdefault("lb:" + x["u"], {"nom": x.get("nom") or x["u"], "notes": {}})
                        e["notes"][c] = x["note"] * 2
            for x in a.fil.get("items") or []:
                if x.get("u") and x.get("note") and x.get("tmdb"):
                    e = res.setdefault("lb:" + x["u"], {"nom": x.get("nom") or x["u"], "notes": {}})
                    e["notes"].setdefault("m:" + str(x["tmdb"]), x["note"] * 2)
            # toutes leurs notes (lues par l'extension, page par page), reliées à TMDB
            for u, d in (a.notes or {}).items():
                e = res.setdefault("lb:" + u, {"nom": d.get("nom") or u, "notes": {}})
                for x in d.get("items") or []:
                    c = a.slugs.get(x["slug"])
                    if c:
                        e["notes"].setdefault(c, float(x["note"]) * 2)
            for u, d in (getattr(a, "notes_c", None) or {}).items():         # (téléphone) reçu du PC
                e = res.setdefault("lb:" + u, {"nom": d.get("nom") or u, "notes": {}})
                for c, n in (d.get("n") or {}).items():
                    e["notes"].setdefault(c, float(n) * 2)
        except Exception:  # noqa: BLE001
            pass
        return res

    # ---- note prédite v3 : entrées, IA lourde (PC) / légère (téléphone), recommandations externes
    @staticmethod
    def est_android():
        return hasattr(sys, "getandroidapilevel") or bool(os.environ.get("ANDROID_ROOT") or os.environ.get("ANDROID_DATA"))

    def f_ia(self):
        return os.path.join(config.CACHE, f"ia_{self.stock.pid or 'local'}.json")

    def _f_recos_ext(self):
        return os.path.join(config.CACHE, f"recos_ext_{self.stock.pid or 'local'}.json")

    def _entrees_modele(self):
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        notes = {c: t["note"] for c, t in titres.items() if t.get("note") is not None}
        metas = {c: m for c in notes for m in [self._meta_ir(c)] if m}
        details = {c: t["detail"] for c, t in titres.items() if c in notes and isinstance(t.get("detail"), dict)}
        dates = {}
        for e in _vivants(doc.get("journal")).values():
            if e.get("cle") in notes and (e.get("date") or "") > dates.get(e["cle"], ""):
                dates[e["cle"]] = e["date"]
        # tes duels : victoires − défaites, rapportées au nombre de matchs
        bilan = {}
        for d in _vivants(doc.get("duels")).values():
            for comp in d.get("c") or []:
                if len(comp) >= 2:
                    a, b = comp[0], comp[1]
                    if len(comp) > 2 and comp[2]:
                        continue
                    bilan.setdefault(a, [0, 0])[0] += 1
                    bilan.setdefault(b, [0, 0])[1] += 1
        duels = {c: 2.0 * (v - d_) / (v + d_ + 2) for c, (v, d_) in bilan.items()}
        recos = {c: [tuple(x) for x in l] for c, l in (lire_json(self._f_recos_ext()) or {}).get("r", {}).items()}
        prix, noms = self._prix_films()
        coeurs = {c: True for c, t in titres.items() if t.get("coeur")}
        etoiles = {str(pid): f.get("niveau", 3) for pid, f in _vivants(doc.get("favoris")).items()}
        themes_ok = {str(i) for i, nom in self.mc.items() if prediction.theme_ok(nom)}
        conseils = {c: t["conseils"] for c, t in titres.items() if t.get("conseils")}
        for c, w in _vivants(doc.get("watchlist")).items():
            l = w.get("conseils") or ([w["conseil"]] if w.get("conseil") else [])
            if l:
                conseils[c] = l
        amis = self._amis_notes()
        # v50 : les fiches (déjà en cache) des films notés par tes amis et tes suivis, pour mesurer leurs goûts par genre
        metas_ext, n = {}, 0
        for e in amis.values():
            for c in e.get("notes") or {}:
                if c in metas or c in metas_ext or n >= 6000:
                    continue
                n += 1
                m = self._meta(c)
                if m:
                    metas_ext[c] = m
        regl = (doc.get("profil") or {}).get("reglages") or {}
        return dict(notes=notes, metas=metas, details=details, amis=amis, prix=prix, noms=noms,
                    dates=dates, duels=duels, recos=recos, coeurs=coeurs, etoiles=etoiles, themes_ok=themes_ok, conseils=conseils,
                    contraste=regl.get("contraste_pred"), importance=regl.get("importance_pred") or {},
                    metas_ext=metas_ext, priorites=regl.get("priorites_pred") or {}, envies=regl.get("envies") or [])

    def _construire_modele(self, lourd=False):
        e = self._entrees_modele()
        ia = None if lourd else lire_json(self.f_ia())
        mo = prediction.Modele(e["notes"], e["metas"], details=e["details"], amis=e["amis"], prix=e["prix"], dates=e["dates"],
                               duels=e["duels"], recos=e["recos"], ia=ia, lourd=lourd, coeurs=e["coeurs"], noms=e["noms"],
                               etoiles=e["etoiles"], themes_ok=e["themes_ok"], conseils=e["conseils"], contraste=e["contraste"],
                               importance=e["importance"], metas_ext=e["metas_ext"], priorites=e["priorites"], envies=e["envies"])
        mo.version = f"{self._sig_modele()[:8]}-{int(time.time())}"
        if lourd:
            x = mo.exporter_ia()
            if x:
                x["n_notes"] = len(e["notes"])
                ecrire_json(self.f_ia(), x)
                if getattr(self, "synchro", None):
                    self.synchro.demander(20)
        return mo

    def _entrainement_lourd(self):
        """Sur le PC : la grosse IA est réentraînée tous les 10 films notés (en arrière-plan)."""
        if self.est_android() or getattr(self, "_ia_en_cours", False):
            return
        n = sum(1 for t in _vivants((self.stock.doc or {}).get("titres")).values() if t.get("note") is not None)
        ia = lire_json(self.f_ia()) or {}
        if n < 60 or (ia.get("n_notes") and n < ia["n_notes"] + 10 and ia.get("v") == prediction.VERSION_IA and not ia.get("recue")):
            return
        self._ia_en_cours = True

        def entrainer():
            try:
                cle_v = (self.stock.pid, self._sig_modele())
                mo = self._construire_modele(lourd=True)
                self._modele_memo = (cle_v, mo, time.time())
            except Exception:  # noqa: BLE001
                pass
            finally:
                self._ia_en_cours = False
        threading.Thread(target=entrainer, daemon=True).start()

    def _recos_ext_de(self, c):
        """IMDb « Plus comme ça » et Letterboxd « Similar » d'un film, reliés à TMDB : [[clé, poids]]."""
        l = []
        m = self._meta(c) or {}
        if m.get("im"):
            for tt in imdbplus.semblables(m["im"])[:12]:
                try:
                    c2 = self.tmdb.trouver_imdb(tt)
                except Exception:  # noqa: BLE001
                    c2 = None
                if c2:
                    l.append([c2, 1.0])
        fl = self.amis.films.get(c) or {}
        if "similaires" not in fl and self.stock.appareil.get("letterboxd_pseudo"):
            self.amis.film(c)                 # l'extension lira la page Letterboxd du film
        for x in (fl.get("similaires") or [])[:12]:
            try:
                res = self.tmdb.recherche_film(x.get("titre") or "", x.get("annee"))
            except Exception:  # noqa: BLE001
                res = []
            if res:
                l.append(["m:" + str(res[0]["id"]), 1.0])
        return l

    def maj_recos_ext(self):
        """Les « Plus comme ça » d'IMDb et les « Similar films » de Letterboxd de tes films préférés, reliés à TMDB
        (une quarantaine de films par passage, gardés 30 jours)."""
        if getattr(self, "_recos_en_cours", False) or time.time() - getattr(self, "_recos_t", 0) < 6 * 3600:
            return
        self._recos_en_cours, self._recos_t = True, time.time()

        def travail():
            try:
                doc = self.stock.doc or {}
                titres = _vivants(doc.get("titres"))
                aimes = sorted(((c, t["note"]) for c, t in titres.items() if (t.get("note") or 0) >= 8 and c.startswith("m:")), key=lambda x: -x[1])[:150]
                f = self._f_recos_ext()
                d = lire_json(f) or {"r": {}, "t": {}}
                faits = 0
                for c, _ in aimes:
                    if faits >= 40:
                        break
                    if time.time() - d["t"].get(c, 0) < 30 * 86400:
                        continue
                    l = self._recos_ext_de(c)
                    m = self._meta(c) or {}
                    d["r"][c] = l
                    d["t"][c] = time.time() if (l or not m.get("im")) else time.time() - 29 * 86400   # rien trouvé : on réessaie demain
                    faits += 1
                ecrire_json(f, d)
            except Exception:  # noqa: BLE001
                pass
            finally:
                self._recos_en_cours = False
        threading.Thread(target=travail, daemon=True).start()

    def _sig_modele(self):
        """Ce dont dépend la note prédite (tes notes, coups de cœur, dates, duels, étoiles, notes détaillées) : ajouter un
        film à la watchlist ou changer une étiquette ne refait pas le modèle, et les notes affichées ne bougent pas."""
        memo = getattr(self, "_sig_memo", None)
        if memo and memo[0] == (self.stock.pid, self.stock.version):
            return memo[1]
        doc = self.stock.doc or {}
        h = hashlib.sha1()
        for c, t in sorted(_vivants(doc.get("titres")).items()):
            if t.get("note") is not None:
                h.update(f"{c}:{t['note']}:{int(bool(t.get('coeur')))}:{json.dumps(t.get('detail'), sort_keys=True) if t.get('detail') else ''}:{','.join(t.get('conseils') or [])};".encode())
        for pid, f in sorted(_vivants(doc.get("favoris")).items()):
            h.update(f"f{pid}:{f.get('niveau', 3)};".encode())
        h.update(f"d{len(_vivants(doc.get('duels')))}j{len(_vivants(doc.get('journal')))}".encode())
        regl = (doc.get("profil") or {}).get("reglages") or {}
        h.update(f"c{regl.get('contraste_pred')}i{json.dumps(regl.get('importance_pred') or {}, sort_keys=True)}".encode())
        h.update(f"p{json.dumps(regl.get('priorites_pred') or {}, sort_keys=True)}e{json.dumps(regl.get('envies') or [], sort_keys=True)}".encode())
        sig = h.hexdigest()[:16]
        self._sig_memo = ((self.stock.pid, self.stock.version), sig)
        return sig

    def modele(self, attendre=True):
        """Le modèle de note prédite. Quand ton profil change, l'ancien sert le temps que le nouveau se calcule
        (en arrière-plan) : rien n'attend. Sans modèle du tout et attendre=False : None, et le calcul démarre."""
        cle_v = (self.stock.pid, self._sig_modele())
        memo = getattr(self, "_modele_memo", None)
        if memo and memo[0] == cle_v:
            return memo[1]
        if not attendre and not (memo and memo[0][0] == cle_v[0]):
            if not self._verrou_modele.locked():
                threading.Thread(target=self.modele, daemon=True).start()
            return None
        if memo and memo[0][0] == cle_v[0]:
            if not getattr(self, "_modele_en_cours", False):
                self._modele_en_cours = True

                def refaire():
                    try:
                        time.sleep(1.5)                               # plusieurs notes d'affilée : un seul calcul
                        v = (self.stock.pid, self._sig_modele())
                        self._modele_memo = (v, self._construire_modele(), time.time())
                        self._entrainement_lourd()
                    except Exception:  # noqa: BLE001
                        pass
                    finally:
                        self._modele_en_cours = False
                threading.Thread(target=refaire, daemon=True).start()
            return memo[1]
        with self._verrou_modele:
            memo = getattr(self, "_modele_memo", None)
            if memo and memo[0] == cle_v:
                return memo[1]
            mo = self._construire_modele()
            self._modele_memo = (cle_v, mo, time.time())
            self._entrainement_lourd()
            self.maj_recos_ext()
            self.precalcul()
            return mo

    def _nom_trait(self, fam, i):
        if "*" in fam:                     # combinaison : « 18|bon », « 525|878 »…
            a, b = fam.split("*")
            x, y = str(i).split("|", 1)
            return f"{self._nom_trait(a, x) or x}|{self._nom_trait(b, y) or y}"
        if fam == "nom":
            return (config.PRIX.get(i) or ("",))[0]
        if fam in ("notoriete", "decennie", "genre", "niveau"):
            return ""                      # nommés côté appli
        if fam in prediction.PERSONNES:
            return (self.pers.get(str(i)) or {}).get("n", "")
        if fam == "motcle":
            return self.mc.get(str(i), "")
        if fam == "saga":
            return getattr(self, "_noms_sagas", {}).get(str(i), "")
        if fam == "conseil":
            return str(i)
        if fam == "societe":
            return (self.so.get(str(i)) or {}).get("n", "")
        if fam == "prix":
            return (config.PRIX.get(i) or ("",))[0]
        return ""

    def prediction(self, cle):
        m = self._meta_ir(cle)
        if not m:
            try:
                self.tmdb.details(cle, ttl=45 * 86400)
            except Exception:  # noqa: BLE001
                pass
            m = self._meta_ir(cle)
        if not m:
            return {"indispo": True}
        mo = self.modele()
        if mo.n < prediction.MINI:
            return {"peu": mo.n}
        d = mo.predire(m, detail=True, cle=cle)
        for x in d["pourquoi"]:
            if x["famille"] in ("semblables", "synopsis", "reco_vers", "reco_de", "coeurs"):
                x["films"] = [{"cle": c, "t": (self._meta(c) or {}).get("t", ""), "note": mo.note_de.get(c)} for c in x["films"]]
            elif x["famille"] in ("type", "suivis"):
                for y in x["types"]:
                    y["nom"] = self._nom_trait(y["famille"], y["id"])
            elif x["famille"] not in ("ami", "affinite", "ia", "facon", "amplif", "repartition", "coeurs", "priorites"):
                x["nom"] = self._nom_trait(x["famille"], x["id"])
        for y in d.get("sources") or []:
            y["nom"] = self._nom_trait(y["famille"], y["id"])
            if y["famille"] == "saga" and not y["nom"]:
                y["nom"] = (m.get("coln") or "la saga")
        d["mv"] = getattr(mo, "version", "")
        t = _vivants((self.stock.doc or {}).get("titres")).get(cle) or {}
        if cle in mo.loo:
            d["avant"] = round(mo.loo[cle], 1)            # ce qu'on t'aurait prédit sans ta note
            d["note"] = t.get("note")
        d["fiab"] = {"mae": mo.resume()["mae"], "n": mo.n}
        return d

    def complements(self, cles, calculer=False):
        """Pour des affiches : durée, et note prédite si tu ne l'as pas vu. Les fiches manquantes sont demandées."""
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        mo = self.modele(attendre=False)
        r, manquantes = {}, []
        for c in cles[:300]:
            if not re.fullmatch(r"[mt]:\d+", c):
                continue
            m = self._meta_ir(c)
            if not m:
                manquantes.append(c)
                continue
            x = {"r": m.get("r") or 0, "dep": m.get("dep") or 0, "a": m.get("a"), "iv": m.get("iv") or 0, "ir": m.get("ir"), "fmt": m.get("fmt"),
                 "lb": m.get("lb"), "vt": m.get("vt") if (m.get("nv") or 0) >= 50 else None}
            t = titres.get(c) or {}
            if mo and mo.n >= prediction.MINI and not t.get("vu") and t.get("note") is None:
                # sur le téléphone, on ne calcule que si tu tries une liste par note prédite (calculer=True)
                x["pred"] = self.pred_rapide(mo, c, m, calculer=calculer or not self.est_android())
            r[c] = x
        if manquantes:
            self.tmdb.assurer_metas(manquantes)
        return {"r": r, "attente": manquantes, "pred_attente": mo is None, "mv": getattr(mo, "version", "") if mo else ""}

    def bilan_prediction(self):
        mo = self.modele()
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        res = mo.resume()
        l = []
        for c, n, m in mo.films:
            l.append({"cle": c, "note": n, "pred": round(mo.loo[c], 1), "t": m.get("t"), "a": m.get("a"), "af": m.get("af")})
        l.sort(key=lambda x: x["note"] - x["pred"])
        res["pires"] = [x for x in l if x["note"] - x["pred"] <= -0.5][:6]              # tu as moins aimé que prévu
        res["meilleurs"] = [x for x in l[::-1] if x["note"] - x["pred"] >= 0.5][:6]    # tu as plus aimé que prévu
        res["justes"] = [x for x in sorted(l, key=lambda x: abs(x["note"] - x["pred"])) if abs(x["note"] - x["pred"]) <= 0.3][:6]
        res["ecarts"] = [round(x["note"] - x["pred"], 1) for x in l]
        # la précision mois par mois (selon le mois où tu as noté) : l'IA s'améliore-t-elle ?
        dates = {}
        for e in _vivants(doc.get("journal")).values():
            if (e.get("date") or "") > dates.get(e.get("cle"), ""):
                dates[e.get("cle")] = e["date"]
        par_mois = {}
        for x in l:
            mo_ = (dates.get(x["cle"]) or "")[:7]
            if len(mo_) == 7:
                par_mois.setdefault(mo_, []).append(abs(x["note"] - x["pred"]))
        res["par_mois"] = [[k, round(sum(v) / len(v), 2), len(v)] for k, v in sorted(par_mois.items())[-24:] if len(v) >= 3]
        res["moy_pred"] = round(sum(x["pred"] for x in l) / len(l), 2) if l else None
        res["moy_note"] = round(sum(x["note"] for x in l) / len(l), 2) if l else None
        res["vus"] = sum(1 for t in titres.values() if t.get("vu") or t.get("note") is not None)
        # tes goûts qui évoluent : les 2 dernières années contre avant, trait par trait
        try:
            e = self._entrees_modele()
            evo = prediction.evolution(e["notes"], e["metas"], {c: d for c, d in dates.items()})
            for x in evo:
                x["nom"] = self._nom_trait(x["famille"], x["id"])
            res["evolution"] = [x for x in evo if x["nom"] or x["famille"] in ("genre", "pays", "langue", "decennie", "duree")][:16]
        except Exception:  # noqa: BLE001
            res["evolution"] = []
        for x in res.get("types") or []:
            x["nom"] = self._nom_trait(x["famille"], x["id"])
        for x in res.get("erreurs_types") or []:
            x["nom"] = self._nom_trait(x["famille"], x["id"])
        try:
            if self.est_android():
                n = len(self._preds_telephone())
                res["progression"] = {"calcules": n, "candidats": n, "telephone": True}
            else:
                res["progression"] = self.progression()
        except Exception:  # noqa: BLE001
            pass
        res["mv"] = getattr(mo, "version", "")
        return res

    # ------------------------------------------------------------------ Découvrir : calcul sans fin, pages
    def modele_ami(self, pid):
        """Un modèle de prédiction léger pour un ami Silencio, à partir de ses notes (gardé tant qu'elles ne changent pas)."""
        doc = cercle.mes_amis(self).get(pid)
        if not doc:
            return None
        notes = {c: t["note"] for c, t in (doc.get("titres") or {}).items()
                 if isinstance(t, dict) and not t.get("x") and t.get("note") is not None}
        sig = (len(notes), sum(hash((c, n)) for c, n in notes.items()))
        memo = self.__dict__.setdefault("_mod_amis", {})
        if pid in memo and memo[pid][0] == sig:
            return memo[pid][1]
        metas = {c: m for c in notes if (m := self._meta(c))}
        mo = prediction.Modele({c: notes[c] for c in metas}, metas) if len(metas) >= 10 else None
        if mo is None and notes:              # trop peu de films connus : la note du public, décalée de son écart habituel
            ecarts = [notes[c] - b for c, m in metas.items() if (b := prediction.base_publique(m)) is not None]
            mo = _ModeleSimple(sum(ecarts) / len(ecarts) * min(1.0, len(ecarts) / 5) if ecarts else 0.0)
        memo[pid] = (sig, mo)
        return mo

    def pred_commune(self, cles, qui):
        """Notes prédites de plusieurs personnes (toi = « moi ») et une note commune : la moyenne, moins une pénalité
        quand quelqu'un risque de ne pas aimer (sous 6,5)."""
        mods = {}
        for p in qui:
            mods[p] = self.modele() if p == "moi" else self.modele_ami(p)
        res = {}
        for c in cles[:200]:
            m = self._meta(c)
            if not m:
                continue
            notes = {}
            for p, mo in mods.items():
                if not mo:
                    continue
                doc = self.stock.doc if p == "moi" else cercle.mes_amis(self).get(p) or {}
                t = (doc.get("titres") or {}).get(c) or {}
                notes[p] = {"note": t["note"], "vue": True} if isinstance(t, dict) and t.get("note") is not None and not t.get("x") \
                    else {"note": self.pred_rapide(mo, c, m) if p == "moi" else mo.predire(m, cle=c), "vue": False}
            vals = [x["note"] for x in notes.values() if x["note"] is not None]
            commune = None
            if len(vals) >= 2:
                commune = round(sum(vals) / len(vals) - 0.6 * max(0.0, 6.5 - min(vals)), 1)
            res[c] = {"notes": notes, "commune": commune}
        return res

    def pred_rapide(self, mo, c, m, calculer=True):
        """La note prédite d'un titre, gardée pour la version du modèle en cours (même valeur partout). Sur le téléphone,
        seules les notes reçues du PC servent, sauf sur la fiche d'un film (calculer=True)."""
        mv = getattr(mo, "version", "") if mo else ""
        cache = getattr(self, "_preds", None)
        if not cache or cache[0] != mv:
            cache = self._preds = (mv, {})
        p = cache[1].get(c)
        if p is None and self.est_android():
            x = self._preds_telephone().get(c)
            if x is not None:
                return x[0]
        if p is None and calculer and mo:
            p = cache[1][c] = mo.predire(m, cle=c)
        return p

    def _f_decouvrir(self):
        return os.path.join(config.CACHE, f"decouvrir_{self.stock.pid}.json")

    def _f_chercheur(self):
        return os.path.join(config.CACHE, f"chercheur_{self.stock.pid}.json")

    PHASES = [("suivis", "les personnes que tu suis"), ("cinema", "les films à l'affiche"), ("aimes", "les personnes que tu aimes"), ("recos", "les recommandations de tes films préférés"),
              ("avenir", "les films à venir"), ("populaires", "les films les plus populaires"), ("mieux_notes", "les films les mieux notés"),
              ("plus_votes", "tout le catalogue (par nombre de votes)"), ("series", "les séries")]

    def _etat_chercheur(self):
        e = getattr(self, "_chercheur", None)
        if e is None or e.get("pid") != self.stock.pid:
            e = lire_json(self._f_chercheur()) or {}
            e = {"pid": self.stock.pid, "cles": e.get("cles") or {}, "phase": e.get("phase", 0), "page": e.get("page", 1),
                 "tour": e.get("tour", 0), "t_tour": e.get("t_tour", time.time()), "faits": set(e.get("faits") or [])}
            self._chercheur = e
        return e

    def _ajouter_candidat(self, e, c, pour=None, src=""):
        titres = _vivants((self.stock.doc or {}).get("titres"))
        t = titres.get(c) or {}
        if t.get("vu") or t.get("note") is not None:
            return False
        x = e["cles"].get(c)
        neuf = x is None
        if neuf:
            x = e["cles"][c] = {"pour": [], "src": src, "vu_le": int(time.time()), "tour": e.get("tour", 0)}
        if pour and pour not in x["pour"] and len(x["pour"]) < 4:
            x["pour"].append(pour)
        return neuf

    def _etape_chercheur(self, mo):
        """Une étape du calcul sans fin : une personne, ou une page de TMDB. Renvoie les nouveaux candidats."""
        e = self._etat_chercheur()
        doc = self.stock.doc or {}
        phases = [p for p, _ in self.PHASES]
        nom = phases[e["phase"] % len(phases)]
        neufs = []
        fam_tmdb = {"Director": "real", "Screenplay": "scen", "Writer": "scen", "Original Music Composer": "musique",
                    "Director of Photography": "image", "Editor": "montage"}

        def suivant():
            e["phase"] += 1
            e["page"] = 1
            if e["phase"] >= len(phases):                # tout le tour est fait : on recommence (nouveautés), un tour par jour
                e["phase"], e["tour"], e["t_tour"] = 0, e["tour"] + 1, time.time()
                e["faits"] = set()
                e["sans_meta"] = set()

        if nom in ("suivis", "aimes"):
            if nom == "suivis":
                gens = [("tous", str(pid)) for pid in _vivants(doc.get("favoris"))]
            else:
                gens = [(fam, pid) for _, (fam, pid), _n in mo.personnes_aimees(mini=2, nb=200)]
            a_faire = [g for g in gens if f"{nom}:{g[1]}" not in e["faits"]]
            if not a_faire:
                suivant()
                return neufs
            fam, pid = a_faire[0]
            e["faits"].add(f"{nom}:{pid}")
            try:
                cr = self.tmdb.credits_personne(pid)
            except Exception:  # noqa: BLE001
                return neufs
            n = self._nom_trait("real", pid)
            lignes = [x for x in (cr.get("cast") or []) if fam in ("acteur", "tous") and (x.get("order") or 0) < 12]
            lignes += [x for x in (cr.get("crew") or []) if fam_tmdb.get(x.get("job")) and (fam == "tous" or fam_tmdb.get(x.get("job")) == fam)]
            for x in lignes:
                avenir = (x.get("release_date") or x.get("first_air_date") or "9999") > time.strftime("%Y-%m-%d")
                if (x.get("vote_count") or 0) < 20 and not avenir:
                    continue
                c = cle_titre(x.get("media_type") or "movie", x["id"])
                if self._ajouter_candidat(e, c, n, nom):
                    neufs.append(c)
            return neufs
        if nom == "cinema":
            cles = []
            for page in (1, 2, 3, 4, 5):
                try:
                    d = self.tmdb.get("/movie/now_playing", ttl=12 * 3600, region=config.REGION, page=page) or {}
                except Exception:  # noqa: BLE001
                    break
                for x in d.get("results") or []:
                    c = cle_titre("movie", x["id"])
                    cles.append(c)
                    if self._ajouter_candidat(e, c, "à l'affiche", nom):
                        neufs.append(c)
                if page >= (d.get("total_pages") or 1):
                    break
            e["cinema"] = {"t": time.time(), "cles": cles}
            suivant()
            return neufs
        if nom == "recos":
            for c, w in sorted(mo.recos_aimees().items(), key=lambda x: -x[1])[:1000]:
                if self._ajouter_candidat(e, c, "recommandé par tes films préférés", nom):
                    neufs.append(c)
            suivant()
            return neufs
        params = {"avenir": ("movie", {"sort_by": "popularity.desc", "primary_release_date.gte": time.strftime("%Y-%m-%d")}, 20),
                  "populaires": ("movie", {"sort_by": "popularity.desc", "vote_count.gte": 100}, 500),
                  "mieux_notes": ("movie", {"sort_by": "vote_average.desc", "vote_count.gte": 300}, 500),
                  "plus_votes": ("movie", {"sort_by": "vote_count.desc"}, 500),
                  "series": ("tv", {"sort_by": "vote_count.desc"}, 100)}[nom]
        tt, p, maxi = params
        try:
            d = self.tmdb.decouvrir(tt, page=e["page"], **p)
        except Exception:  # noqa: BLE001
            return neufs
        res = d.get("results") or []
        for x in res:
            c = cle_titre(tt, x["id"])
            if self._ajouter_candidat(e, c, None, nom):
                neufs.append(c)
        e["page"] += 1
        if not res or e["page"] > min(maxi, d.get("total_pages") or maxi):
            suivant()
        return neufs

    def _calculer_lot(self, mo, cles):
        """Les notes prédites d'un lot de titres, calculées en fond en laissant respirer le reste de l'appli."""
        items = []
        for c in cles:
            m = self._meta_ir(c)
            if m:
                items.append((c, m))
        if not items:
            return
        mv = getattr(mo, "version", "")
        cache = getattr(self, "_preds", None)
        if not cache or cache[0] != mv:
            cache = self._preds = (mv, {})
        items = [(c, m) for c, m in items if c not in cache[1]]
        # au calme : une prédiction, puis une courte pause (le reste de l'appli garde la main, rien ne rame)
        res = []
        for c, m in items:
            res.append((c, mo.predire(m, cle=c)))
            time.sleep(0.008)
        if getattr(self, "_preds", (None,))[0] == mv:
            self._preds[1].update(res)

    def chercheur(self):
        """Sur le PC, sans fin : candidats de Découvrir (suivis → aimés → recos → à venir → populaires → mieux notés → tout),
        leurs fiches, leurs notes prédites ; envoyés au téléphone. Il ralentit quand il a fait le tour."""
        if self.est_android() or getattr(self, "_chercheur_lance", False):
            return
        self._chercheur_lance = True

        def boucle():
            dernier_bundle = 0
            while True:
                try:
                    mo = self.modele(attendre=False)
                    if not mo or mo.n < prediction.MINI:
                        time.sleep(20)
                        continue
                    e = self._etat_chercheur()
                    # le modèle a changé : on recalcule d'abord les notes de ce qu'on a déjà trouvé (fiches présentes)
                    mv = getattr(mo, "version", "")
                    preds = self._preds[1] if getattr(self, "_preds", None) and self._preds[0] == mv else {}
                    sans = e.setdefault("sans_meta", set())
                    connus = [c for c in e["cles"] if c not in preds and c not in sans]
                    for k in range(0, len(connus), 200):
                        lot = connus[k:k + 200]
                        self._calculer_lot(mo, lot)
                        preds = self._preds[1] if getattr(self, "_preds", None) and self._preds[0] == mv else {}
                        sans.update(c for c in lot if c not in preds)
                        if getattr(self.modele(attendre=False), "version", "") != mv:
                            break
                    # une étape de recherche (sauf si le tour du jour est fini)
                    if e["phase"] == 0 and e["tour"] > 0 and time.time() - e["t_tour"] < 20 * 3600 and not e["faits"]:
                        time.sleep(60)
                    else:
                        neufs = self._etape_chercheur(mo)
                        if neufs:
                            for k in range(0, len(neufs), 40):
                                self.tmdb.assurer_metas(neufs[k:k + 40], attendre=True)
                            self._calculer_lot(mo, neufs)
                        ecrire_json(self._f_chercheur(), {k: (list(v) if isinstance(v, set) else v) for k, v in e.items() if k not in ("pid", "sans_meta")})
                        time.sleep(0.3 if neufs else 0.1)
                    self._maj_slugs()
                    self._remplir_pf()
                    if time.time() - dernier_bundle > 2 * 3600:
                        self._ecrire_bundle(mo)
                        dernier_bundle = time.time()
                except Exception:  # noqa: BLE001  (hors ligne : on réessaie dans une minute)
                    time.sleep(60)
        threading.Thread(target=boucle, daemon=True).start()

    def _maj_slugs(self, nb=40):
        """Relie les films notés par tes amis sur Letterboxd à TMDB (titre + année), quelques-uns à chaque passage."""
        a = self.amis
        faits = 0
        for u, d in list((a.notes or {}).items()):
            for x in d.get("items") or []:
                if x["slug"] in a.slugs:
                    continue
                try:
                    r = self.tmdb.recherche_film(x["titre"], int(x["annee"]) if x.get("annee", "").isdigit() else None)
                except Exception:  # noqa: BLE001
                    return
                a.slugs[x["slug"]] = f"m:{r[0]['id']}" if r else ""
                faits += 1
                if faits >= nb:
                    a._ecrire()
                    return
        if faits:
            a._ecrire()

    def premier_plan(self):
        """L'appli revient au premier plan : fil des amis relu (PC, par l'extension) et synchro tout de suite."""
        try:
            self.amis.forcer_fil()
        except Exception:  # noqa: BLE001
            pass
        if getattr(self, "synchro", None) and self.synchro.active:
            self.synchro.demander(1)
        return {"ok": True}

    def precalcul(self, forcer=False):
        """(Compatibilité) le calcul de fond, c'est le chercheur ; sur le téléphone, rien ne tourne."""
        self.chercheur()

    def _pf_de(self, c, m):
        """Les plateformes d'abonnement (identifiants TMDB, en France) où voir ce titre, si on les connaît."""
        if m and "pf" in m:
            return m["pf"]
        return (self._etat_chercheur().get("pf") or {}).get(c)

    def _remplir_pf(self, nb=30):
        """Les fiches anciennes n'ont pas les plateformes : on les demande, quelques-unes à chaque passage."""
        e = self._etat_chercheur()
        pf = e.setdefault("pf", {})
        faits = 0
        preds = (getattr(self, "_preds", None) or ("", {}))[1]
        for c in list(e["cles"]):
            if faits >= nb:
                break
            if c in pf or c not in preds:
                continue
            m = self._meta_ir(c)
            if not m or "pf" in m:
                continue
            try:
                f = self.tmdb.fournisseurs(c) or {}
            except Exception:  # noqa: BLE001
                return
            pf[c] = [x.get("provider_id") for x in f.get("flatrate") or []]
            faits += 1

    def _ligne_dec(self, c, m, p, e, wl):
        pub = prediction.base_publique(m)
        cine = c in set((self._etat_chercheur().get("cinema") or {}).get("cles") or [])
        return {"cle": c, "pf": self._pf_de(c, m), "re": str((m.get("re") or [""])[0]), "cine": cine, "vu_le": e.get("vu_le"), "tour": e.get("tour", 0), "t": m.get("t"), "af": m.get("af"), "a": m.get("a"), "r": m.get("r"), "pred": p, "ds": (m.get("ds") or "")[:10],
                "pub": round(pub, 1) if pub is not None else None, "ir": m.get("ir"), "lb": m.get("lb"), "fmt": m.get("fmt"),
                "vt": m.get("vt") if (m.get("nv") or 0) >= 50 else None, "iv": m.get("iv") or 0, "nv": m.get("nv") or 0,
                "ecart": round(p - pub, 1) if pub is not None else None, "pour": (e.get("pour") or [])[:3], "wl": c in wl}

    def _ecrire_bundle(self, mo):
        """Pour le téléphone : toutes les notes prédites calculées sur le PC, avec de quoi afficher les affiches."""
        e = self._etat_chercheur()
        wl = _vivants((self.stock.doc or {}).get("watchlist"))
        preds = (getattr(self, "_preds", None) or ("", {}))[1]
        lignes = []
        for c, x in e["cles"].items():
            p = preds.get(c)
            m = self._meta_ir(c) if p is not None else None
            if m:
                lignes.append(self._ligne_dec(c, m, p, x, wl))
        ecrire_json(self._f_decouvrir(), {"t": time.time(), "mv": getattr(mo, "version", ""), "lignes": lignes,
                                          "realisateurs": self.realisateurs_a_decouvrir()["r"], "alertes": self.alertes_pred()["r"]})
        if getattr(self, "synchro", None):
            self.synchro.demander(30)

    def recevoir_bundle(self, d):
        """Sur le téléphone : les notes prédites du PC servent aux affiches et à Découvrir (rien à recalculer ici)."""
        self._preds_pc = {x["cle"]: (x["pred"], x) for x in d.get("lignes") or []}
        self._dec_memo = {}

    def _preds_telephone(self):
        if getattr(self, "_preds_pc", None) is None:
            d = lire_json(self._f_decouvrir()) or {}
            self._preds_pc = {x["cle"]: (x["pred"], x) for x in d.get("lignes") or []}
        return self._preds_pc

    def progression(self):
        e = self._etat_chercheur()
        preds = (getattr(self, "_preds", None) or ("", {}))[1]
        phase = self.PHASES[e["phase"] % len(self.PHASES)][1]
        return {"candidats": len(e["cles"]), "calcules": sum(1 for c in e["cles"] if c in preds), "phase": phase, "tour": e["tour"]}

    def _source_dec(self):
        """Toutes les lignes calculées (PC : d'après le calcul en cours ; téléphone : reçues du PC)."""
        if self.est_android():
            return [x for _, x in self._preds_telephone().values()]
        mo = self.modele(attendre=False)
        mv = getattr(mo, "version", "") if mo else ""
        e = self._etat_chercheur()
        preds = self._preds[1] if getattr(self, "_preds", None) and self._preds[0] == mv else {}
        wl = _vivants((self.stock.doc or {}).get("watchlist"))
        res = []
        for c, x in list(e["cles"].items()):
            p = preds.get(c)
            m = self._meta_ir(c) if p is not None else None
            if m:
                res.append(self._ligne_dec(c, m, p, x, wl))
        return res

    def realisateurs_a_decouvrir(self):
        """Les réalisateurs dont tu n'as vu qu'un film (bien noté) et dont le reste est très bien prédit."""
        if self.est_android():
            return {"r": (lire_json(self._f_decouvrir()) or {}).get("realisateurs") or []}
        mo = self.modele(attendre=False)
        if not mo or mo.n < prediction.MINI:
            return {"r": []}
        titres = _vivants((self.stock.doc or {}).get("titres"))
        par = {}
        for x in self._source_dec():
            t = titres.get(x["cle"]) or {}
            if not x.get("re") or t.get("vu") or t.get("note") is not None or (x.get("ds") or "9999") > time.strftime("%Y-%m-%d"):
                continue
            par.setdefault(x["re"], []).append(x)
        res = []
        for r, l in par.items():
            j = mo.feat.get(("real", r))
            if j is None:
                continue
            n, ta_moy, _ = mo.stat[j]
            if n != 1 or ta_moy < 7.5 or len(l) < 2:
                continue
            l.sort(key=lambda x: -x["pred"])
            haut = l[:5]
            res.append({"id": r, "nom": self._nom_trait("real", r), "photo": (self.pers.get(r) or {}).get("ph"), "ta_note": ta_moy,
                        "moy": round(sum(x["pred"] for x in haut) / len(haut), 1), "n": len(l),
                        "films": [{"cle": x["cle"], "t": x["t"], "af": x["af"], "a": x["a"], "pred": x["pred"]} for x in l[:2]]})
        res.sort(key=lambda x: -x["moy"])
        return {"r": res[:12]}

    def alertes_pred(self):
        """Sur l'accueil : les films très bien prédits de tes suivis et de tes sagas qui sortent bientôt, ou tout juste annoncés."""
        if self.est_android():
            return {"r": (lire_json(self._f_decouvrir()) or {}).get("alertes") or []}
        auj = time.strftime("%Y-%m-%d")
        dans30 = time.strftime("%Y-%m-%d", time.localtime(time.time() + 30 * 86400))
        e = self._etat_chercheur()
        titres = _vivants((self.stock.doc or {}).get("titres"))
        res = []
        for x in self._source_dec():
            if x["pred"] < 8 or (titres.get(x["cle"]) or {}).get("vu") or not x.get("pour") or "à l'affiche" in x["pour"]:
                continue
            ds = x.get("ds") or ""
            nouveau = (x.get("tour") or 0) >= 1 and x.get("vu_le") and time.time() - x["vu_le"] < 14 * 86400 and (not ds or ds > auj)
            bientot = auj <= ds <= dans30 if ds else False
            if nouveau or bientot:
                res.append(dict(x, alerte="sort bientôt" if bientot else "annoncé"))
        res.sort(key=lambda x: (x.get("ds") or "9999", -x["pred"]))
        return {"r": res[:8], "premier_tour": e.get("tour", 0) == 0}

    def predictions_decouvrir(self, type_="m", formats="long", liste="top", debut=0, nb=40, plateformes=False):
        """Les titres pas vus, par pages (liste infinie) : « top » (ta note prédite), « pepites » (moins de 60 000 votes
        IMDb), « surprises » (là où ta note dépasse le plus le public), « avenir » (pas encore sortis). Pendant que le
        calcul tourne, ce qui est déjà calculé est montré, et la liste s'allonge."""
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        wl = _vivants(doc.get("watchlist"))
        auj = time.strftime("%Y-%m-%d")
        android = self.est_android()
        if android:
            source = [x for _, x in self._preds_telephone().values()]
            mv, fiab, prog = "pc", None, {"calcules": len(source), "candidats": len(source), "phase": "", "tour": 0, "telephone": True}
        else:
            mo = self.modele()
            if mo.n < prediction.MINI:
                return {"peu": mo.n, "r": []}
            self.chercheur()
            mv, fiab, prog = getattr(mo, "version", ""), mo.resume()["mae"], self.progression()
            e = self._etat_chercheur()
            preds = self._preds[1] if getattr(self, "_preds", None) and self._preds[0] == mv else {}
            cle_cache = (mv, prog["calcules"])
            memo = getattr(self, "_dec_memo", {})
            source = memo.get(cle_cache)
            if source is None:
                source = []
                for c, x in list(e["cles"].items()):
                    p = preds.get(c)
                    if p is None:
                        continue
                    m = self._meta_ir(c)
                    if m:
                        source.append(self._ligne_dec(c, m, p, x, wl))
                self._dec_memo = {cle_cache: source}
        res = []
        miennes = set(((doc.get("profil") or {}).get("reglages") or {}).get("plateformes") or [])
        for x in source:
            c = x["cle"]
            t = titres.get(c) or {}
            if c[0] != type_ or t.get("vu") or t.get("note") is not None:
                continue
            if plateformes and not (set(x.get("pf") or []) & miennes):
                continue
            if liste == "cinema":
                if x.get("cine"):
                    res.append(dict(x, wl=c in wl))
                continue
            if type_ == "m" and formats == "long" and x.get("fmt") not in (None, "long"):
                continue
            if type_ == "m" and formats == "long_docu" and x.get("fmt") not in (None, "long", "docu"):
                continue
            a_venir = (x.get("ds") or "") > auj or not x.get("ds")
            if (liste == "avenir") != a_venir:
                continue
            if not a_venir and (x.get("nv") or 0) < 30:
                continue
            res.append(dict(x, wl=c in wl))
        res.sort(key=lambda x: (-x["pred"], -(x["iv"] or 0)))
        if liste == "pepites":
            res = [x for x in res if (x["iv"] or 0) < 60000 and x["pred"] >= 6]
        elif liste == "surprises":
            res = sorted((x for x in res if x["ecart"] is not None and x["ecart"] > 0), key=lambda x: -x["ecart"])
        page = res[debut:debut + nb]
        return {"r": page, "total": len(res), "suite": debut + nb < len(res), "attente": 0, "progression": prog,
                "fiab": fiab, "mv": mv, "liste": liste}


    def recos_film(self, cle):
        """« Si tu aimes ce film » : recommandations TMDB, IMDb et Letterboxd réunies, classées par ta note prédite."""
        m = self._meta(cle)
        if not m:
            try:
                self.tmdb.details(cle, ttl=45 * 86400)
            except Exception:  # noqa: BLE001
                pass
            m = self._meta(cle) or {}
        ty = cle[:2]
        sources = {}
        for i in (m.get("rec") or [])[:20]:
            sources.setdefault(ty + str(i), set()).add("TMDB")
        for i in (m.get("sim") or [])[:12]:
            sources.setdefault(ty + str(i), set()).add("TMDB")
        for c2, _ in ((lire_json(self._f_recos_ext()) or {}).get("r", {}).get(cle) or []):
            sources.setdefault(c2, set()).add("IMDb / Letterboxd")
        sources.pop(cle, None)
        # pas encore relié : on le fait en arrière-plan pour la prochaine fois
        f = self._f_recos_ext()
        if cle.startswith("m:") and cle not in (lire_json(f) or {}).get("r", {}):
            def relier():
                try:
                    l = self._recos_ext_de(cle)
                    d = lire_json(f) or {"r": {}, "t": {}}
                    d["r"][cle], d["t"][cle] = l, time.time()
                    ecrire_json(f, d)
                except Exception:  # noqa: BLE001
                    pass
            threading.Thread(target=relier, daemon=True).start()
        mo = self.modele(attendre=False)
        titres = _vivants((self.stock.doc or {}).get("titres"))
        res, manque = [], []
        for c2, src in sources.items():
            m2 = self._meta_ir(c2)
            if not m2:
                manque.append(c2)
                continue
            if m2.get("fmt") not in (None, "long", "serie", "mini") or (m2.get("nv") or 0) < 20:
                continue
            t = titres.get(c2) or {}
            vu = bool(t.get("vu") or t.get("note") is not None)
            p = None if vu or not mo or mo.n < prediction.MINI else self.pred_rapide(mo, c2, m2, calculer=not self.est_android())
            res.append({"cle": c2, "t": m2.get("t"), "af": m2.get("af"), "a": m2.get("a"), "vu": vu, "note": t.get("note"), "pred": p, "src": sorted(src)})
        res.sort(key=lambda x: (x["vu"], -(x["pred"] if x["pred"] is not None else (x["note"] or 0))))
        if manque:
            self.tmdb.assurer_metas(manque[:40])
        return {"r": res[:24], "attente": len(manque), "mv": getattr(mo, "version", "") if mo else ""}

    def filmos_a_aimer(self):
        """Les réalisateurs dont il te reste le plus de bons films à voir (longs métrages, note prédite moyenne)."""
        mo = self.modele()
        if mo.n < prediction.MINI:
            return {"peu": mo.n, "r": []}
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        auj = time.strftime("%Y-%m-%d")
        res, a_completer = [], []
        reals = [(k[1], n) for k, n in mo.st["N"].items() if k[0] == "real" and n >= 2]
        corr_tout = ((doc.get("profil") or {}).get("reglages") or {}).get("filmo_corr") or {}
        for pid, n_vus in sorted(reals, key=lambda x: -x[1])[:60]:
            try:
                cr = self.tmdb.credits_personne(pid)
            except Exception:  # noqa: BLE001
                continue
            films = {x["id"]: x for x in (cr.get("crew") or []) if x.get("job") == "Director" and (x.get("media_type") or "movie") == "movie" and not x.get("video")}
            corr = corr_tout.get(str(pid)) or corr_tout.get(pid) or {}
            exclus = set(corr.get("out") or [])
            reste = []
            for x in films.values():
                c = "m:" + str(x["id"])
                if c in exclus:
                    continue
                t = titres.get(c) or {}
                if t.get("vu") or t.get("note") is not None:
                    continue
                d = x.get("release_date") or ""
                g = x.get("genre_ids") or []
                if not d or d > auj or 99 in g or 10770 in g or (x.get("vote_count") or 0) < 25:
                    continue
                m = self._meta_ir(c)
                if m and m.get("fmt") not in (None, "long"):
                    continue
                if not m:
                    a_completer.append(c)         # la note n'est montrée qu'une fois la fiche complète chargée (même note que la fiche)
                    continue
                p = self.pred_rapide(mo, c, m, calculer=not self.est_android())
                reste.append({"cle": c, "t": x.get("title"), "af": x.get("poster_path"), "a": int(d[:4]), "pred": p})
            if not reste:
                continue
            reste.sort(key=lambda r: -r["pred"])
            haut = reste[:5]
            moy = sum(r["pred"] for r in haut) / len(haut)
            res.append({"pid": pid, "nom": self._nom_trait("real", pid), "photo": (self.pers.get(pid) or {}).get("ph"), "vus": n_vus,
                        "reste": len(reste), "moy": round(moy, 2), "films": haut})
        res.sort(key=lambda x: -x["moy"])
        if a_completer:
            self.tmdb.assurer_metas(a_completer[:120])
        return {"r": res[:30], "attente": len(a_completer), "mv": getattr(mo, "version", "")}

    def nouveautes_filmos(self):
        """v54 : un nouveau film (long métrage) vient de sortir pour une personne dont tu suis la filmo (filmo finie,
        filmo à finir, ou réalisateur favori) : une notification. Une filmo marquée finie redevient « plus finie »."""
        doc = self.stock.doc or {}
        regl = (doc.get("profil") or {}).get("reglages") or {}
        suivis = {}
        for pid, x in (regl.get("filmo_finie") or {}).items():
            suivis[str(pid)] = {"nom": x.get("nom", ""), "acteur": x.get("dept") == "Acting", "finie": True}
        for o in _vivants(doc.get("objectifs")).values():
            if o.get("pid"):
                suivis.setdefault(str(o["pid"]), {"nom": o.get("nom", ""), "acteur": o.get("role") == "acteur", "finie": False})
        for pid, f in _vivants(doc.get("favoris")).items():
            if f.get("metier") == "real":
                suivis.setdefault(str(pid), {"nom": f.get("nom", ""), "acteur": False, "finie": False})
        if not suivis:
            return 0
        auj = time.strftime("%Y-%m-%d")
        debut = time.strftime("%Y-%m-%d", time.localtime(time.time() - 10 * 86400))
        exclus = {k for c in (regl.get("filmo_corr") or {}).values() for k in (c.get("out") or [])}
        nb = 0
        for pid, p in list(suivis.items())[:60]:
            try:
                cr = self.tmdb.credits_personne(int(pid))
            except Exception:  # noqa: BLE001
                continue
            roles = (cr.get("cast") or []) if p["acteur"] else [x for x in (cr.get("crew") or []) if x.get("job") == "Director"]
            for r in roles:
                d = r.get("release_date") or ""
                g = r.get("genre_ids") or []
                c = "m:" + str(r.get("id"))
                if r.get("media_type", "movie") != "movie" or r.get("video") or 99 in g or 10770 in g or c in exclus:
                    continue
                if not (debut <= d <= auj) or (p["acteur"] and re.search(r"self|archive", r.get("character") or "", re.I)):
                    continue
                titre = r.get("title") or c
                texte = f"Sorti le {d[8:10]}/{d[5:7]}" + (" : ta filmo n'est plus complète" if p["finie"] else "")
                self.notifs.ajouter(f"filmo:{pid}:{c}", "sortie", f"Nouveau film de {p['nom'] or 'ta filmo'} : {titre}", texte, "#/titre/" + c, r.get("poster_path"))
                nb += 1
        return nb

    def carte_cinemas(self):
        """Tes cinémas : séances, ta moyenne, la dernière fois, et leur position (cherchée en arrière-plan)."""
        doc = self.stock.doc or {}
        par = {}
        for e in _vivants(doc.get("journal")).values():
            ou = e.get("ou") or {}
            if ou.get("type") != "cinema" or not ou.get("cinema"):
                continue
            x = par.setdefault(ou["cinema"], {"nom": ou["cinema"], "n": 0, "notes": [], "der": "", "imax": 0})
            x["n"] += 1
            if e.get("note") is not None:
                x["notes"].append(e["note"])
            x["der"] = max(x["der"], e.get("date") or "")
            x["imax"] += 1 if e.get("imax") else 0
        f = os.path.join(config.CACHE, "geo", "cinemas.json")
        cache = lire_json(f) or {}
        res, a_chercher = [], []
        for x in sorted(par.values(), key=lambda x: -x["n"]):
            k = (x["nom"] + "|").lower()
            pos = cache.get(k)
            if k not in cache:
                a_chercher.append(x["nom"])
            res.append({"nom": x["nom"], "n": x["n"], "moy": round(sum(x["notes"]) / len(x["notes"]), 2) if x["notes"] else None,
                        "der": x["der"], "imax": x["imax"], "pos": pos})
        if a_chercher and not getattr(self, "_geo_en_cours", False):
            self._geo_en_cours = True

            def chercher():
                try:
                    for nom in a_chercher[:40]:
                        geo.position(nom)
                finally:
                    self._geo_en_cours = False
            threading.Thread(target=chercher, daemon=True).start()
        return {"r": res, "attente": len(a_chercher)}

    def nettoyage(self):
        """Ce qui ressemble à des restes de test ou à des erreurs, à vérifier avant de supprimer."""
        doc = self.stock.doc or {}
        titres = _vivants(doc.get("titres"))
        journal = _vivants(doc.get("journal"))
        auj = time.strftime("%Y-%m-%d")
        sus = {}

        def ajouter(c, raison, jid=None):
            e = sus.setdefault(c, {"cle": c, "raisons": [], "jids": []})
            if raison not in e["raisons"]:
                e["raisons"].append(raison)
            if jid and jid not in e["jids"]:
                e["jids"].append(jid)
        par_cle = {}
        for jid, e in journal.items():
            par_cle.setdefault(e.get("cle"), []).append((jid, e))
        for c, l in par_cle.items():
            if not c:
                continue
            m = self._meta(c)
            if not m:
                ajouter(c, "fiche introuvable sur TMDB")
            for jid, e in l:
                if (e.get("date") or "") > auj:
                    ajouter(c, "vu dans le futur", jid)
                elif m and m.get("ds") and (e.get("date") or "9") < m["ds"][:10] and not e.get("approx") and (e.get("ou") or {}).get("type") != "festival":
                    ajouter(c, "vu avant sa sortie", jid)
                txt = " ".join(str(e.get(k) or "") for k in ("critique", "critique_privee")) + " " + str((e.get("ou") or {}).get("cinema") or (e.get("ou") or {}).get("nom") or "")
                if re.search(r"\b(test|essai|azerty|qwerty|lorem|asdf|blabla)\b", txt, re.I):
                    ajouter(c, "texte de test", jid)
            dates = {}
            for jid, e in l:
                dates.setdefault(e.get("date"), []).append(jid)
            for d, jids in dates.items():
                if len(jids) > 1:
                    for jid in jids[1:]:
                        ajouter(c, "visionnage en double (même jour)", jid)
        for c, t in titres.items():
            if not self._meta(c) and c not in sus:
                ajouter(c, "fiche introuvable sur TMDB")
            if t.get("vu") and t.get("note") is None and not t.get("coeur") and c not in par_cle:
                ajouter(c, "vu sans date, sans note")
        # ajouts en rafale : au moins 4 visionnages posés dans les mêmes 2 secondes (un script de test, pas une main),
        # sauf les gros paquets (un import Letterboxd)
        par_min = {}
        for jid, e in journal.items():
            if e.get("maj"):
                par_min.setdefault(int(e["maj"] // 2), []).append((jid, e))
        for _, l in par_min.items():
            if 4 <= len(l) <= 25:
                for jid, e in l:
                    ajouter(e.get("cle"), "ajouté en rafale avec d'autres", jid)
        res = []
        for c, e in sus.items():
            m = self._meta(c) or {}
            t = titres.get(c) or {}
            res.append(dict(e, t=m.get("t") or c, a=m.get("a"), af=m.get("af"), note=t.get("note"),
                            nb=len(par_cle.get(c, [])), maj=max([x.get("maj") or 0 for _, x in par_cle.get(c, [])] + [t.get("maj") or 0])))
        res.sort(key=lambda x: (x["raisons"] == ["ajouté en rafale avec d'autres"], -x["maj"]))
        recents = []
        for c, t in titres.items():
            m = self._meta(c) or {}
            ms = [x.get("maj") or 0 for _, x in par_cle.get(c, [])] + [t.get("maj") or 0]
            recents.append({"cle": c, "t": m.get("t") or c, "a": m.get("a"), "af": m.get("af"), "note": t.get("note"), "nb": len(par_cle.get(c, [])), "maj": max(ms)})
        recents.sort(key=lambda x: -x["maj"])
        return {"suspects": res, "recents": recents[:80]}

    def plus_votes(self, n=300):
        """Les films qui ont reçu le plus de votes (TMDB, l'équivalent des « plus notés » d'IMDb) : pour le jeu du film au hasard."""
        res, vus = [], set()
        for page in range(1, (n + 19) // 20 + 1):
            try:
                d = self.tmdb.decouvrir("movie", page=page, sort_by="vote_count.desc")
            except Exception:  # noqa: BLE001
                break
            for f in d.get("results") or []:
                r = self._resume(f, False)
                if r["cle"] not in vus:
                    vus.add(r["cle"])
                    res.append(dict(r, fd=f.get("backdrop_path"), g=f.get("genre_ids") or []))
            if len(res) >= n:
                break
        return res[:n]

    def top250(self):
        """Tes Top 250 : IMDb (par son API) et Letterboxd (lu par l'extension), ce que tu en as vu et la suite."""
        doc = self.stock.doc or {}
        titres = doc.get("titres") or {}
        par_im, par_titre = self._index_vus()
        trouver = lambda x: par_im.get(x.get("im")) or par_titre.get((normal_titre(x.get("original") or ""), x.get("annee"))) or par_titre.get((normal_titre(x.get("titre") or ""), x.get("annee")))

        def bilan(liste, resoudre):
            vus = [(x, trouver(x)) for x in liste]
            notes = [titres[c]["note"] for _, c in vus if c and titres.get(c, {}).get("note") is not None]
            suite = []
            for x, c in vus:
                if c or len(suite) >= 12:
                    continue
                suite.append(dict(x, **(resoudre(x) or {})))
            return {"total": len(liste), "vus": sum(1 for _, c in vus if c), "moy": round(sum(notes) / len(notes), 2) if notes else None, "suite": suite}

        def tmdb_de(x):
            if not x.get("im"):
                return {}
            try:
                r = ((self.tmdb.get(f"/find/{x['im']}", ttl=90 * 86400, external_source="imdb_id") or {}).get("movie_results") or [None])[0]
            except Exception:  # noqa: BLE001
                return {}
            return {"cle": f"m:{r['id']}", "af": r.get("poster_path")} if r else {}
        imdb_l = imdbplus.top250()
        lb = self.amis.top250_lb() if self.stock.appareil.get("letterboxd_pseudo") else {}
        return {"imdb": bilan(imdb_l, tmdb_de) if imdb_l else None,
                "lb": dict(bilan(lb.get("items") or [], lambda x: {}), attente=lb.get("attente")) if lb.get("items") else ({"attente": True} if lb.get("attente") else None)}

    def departs_streaming(self, notifier=False):
        """Les films de ta watchlist qui quittent bientôt une de tes plateformes (selon JustWatch)."""
        doc = self.stock.doc or {}
        plats = set((((doc.get("profil") or {}).get("reglages") or {}).get("plateformes") or []))
        if not plats:
            return {}
        films = {}
        for c in _vivants(doc.get("watchlist")):
            if c.startswith("m:"):
                m = self._meta(c) or {}
                if m.get("t") or m.get("o"):
                    films[c] = (m.get("o") or m.get("t"), m.get("a"))
        r = justwatch.departs(films, plats)
        if notifier:
            for c, x in r.items():
                m = self._meta(c) or {}
                d = datetime.date.fromisoformat(x["jusqua"])
                self.notifs.ajouter(f"depart:{c}:{x['jusqua']}", "streaming", m.get("t") or "Un film de ta watchlist",
                                    f"Quitte {x['plateforme']} le {d.day}/{d.month:02d} : à voir avant", "#/titre/" + c, m.get("af"))
        return r

    def monde(self):
        f = os.path.join(config.CACHE, "monde.json")
        if not os.path.exists(f):
            octets = requete(URL_MONDE, brut=True, delai=30)
            json.loads(octets)
            with open(f, "wb") as g:
                g.write(octets)
        return f


# ------------------------------------------------------------------------------------------------ HTTP
_GZ = {}


def _gzip_memo(corps):
    """gzip rapide, mémorisé pour les grosses réponses qui reviennent à l'identique (la base, les fichiers web)."""
    import gzip as _gz
    k = hashlib.sha1(corps).digest() if len(corps) > 200000 else None
    if k and k in _GZ:
        return _GZ[k]
    z = _gz.compress(corps, compresslevel=4)
    if k:
        if len(_GZ) > 6:
            _GZ.clear()
        _GZ[k] = z
    return z


def fabriquer_handler(app):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        # -- réponses
        def _envoyer(self, code, corps, type_="application/json; charset=utf-8", entetes=None):
            if isinstance(corps, (dict, list)):
                corps = json.dumps(corps, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            elif isinstance(corps, str):
                corps = corps.encode("utf-8")
            # v49 : les grosses réponses (état, base, pages) partent compressées : 5 à 10 fois moins à transférer
            gz = len(corps) > 24000 and "gzip" in (self.headers.get("Accept-Encoding") or "") and \
                (type_.startswith(("application/json", "text/", "application/javascript")))
            if gz:
                corps = _gzip_memo(corps)
            self.send_response(code)
            self.send_header("Content-Type", type_)
            if gz:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(corps)))
            for k, v in (entetes or {}).items():
                self.send_header(k, v)
            if "Cache-Control" not in (entetes or {}):
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(corps)

        def _fichier(self, chemin, cache="no-cache"):
            try:
                with open(chemin, "rb") as f:
                    corps = f.read()
            except OSError:
                return self._envoyer(404, {"erreur": "introuvable"})
            type_ = mimetypes.guess_type(chemin)[0] or "application/octet-stream"
            if type_.startswith("text/") or type_ in ("application/javascript", "application/json"):
                type_ += "; charset=utf-8"
            self._envoyer(200, corps, type_, {"Cache-Control": cache})

        def _corps(self):
            """Le contenu de la requête, lu une seule fois (toujours lu : sinon il pollue la requête suivante)."""
            if getattr(self, "_lu", None) is None:
                n = int(self.headers.get("Content-Length") or 0)
                self._lu = self.rfile.read(n) if n else b""
            return self._lu

        def _json(self):
            b = self._corps()
            return json.loads(b.decode("utf-8")) if b else {}

        # -- routes
        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            u = urllib.parse.urlsplit(self.path)
            q = dict(urllib.parse.parse_qsl(u.query))
            p = u.path
            try:
                if p.startswith("/api/"):
                    return self._api_get(p[5:], q)
                if p.startswith("/img/"):
                    return self._image(p[5:])
                if p == "/tmdb/retour":
                    return self._retour_tmdb(q)
                if p in ("/", "/index.html"):
                    return self._fichier(os.path.join(config.WEB, "index.html"))
                chemin = os.path.normpath(os.path.join(config.WEB, p.lstrip("/")))
                if chemin.startswith(config.WEB) and os.path.isfile(chemin):
                    return self._fichier(chemin)
                return self._fichier(os.path.join(config.WEB, "index.html"))
            except HorsLigne:
                self._envoyer(503, {"erreur": "hors ligne", "hors_ligne": True})
            except ErreurHTTP as e:
                self._envoyer(502, {"erreur": str(e)})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as e:  # noqa: BLE001
                traceback.print_exc()
                self._envoyer(500, {"erreur": str(e)})

        def do_POST(self):
            u = urllib.parse.urlsplit(self.path)
            q = dict(urllib.parse.parse_qsl(u.query))
            self._lu = None
            self._corps()
            try:
                return self._api_post(u.path[5:] if u.path.startswith("/api/") else "", q)
            except ValueError as e:
                self._envoyer(400, {"erreur": str(e)})
            except HorsLigne:
                self._envoyer(503, {"erreur": "hors ligne", "hors_ligne": True})
            except ErreurHTTP as e:
                self._envoyer(502, {"erreur": str(e)})
            except Exception as e:  # noqa: BLE001
                traceback.print_exc()
                self._envoyer(500, {"erreur": str(e)})

        def _image(self, reste):
            taille, _, chemin = reste.partition("/")
            if taille not in TAILLES or not re.fullmatch(r"[\w.-]+\.(jpg|png|svg|jpeg|webp)", chemin):
                return self._envoyer(404, {"erreur": "image"})
            try:
                f = app.image(taille, chemin)
            except (HorsLigne, ErreurHTTP):
                return self._envoyer(404, {"erreur": "image indisponible"})
            self._fichier(f, "public, max-age=2592000, immutable")

        def _retour_tmdb(self, q):
            if q.get("approved") == "true" and q.get("request_token"):
                try:
                    app.tmdb.connexion_fin(q["request_token"])
                    threading.Thread(target=app.tmdb.vider_file, daemon=True).start()
                    cible = "/#/reglages/tmdb?tmdb=ok"
                except Exception:  # noqa: BLE001
                    cible = "/#/reglages/tmdb?tmdb=erreur"
            else:
                cible = "/#/reglages/tmdb?tmdb=refus"
            self.send_response(302)
            self.send_header("Location", cible)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def _api_get(self, r, q):
            if r.startswith("ext/"):
                if not self._jeton_ok():
                    return self._envoyer(403, {"erreur": "jeton d'appairage invalide"})
                self._noter_extension()
                if r == "ext/ops":
                    return self._envoyer(200, app.ext_ops(q.get("p", ""), min(80, int(q.get("n") or 40)),
                                                          q.get("forcer") == "1"))
                if r == "ext/bonjour":
                    return self._envoyer(200, {"ok": True, "profil": app.stock.pid, "app": config.VERSION,
                                               "pseudo": app.stock.appareil.get("letterboxd_pseudo", ""),
                                               "modes": app.stock.appareil.get("modes_ext") or {"lb": "auto", "imdb": "clic"},
                                               "modif": app.stock.appareil.get("derniere_modif", 0),
                                               "a_faire": app.a_faire_ext(), "diagnostic": app.diag.demande_ext(),
                                               "amis": app.amis.a_faire() if app.stock.appareil.get("letterboxd_pseudo") else {}})
                return self._envoyer(404, {"erreur": "inconnu"})
            if r == "amis-refract-fil":
                return self._envoyer(200, app.fil_refract())
            if r.startswith("amis-lb/") or r == "amis-lb-fil":
                ext = app.stock.appareil.get("extension_info", {}).get("t", 0)
                pseudo = app.stock.appareil.get("letterboxd_pseudo", "")
                base = {"pseudo": pseudo, "extension": time.time() - ext < 3 * 86400}
                if not pseudo or not base["extension"]:
                    # pas d'extension ici (téléphone) : on montre quand même ce qui est connu, pour une fiche toujours pareille
                    cle = r.split("/", 1)[1] if "/" in r else ""
                    if re.fullmatch(r"m:\d+", cle):
                        return self._envoyer(200, app.avec_refract({**base, **app.amis.film_connu(cle)}, cle))
                    return self._envoyer(200, {**base, "indispo": True})
                if r == "amis-lb-fil":
                    return self._envoyer(200, {**base, **app.amis.fil_amis()})
                cle = r.split("/", 1)[1]
                if not re.fullmatch(r"m:\d+", cle):
                    return self._envoyer(200, {**base, "indispo": True})
                lu = app.amis.film(cle, q.get("forcer") == "1")
                connu = app.amis.film_connu(cle) if re.fullmatch(r"m:\d+", cle) else {}
                deja = {a.get("u") for a in lu.get("amis") or []}
                lu = dict(lu, amis=list(lu.get("amis") or []) + [a for a in connu.get("amis") or [] if a.get("u") not in deja])
                return self._envoyer(200, app.avec_refract({**base, **lu}, cle))
            if r == "etat":
                return self._envoyer(200, app.etat(q.get("amis_sig")))
            m = re.fullmatch(r"photo/([\w.-]+)", r)
            if m:
                ph = app.photo(m.group(1))
                if not ph:
                    return self._envoyer(404, {"erreur": "pas de photo"})
                return self._envoyer(200, ph[1], ph[0], {"Cache-Control": "public, max-age=31536000, immutable"})
            if r == "version":
                app.synchro.client_vu = time.time()
                return self._envoyer(200, {"v": app.stock.version, "sync": app.synchro.etat,
                                           "notifs": sum(1 for n in app.notifs.d["liste"] if not n["lu"])})
            if r == "base":
                return self._envoyer(200, app.base_json(q.get("si")))
            if r == "recherche":
                return self._envoyer(200, {"r": app.recherche_tolerante(q.get("q", ""), int(q.get("page", 1)))})
            m = re.fullmatch(r"titre/([mt]:\d+)", r)
            if m:
                d = app.titre(m.group(1))
                return self._envoyer(200 if d else 404, d or {"erreur": "introuvable"})
            m = re.fullmatch(r"saison/(\d+)/(\d+)", r)
            if m:
                return self._envoyer(200, app.tmdb.saison(m.group(1), m.group(2)) or {})
            m = re.fullmatch(r"personne/(\d+)", r)
            if m:
                d = app.personne(int(m.group(1)))
                return self._envoyer(200 if d else 404, d or {"erreur": "introuvable"})
            m = re.fullmatch(r"prix/personne/(\d+)", r)
            if m:
                return self._envoyer(200, {"prix": wiki.prix_personne(int(m.group(1)))})
            m = re.fullmatch(r"prix/titre/([mt]:\d+)", r)
            if m:
                r = wiki.prix_film(m.group(1))
                try:
                    r["personnes"] = wiki.prix_personnes_film(m.group(1))
                except Exception:  # noqa: BLE001
                    r["personnes"] = {}
                return self._envoyer(200, r)
            if r == "cinemas":
                return self._envoyer(200, {"r": app.cinemas(q.get("q", ""))})
            if r == "anniversaires":
                return self._envoyer(200, {"r": app.anniversaires()})
            if r == "top250":
                return self._envoyer(200, app.top250())
            if r == "jeu/plus_votes":
                return self._envoyer(200, {"r": app.plus_votes()})
            m = re.fullmatch(r"prediction/([mt]:\d+)", r)
            if m:
                return self._envoyer(200, app.prediction(m.group(1)))
            if r == "complements":
                return self._envoyer(200, app.complements([c for c in (q.get("c") or "").split(",") if c], calculer=q.get("calc") == "1"))
            if r == "predictions":
                return self._envoyer(200, app.predictions_decouvrir(q.get("type") or "m", q.get("formats") or "long", q.get("liste") or "top",
                                                                    int(q.get("debut") or 0), min(80, int(q.get("nb") or 40)), q.get("pf") == "1"))
            if r == "realisateurs-a-decouvrir":
                return self._envoyer(200, app.realisateurs_a_decouvrir())
            if r == "weather":
                return self._envoyer(200, dict(app.weather.etat, **{k: v for k, v in app.weather.reglages.items() if k != "canal"}))
            if r == "pred-commune":
                cles = [c for c in (q.get("cles") or "").split(",") if re.fullmatch(r"[mt]:\d+", c)]
                qui = [p for p in (q.get("qui") or "moi").split(",") if p][:8]
                return self._envoyer(200, {"r": app.pred_commune(cles, qui)})
            if r == "invitation":
                try:
                    return self._envoyer(200, cercle.invitation(app))
                except ValueError as e:
                    return self._envoyer(200, {"erreur": str(e)})
            if r == "twinpicks":                       # le palmarès Twin Picks d'un compte (écrit par le jeu)
                pid = re.sub(r"[^a-z0-9_-]", "", q.get("pid") or app.stock.pid)
                return self._envoyer(200, {"p": lire_json(os.path.join(config.CACHE, "twinpicks", pid + ".json")) if pid else None})
            if r == "weather/suivi":
                app.weather.releve()
                return self._envoyer(200, app.weather.suivi())
            if r == "weather/predictions":
                try:
                    return self._envoyer(200, app.weather.predictions(q.get("slug", "")))
                except Exception as e:  # noqa: BLE001
                    return self._envoyer(200, {"r": [], "erreur": str(e)[:200]})
            if r == "weather/pour":
                try:
                    return self._envoyer(200, {"personnes": app.weather.pour_film(q.get("cle", ""))})
                except Exception as e:  # noqa: BLE001
                    return self._envoyer(200, {"personnes": [], "erreur": app.weather._message(e)})
            if r == "alertes-pred":
                return self._envoyer(200, app.alertes_pred())
            m = re.fullmatch(r"recos-film/([mt]:\d+)", r)
            if m:
                return self._envoyer(200, app.recos_film(m.group(1)))
            if r == "filmos-a-aimer":
                return self._envoyer(200, app.filmos_a_aimer())
            if r == "prediction-bilan":
                return self._envoyer(200, app.bilan_prediction())
            if r == "premier-plan":
                return self._envoyer(200, app.premier_plan())
            if r == "nettoyage":
                return self._envoyer(200, app.nettoyage())
            if r == "geo/cinemas":
                return self._envoyer(200, app.carte_cinemas())
            m = re.fullmatch(r"fiche-imdb/([mt]:\d+)", r)
            if m:
                im = (app._meta(m.group(1)) or {}).get("im")
                return self._envoyer(200, imdbplus.fiche(im) if im else {})
            if r == "departs":
                return self._envoyer(200, {"r": app.departs_streaming()})
            if r == "dispo":
                return self._envoyer(200, app.dispo())
            if r == "palmares/ceremonies":
                return self._envoyer(200, [{"code": c, "nom": n, "prix": [{"code": k, "nom": lib} for k, lib, _ in l]} for c, n, l in config.CEREMONIES])
            m = re.fullmatch(r"palmares/(\w+)", r)
            if m and (m.group(1) in config.PRIX or m.group(1) in config.PRIX_TOUS):
                return self._envoyer(200, wiki.palmares(m.group(1)))
            if r == "palmares":
                return self._envoyer(200, {k: v[0] for k, v in config.PRIX.items()})
            if r == "filmos":
                ids = [int(x) for x in q.get("ids", "").split(",") if x.isdigit()]
                return self._envoyer(200, app.filmos(ids))
            m = re.fullmatch(r"fournisseurs/([mt]:\d+)", r)
            if m:
                return self._envoyer(200, app.tmdb.fournisseurs(m.group(1)))
            if r == "decouvrir":
                autorises = {"with_genres", "without_genres", "primary_release_date.gte", "primary_release_date.lte",
                             "first_air_date.gte", "first_air_date.lte", "with_origin_country",
                             "with_original_language", "vote_average.gte", "vote_count.gte", "with_runtime.gte",
                             "with_runtime.lte", "with_watch_providers", "with_keywords", "sort_by", "page",
                             "with_people", "with_companies"}
                params = {k: v for k, v in q.items() if k in autorises}
                if "with_watch_providers" in params:
                    params["watch_region"] = config.REGION
                    params["with_watch_monetization_types"] = "flatrate"
                return self._envoyer(200, app.tmdb.decouvrir(q.get("type", "movie"), **params))
            if r == "pourtoi/criteres":
                if time.time() - (getattr(app, "_sugg_t", 0)) > 6 * 3600 or not getattr(app, "_sugg", None):
                    app._sugg = decouverte.suggestions_criteres(app.stock, app.tmdb, app._meta)
                    app._sugg_t = time.time()
                return self._envoyer(200, {"r": app._sugg})
            if r == "recos":
                return self._envoyer(200, {"r": decouverte.recommandations(app.stock, app.tmdb)})
            if r == "sorties":
                return self._envoyer(200, {"r": decouverte.sorties_favoris(app.stock, app.tmdb)})
            m = re.fullmatch(r"collection/(\d+)", r)
            if m:
                return self._envoyer(200, app.tmdb.collection(int(m.group(1))) or {})
            m = re.fullmatch(r"motcle/(\d+)", r)
            if m:
                return self._envoyer(200, app.tmdb.mot_cle(int(m.group(1)), int(q.get("page", 1))))
            if r == "fournisseurs_liste":
                d = app.tmdb.get("/watch/providers/movie", ttl=30 * 86400, watch_region=config.REGION) or {}
                return self._envoyer(200, d)
            if r.startswith("envoi/"):
                return self._envoyer(200, app.envoi_titre(urllib.parse.unquote(r[6:])))
            if r == "envois":
                return self._envoyer(200, app.envois())
            if r == "erreurs":
                return self._envoyer(200, app.erreurs())
            if r == "diagnostic":
                return self._envoyer(200, app.diag.lire())
            if r == "seances":
                return self._envoyer(200, {"cinemas": app.seances.du_film(app._meta(q.get("cle", "")) or {})})
            if r == "cinemas/chercher":
                return self._envoyer(200, {"r": app.seances.chercher(q.get("q", ""))})
            if r == "cesoir":
                return self._envoyer(200, app.ce_soir())
            if r == "recap-mercredi":
                return self._envoyer(200, {"texte": app.recap_mercredi(forcer=True)})
            if r == "aucinema":
                return self._envoyer(200, app.au_cinema())
            if r == "semaine":
                return self._envoyer(200, app.sorties_semaine())
            if r == "sauvegardes":
                return self._envoyer(200, {"r": sauvegarde.liste(app.stock), "derniere": app.stock.appareil.get("sauvegarde_t", 0)})
            if r == "images":
                c = q.get("cle", "")
                type_, id_ = ("tv" if c.startswith("t:") else "movie"), int(c[2:])
                d = app.tmdb.get(f"/{type_}/{id_}/images", ttl=30 * 86400, langue=False, include_image_language="fr,en,null") or {}
                return self._envoyer(200, {"affiches": [i["file_path"] for i in (d.get("posters") or [])][:40],
                                           "fonds": [i["file_path"] for i in (d.get("backdrops") or [])][:30]})
            if r == "ouvrir":
                return self._envoyer(200, app.ouvrir(q.get("url", ""), q.get("tmdb", "")))
            if r == "anecdotes":
                return self._envoyer(200, app.anecdotes(q.get("cle", "")))
            if r == "similaires":
                return self._envoyer(200, app.similaires(q.get("cle", ""), q.get("par", "real")))
            if r == "plateformes/attente":
                return self._envoyer(200, app.en_attente(q.get("p", "")))
            if r == "tableau":
                return self._envoyer(200, app.tableau())
            if r == "profils":
                return self._envoyer(200, app.profils_disponibles())
            if r == "notifs":
                return self._envoyer(200, {"r": app.notifs.liste()})
            if r == "notifs/nouvelles":
                return self._envoyer(200, {"r": app.notifs.nouvelles(float(q.get("depuis") or 0)),
                                           "maintenant": time.time()})
            m = re.fullmatch(r"tache/(\w+)", r)
            if m:
                t = imports.TACHES.get(m.group(1))
                return self._envoyer(200 if t else 404, dict(t, non_trouves=t["non_trouves"][:200]) if t else {})
            if r == "tmdb/connexion":
                url = app.tmdb.connexion_debut(f"http://127.0.0.1:{app.port}/tmdb/retour")
                return self._envoyer(200, {"url": url})
            if r == "github/versions":
                return self._envoyer(200, {"r": app.synchro.versions()})
            if r == "monde":
                return self._fichier(app.monde(), "public, max-age=2592000")
            if r.startswith("export/"):
                return self._export(r[7:])
            return self._envoyer(404, {"erreur": "inconnu"})

        def _export(self, nom):
            doc = app.stock.doc or {}
            metas = {c: (app._meta(c) or {}) for c in app.cles_utiles(amis=False)}
            date = time.strftime("%Y-%m-%d")
            if nom == "letterboxd.csv":
                corps, type_, fichier = imports.export_letterboxd(doc, metas), "text/csv", f"silencio-letterboxd-{date}.csv"
            elif nom == "watchlist.csv":
                corps, type_, fichier = imports.export_watchlist_letterboxd(doc, metas), "text/csv", \
                    f"silencio-watchlist-{date}.csv"
            elif nom == "silencio.json":
                corps, type_, fichier = json.dumps(doc, ensure_ascii=False, indent=1), "application/json", \
                    f"silencio-{app.stock.pid}-{date}.json"
            elif nom == "complet.zip":
                noms = {i: (d.get("profil") or {}).get("nom") or i for i, d in app.stock.amis.items()}
                corps, type_, fichier = imports.export_complet(doc, metas, noms), "application/zip", f"silencio-complet-{date}.zip"
            else:
                return self._envoyer(404, {"erreur": "export inconnu"})
            self._envoyer(200, corps, type_ + "; charset=utf-8",
                          {"Content-Disposition": f'attachment; filename="{fichier}"'})

        def _noter_extension(self):
            """La version de l'extension et le navigateur (envoyés par Silencio Sync 1.11 et plus), pour le test."""
            x = self.headers.get("X-Silencio-Ext") or ""
            info = app.stock.appareil.setdefault("extension_info", {})
            info["t"] = time.time()
            if x:
                v, _, nav = x.partition(";")
                info.update(version=v.strip()[:20], navigateur=nav.strip()[:80])

        def _jeton_ok(self):
            return self.headers.get("X-Silencio-Jeton") == app.jeton_extension()

        def _api_post(self, r, q):
            if r == "weather/publier":
                return self._envoyer(200, app.weather.publier(forcer=True))
            if r in ("invitation/lire", "invitation/rejoindre", "amis/demande", "amis/retirer", "compte/secours",
                     "compte/code_secours", "avec/ignorer"):
                c = self._json()
                try:
                    if r == "invitation/lire":
                        return self._envoyer(200, cercle.lire(app, c.get("code")))
                    if r == "invitation/rejoindre":
                        return self._envoyer(200, cercle.rejoindre(app, c))
                    if r == "amis/demande":
                        cercle.demander(app, c.get("pid"))
                    elif r == "amis/retirer":
                        cercle.retirer(app, c.get("pid"))
                    elif r == "compte/secours":
                        res = cercle.secours(app, c)
                        app._apres_compte()
                        return self._envoyer(200, res)
                    elif r == "compte/code_secours":
                        return self._envoyer(200, {"ok": True, "secours": cercle.poser_secours(app, c.get("mot_de_passe") or "")})
                    elif r == "avec/ignorer":
                        l = app.stock.appareil.setdefault("avec_ignores", [])
                        l.append(str(c.get("id"))[:80])
                        app.stock.appareil["avec_ignores"] = l[-300:]
                        app.stock.sauver_appareil()
                    return self._envoyer(200, {"ok": True})
                except ValueError as e:
                    return self._envoyer(200, {"ok": False, "erreur": str(e)})
            if r == "refract/importer":
                return self._envoyer(200, app.importer_refract(forcer=True))
            if r == "weather/recommander":
                c = self._json()
                try:
                    return self._envoyer(200, app.weather.recommander(c.get("cle"), c.get("slug"), bool(c.get("oui", True)),
                                                                     bool(c.get("special")), c.get("mot")))
                except Exception as e:  # noqa: BLE001
                    return self._envoyer(200, {"ok": False, "erreur": str(e)[:200]})
            if r.startswith("ext/"):
                if not self._jeton_ok():
                    return self._envoyer(403, {"erreur": "jeton d'appairage invalide"})
                self._noter_extension()
                if r == "ext/resultats":
                    return self._envoyer(200, app.ext_resultats(self._json()))
                if r == "ext/diagnostic":
                    return self._envoyer(200, app.diag.resultat_ext(self._json()))
                if r == "ext/amis":
                    rep = app.amis.recevoir(self._json())
                    app.maj_photos()
                    return self._envoyer(200, rep)
                return self._envoyer(404, {"erreur": "inconnu"})
            if r == "diagnostic":
                return self._envoyer(200, app.diag.lancer(bool(self._json().get("complet"))))
            if r == "traduire":
                return self._envoyer(200, {"r": traduction.traduire([str(x)[:500] for x in (self._json().get("textes") or [])][:40])})
            if r == "sauvegardes/faire":
                return self._envoyer(200, {"nom": sauvegarde.faire(app.stock, forcer=True)})
            if r == "sauvegardes/restaurer":
                sauvegarde.restaurer(app.stock, self._json().get("nom", ""))
                app.synchro.demander(3)
                return self._envoyer(200, app.etat())
            if r == "raccourci":
                return self._envoyer(200, app.creer_raccourci())
            if r == "synchroniser":
                return self._envoyer(200, app.synchroniser_tout())
            if r == "compte/creer":
                compte.creer(app, self._json())
                app._apres_compte()
                return self._envoyer(200, app.etat())
            if r == "compte/connexion":
                compte.connexion(app, self._json())
                app._apres_compte()
                return self._envoyer(200, app.etat())
            if r == "compte/deconnexion":
                compte.deconnexion(app)
                return self._envoyer(200, app.etat())
            if r == "compte/mot_de_passe":
                compte.changer_mot_de_passe(app, self._json())
                return self._envoyer(200, {"ok": True})
            if r == "plateformes/depart":
                c = self._json()
                return self._envoyer(200, {"n": app.depart(c.get("plateforme"), bool(c.get("vide")))})
            if r == "plateformes/reessayer":
                p = self._json().get("plateforme")
                (app.stock.appareil.get("miroir_echecs") or {}).pop(p, None)
                app.stock.sauver_appareil()
                if p == "rf":
                    threading.Thread(target=app.refract.passage, daemon=True).start()
                return self._envoyer(200, app.etat())
            if r == "action":
                return self._envoyer(200, app.action(self._json()))
            if r == "profil/choisir":
                return self._envoyer(200, app.choisir_profil(self._json()))
            if r == "reglages":
                return self._envoyer(200, app.reglages(self._json()))
            if r == "sync":
                threading.Thread(target=app.synchro.cycle, daemon=True).start()
                return self._envoyer(200, {"ok": True})
            if r == "github/restaurer":
                app.synchro.restaurer(self._json()["sha"])
                return self._envoyer(200, app.etat())
            if r == "tmdb/deconnexion":
                app.tmdb.deconnexion()
                return self._envoyer(200, app.etat())
            if r == "notifs/lues":
                app.notifs.marquer_lues()
                return self._envoyer(200, {"ok": True})
            if r == "notifs/verifier":
                threading.Thread(target=app.notifs.verifier, args=(True,), daemon=True).start()
                return self._envoyer(200, {"ok": True})
            if r == "imdb/maj":
                threading.Thread(target=imdb.mettre_a_jour, args=(True,), daemon=True).start()
                return self._envoyer(200, {"ok": True})
            m = re.fullmatch(r"import/(\w+)", r)
            if m:
                sorte = m.group(1)
                if sorte in ("letterboxd", "imdb"):
                    octets = self._corps()
                    if not octets:
                        raise ValueError("Fichier vide.")
                    return self._envoyer(200, {"tache": app.importer(sorte, octets, q)})
                return self._envoyer(200, {"tache": app.importer(sorte, None, dict(q, **self._json()))})
            return self._envoyer(404, {"erreur": "inconnu"})
    return H


__all__ = ["App", "fabriquer_handler", "SECTIONS", "decouper"]
