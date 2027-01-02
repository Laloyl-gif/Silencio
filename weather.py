"""Weather Advice : publie ta « liste de conseils » vers le site statique (dépôt GitHub séparé).

Silencio écrit deux fichiers dans le dépôt du site :
  data/silencio.json   les films de la liste (fiche légère, tes notes, plateformes, bande-annonce)
                       + les films ajoutés à la main pour une personne dans le mode éditeur du site
  data/catalogue.json  tous tes films notés, en très court (pour chercher un film dans le mode éditeur)
Le site écrit lui-même data/edits.json (étiquettes, avertissements, pour/contre, liens perso) : Silencio ne fait que le lire.
Le jeton utilisé est celui de la synchro Silencio ; il n'est jamais écrit dans un fichier publié.
"""
import base64
import hashlib
import re
import json
import math
import os
import secrets
import threading
import time

import config
import imdb
from reseau import ErreurHTTP, requete
from stockage import ecrire_json, lire_json

DEPOT_DEFAUT = "Laloyl-gif/Weather-Advice"
LOURDS = ("s", "cmt", "ba", "b", "im")      # v49 : ce qui ne sert qu'à la fiche ouverte (data/details.json)
DELAI_MIN = 90               # v46 : au plus une publication automatique toutes les 90 secondes (le site lit GitHub en direct)


def _vivants(d):
    return {k: v for k, v in (d or {}).items() if isinstance(v, dict) and not v.get("x")}


def _propre(x):
    """JSON valide pour un navigateur : pas de NaN ni d'infini (Python les écrit, JavaScript les refuse)."""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _propre(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_propre(v) for v in x]
    return x


MOTS_EXIGEANTS = ("surreal", "avant-garde", "experimental", "art house", "arthouse", "black and white", "slow cinema",
                  "nonlinear", "dream", "minimalism", "philosophical", "silent film", "absurdism")


def niveau_cinephile(votes_imdb, votes_tmdb, annee, langue, duree, mots, genres):
    """De 1 (grand public) à 5 (pour cinéphiles avertis) : notoriété d'abord, puis âge, langue, durée, style."""
    v = votes_imdb if votes_imdb else (votes_tmdb or 0) * 12
    n = 1.0 if v >= 500000 else 1.6 if v >= 150000 else 2.4 if v >= 50000 else 3.1 if v >= 15000 else 3.8 if v >= 3000 else 4.4
    if annee and annee < 1960:
        n += 0.8
    elif annee and annee < 1980:
        n += 0.4
    if langue and langue not in ("en", "fr"):
        n += 0.4
    if duree and duree > 160:
        n += 0.3
    bas = " ".join(mots or []).lower()
    n += min(1.0, 0.5 * sum(1 for m in MOTS_EXIGEANTS if m in bas))
    if any(g in ("Animation", "Familial", "Family", "Comédie", "Comedy") for g in genres or []):
        n -= 0.3
    return int(min(5, max(1, round(n))))


