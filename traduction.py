"""Traduction automatique en français (anecdotes IMDb, mots-clés…), gardée en cache. Service gratuit de Google
Traduction ; à défaut MyMemory ; sinon le texte reste en anglais."""
import hashlib
import json
import os
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import config
from reseau import ErreurHTTP, HorsLigne, requete
from stockage import ecrire_json, lire_json

GOOGLE = os.environ.get("SILENCIO_TRADUCTION") or "https://translate.googleapis.com/translate_a/single"
MYMEMORY = "https://api.mymemory.translated.net/get"
F_CACHE = os.path.join(config.CACHE, "traductions.json")
_cache = None


def _charger():
    global _cache
    if _cache is None:
        _cache = lire_json(F_CACHE, {}) or {}
    return _cache


def _une(texte, cible="fr", source="en"):
    try:
        d = requete(GOOGLE, params={"client": "gtx", "sl": source, "tl": cible, "dt": "t", "q": texte}, delai=12)
        morceaux = [x[0] for x in (d[0] if isinstance(d, list) and d else []) if x and x[0]]
        if morceaux:
            return "".join(morceaux)
    except (HorsLigne, ErreurHTTP, ValueError, TypeError, IndexError):
        pass
    try:
        d = requete(MYMEMORY, params={"q": texte[:480], "langpair": f"{source}|{cible}"}, delai=12)
        t = ((d or {}).get("responseData") or {}).get("translatedText")
        if t and "MYMEMORY WARNING" not in t:
            return t
    except (HorsLigne, ErreurHTTP, ValueError, TypeError):
        pass
    return None


def traduire(textes, cible="fr"):
    """Liste traduite (même ordre) ; un texte non traduit reste tel quel."""
    cache = _charger()
    cle = lambda t: hashlib.sha1(f"{cible}|{t}".encode()).hexdigest()[:20]
    manque = [t for t in textes if t and cle(t) not in cache]
    if manque:
        with ThreadPoolExecutor(max_workers=4) as ex:
            for t, r in zip(manque, ex.map(lambda x: _une(x, cible), manque)):
                if r:
                    cache[cle(t)] = r
        ecrire_json(F_CACHE, cache)
    return [cache.get(cle(t), t) for t in textes]
