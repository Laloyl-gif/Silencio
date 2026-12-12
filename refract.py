"""Refract, par son API officielle (https://getrefract.app/developers) : une clé personnelle « rfk_… » créée dans
l'appli Refract suffit, elle ne demande jamais de se reconnecter.

Ce que Silencio envoie (API v1, vérifiée dans https://getrefract.app/v1/openapi.json) : films vus (avec la date),
épisodes vus ou non, watchlist (ajout, retrait), notes des films et des séries (entier de 1 à 10).
Jamais DELETE /v1/library/{id} : il effacerait aussi les visionnages et la note chez Refract.
"""
import hashlib
import re
import json
import time
import urllib.parse

import config
import miroir
from reseau import ErreurHTTP, HorsLigne, requete

AGENT = "Silencio/" + config.VERSION


class Ralentir(ErreurHTTP):
    """Refract demande d'attendre (429) : on s'arrête là, rien n'est compté comme raté."""

    def __init__(self, secondes):
        super().__init__(429, f"Refract demande d'attendre {secondes} s")
        self.secondes = secondes


ENTRE_DEUX = 1.2                                       # secondes entre deux requêtes (rythme tranquille)
PAR_PASSAGE = 25                                       # opérations au plus par passage (un passage par minute)


class Refract:
    def __init__(self, stock, meta):
        self.stock = stock
        self.meta = meta                                   # fonction : clé -> fiche compacte (identifiant IMDb…)
        self.etat = {"erreur": "", "dernier": 0, "en_cours": False, "pause_jusqua": 0}

    @property
    def cle(self):
        return (self.stock.appareil.get("refract") or {}).get("cle", "")

    def _req(self, methode, chemin, corps=None, idem=None, params=None):
        h = {"Authorization": "Bearer " + self.cle, "Accept": "application/json", "User-Agent": AGENT}
        if idem:
            h["Idempotency-Key"] = idem
        for essai in range(3):
            try:
                return requete(config.API_REFRACT.rstrip("/") + "/" + chemin.lstrip("/"), methode, params=params,
                               corps=corps, entetes=h, delai=20)
            except ErreurHTTP as e:
                texte = (e.corps or b"").decode("utf-8", "replace")
                if e.code == 409 and "concurrent_modification" in texte and essai < 2:
                    time.sleep(0.5)
                    continue
                if e.code == 429:
                    try:
                        attente = int(float((getattr(e, "entetes", None) or {}).get("retry-after") or 0))
                    except ValueError:
                        attente = 0
                    raise Ralentir(max(60, min(attente or 300, 3600))) from None
                if e.code in (500, 502, 503) and essai < 2:
                    time.sleep(3 * (essai + 1))
                    continue
                raise
            finally:
                time.sleep(ENTRE_DEUX * (0 if methode == "GET" and chemin == "me" else 1))

    def moi(self):
        return self._req("GET", "me")

    # ---- coups de cœur et critiques : envoyés seulement si la description officielle de l'API les propose
    def capacites(self, forcer=False):
        app = self.stock.appareil
        caps = app.get("refract_caps2") or {}
        if forcer or time.time() - caps.get("verifie", 0) > 86400:
            try:
                doc = requete(config.API_REFRACT.rstrip("/") + "/openapi.json", entetes={"User-Agent": AGENT}, delai=20)
                caps = dict(lire_capacites(doc), verifie=time.time())
            except (HorsLigne, ErreurHTTP, ValueError):
                caps = dict(caps, verifie=time.time() - 86400 + 3600)        # nouvel essai dans une heure
            avant = set(k for k in ("favori", "critique") if (app.get("refract_caps2") or {}).get(k))
            app["refract_caps2"] = caps
            nouveaux = [k for k in ("favori", "critique") if caps.get(k) and k not in avant]
            miroir.CAPS_RF.update({k: caps.get(k) for k in ("favori", "critique")})
            if nouveaux and (app.get("miroir_depart") or {}).get("rf") and self.stock.doc:
                # ce qui existait avant la liaison avec Refract ne part pas : seulement tes ajouts suivants
                miroir.poser_depart_avant(self.stock, "rf", app["miroir_depart"]["rf"])
            self.stock.sauver_appareil()
        else:
            miroir.CAPS_RF.update({k: caps.get(k) for k in ("favori", "critique")})
        return caps

    def _comptes_avec(self, avec):
        """Les comptes Refract des compagnons de ce visionnage (ceux que tu as reliés dans les Réglages)."""
        liens = (((self.stock.doc or {}).get("profil") or {}).get("reglages") or {}).get("comptes_refract") or {}
        return [liens[a] for a in avec if liens.get(a)]

    # ---- le fil de tes amis sur Refract (si l'API le propose)
    def fil_amis(self):
        caps = self.capacites()
        if not self.cle or not caps.get("fil"):
            return {"indispo": True}
        rep = self._req("GET", caps["fil"]["chemin"], params={"limit": 50}) or {}
        brut = rep if isinstance(rep, list) else next((rep[k] for k in ("data", "items", "results", "activities", "feed") if isinstance(rep.get(k), list)), [])
        items = []
        for it in brut[:80]:
            if not isinstance(it, dict):
                continue
            u = it.get("user") or it.get("actor") or it.get("profile") or {}
            film = it.get("movie") or it.get("item") or it.get("media") or it.get("title") or {}
            if not isinstance(film, dict):
                film = {}
            ids = film.get("ids") or {}
            tmdb = film.get("tmdb_id") or ids.get("tmdb") or it.get("tmdb_id")
            rev = it.get("review")
            critique = rev if isinstance(rev, str) else ((rev or {}).get("text") or (rev or {}).get("body") or "") if isinstance(rev, dict) else ""
            note = it.get("rating") if it.get("rating") is not None else it.get("score")
            if note is None and isinstance(rev, dict):
                note = rev.get("rating")
            if isinstance(note, dict):
                note = note.get("value") or note.get("rating")
            try:
                note10 = float(note) if note is not None else None          # Refract note sur 10
            except (TypeError, ValueError):
                note10 = None
            av = next((v for v in (u.get("avatar_url"), u.get("avatar"), u.get("image"), u.get("picture"), u.get("photo")) if isinstance(v, str) and v.startswith("https://")), "")
            items.append({"u": str(u.get("username") or u.get("id") or ""), "nom": u.get("name") or u.get("username") or "", "avatar": av,
                          "titre": film.get("title") or "", "annee": str(film.get("year") or (film.get("release_date") or "")[:4]),
                          "tmdb": str(tmdb or ""), "note": note10 / 2 if note10 else None, "note10": note10, "coeur": bool(it.get("liked") or it.get("favorite")),
                          "critique": (critique or "")[:600], "quand": str(it.get("created_at") or it.get("watched_at") or it.get("date") or "")[:10],
                          "source": "refract"})
        return {"items": [x for x in items if x["titre"]]}

    # ---- identifiants Refract (mis en cache sur l'appareil)
    def identifiant(self, cle):
        cache = self.stock.appareil.setdefault("refract_ids", {})
        if cle in cache:
            return cache[cle]
        type_ = "movie" if cle.startswith("m:") else "show"
        essais = [("tmdb", cle[2:])]
        im = (self.meta(cle) or {}).get("im")
        if im:
            essais.append(("imdb", im))
        trouve = None
        for sorte, valeur in essais:
            try:
                r = self._req("GET", f"search/{sorte}/{urllib.parse.quote(str(valeur))}", params={"type": type_})
            except ErreurHTTP as e:
                if e.code == 404:
                    continue
                raise
            data = (r or {}).get("data") or []
            if data:
                ids = data[0].get("ids") or data[0]
                trouve = ids.get("refract")
                if trouve:
                    break
        cache[cle] = trouve
        return trouve

    # ---- v46 : Refract comme appli principale (un ami) : ses notes et ses films vus arrivent dans Silencio
    def bibliotheque(self):
        """[(clé, note sur 10 ou None, date vue « AAAA-MM-JJ » ou "")] : ta bibliothèque Refract (films et séries).
        L'adresse exacte dépend de l'API : on essaie celles que sa description annonce, puis les plus probables."""
        caps = self.capacites()
        connus = [c.split(" ", 1)[1] for c in caps.get("chemins") or [] if c.startswith("GET ")]
        candidats = [re.sub(r"^/?v1/?", "", c) for c in connus
                     if re.search(r"library|ratings|history|watched", c.lower()) and "{" not in c]
        for ch in candidats + ["library", "ratings", "history"]:
            try:
                titres = self._lister_bibliotheque(ch)
            except ErreurHTTP as e:
                if e.code in (404, 405):
                    continue
                raise
            if titres:
                return titres
        raise ValueError("L'API Refract ne donne pas (encore) la liste de ta bibliothèque.")

    def _lister_bibliotheque(self, chemin):
        r_tout, curseur = {}, None
        for _ in range(60):
            r = self._req("GET", chemin, params={"limit": 200, **({"cursor": curseur} if curseur else {})}) or {}
            data = r if isinstance(r, list) else next((r[k] for k in ("data", "items", "results", "library") if isinstance(r.get(k), list)), [])
            for it in data:
                if not isinstance(it, dict):
                    continue
                media = it.get("movie") or it.get("show") or it.get("media") or it.get("item") or it
                ids = (media.get("ids") if isinstance(media, dict) else None) or it.get("ids") or {}
                tmdb = ids.get("tmdb") or (media.get("tmdb_id") if isinstance(media, dict) else None) or it.get("tmdb_id")
                if not tmdb:
                    continue
                typ = str(it.get("type") or (media.get("type") if isinstance(media, dict) else "") or "")
                cle = ("t:" if typ in ("show", "tv", "series") or it.get("show") else "m:") + str(tmdb)
                note = next((it.get(k) for k in ("rating", "user_rating", "my_rating", "score") if it.get(k) is not None), None)
                if isinstance(note, dict):
                    note = note.get("value") or note.get("rating")
                try:
                    note = float(note) if note is not None else None
                except (TypeError, ValueError):
                    note = None
                vu = str(next((it.get(k) for k in ("last_watched_at", "watched_at", "first_watched_at", "date") if it.get(k)), "") or "")[:10]
                statut = str(it.get("status") or "").lower()
                if note is None and not vu and statut not in ("watched", "completed", "seen"):
                    continue
                r_tout[cle] = (note if note and 0 < note <= 10 else None, vu if re.fullmatch(r"\d{4}-\d{2}-\d{2}", vu) else "")
            curseur = r.get("next_cursor") if isinstance(r, dict) and r.get("has_more") else None
            if not curseur:
                break
        return [(c, n, d) for c, (n, d) in r_tout.items()]

    # ---- lecture (pour le point de départ)
    def watchlist(self):
        titres, curseur = [], None
        for _ in range(50):
            r = self._req("GET", "watchlist", params={"limit": 200, "cursor": curseur})
            for it in (r or {}).get("data") or []:
                ids = it.get("ids") or {}
                if ids.get("tmdb"):
                    t = "t" if it.get("type") == "show" else "m"
                    titres.append((f"{t}:{ids['tmdb']}", ids.get("refract")))
            curseur = r.get("next_cursor") if r.get("has_more") else None
            if not curseur:
                break
        return titres

    # ---- écriture
    def executer(self, op):
        """Exécute une opération du module miroir. Renvoie (état, référence)."""
        s, a = op["sorte"], op["action"]
        cle_titre = op["cle"].split("|")[1] if s in ("wl", "ep") else None
        if s == "vu":
            jid = op["cle"].split("|")[1]
            e = (self.stock.doc.get("journal") or {}).get(jid) or {}
            film = e.get("cle") or (op.get("avant") or {}).get("cle") or (f"m:{op['tmdb']}" if op.get("tmdb") else "")
            rid = self.identifiant(film)
            if not rid:
                return "introuvable", None
            d = (op["valeur"] or {}).get("date") or ""
            d = (d + "-01-01")[:10] if len(d) == 4 else (d + "-01")[:10] if len(d) == 7 else d
            if a == "retirer":
                return self._retirer_visionnage(rid, (op.get("avant") or {}), op.get("ref"))
            idem = hashlib.sha1(("silencio" + jid).encode()).hexdigest()
            # Refract refuse une date dans le futur (400) : un visionnage d'aujourd'hui est daté de maintenant
            quand = d + "T20:00:00Z"
            if quand > time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()):
                quand = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 60))
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
                return "introuvable", None                   # date illisible : rien à envoyer
            corps = {"movie_id": rid, "watched_at": quand}
            # « vu avec » : tes compagnons reliés à un compte Refract (Réglages → Cinémas et compagnons), si l'API le permet
            avec = self._comptes_avec(e.get("avec") or [])
            caps = self.stock.appareil.get("refract_caps2") or {}
            if avec and caps.get("avec"):
                corps[caps["avec"]["champ"]] = avec
            rep = self._req("POST", "history/movies", corps, idem=idem) or {}
            return "ok", _id_visionnage(rep)
        if s == "wl":
            rid = self.identifiant(cle_titre)
            if not rid:
                return "introuvable", None
            try:
                self._req("PUT" if a == "poser" else "DELETE", f"watchlist/{urllib.parse.quote(rid)}")
            except ErreurHTTP as e:
                texte = (e.corps or b"").decode("utf-8", "replace")
                if e.code == 409 and "IN_LIBRARY" in texte:
                    return "deja", None                  # déjà suivi chez Refract avec un autre statut
                if e.code == 404 and a == "retirer":
                    return "deja", None
                raise
            return "ok", None
        if s == "ep":
            rid = self.identifiant(cle_titre)
            if not rid:
                return "introuvable", None
            chemin = f"history/episodes/{urllib.parse.quote(rid)}/{op['saison']}/{op['episode']}"
            if a == "poser":
                self._req("PUT", chemin, {"watched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            else:
                try:
                    self._req("DELETE", chemin)
                except ErreurHTTP as e:
                    if e.code != 404:
                        raise
            return "ok", None
        if s in ("like", "critique"):
            c = miroir.CAPS_RF.get("favori" if s == "like" else "critique")
            if not c:
                return "attente", None
            if s == "like":
                cle = op["cle"].split("|")[1]
            else:
                cle = ((self.stock.doc.get("journal") or {}).get(op["cle"].split("|")[1]) or {}).get("cle", "")
            rid = self.identifiant(cle)
            if not rid:
                return "introuvable", None
            chemin = c["chemin"].replace("{genre}", "shows" if cle.startswith("t:") else "movies").replace("{id}", urllib.parse.quote(rid))
            corps = None
            if s == "critique":
                corps = {c["champ"]: op["valeur"]}
                if c.get("spoiler"):
                    corps[c["spoiler"]] = False
            self._req(c["methode"] if op["action"] == "poser" else "DELETE", chemin, corps if op["action"] == "poser" else None,
                      idem=hashlib.sha1(("silencio" + op["cle"] + str(op["valeur"])).encode()).hexdigest() if c["methode"] == "POST" else None)
            return "ok", None
        if s == "note":
            cle = op["cle"].split("|")[1]
            rid = self.identifiant(cle)
            if not rid:
                return "introuvable", None
            genre = "shows" if cle.startswith("t:") else "movies"
            if a == "retirer":
                self._req("DELETE", f"ratings/{genre}/{urllib.parse.quote(rid)}")
                return "ok", None
            try:
                self._req("PUT", f"ratings/{genre}/{urllib.parse.quote(rid)}", {"value": int(op["valeur"])})
            except ErreurHTTP as e:
                if e.code in (404, 405, 501):
                    return "attente", None                 # pas (encore) ouvert sur ce compte : on garde la note
                raise
            return "ok", None
        return "attente", None

    def _retirer_visionnage(self, rid, avant, ref):
        """Retire un visionnage de l'historique Refract : par son identifiant, sinon retrouvé par film et date."""
        if not ref:
            date = (avant.get("date") or "")[:10]
            curseur = None
            for _ in range(10):
                r = self._req("GET", "history/movies", params={"limit": 200, "cursor": curseur}) or {}
                for it in r.get("data") or []:
                    texte = json.dumps(it)
                    if f'"{rid}"' in texte and (not date or date in str(it.get("watched_at") or texte)):
                        ref = str(it.get("id") or "")
                        break
                if ref or not r.get("has_more"):
                    break
                curseur = r.get("next_cursor")
        if not ref:
            return "deja", None                    # plus dans l'historique Refract
        try:
            self._req("DELETE", f"history/movies/{urllib.parse.quote(ref)}")
        except ErreurHTTP as e:
            texte = (e.corps or b"").decode("utf-8", "replace")
            if e.code == 409 and "remove_rewatches_first" in texte:
                return "deja", None                 # Refract garde la 1re vision tant qu'il y a des revisionnages
            if e.code != 404:
                raise
        return "ok", None

    def passage(self, limite=PAR_PASSAGE):
        """Envoie ce qui manque chez Refract. Renvoie le bilan."""
        if not self.cle or not self.stock.doc or self.etat["en_cours"] or time.time() < self.etat["pause_jusqua"]:
            return None
        self.etat["en_cours"] = True
        try:
            self.capacites()
            echecs = (self.stock.appareil.get("miroir_echecs") or {}).get("rf") or {}
            ops = miroir.operations(self.stock.doc, "rf", self.meta, echecs, limite=limite)["ops"]
            resultats = []
            for op in ops:
                try:
                    etat, ref = self.executer(op)
                except HorsLigne:
                    self.etat["erreur"] = "hors ligne"
                    break
                except Ralentir as r:
                    self.etat["pause_jusqua"] = time.time() + r.secondes
                    self.etat["erreur"] = ""          # normal : on reprend tout seul un peu plus tard
                    break
                except ErreurHTTP as e:
                    if e.code == 401:
                        self.etat["erreur"] = "clé Refract refusée : crée-en une nouvelle dans l'appli Refract"
                        break
                    if e.code == 403:
                        self.etat["erreur"] = ("ta clé Refract n'a pas le droit d'écrire : recrée-la dans Refract (Accès et "
                                               "applications connectées) en cochant l'écriture de l'historique, de la "
                                               "bibliothèque et des notes, puis colle-la dans Silencio")
                        break
                    etat, ref = "echec", None
                    detail = ""
                    try:
                        j = json.loads((e.corps or b"{}").decode("utf-8", "replace"))
                        detail = " ".join(str(j.get(k) or "") for k in ("code", "detail", "title") if j.get(k))
                    except ValueError:
                        pass
                    op["erreur"] = f"Refract a répondu {e.code}" + (f" ({detail[:120]})" if detail else "")
                r = {"cle": op["cle"], "id": op["id"], "action": op["action"], "valeur": op["valeur"], "ref": ref,
                     "etat": "ok" if etat in ("ok", "deja") else ("echec" if etat != "attente" else "attente"),
                     "erreur": op.get("erreur") or ("titre introuvable chez Refract" if etat == "introuvable" else ""),
                     "titre": op.get("titre", "")}
                if etat != "attente":
                    resultats.append(r)
            else:
                self.etat["erreur"] = ""
            bilan = miroir.appliquer_resultats(self.stock, "rf", resultats)
            self.etat["dernier"] = time.time()
            return bilan
        finally:
            self.etat["en_cours"] = False

    def point_de_depart(self):
        """Lit la watchlist Refract : ce qui y est déjà est noté présent (et entre dans Silencio s'il n'y est pas)."""
        wl = self.watchlist()
        cache = self.stock.appareil.setdefault("refract_ids", {})
        presence, a_importer = {}, {}
        for cle, rid in wl:
            cache[cle] = rid
            presence[f"wl|{cle}"] = 1
            if not self.stock.titre(cle).get("vu"):
                a_importer[cle] = {"ajout": time.strftime("%Y-%m-%d")}
        self.stock.sauver_appareil()
        return presence, a_importer



def _id_visionnage(rep):
    """L'identifiant du visionnage créé, quelle que soit la forme de la réponse (sinon on le retrouvera par sa date)."""
    for bloc in (rep.get("data") if isinstance(rep, dict) else None, rep):
        if isinstance(bloc, list):
            bloc = bloc[0] if bloc and isinstance(bloc[0], dict) else None
        if not isinstance(bloc, dict):
            continue
        for k in ("id", "play_id", "history_id", "watch_id", "entry_id"):
            if bloc.get(k):
                return str(bloc[k])
        for k in ("play", "history", "entry", "watch"):
            if isinstance(bloc.get(k), dict) and bloc[k].get("id"):
                return str(bloc[k]["id"])
    return None


CHAMPS_AVEC = ("watched_with", "with", "companions", "co_watchers", "cowatchers", "with_users", "friends", "people", "watched_with_user_ids", "with_user_ids")


def lire_capacites(doc):
    """Cherche dans la description OpenAPI de Refract l'envoi d'un coup de cœur et d'une critique, et (v25) ce
    qui touche à tes amis : un fil d'activité de tes abonnements, et « vu avec » sur un visionnage."""
    r = _capacites_base(doc)
    comps = ((doc or {}).get("components") or {}).get("schemas") or {}

    def resoudre(sch, n=0):
        while isinstance(sch, dict) and "$ref" in sch and n < 10:
            sch = comps.get(sch["$ref"].split("/")[-1]) or {}
            n += 1
        return sch or {}
    chemins = []
    for chemin, ops in ((doc or {}).get("paths") or {}).items():
        bas = chemin.lower()
        ch = re.sub(r"^/?v1", "", chemin)
        for m in ("get", "post", "put", "patch", "delete"):
            if m in (ops or {}):
                chemins.append(f"{m.upper()} {chemin}")
        # le fil de tes abonnements : « feed », « activity » des amis ou des comptes suivis
        if "get" in (ops or {}) and not r.get("fil") and re.search(r"feed|activit|friends|following|social", bas) and "{" not in ch.split("/")[-1]:
            r["fil"] = {"chemin": ch}
        # « vu avec » : un champ de compagnons dans l'ajout d'un visionnage de film
        if re.search(r"history/movies|watches|viewings|diary", bas) and "post" in (ops or {}) and not r.get("avec"):
            sch = resoudre((((ops["post"].get("requestBody") or {}).get("content") or {}).get("application/json") or {}).get("schema") or {})
            props = sch.get("properties") or {}
            champ = next((k for k in CHAMPS_AVEC if k in props), None)
            if champ:
                r["avec"] = {"chemin": ch, "champ": champ}
    r["chemins"] = chemins[:200]
    return r


def _capacites_base(doc):
    """Coups de cœur et critiques (voir lire_capacites)."""
    comps = ((doc or {}).get("components") or {}).get("schemas") or {}

    def resoudre(sch, n=0):
        while isinstance(sch, dict) and "$ref" in sch and n < 10:
            sch = comps.get(sch["$ref"].split("/")[-1]) or {}
            n += 1
        return sch or {}
    r = {}
    for chemin, ops in ((doc or {}).get("paths") or {}).items():
        bas = chemin.lower()
        ch = re.sub(r"^/?v1", "", chemin)
        ch = re.sub(r"\{[^}]+\}", "{id}", ch)
        ch = re.sub(r"/(movies|shows)/", "/{genre}/", ch)
        if "{id}" not in ch or "episode" in bas or "game" in bas:
            continue
        if not r.get("favori") and re.search(r"favou?rite|/likes?/|heart", bas) and "put" in (ops or {}):
            r["favori"] = {"chemin": ch, "methode": "PUT"}
        if not r.get("critique") and "review" in bas:
            for m in ("put", "post"):
                op = (ops or {}).get(m)
                if not op:
                    continue
                sch = resoudre((((op.get("requestBody") or {}).get("content") or {}).get("application/json") or {})
                               .get("schema") or {})
                props = sch.get("properties") or {}
                champ = next((k for k in ("text", "body", "content", "review") if k in props), None)
                if champ:
                    r["critique"] = {"chemin": ch, "methode": m.upper(), "champ": champ,
                                     "spoiler": next((k for k in ("spoiler", "contains_spoilers", "spoilers") if k in props), None)}
                    break
    return r
