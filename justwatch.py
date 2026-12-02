"""Les films de ta watchlist qui vont bientôt quitter une de tes plateformes d'abonnement.

TMDB ne donne pas les dates de départ ; JustWatch (d'où viennent les plateformes de TMDB, mêmes identifiants) les
publie pour certaines offres. Silencio interroge son API publique (non officielle, sans clé) : si elle ne répond
pas ou change, rien ne s'affiche, sans erreur. Résultat gardé un jour."""
import datetime
import os
import time

import config
from reseau import ErreurHTTP, HorsLigne, requete
from stockage import ecrire_json, lire_json

API = os.environ.get("SILENCIO_JUSTWATCH") or "https://apis.justwatch.com/graphql"
F_CACHE = os.path.join(config.CACHE, "justwatch.json")

REQUETE = """query Recherche($q: String!, $pays: Country!, $langue: Language!) {
  popularTitles(country: $pays, first: 5, filter: {searchQuery: $q}) {
    edges { node { objectType
      content(country: $pays, language: $langue) { title originalReleaseYear externalIds { tmdbId } }
      offers(country: $pays, platform: WEB) { monetizationType availableToTime package { packageId clearName } }
    } }
  }
}"""


def offres(titre, annee, tmdb_id):
    """[{plateforme, id, jusqua}] : les offres d'abonnement de ce film en France, avec leur date de fin si connue."""
    d = requete(API, "POST", corps={"query": REQUETE, "variables": {"q": titre, "pays": "FR", "langue": "fr"}},
                entetes={"Content-Type": "application/json"}, delai=15) or {}
    for e in (((d.get("data") or {}).get("popularTitles") or {}).get("edges") or []):
        n = e.get("node") or {}
        c = n.get("content") or {}
        if str((c.get("externalIds") or {}).get("tmdbId") or "") != str(tmdb_id) and not (
                annee and c.get("originalReleaseYear") == annee and (c.get("title") or "").lower() == titre.lower()):
            continue
        r = []
        for o in n.get("offers") or []:
            if o.get("monetizationType") not in ("FLATRATE", "ADS", "FREE"):
                continue
            p = o.get("package") or {}
            r.append({"plateforme": p.get("clearName") or "", "id": p.get("packageId"), "jusqua": (o.get("availableToTime") or "")[:10]})
        return r
    return []


def departs(films, plateformes, jours=30):
    """films : {cle: (titre, annee)} ; plateformes : identifiants de tes abonnements.
    Renvoie {cle: {plateforme, jusqua}} pour ceux qui partent dans les `jours` qui viennent."""
    cache = lire_json(F_CACHE, {}) or {}
    auj = datetime.date.today().isoformat()
    limite = (datetime.date.today() + datetime.timedelta(days=jours)).isoformat()
    r, change = {}, False
    for cle, (titre, annee) in list(films.items())[:80]:
        e = cache.get(cle)
        if not e or time.time() - e.get("t", 0) > 86400:
            try:
                e = {"t": time.time(), "o": offres(titre, annee, cle[2:])}
            except (HorsLigne, ErreurHTTP, ValueError, TypeError, AttributeError) as x:
                cache[cle], change = {"t": time.time() - 86400 + 6 * 3600, "o": (e or {}).get("o") or []}, True   # nouvel essai dans 6 h
                if isinstance(x, (HorsLigne, ErreurHTTP)):
                    break                                   # JustWatch injoignable : inutile d'insister pour les autres
                continue
            cache[cle], change = e, True
        for o in e.get("o") or []:
            if o.get("id") in plateformes and o.get("jusqua") and auj <= o["jusqua"] <= limite:
                if cle not in r or o["jusqua"] < r[cle]["jusqua"]:
                    r[cle] = {"plateforme": o["plateforme"], "jusqua": o["jusqua"]}
    if change:
        os.makedirs(os.path.dirname(F_CACHE), exist_ok=True)
        ecrire_json(F_CACHE, cache)
    return r