class Weather:
    def __init__(self, app):
        self.app = app
        self.verrou = threading.Lock()
        self.etat = {"derniere": 0, "erreur": "", "films": 0, "sig": ""}
        self._personnes = (0, {})          # (date de lecture, edits.json « personnes »)
        self.verrou_suivi = threading.Lock()

    # ---- réglages (dans ton profil : ils suivent tes appareils)
    @property
    def reglages(self):
        r = ((self.app.stock.doc or {}).get("profil") or {}).get("reglages") or {}
        d = (r.get("weather_depot") or DEPOT_DEFAUT).strip()
        # on accepte aussi l'adresse complète (https://github.com/…/….git ou l'adresse du site)
        m = re.search(r"github\.com[/:]([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", d) or re.search(r"([\w-]+)\.github\.io/([\w.-]+)", d)
        if m:
            d = f"{m.group(1)}/{m.group(2)}"
        return {"liste": r.get("weather_liste") or "", "depot": d.strip("/ "), "canal": r.get("weather_canal") or ""}

    def canal(self):
        """Le canal ntfy.sh où les amis venus par leur lien perso envoient leurs coches (créé une fois, gardé dans le profil)."""
        c = self.reglages["canal"]
        if not c:
            c = "wa-" + secrets.token_hex(10)
            self.app.stock.action("profil", {"champs": {"reglages": {"weather_canal": c}}})
        return c

    def _api(self, methode, chemin, corps=None, brut=False):
        jeton = (self.app.synchro.reglages.get("jeton") or "").strip()
        if not jeton:
            raise ValueError("Ajoute d'abord ton jeton GitHub (Réglages › Synchronisation).")
        h = {"Accept": "application/vnd.github.raw+json" if brut else "application/vnd.github+json",
             "X-GitHub-Api-Version": "2022-11-28", "Authorization": "Bearer " + jeton}
        return requete(config.API_GITHUB + f"/repos/{self.reglages['depot']}" + chemin, methode, corps=corps,
                       entetes=h, brut=brut, delai=30)

    def _lire(self, chemin):
        try:
            r = self._api("GET", "/contents/" + chemin)
            return r.get("sha"), base64.b64decode(r.get("content") or "")
        except ErreurHTTP as e:
            if e.code == 404:
                return None, b""
            raise

    def _ecrire(self, chemin, octets, message):
        sha, ancien = self._lire(chemin)
        if ancien == octets:
            return False
        corps = {"message": message, "content": base64.b64encode(octets).decode("ascii")}
        if sha:
            corps["sha"] = sha
        self._api("PUT", "/contents/" + chemin, corps)
        return True

    # ---- contenu
    def _annotation(self, cle):
        doc = self.app.stock.doc
        j = [e for e in _vivants(doc.get("journal")).values()
             if e.get("cle") == cle and e.get("critique") and not e.get("critique_privee")]
        j.sort(key=lambda e: e.get("date", ""), reverse=True)
        return (j[0]["critique"] or "") if j else ""          # v54 : plus de limite de longueur

    def _film(self, cle, rang=None):
        titres = _vivants(self.app.stock.doc.get("titres"))
        t = titres.get(cle) or {}
        try:
            d = self.app.tmdb.details(cle) or {}
        except Exception:  # noqa: BLE001  (hors ligne : on se contente de la fiche courte)
            d = {}
        m = self.app._meta(cle) or {}
        if not d and not m:
            return None
        film = cle.startswith("m:")
        credits = d.get("credits") or d.get("aggregate_credits") or {}
        reals = [c["name"] for c in credits.get("crew") or [] if c.get("job") == "Director"][:3] \
            or [c["name"] for c in d.get("created_by") or []][:2]
        videos = [v for v in ((d.get("videos") or {}).get("results") or []) if v.get("site") == "YouTube"]
        videos.sort(key=lambda v: (v.get("type") != "Trailer", v.get("iso_639_1") != "fr", not v.get("official")))
        fourn = ((d.get("watch/providers") or {}).get("results") or {}).get(config.REGION) or {}
        pf, vus = [], set()
        for p in (fourn.get("flatrate") or []) + (fourn.get("free") or []) + (fourn.get("ads") or []):
            if p.get("provider_id") not in vus:
                vus.add(p.get("provider_id"))
                pf.append({"n": p.get("provider_name"), "l": p.get("logo_path")})
        n_imdb = imdb.note(m.get("im") or (d.get("external_ids") or {}).get("imdb_id"))
        n_lb = self.app.note_letterboxd(cle) if film else None
        date = d.get("release_date") or d.get("first_air_date") or ""
        mots = [k.get("name") for k in ((d.get("keywords") or {}).get("keywords") or (d.get("keywords") or {}).get("results") or [])][:30]
        out = {
            "cle": cle, "t": d.get("title") or d.get("name") or m.get("t") or cle,
            "to": d.get("original_title") or d.get("original_name") or "",
            "a": int(date[:4]) if date[:4].isdigit() else m.get("a"),
            "r": reals, "g": [g.get("name") for g in d.get("genres") or []][:4],
            "d": d.get("runtime") or (d.get("episode_run_time") or [None])[0] or m.get("r"),
            "p": d.get("poster_path") or m.get("af"), "b": d.get("backdrop_path") or m.get("fd"),
            "s": (d.get("overview") or "")[:700],
            "im": m.get("im") or (d.get("external_ids") or {}).get("imdb_id"),
            "ni": n_imdb[0] if n_imdb else None, "nl": n_lb,
            "n": t.get("note"), "cmt": self._annotation(cle),
            "pf": pf[:6], "ba": videos[0]["key"] if videos else None,
            "ac": [c["name"] for c in (credits.get("cast") or [])[:6]], "mc": [x for x in mots if x],
        }
        out["ci"] = niveau_cinephile(n_imdb[1] if n_imdb else None, d.get("vote_count"), out.get("a"), d.get("original_language"),
                                     out.get("d"), mots, [g.get("name") for g in d.get("genres") or []])
        if rang is not None:
            out["rang"] = rang
        return {k: v for k, v in out.items() if v not in (None, "", [])}

    def contenu(self, edits=None):
        doc = self.app.stock.doc or {}
        lid = self.reglages["liste"]
        liste = _vivants(doc.get("listes")).get(lid)
        if not liste:
            raise ValueError("Choisis d'abord ta liste de conseils (Modifier la liste › Liste de conseils).")
        films, faits = [], set()
        for i, cle in enumerate(liste.get("items") or []):
            f = self._film(cle, i)
            if f:
                films.append(f)
                faits.add(cle)
        # les films choisis pour une personne dans le mode éditeur, même hors de la liste
        for p in ((edits or {}).get("personnes") or {}).values():
            for cle in p.get("films") or []:
                if cle not in faits and isinstance(cle, str) and ":" in cle:
                    f = self._film(cle)
                    if f:
                        f["hors"] = 1
                        films.append(f)
                        faits.add(cle)
        titres = _vivants(doc.get("titres"))
        catalogue = []
        for cle, t in titres.items():
            if t.get("note"):
                m = self.app._meta(cle) or {}
                catalogue.append({"cle": cle, "t": m.get("t") or cle, "a": m.get("a"), "n": t["note"], "p": m.get("af"),
                                  "d": m.get("r")})
        catalogue.sort(key=lambda x: (-(x["n"] or 0), x["t"]))
        nom = ((doc.get("profil") or {}).get("nom") or "").strip()
        return {"nom": "Weather Advice", "auteur": nom, "liste": liste.get("nom"), "canal": self.canal(),
                "maj": time.strftime("%d/%m/%Y"), "films": films}, catalogue

    def avis_publics(self):
        """v49 : les notes et petits avis des visiteurs qui ont accepté de les montrer aux autres (case dans Mes films
        du site) : {clé: [{q: prénom, n: note sur 10, a: avis}]}."""
        d = (lire_json(self._f_suivi(), {}) or {}).get("personnes", {})
        noms = {k: (v or {}).get("nom") or k for k, v in self.personnes().items()}
        r = {}
        for slug, pe in d.items():
            if not pe.get("public") or slug not in noms:
                continue
            prenom = str(noms[slug]).split(" ")[0][:20]
            for c, n in (pe.get("vus") or {}).items():
                a = (pe.get("avis") or {}).get(c, "")
                if n or a:
                    r.setdefault(c, []).append({"q": prenom, "s": slug, **({"n": n} if n else {}), **({"a": a} if a else {})})
        return r

    def signature(self):
        doc = self.app.stock.doc or {}
        lid = self.reglages["liste"]
        l = _vivants(doc.get("listes")).get(lid) or {}
        titres = _vivants(doc.get("titres"))
        items = l.get("items") or []
        notes = [titres.get(c, {}).get("note") for c in items]
        nb = sum(1 for t in titres.values() if t.get("note"))
        # v46 : un film ajouté pour une personne dans le mode éditeur du site part aussi tout de suite
        pour = sorted({c for p in self.personnes().values() for c in p.get("films") or [] if isinstance(c, str)})
        avis = hashlib.sha1(json.dumps(self.avis_publics(), sort_keys=True).encode()).hexdigest()[:10]
        return hashlib.sha1(json.dumps([lid, self.reglages["depot"], items, notes, nb, pour, avis, time.strftime("%Y-%W")]).encode()).hexdigest()

    def _message(self, e):
        """Une erreur GitHub dite en clair, avec quoi faire."""
        d = self.reglages["depot"]
        code = getattr(e, "code", None)
        if code == 401:
            return "Jeton GitHub refusé (expiré ou régénéré) : recolle-le dans Réglages › Amis et synchro."
        if code == 403:
            return f"Ton jeton Silencio n'a pas le droit d'écrire dans {d} : ajoute ce dépôt au jeton sur GitHub (Contents : Read and write)."
        if code == 404:
            return f"Dépôt {d} introuvable : vérifie son nom (Modifier la liste › Dépôt du site)."
        if code in (409, 422):
            return "Le fichier a changé pendant l'envoi : clique à nouveau sur Publier."
        return str(e)[:200]

    # ---- les personnes (lues dans edits.json du site) et les recommandations faites depuis Silencio
    def edits(self, frais=False):
        t, e = self._personnes
        if frais or time.time() - t > 100:
            try:
                _, brut = self._lire("data/edits.json")
                e = json.loads(brut.decode("utf-8")) if brut else {}
                self._personnes = (time.time(), e)
            except Exception:  # noqa: BLE001  (hors ligne : on garde la dernière lecture)
                pass
        return e or {}

    def personnes(self, frais=False):
        return self.edits(frais).get("personnes") or {}

    def pour_film(self, cle):
        """Pour la fenêtre « Recommander à… » : chaque personne, si le film est pour elle, « spécialement », son message."""
        e = self.edits(frais=True)
        mots = ((e.get("films") or {}).get(cle) or {}).get("mots") or {}
        return [{"slug": s, "nom": p.get("nom") or s, "pour": cle in (p.get("films") or []), "spe": cle in (p.get("spe") or []),
                 "mot": mots.get(s, "")} for s, p in (e.get("personnes") or {}).items()]

    def recommander(self, cle, slug, oui=True, special=False, mot=None):
        """Ajoute (ou retire) un film pour une personne dans edits.json, avec « spécialement » et un message."""
        if not re.fullmatch(r"[mt]:\d+", cle or ""):
            raise ValueError("Film inconnu")
        for _ in range(3):                                # si le site a écrit entre-temps, on relit et on recommence
            sha, brut = self._lire("data/edits.json")
            e = json.loads(brut.decode("utf-8")) if brut else {}
            e.setdefault("films", {}); e.setdefault("personnes", {})
            p = e["personnes"].get(slug)
            if p is None:
                raise ValueError("Personne inconnue : crée-la dans le mode éditeur du site.")
            films, spe = list(p.get("films") or []), list(p.get("spe") or [])
            films = [c for c in films if c != cle] + ([cle] if oui else [])
            spe = [c for c in spe if c != cle] + ([cle] if oui and special else [])
            p["films"], p["spe"] = films, spe
            if mot is not None:
                f = e["films"].setdefault(cle, {})
                mots = dict(f.get("mots") or {})
                if mot.strip() and oui:
                    mots[slug] = mot.strip()[:500]
                else:
                    mots.pop(slug, None)
                f["mots"] = mots
            e["maj"] = time.strftime("%Y-%m-%d")
            octets = json.dumps(_propre(e), ensure_ascii=False, indent=1, allow_nan=False).encode("utf-8")
            corps = {"message": "Silencio : recommandation", "content": base64.b64encode(octets).decode("ascii")}
            if sha:
                corps["sha"] = sha
            try:
                self._api("PUT", "/contents/data/edits.json", corps)
            except ErreurHTTP as x:
                if x.code in (409, 422):
                    continue
                raise ValueError(self._message(x)) from x
            self._personnes = (time.time(), e)
            # un film hors de la liste générale doit être exporté pour apparaître sur sa page
            threading.Thread(target=self.publier, kwargs={"forcer": True}, daemon=True).start()
            return {"ok": True, "films": films, "spe": spe}
        raise ValueError("Le site a changé pendant l'envoi : réessaie.")

    def _f_suivi(self):
        return os.path.join(config.CACHE, f"weather_suivi_{self.app.stock.pid}.json")

    def releve(self):
        """Lit les messages des amis sur le canal ntfy (gardés 12 h par ntfy.sh) et prévient pour chaque film vu."""
        r = self.reglages
        if not r["liste"] or not r["canal"]:
            return 0
        with self.verrou_suivi:
            f = self._f_suivi()
            d = lire_json(f, {}) or {}
            d.setdefault("personnes", {}); d.setdefault("vus_ids", [])
            depuis = d.get("depuis") or "12h"
            try:
                brut = requete(f"{config.NTFY}/{r['canal']}/json?poll=1&since={depuis}", brut=True, delai=20)
            except Exception:  # noqa: BLE001
                return 0
            texte = brut.decode("utf-8", "replace") if isinstance(brut, bytes) else str(brut)
            self._relu = False
            noms = {k: (v or {}).get("nom") or k for k, v in self.personnes().items()}
            nb = 0
            for ligne in texte.splitlines():
                try:
                    m = json.loads(ligne)
                except ValueError:
                    continue
                if m.get("event") != "message" or m.get("id") in d["vus_ids"]:
                    continue
                d["vus_ids"] = (d["vus_ids"] + [m["id"]])[-400:]
                d["depuis"] = m["id"]
                try:
                    x = json.loads(m.get("message") or "")
                except ValueError:
                    continue
                slug = str(x.get("p") or "")[:40]
                if slug and slug not in noms and not getattr(self, "_relu", False):   # une personne toute neuve ?
                    self._relu = True
                    noms = {k: (v or {}).get("nom") or k for k, v in self.personnes(frais=True).items()}
                if not slug or slug not in noms:          # seulement les liens perso connus
                    continue
                pe = d["personnes"].setdefault(slug, {"vus": {}, "avis": {}, "envies": [], "journal": []})
                pe["vu_le"] = m.get("time") or time.time()
                if x.get("e") == "etat":
                    vus = {}
                    for bout in str(x.get("vus") or "").split(","):
                        if "=" in bout:
                            c, n = bout.split("=", 1)
                            if re.fullmatch(r"[mt]:\d+", c):
                                try:
                                    vus[c] = float(n)
                                except ValueError:
                                    pass
                    if int(x.get("i") or 0) == 0:
                        pe["public"] = bool(x.get("pub"))          # v49 : montre ses notes et avis aux autres visiteurs
                        pe["vus"] = {}
                        pe["envies"] = [c for c in str(x.get("env") or "").split(",") if re.fullmatch(r"[mt]:\d+", c)]
                    pe["vus"].update(vus)
                elif x.get("e") == "avis":               # v54 : un long avis arrive en plusieurs morceaux
                    c = str(x.get("c") or "")
                    if not re.fullmatch(r"[mt]:\d+", c):
                        continue
                    cle_m = f"{slug}|{c}|{str(x.get('id') or '')[:20]}"
                    mo = d.setdefault("morceaux", {}).setdefault(cle_m, {"nb": int(x.get("nb") or 1), "bouts": {}, "t": time.time()})
                    mo["bouts"][str(int(x.get("i") or 0))] = str(x.get("a") or "")
                    if len(mo["bouts"]) >= mo["nb"]:
                        texte = "".join(mo["bouts"][str(i)] for i in range(mo["nb"]) if str(i) in mo["bouts"])[:20000]
                        pe["avis"][c] = texte
                        for e in pe["journal"]:
                            if e.get("c") == c:
                                e["a"] = texte
                                break
                        d["morceaux"].pop(cle_m, None)
                    d["morceaux"] = {k: v for k, v in d["morceaux"].items() if time.time() - v.get("t", 0) < 7 * 86400}
                elif x.get("e") == "vu":
                    c = str(x.get("c") or "")
                    if not re.fullmatch(r"[mt]:\d+", c):
                        continue
                    n = x.get("n")
                    deja = c in pe["vus"] and pe["vus"][c] == (n or 0)
                    pe["vus"][c] = float(n or 0)
                    if x.get("a"):
                        pe["avis"][c] = str(x["a"])[:20000]
                    pe["journal"] = ([{"c": c, "n": n, "a": x.get("a") or "", "t": m.get("time")}] + pe["journal"])[:60]
                    if not deja:
                        meta = self.app._meta(c) or {}
                        titre = meta.get("t") or c
                        et = ("★" * int((n or 0) // 2) + ("½" if (n or 0) % 2 else "")) if n else "vu"
                        self.app.notifs.ajouter(f"wa:{m['id']}", "ami", f"{noms[slug]} a vu {titre}",
                                                f"{et}{' · « ' + str(x.get('a'))[:120] + ' »' if x.get('a') else ''}",
                                                f"#/titre/{c}", meta.get("af"))
                        nb += 1
            ecrire_json(f, d)
            return nb

    def predictions(self, slug, n=40):
        """v46 : ce qu'une personne devrait aimer, d'après ses notes sur le site : les films de ta liste et ceux que tu as
        bien notés (7 et plus), pas encore vus par elle, avec sa note prédite. Pour lui en conseiller d'autres."""
        import prediction
        d = (lire_json(self._f_suivi(), {}) or {}).get("personnes", {}).get(slug) or {}
        vus = {c: float(v) for c, v in (d.get("vus") or {}).items() if re.fullmatch(r"[mt]:\d+", c)}
        notes = {c: v for c, v in vus.items() if v and v > 0}
        doc = self.app.stock.doc or {}
        liste = set((_vivants(doc.get("listes")).get(self.reglages["liste"]) or {}).get("items") or [])
        p = self.personnes().get(slug) or {}
        deja = set(p.get("films") or [])
        titres = _vivants(doc.get("titres"))
        cands = [c for c in liste | {c for c, t in titres.items() if (t.get("note") or 0) >= 7} if c not in vus]
        metas = {c: m for c in set(notes) | set(cands) if (m := self.app._meta(c))}
        mo = prediction.Modele({c: notes[c] for c in notes if c in metas}, metas) if sum(1 for c in notes if c in metas) >= 10 else None
        ecart = 0.0
        if mo is None:
            e = [notes[c] - b for c in notes if c in metas and (b := prediction.base_publique(metas[c])) is not None]
            ecart = sum(e) / len(e) * min(1.0, len(e) / 5) if e else 0.0
        r = []
        for c in cands:
            m = metas.get(c)
            if not m:
                continue
            if mo is not None:
                v = mo.predire(m, cle=c)
            else:
                b = prediction.base_publique(m)
                v = None if b is None else max(1.0, min(10.0, b + ecart))
            if v is None:
                continue
            r.append({"cle": c, "p": round(float(v), 1), "liste": c in liste, "reco": c in deja,
                      "moi": (titres.get(c) or {}).get("note")})
        r.sort(key=lambda x: -x["p"])
        return {"notes": len(notes), "modele": "complet" if mo is not None else "simple", "r": r[:n]}

    def suivi(self):
        """L'avancement de chaque personne : ses recos vues, la liste générale, ses envies, sa dernière visite."""
        doc = self.app.stock.doc or {}
        liste = _vivants(doc.get("listes")).get(self.reglages["liste"]) or {}
        generale = set(liste.get("items") or [])
        d = lire_json(self._f_suivi(), {}) or {}
        sortie = []
        for slug, p in self.personnes(frais=True).items():
            pe = (d.get("personnes") or {}).get(slug) or {}
            vus = pe.get("vus") or {}
            recos = list(p.get("films") or [])
            sortie.append({
                "slug": slug, "nom": p.get("nom") or slug, "vu_le": pe.get("vu_le"),
                "recos": recos, "spe": list(p.get("spe") or []), "recos_vues": sum(1 for c in recos if c in vus),
                "liste": len(generale), "liste_vus": sum(1 for c in generale if c in vus),
                "vus": vus, "avis": pe.get("avis") or {}, "envies": pe.get("envies") or [], "journal": pe.get("journal") or [],
            })
        sortie.sort(key=lambda x: -(x["vu_le"] or 0))
        return {"personnes": sortie, "canal": bool(self.reglages["canal"])}

    # ---- publication
    def publier(self, forcer=False, vite=False):
        if not self.reglages["liste"] or not self.app.synchro.active:
            return {"ok": False, "raison": "inactif"}
        if not self.verrou.acquire(blocking=False):
            return {"ok": False, "raison": "en cours"}
        try:
            sig = self.signature()
            if not forcer and (sig == self.etat["sig"] or (not vite and time.time() - self.etat["derniere"] < DELAI_MIN)):
                return {"ok": True, "inchange": True}
            _, brut = self._lire("data/edits.json")
            try:
                edits = json.loads(brut.decode("utf-8")) if brut else {}
            except ValueError:
                edits = {}
            donnees, catalogue = self.contenu(edits)
            enc = lambda x: json.dumps(_propre(x), ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")  # noqa: E731
            # v49 : site allégé. La liste garde ce qui sert aux affiches, aux filtres et aux notes prédites ; le synopsis,
            # ton avis, la bande-annonce, l'image de fond et le lien IMDb partent dans details.json, lu à la première fiche
            details = {}
            for f in donnees["films"]:
                d = {k: f.pop(k) for k in LOURDS if k in f}
                if d:
                    details[f["cle"]] = d
            donnees["details"] = 1
            donnees["avis"] = self.avis_publics()
            self._ecrire("data/details.json", enc(details), "Silencio : fiches détaillées")
            a = self._ecrire("data/silencio.json", enc(donnees), "Silencio : liste de conseils")
            b = self._ecrire("data/catalogue.json", enc(catalogue), "Silencio : catalogue")
            if not brut:
                self._ecrire("data/edits.json", enc({"films": {}, "personnes": {}, "tags": [], "tw": []}), "Weather Advice : départ")
            self.etat.update(derniere=time.time(), erreur="", films=len(donnees["films"]), sig=sig)
            return {"ok": True, "films": len(donnees["films"]), "change": a or b}
        except Exception as e:  # noqa: BLE001
            msg = self._message(e)
            self.etat.update(erreur=msg, derniere=time.time())
            return {"ok": False, "erreur": msg}
        finally:
            self.verrou.release()
