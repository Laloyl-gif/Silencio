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
import threading
import time

import config
import imdb
from reseau import ErreurHTTP, requete

DEPOT_DEFAUT = "Laloyl-gif/Weather-Advice"
DELAI_MIN = 10 * 60          # au plus une publication automatique toutes les 10 minutes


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


class Weather:
    def __init__(self, app):
        self.app = app
        self.verrou = threading.Lock()
        self.etat = {"derniere": 0, "erreur": "", "films": 0, "sig": ""}

    # ---- réglages (dans ton profil : ils suivent tes appareils)
    @property
    def reglages(self):
        r = ((self.app.stock.doc or {}).get("profil") or {}).get("reglages") or {}
        d = (r.get("weather_depot") or DEPOT_DEFAUT).strip()
        # on accepte aussi l'adresse complète (https://github.com/…/….git ou l'adresse du site)
        m = re.search(r"github\.com[/:]([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", d) or re.search(r"([\w-]+)\.github\.io/([\w.-]+)", d)
        if m:
            d = f"{m.group(1)}/{m.group(2)}"
        return {"liste": r.get("weather_liste") or "", "depot": d.strip("/ ")}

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
        return (j[0]["critique"] or "")[:500] if j else ""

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
        mots = [k.get("name") for k in ((d.get("keywords") or {}).get("keywords") or (d.get("keywords") or {}).get("results") or [])][:12]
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
                catalogue.append({"cle": cle, "t": m.get("t") or cle, "a": m.get("a"), "n": t["note"]})
        catalogue.sort(key=lambda x: (-(x["n"] or 0), x["t"]))
        nom = ((doc.get("profil") or {}).get("nom") or "").strip()
        return {"nom": "Weather Advice", "auteur": nom, "liste": liste.get("nom"),
                "maj": time.strftime("%d/%m/%Y"), "films": films}, catalogue

    def signature(self):
        doc = self.app.stock.doc or {}
        lid = self.reglages["liste"]
        l = _vivants(doc.get("listes")).get(lid) or {}
        titres = _vivants(doc.get("titres"))
        items = l.get("items") or []
        notes = [titres.get(c, {}).get("note") for c in items]
        nb = sum(1 for t in titres.values() if t.get("note"))
        return hashlib.sha1(json.dumps([lid, self.reglages["depot"], items, notes, nb, time.strftime("%Y-%W")]).encode()).hexdigest()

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

    # ---- publication
    def publier(self, forcer=False):
        if not self.reglages["liste"] or not self.app.synchro.active:
            return {"ok": False, "raison": "inactif"}
        if not self.verrou.acquire(blocking=False):
            return {"ok": False, "raison": "en cours"}
        try:
            sig = self.signature()
            if not forcer and (sig == self.etat["sig"] or time.time() - self.etat["derniere"] < DELAI_MIN):
                return {"ok": True, "inchange": True}
            _, brut = self._lire("data/edits.json")
            try:
                edits = json.loads(brut.decode("utf-8")) if brut else {}
            except ValueError:
                edits = {}
            donnees, catalogue = self.contenu(edits)
            enc = lambda x: json.dumps(_propre(x), ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")  # noqa: E731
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
