"""Les comptes que tu suis sur Letterboxd : leurs notes et critiques d'un film (lues seulement quand tu ouvres sa
page dans Silencio) et le fil de leurs dernières notes (page d'accueil). Silencio ne parle pas à Letterboxd : il
note la demande, l'extension Silencio Sync va lire les pages avec ta session et lui renvoie le résultat."""
import os
import threading
import time

import config
from stockage import ecrire_json, lire_json

FRAIS_FILM = 12 * 3600          # une page de film relue au plus deux fois par jour
FRAIS_FIL = 3 * 3600            # le fil d'accueil : toutes les trois heures au plus
_verrou = threading.Lock()


class AmisLb:
    def __init__(self, pid):
        self.f = os.path.join(config.CACHE, f"amis_lb_{pid or 'local'}.json")
        d = lire_json(self.f, {}) or {}
        self.films = d.get("films") or {}
        self.fil = d.get("fil") or {}
        self.top250 = d.get("top250") or {}
        self.photos = d.get("photos") or {}          # u -> photo de profil Letterboxd ("_moi" : la tienne)
        self.notes = d.get("notes") or {}            # u -> {t, items: [{slug, titre, annee, note}]} : toutes ses notes
        self.slugs = d.get("slugs") or {}            # slug Letterboxd -> clé TMDB (« m:123 »), ou "" si introuvable
        self.suivis = d.get("suivis") or []          # les comptes que tu suis (lus avec le fil)
        self.notes_c = d.get("notes_c") or {}        # (téléphone) u -> {nom, n: {clé: note}} reçu du PC
        self.demandes = {}                     # clé du film -> heure de la demande (et "fil", "top250")

    def _ecrire(self):
        os.makedirs(os.path.dirname(self.f), exist_ok=True)
        ecrire_json(self.f, {"films": self.films, "fil": self.fil, "top250": self.top250, "photos": self.photos, "notes": self.notes,
                             "slugs": self.slugs, "suivis": self.suivis, "notes_c": self.notes_c})

    def export_telephone(self):
        """Ce que le téléphone reçoit : le fil, les pages de films, et les notes des amis déjà reliées à TMDB (compactes)."""
        with _verrou:
            nc = {}
            for u, d in self.notes.items():
                n = {self.slugs[x["slug"]]: x["note"] for x in d.get("items") or [] if self.slugs.get(x["slug"])}
                if n:
                    nc[u] = {"nom": d.get("nom") or u, "n": n}
            for u, d in (getattr(self, "notes_c", None) or {}).items():
                nc.setdefault(u, d)
            return {"films": self.films, "fil": self.fil, "top250": self.top250, "photos": self.photos, "suivis": self.suivis, "notes_c": nc}

    def recharger(self):
        """Relit le fichier (le téléphone vient de recevoir celui du PC)."""
        with _verrou:
            d = lire_json(self.f, {}) or {}
            self.films, self.fil, self.top250 = d.get("films") or {}, d.get("fil") or {}, d.get("top250") or {}
            self.photos, self.notes, self.slugs, self.suivis = d.get("photos") or {}, d.get("notes") or {}, d.get("slugs") or {}, d.get("suivis") or []
            self.notes_c = d.get("notes_c") or {}

    def forcer_fil(self):
        """L'appli revient au premier plan : le fil des amis est relu tout de suite (au plus une fois par minute)."""
        with _verrou:
            if time.time() - self.fil.get("t", 0) > 60:
                self.demandes["fil"] = time.time()

    def ami_a_lire(self):
        """Le compte suivi dont les notes complètes sont les plus anciennes (relues une fois par semaine)."""
        l = [u for u in self.suivis if time.time() - (self.notes.get(u) or {}).get("t", 0) > 7 * 86400]
        return sorted(l, key=lambda u: (self.notes.get(u) or {}).get("t", 0))[0] if l else None

    def film(self, cle, forcer=False):
        """Ce qu'on sait déjà ; une nouvelle lecture est demandée à l'extension si c'est absent ou ancien."""
        with _verrou:
            e = self.films.get(cle)
            if forcer or not e or time.time() - e.get("t", 0) > FRAIS_FILM:
                self.demandes.setdefault(cle, time.time())
            return {"cle": cle, "attente": cle in self.demandes, **(e or {})}

    def film_connu(self, cle):
        """Sans extension (téléphone) : ce qui a déjà été lu, complété par les notes complètes des comptes suivis."""
        with _verrou:
            e = dict(self.films.get(cle) or {})
            amis = list(e.get("amis") or [])
            deja = {a.get("u") for a in amis}
            av = {u: a for u, a in self.photos.items() if _avatar_ok(a)}
            for u, d in (self.notes or {}).items():
                if u in deja:
                    continue
                for x in d.get("items") or []:
                    if self.slugs.get(x.get("slug")) == cle and x.get("note"):
                        amis.append({"u": u, "nom": d.get("nom") or u, "note": float(x["note"]), "avatar": av.get(u, "")})
                        deja.add(u)
                        break
            for u, d in (self.notes_c or {}).items():
                n = (d.get("n") or {}).get(cle)
                if u not in deja and n:
                    amis.append({"u": u, "nom": d.get("nom") or u, "note": float(n), "avatar": av.get(u, "")})
            e["amis"] = amis
            return {"cle": cle, "attente": False, **e}

    def fil_amis(self):
        with _verrou:
            if time.time() - self.fil.get("t", 0) > FRAIS_FIL:
                self.demandes.setdefault("fil", time.time())
            # les photos de profil : celles du fil, sinon celles vues sur les pages des films (toujours à jour)
            av = self.avatars()
            items = [dict(x, avatar=x.get("avatar") or av.get(x.get("u"), "")) for x in self.fil.get("items") or []]
            return {"attente": "fil" in self.demandes, **self.fil, "items": items}

    def avatars(self):
        """u -> photo de profil, d'après tout ce que l'extension a lu (pages des films, critiques, fil)."""
        av = {u: a for u, a in self.photos.items() if u != "_moi" and _avatar_ok(a)}
        for f in self.films.values():
            for a in (f.get("amis") or []) + (f.get("critiques") or []):
                if a.get("u") and _avatar_ok(a.get("avatar")):
                    av[a["u"]] = a["avatar"]
        for x in self.fil.get("items") or []:
            if x.get("u") and _avatar_ok(x.get("avatar")):
                av.setdefault(x["u"], x["avatar"])
        return av

    def top250_lb(self):
        """Le Top 250 de Letterboxd (liste officielle), relu par l'extension une fois par semaine."""
        with _verrou:
            if time.time() - self.top250.get("t", 0) > 7 * 86400:
                self.demandes.setdefault("top250", time.time())
            return {"attente": "top250" in self.demandes, **self.top250}

    def a_faire(self):
        """Pour l'extension : les films à lire (demandes de moins de 10 minutes) et si le fil est à relire."""
        with _verrou:
            for k, t in list(self.demandes.items()):
                if time.time() - t > 600:
                    del self.demandes[k]
            films = [{"cle": k, "tmdb": k[2:]} for k in self.demandes if k.startswith("m:")][:5]
            # rien d'urgent : les notes complètes d'un compte suivi (une personne à la fois, lentement)
            ami = None if films or "fil" in self.demandes else self.ami_a_lire()
            if ami and time.time() - self.demandes.get("_notes_t", 0) < 900:
                ami = None
            if ami:
                self.demandes["_notes_t"] = time.time()
            return {"films": films, "fil": "fil" in self.demandes, "top250": "top250" in self.demandes, "notes_ami": ami}

    def recevoir(self, corps):
        with _verrou:
            for cle, e in (corps.get("films") or {}).items():
                if not (isinstance(cle, str) and cle.startswith("m:")):
                    continue
                self.demandes.pop(cle, None)
                if not isinstance(e, dict):
                    continue
                self.films[cle] = {"t": time.time(), "slug": str(e.get("slug") or "")[:120],
                                   "amis": [_ami(a) for a in (e.get("amis") or [])[:80] if isinstance(a, dict)],
                                   "critiques": [_critique(c) for c in (e.get("critiques") or [])[:20] if isinstance(c, dict)],
                                   "histo": [int(x) for x in (e.get("histo") or [])[:10] if str(x).isdigit()],
                                   "similaires": [{"slug": str(x.get("slug") or "")[:120], "titre": str(x.get("titre") or "")[:200], "annee": str(x.get("annee") or "")[:4]}
                                                  for x in (e.get("similaires") or [])[:12] if isinstance(x, dict) and x.get("titre")],
                                   "erreur": str(e.get("erreur") or "")[:200]}
            if isinstance(corps.get("fil"), list):
                self.demandes.pop("fil", None)
                brut = [x for x in corps["fil"][:300] if isinstance(x, dict)]
                for x in brut:      # photos seules (la tienne, et celles des comptes suivis sans activité)
                    if (x.get("moi") or x.get("photo_seule")) and _avatar_ok(x.get("avatar")):
                        self.photos["_moi" if x.get("moi") else str(x.get("u"))[:60]] = str(x["avatar"])[:300]
                items = [_activite(x) for x in brut if not x.get("moi") and not x.get("photo_seule")]
                items.sort(key=lambda x: x.get("quand") or "", reverse=True)
                self.fil = {"t": time.time(), "items": items[:80]}
            elif corps.get("fil_erreur"):
                self.demandes.pop("fil", None)
                self.fil = {**self.fil, "t": time.time(), "erreur": str(corps["fil_erreur"])[:200]}
            na = corps.get("notes_ami")
            if isinstance(na, dict) and na.get("u"):
                u = str(na["u"])[:60]
                items = []
                for x in (na.get("items") or [])[:5000]:
                    if isinstance(x, dict) and x.get("slug") and x.get("note"):
                        try:
                            note = float(x["note"])
                        except (TypeError, ValueError):
                            continue
                        items.append({"slug": str(x["slug"])[:120], "titre": str(x.get("titre") or "")[:200],
                                      "annee": str(x.get("annee") or "")[:4], "note": note})
                self.notes[u] = {"t": time.time(), "items": items, "nom": str(na.get("nom") or u)[:80]}
            if isinstance(corps.get("fil"), list):
                vus_u = sorted({str(x.get("u"))[:60] for x in corps["fil"] if isinstance(x, dict) and x.get("u") and not x.get("moi")})
                if vus_u:
                    self.suivis = vus_u
            if isinstance(corps.get("top250"), list):
                self.demandes.pop("top250", None)
                self.top250 = {"t": time.time(), "items": [{"rang": int(x.get("rang") or i + 1), "titre": str(x.get("titre") or "")[:200],
                                                            "annee": int(x["annee"]) if str(x.get("annee") or "").isdigit() else None,
                                                            "slug": str(x.get("slug") or "")[:120]} for i, x in enumerate(corps["top250"][:300]) if isinstance(x, dict)]}
            elif corps.get("top250_erreur"):
                self.demandes.pop("top250", None)
            if len(self.films) > 400:                              # on garde les 400 films les plus récents
                for k in sorted(self.films, key=lambda k: self.films[k].get("t", 0))[:-400]:
                    del self.films[k]
            self._ecrire()
        return {"ok": True}


