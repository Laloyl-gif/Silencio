"""Carte de tes cinémas : leur position (OpenStreetMap / Nominatim, une requête par cinéma, gardée en cache)."""
import os
import threading
import time

import config
from reseau import requete
from stockage import ecrire_json, lire_json

URL_NOMINATIM = config.NOMINATIM
_verrou = threading.Lock()
_dernier = [0.0]


def _f(nom):
    d = os.path.join(config.CACHE, "geo")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, nom)


def position(nom, indice=""):
    """(lat, lon) d'un cinéma d'après son nom (et une ville), ou None. Une requête par seconde au plus."""
    if not nom:
        return None
    f = _f("cinemas.json")
    with _verrou:
        cache = lire_json(f) or {}
        k = (nom + "|" + indice).lower()
        if k in cache and (cache[k] or time.time() - cache.get(k + "|t", 0) < 7 * 86400):
            return cache[k]
        attente = 1.1 - (time.time() - _dernier[0])
        if attente > 0:
            time.sleep(attente)
        _dernier[0] = time.time()
        res = None
        for q in ([f"{nom} {indice}".strip(), f"cinéma {nom}", nom] if indice else [f"cinéma {nom}", nom]):
            try:
                r = requete(URL_NOMINATIM, params={"q": q, "format": "json", "limit": 1, "countrycodes": "fr,be,ch,lu"},
                            entetes={"Accept-Language": "fr"}, delai=15)
            except Exception:  # noqa: BLE001
                return None
            if r:
                res = [float(r[0]["lat"]), float(r[0]["lon"])]
                break
            time.sleep(1.1)
        cache[k] = res
        cache[k + "|t"] = time.time()
        ecrire_json(f, cache)
        return res
