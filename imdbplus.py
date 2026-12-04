"""IMDb, en plus des notes : le Top 250, la répartition des notes d'un film et sa fiche technique (format,
son, couleur, lieux de tournage). Par l'API GraphQL publique d'IMDb (celle de son site) ; chaque morceau est
demandé à part, pour qu'un champ qui change ne fasse pas tout échouer. Résultats gardés en cache."""
import os
import time

import config
from reseau import ErreurHTTP, HorsLigne, requete
from stockage import ecrire_json, lire_json

GQL = os.environ.get("SILENCIO_IMDB_GQL") or "https://api.graphql.imdb.com/"
ENTETES = {"Accept": "application/json", "x-imdb-client-name": "imdb-web-next-localized",
           "x-imdb-user-language": "fr-FR", "x-imdb-user-country": "FR"}


def gql(q, variables=None):
    d = requete(GQL, "POST", corps={"query": q, "variables": variables or {}}, entetes=ENTETES, delai=20) or {}
    return d.get("data") or {}


def _cache(nom, duree, calcul):
    f = os.path.join(config.CACHE, "imdb", nom + ".json")
    c = lire_json(f)
    if c and time.time() - c.get("t", 0) < duree:
        return c["r"]
    try:
        r = calcul()
    except (HorsLigne, ErreurHTTP, ValueError, TypeError, AttributeError):
        return c["r"] if c else None
    os.makedirs(os.path.dirname(f), exist_ok=True)
    ecrire_json(f, {"t": time.time(), "r": r})
    return r


def top250():
    """[{rang, im, titre, original, annee}] : le Top 250 des films d'IMDb (gardé une semaine)."""
    def calcul():
        d = gql("query { chartTitles(first: 250, chart: {chartType: TOP_RATED_MOVIES}) { edges { currentRank node { id "
                "titleText { text } originalTitleText { text } releaseYear { year } } } } }")
        r = []
        for e in ((d.get("chartTitles") or {}).get("edges") or []):
            n = e.get("node") or {}
            r.append({"rang": e.get("currentRank"), "im": n.get("id"), "titre": (n.get("titleText") or {}).get("text") or "",
                      "original": (n.get("originalTitleText") or {}).get("text") or "", "annee": (n.get("releaseYear") or {}).get("year")})
        if not r:
            raise ValueError("Top 250 vide")
        return r
    return _cache("top250", 7 * 86400, calcul) or []


MORCEAUX = {
    "histo": "aggregateRatingsBreakdown { histogram { histogramValues { rating voteCount } } }",
    "format": "technicalSpecifications { aspectRatios { items { aspectRatio } } soundMixes { items { text } } colorations { items { text } } cameras { items { camera } } }",
    "lieux": "filmingLocations(first: 4) { edges { node { text } } }",
}


def fiche(im):
    """{histo: {1..10: votes}, ratio, son, couleur, cameras, lieux} pour un film IMDb (gardé 30 jours)."""
    def calcul():
        r, ok = {}, False
        for k, champ in MORCEAUX.items():
            try:
                t = gql(f"query T($id: ID!) {{ title(id: $id) {{ {champ} }} }}", {"id": im}).get("title") or {}
            except (HorsLigne, ErreurHTTP):
                raise
            except (ValueError, TypeError):
                continue
            ok = ok or bool(t)
            if k == "histo":
                vals = (((t.get("aggregateRatingsBreakdown") or {}).get("histogram") or {}).get("histogramValues")) or []
                h = {str(v.get("rating")): v.get("voteCount") or 0 for v in vals if v.get("rating")}
                if h:
                    r["histo"] = h
            elif k == "format":
                ts = t.get("technicalSpecifications") or {}
                items = lambda k2, c: [x.get(c) for x in ((ts.get(k2) or {}).get("items") or []) if x.get(c)]
                r["ratio"], r["son"] = items("aspectRatios", "aspectRatio")[:2], items("soundMixes", "text")[:3]
                r["couleur"], r["cameras"] = items("colorations", "text")[:2], items("cameras", "camera")[:3]
            elif k == "lieux":
                r["lieux"] = [(e.get("node") or {}).get("text") for e in ((t.get("filmingLocations") or {}).get("edges") or []) if (e.get("node") or {}).get("text")]
        if not ok:
            raise ValueError("IMDb n'a rien renvoyé")
        return r
    return _cache("fiche_" + im, 30 * 86400, calcul) or {}


def semblables(im):
    """Les titres « Plus comme ça » d'IMDb pour un film : [ids IMDb] (gardé 60 jours)."""
    def calcul():
        t = gql("query T($id: ID!) { title(id: $id) { moreLikeThisTitles(first: 12) { edges { node { id } } } } }", {"id": im}).get("title")
        if t is None:
            raise ValueError("IMDb n'a rien renvoyé")
        return [(e.get("node") or {}).get("id") for e in ((t.get("moreLikeThisTitles") or {}).get("edges") or []) if (e.get("node") or {}).get("id")]
    return _cache("mlt_" + im, 60 * 86400, calcul) or []


def semblables_connus(im):
    """Comme semblables(), mais seulement si c'est déjà en cache (ne touche jamais au réseau)."""
    c = lire_json(os.path.join(config.CACHE, "imdb", "mlt_" + im + ".json"))
    return (c or {}).get("r") or []