def _avatar_ok(a):
    a = str(a or "")
    return a.startswith("https://") and "empty" not in a and "default-avatar" not in a and not a.startswith("data:")


def _note(x):
    try:
        n = float(x)
        return n if 0 < n <= 5 else None
    except (TypeError, ValueError):
        return None


def _ami(a):
    return {"u": str(a.get("u") or "")[:60], "nom": str(a.get("nom") or a.get("u") or "")[:80],
            "avatar": str(a.get("avatar") or "")[:300], "note": _note(a.get("note")), "coeur": bool(a.get("coeur")),
            "critique": bool(a.get("critique")), "revu": bool(a.get("revu"))}


def _critique(c):
    return {"u": str(c.get("u") or "")[:60], "nom": str(c.get("nom") or c.get("u") or "")[:80],
            "avatar": str(c.get("avatar") or "")[:300], "note": _note(c.get("note")), "texte": str(c.get("texte") or "")[:3000],
            "spoiler": bool(c.get("spoiler")), "date": str(c.get("date") or "")[:20], "lien": str(c.get("lien") or "")[:300]}


def _activite(x):
    tm = str(x.get("tmdb") or "")
    return {"u": str(x.get("u") or "")[:60], "nom": str(x.get("nom") or x.get("u") or "")[:80],
            "titre": str(x.get("titre") or "")[:200], "annee": str(x.get("annee") or "")[:4],
            "cle": f"m:{tm}" if tm.isdigit() else "", "note": _note(x.get("note")), "coeur": bool(x.get("coeur")),
            "revu": bool(x.get("revu")), "critique": str(x.get("critique") or "")[:600], "quand": str(x.get("quand") or "")[:25],
            "affiche": str(x.get("affiche") or "")[:300], "lien": str(x.get("lien") or "")[:300],
            "avatar": av if _avatar_ok(av := str(x.get("avatar") or "")[:300]) else ""}
